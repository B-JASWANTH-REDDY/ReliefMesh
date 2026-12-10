import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  PRESET_REGIONS,
  slugifyRegionId,
  type OperationalRegion,
} from '../src/types/live.ts';
import { BoundedTtlCache } from '../src/lib/security.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

const CACHE_TTL_MS = 15 * 60_000;
const searchCache = new BoundedTtlCache<string, OperationalRegion[]>(150, CACHE_TTL_MS);
const FETCH_TIMEOUT_MS = 6_000;

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify(payload));
}

function guessTimezoneFromLng(lng: number): string {
  if (lng >= 68 && lng <= 97) return 'Asia/Kolkata';
  const offsetHours = Math.round(lng / 15);
  return offsetHours === 0 ? 'UTC' : `Etc/GMT${offsetHours > 0 ? '-' : '+'}${Math.abs(offsetHours)}`;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'regions', 45, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/api/regions', 'http://localhost');
  const q = (parsedUrl.searchParams.get('q') || '').trim().slice(0, 120);
  const action = parsedUrl.searchParams.get('action');

  // Reverse geocoding for device GPS location
  if (action === 'reverse') {
    const lat = Number(parsedUrl.searchParams.get('lat'));
    const lng = Number(parsedUrl.searchParams.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      sendJson(res, 400, { error: 'Valid lat and lng are required for reverse geocoding.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&zoom=10`;
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
        },
      });
      if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
      const item = (await response.json()) as {
        display_name?: string;
        address?: { city?: string; town?: string; county?: string; state?: string; country?: string };
      };
      const name =
        item.address?.city ||
        item.address?.town ||
        item.address?.county ||
        item.address?.state ||
        `GPS ${lat.toFixed(2)}, ${lng.toFixed(2)}`;
      const region: OperationalRegion = {
        id: slugifyRegionId(name, lat, lng),
        name,
        displayName: item.display_name || `${name} (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
        country: item.address?.country || 'Unknown',
        state: item.address?.state,
        latitude: Number(lat.toFixed(5)),
        longitude: Number(lng.toFixed(5)),
        timezone: guessTimezoneFromLng(lng),
        zoom: 12,
      };
      sendJson(res, 200, { region, provider: 'NOMINATIM_OSM' });
      return;
    } catch {
      sendJson(res, 200, {
        region: {
          id: slugifyRegionId('GPS', lat, lng),
          name: `GPS (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
          displayName: `GPS Coordinates ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          country: 'GPS Fix',
          latitude: Number(lat.toFixed(5)),
          longitude: Number(lng.toFixed(5)),
          timezone: guessTimezoneFromLng(lng),
          zoom: 12,
        },
        provider: 'GPS_COORDINATE_ONLY',
      });
      return;
    } finally {
      clearTimeout(timer);
    }
  }

  if (!q) {
    sendJson(res, 200, { results: PRESET_REGIONS, provider: 'PRESETS' });
    return;
  }

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) {
    sendJson(res, 200, { results: cached, provider: 'NOMINATIM_OSM_CACHED' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
      },
    });
    if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);

    const raw = (await response.json()) as {
      lat: string;
      lon: string;
      name?: string;
      display_name: string;
      boundingbox?: [string, string, string, string];
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state_district?: string;
        county?: string;
        state?: string;
        country?: string;
      };
    }[];

    const results: OperationalRegion[] = raw
      .map((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const primaryName =
          item.name ||
          item.address?.city ||
          item.address?.town ||
          item.address?.state_district ||
          item.address?.county ||
          item.display_name.split(',')[0].trim();

        const bbox =
          item.boundingbox && item.boundingbox.length === 4
            ? ([
                Number(item.boundingbox[0]),
                Number(item.boundingbox[1]),
                Number(item.boundingbox[2]),
                Number(item.boundingbox[3]),
              ] as [number, number, number, number])
            : undefined;

        const region: OperationalRegion = {
          id: slugifyRegionId(primaryName, lat, lng),
          name: primaryName.slice(0, 80),
          displayName: item.display_name.slice(0, 220),
          country: (item.address?.country || 'Global').slice(0, 80),
          state: item.address?.state?.slice(0, 80),
          latitude: Number(lat.toFixed(5)),
          longitude: Number(lng.toFixed(5)),
          bbox,
          timezone: guessTimezoneFromLng(lng),
          zoom: 12,
        };
        return region;
      })
      .filter((r): r is OperationalRegion => r !== null);

    searchCache.set(cacheKey, results, CACHE_TTL_MS);
    sendJson(res, 200, { results, provider: 'NOMINATIM_OSM' });
  } catch {
    const presetMatches = PRESET_REGIONS.filter(
      (r) =>
        r.name.toLowerCase().includes(cacheKey) ||
        r.displayName.toLowerCase().includes(cacheKey),
    );
    sendJson(res, 200, {
      results: presetMatches,
      provider: 'UNAVAILABLE',
      error: 'Nominatim geocoding service temporarily unreachable.',
    });
  } finally {
    clearTimeout(timer);
  }
}
