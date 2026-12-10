import type { IncomingMessage, ServerResponse } from 'node:http';
import { BoundedTtlCache } from '../src/lib/security.ts';
import type { LiveDisasterAlert } from '../src/types/live.ts';
import { haversineDistanceKm } from '../src/services/geoUtils.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

const CACHE_TTL_MS = 10 * 60_000;
const alertsCache = new BoundedTtlCache<string, LiveDisasterAlert[]>(20, CACHE_TTL_MS);
const FETCH_TIMEOUT_MS = 7_500;

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=240');
  res.end(JSON.stringify(payload));
}

function mapGdacsSeverity(alertLevel?: string): LiveDisasterAlert['severity'] {
  const lvl = (alertLevel || '').toUpperCase();
  if (lvl === 'RED') return 'CRITICAL';
  if (lvl === 'ORANGE') return 'SEVERE';
  if (lvl === 'GREEN') return 'MODERATE';
  return 'MINOR';
}

function mapGdacsEventName(code?: string): string {
  switch ((code || '').toUpperCase()) {
    case 'EQ':
      return 'Earthquake';
    case 'TC':
      return 'Tropical Cyclone';
    case 'FL':
      return 'Flood';
    case 'VO':
      return 'Volcano';
    case 'DR':
      return 'Drought';
    case 'WF':
      return 'Wildfire';
    default:
      return code || 'Disaster Event';
  }
}

async function fetchGdacsGeoJson(): Promise<LiveDisasterAlert[]> {
  const url =
    'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ,TC,FL,VO,DR,WF&alertlevel=Green;Orange;Red&limit=25';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
      },
    });
    if (!response.ok) throw new Error(`GDACS HTTP ${response.status}`);
    const data = (await response.json()) as {
      features?: {
        geometry?: { coordinates?: [number, number] };
        properties?: {
          eventid?: number | string;
          eventtype?: string;
          name?: string;
          description?: string;
          alertlevel?: string;
          country?: string;
          fromdate?: string;
          todate?: string;
          url?: { report?: string };
        };
      }[];
    };

    const nowMs = Date.now();
    const seen = new Set<string>();
    const results: LiveDisasterAlert[] = [];

    for (const f of data.features ?? []) {
      const p = f.properties ?? {};
      const extId = `GDACS-${p.eventtype || 'EV'}-${p.eventid || Math.random().toString(36).slice(2, 8)}`;
      if (seen.has(extId)) continue;
      seen.add(extId);

      const coords =
        Array.isArray(f.geometry?.coordinates) &&
        f.geometry!.coordinates.length >= 2 &&
        Number.isFinite(f.geometry!.coordinates[0]) &&
        Number.isFinite(f.geometry!.coordinates[1])
          ? ([Number(f.geometry!.coordinates[1]), Number(f.geometry!.coordinates[0])] as [number, number])
          : null;

      const effectiveAt = p.fromdate ? new Date(p.fromdate).toISOString() : new Date().toISOString();
      const rawExpires = p.todate
        ? new Date(Date.parse(p.todate) + 48 * 3600_000).toISOString()
        : new Date(nowMs + 48 * 3600_000).toISOString();
      const isExpired = Date.parse(rawExpires) < nowMs;

      results.push({
        id: extId,
        externalId: extId,
        provider: 'GDACS',
        eventType: mapGdacsEventName(p.eventtype),
        title: (p.name || `${mapGdacsEventName(p.eventtype)} Alert`).slice(0, 160),
        description: (p.description || `${mapGdacsEventName(p.eventtype)} reported by GDACS.`).slice(0, 320),
        severity: mapGdacsSeverity(p.alertlevel),
        coords,
        distanceFromRegionKm: null,
        country: (p.country || 'International').slice(0, 80),
        effectiveAt,
        expiresAt: rawExpires,
        isExpired,
        sourceUrl: p.url?.report || 'https://www.gdacs.org/',
        sourceType: 'OFFICIAL_SOURCE',
        verificationStatus: isExpired ? 'EXPIRED' : 'VERIFIED',
      });
    }

    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNasaEonetAndUsgsAlerts(): Promise<LiveDisasterAlert[]> {
  const results: LiveDisasterAlert[] = [];
  const nowMs = Date.now();

  const [eonetRes, usgsRes] = await Promise.all([
    fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=18', {
      signal: AbortSignal.timeout(5_500),
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson', {
      signal: AbortSignal.timeout(5_500),
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  if (eonetRes && Array.isArray((eonetRes as { events?: unknown[] }).events)) {
    const events = (
      eonetRes as {
        events: {
          id: string;
          title: string;
          link?: string;
          categories?: { id: string; title: string }[];
          geometry?: { date?: string; coordinates?: [number, number] }[];
        }[];
      }
    ).events;

    for (const ev of events) {
      const latestGeom = ev.geometry?.[ev.geometry.length - 1];
      const coords =
        Array.isArray(latestGeom?.coordinates) &&
        latestGeom!.coordinates.length >= 2 &&
        typeof latestGeom!.coordinates[0] === 'number' &&
        typeof latestGeom!.coordinates[1] === 'number'
          ? ([latestGeom!.coordinates[1], latestGeom!.coordinates[0]] as [number, number])
          : null;
      const cat = ev.categories?.[0]?.title || 'Natural Hazard';
      const effectiveAt = latestGeom?.date
        ? new Date(latestGeom.date).toISOString()
        : new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + 72 * 3600_000).toISOString();

      results.push({
        id: `EONET-${ev.id}`,
        externalId: ev.id,
        provider: 'NASA_EONET',
        eventType: cat,
        title: ev.title.slice(0, 160),
        description: `Active ${cat} tracked by NASA Earth Observatory Natural Event Tracker (EONET).`,
        severity:
          cat.toLowerCase().includes('storm') || cat.toLowerCase().includes('flood')
            ? 'SEVERE'
            : 'HIGH',
        coords,
        distanceFromRegionKm: null,
        country: 'Global Satellite',
        effectiveAt,
        expiresAt,
        isExpired: false,
        sourceUrl: ev.link || 'https://eonet.gsfc.nasa.gov/',
        sourceType: 'OFFICIAL_SOURCE',
        verificationStatus: 'VERIFIED',
      });
    }
  }

  if (usgsRes && Array.isArray((usgsRes as { features?: unknown[] }).features)) {
    const features = (
      usgsRes as {
        features: {
          id: string;
          geometry?: { coordinates?: [number, number, number] };
          properties?: { mag?: number; place?: string; time?: number; url?: string };
        }[];
      }
    ).features;

    for (const f of features.slice(0, 8)) {
      const mag = f.properties?.mag ?? 4.5;
      const coords =
        Array.isArray(f.geometry?.coordinates) && f.geometry!.coordinates.length >= 2
          ? ([f.geometry!.coordinates[1], f.geometry!.coordinates[0]] as [number, number])
          : null;
      const effectiveAt = f.properties?.time
        ? new Date(f.properties.time).toISOString()
        : new Date(nowMs).toISOString();
      results.push({
        id: `USGS-${f.id}`,
        externalId: f.id,
        provider: 'USGS',
        eventType: 'Earthquake',
        title: `M${mag.toFixed(1)} Earthquake — ${f.properties?.place || 'Seismic Event'}`.slice(
          0,
          160,
        ),
        description: `USGS real-time seismic feed magnitude ${mag.toFixed(1)} event.`,
        severity: mag >= 6.0 ? 'CRITICAL' : mag >= 5.2 ? 'SEVERE' : 'MODERATE',
        coords,
        distanceFromRegionKm: null,
        country: (f.properties?.place?.split(',').pop() || 'Global').trim().slice(0, 60),
        effectiveAt,
        expiresAt: new Date(nowMs + 48 * 3600_000).toISOString(),
        isExpired: false,
        sourceUrl: f.properties?.url || 'https://earthquake.usgs.gov/',
        sourceType: 'OFFICIAL_SOURCE',
        verificationStatus: 'VERIFIED',
      });
    }
  }

  return results;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'alerts', 45, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/api/alerts', 'http://localhost');
  const lat = Number(parsedUrl.searchParams.get('lat') ?? 17.385);
  const lng = Number(parsedUrl.searchParams.get('lng') ?? 78.4867);
  const radiusKm = Math.min(3000, Math.max(50, Number(parsedUrl.searchParams.get('radiusKm')) || 800));

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    sendJson(res, 400, { error: 'Invalid lat or lng parameters.' });
    return;
  }

  let baseAlerts: LiveDisasterAlert[] = [];
  let providerStatus: 'GDACS_LIVE' | 'NASA_EONET_USGS_LIVE' | 'GDACS_CACHED' | 'UNAVAILABLE' =
    'GDACS_LIVE';

  const cachedAlerts = alertsCache.get('global');
  if (cachedAlerts) {
    baseAlerts = cachedAlerts;
    providerStatus = 'GDACS_CACHED';
  } else {
    try {
      baseAlerts = await fetchGdacsGeoJson();
      alertsCache.set('global', baseAlerts);
      providerStatus = 'GDACS_LIVE';
    } catch {
      const secondary = await fetchNasaEonetAndUsgsAlerts();
      if (secondary.length > 0) {
        baseAlerts = secondary;
        alertsCache.set('global', baseAlerts);
        providerStatus = 'NASA_EONET_USGS_LIVE';
      } else {
        providerStatus = 'UNAVAILABLE';
        baseAlerts = [];
      }
    }
  }

  const withDistances = baseAlerts
    .map((a) => ({
      ...a,
      distanceFromRegionKm: a.coords
        ? Math.round(haversineDistanceKm([lat, lng], a.coords))
        : null,
    }))
    .sort((a, b) => (a.distanceFromRegionKm ?? 99_999) - (b.distanceFromRegionKm ?? 99_999));

  const regionalAlerts = withDistances.filter(
    (a) => a.distanceFromRegionKm !== null && a.distanceFromRegionKm <= radiusKm,
  );

  sendJson(res, 200, {
    available: providerStatus !== 'UNAVAILABLE',
    provider: providerStatus,
    sachetAdapterStatus: 'CAP_XML_MANUAL_INGEST_READY',
    fetchedAt: new Date().toISOString(),
    regionalAlerts,
    globalAlerts: withDistances.slice(0, 12),
  });
}
