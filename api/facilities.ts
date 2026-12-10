import type { IncomingMessage, ServerResponse } from 'node:http';
import { BoundedTtlCache } from '../src/lib/security.ts';
import type { DiscoveredFacility, FacilityType } from '../src/types/live.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

const CACHE_TTL_MS = 20 * 60_000;
const facilityCache = new BoundedTtlCache<string, DiscoveredFacility[]>(100, CACHE_TTL_MS);
const FETCH_TIMEOUT_MS = 9_500;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify(payload));
}

function mapAmenityToFacilityType(tags: Record<string, string | undefined>): FacilityType {
  const amenity = (tags.amenity || '').toLowerCase();
  const emergency = (tags.emergency || '').toLowerCase();
  const building = (tags.building || '').toLowerCase();
  if (
    amenity === 'shelter' ||
    amenity === 'social_facility' ||
    amenity === 'community_centre' ||
    emergency === 'assembly_point'
  ) {
    return 'SHELTER';
  }
  if (amenity === 'hospital' || emergency === 'hospital') return 'HOSPITAL';
  if (amenity === 'clinic' || amenity === 'doctors') return 'CLINIC';
  if (amenity === 'fire_station' || emergency === 'fire_station' || emergency === 'ambulance_station') {
    return 'FIRE_STATION';
  }
  if (amenity === 'police') return 'POLICE_STATION';
  if (emergency === 'disaster_response') return 'DISASTER_OFFICE';
  if (building === 'warehouse') return 'WAREHOUSE';
  return 'HOSPITAL';
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'facilities', 35, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/api/facilities', 'http://localhost');
  const lat = Number(parsedUrl.searchParams.get('lat'));
  const lng = Number(parsedUrl.searchParams.get('lng'));
  const regionId = (parsedUrl.searchParams.get('regionId') || 'REG-GLOBAL').slice(0, 64);
  const radius = Math.min(18_000, Math.max(1_500, Number(parsedUrl.searchParams.get('radius')) || 9_000));

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    sendJson(res, 400, { error: 'Valid lat and lng query parameters are required.' });
    return;
  }

  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)},${Math.round(radius / 1000)}`;
  const cached = facilityCache.get(cacheKey);
  if (cached) {
    sendJson(res, 200, {
      available: true,
      provider: 'OPENSTREETMAP_OVERPASS_CACHED',
      facilities: cached.map((f) => ({ ...f, regionId })),
      notice:
        'Mapped real shelters, hospitals, and emergency stations from OpenStreetMap Overpass. Operational capacity remains UNKNOWN until verified by an authorised operator.',
    });
    return;
  }

  const overpassQuery = `[out:json][timeout:8];
(
  node["amenity"~"^(shelter|community_centre|social_facility|hospital|clinic|fire_station|police)$"](around:${radius},${lat.toFixed(5)},${lng.toFixed(5)});
  way["amenity"~"^(shelter|community_centre|social_facility|hospital|fire_station|police)$"](around:${radius},${lat.toFixed(5)},${lng.toFixed(5)});
  node["emergency"~"^(assembly_point|disaster_response|ambulance_station)$"](around:${radius},${lat.toFixed(5)},${lng.toFixed(5)});
);
out center 52;`;

  interface OverpassElement {
    type: string;
    id: number;
    lat?: number;
    lon?: number;
    center?: { lat: number; lon: number };
    tags?: Record<string, string>;
  }

  let elements: OverpassElement[] | null = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
      });
      if (!response.ok) continue;
      const json = (await response.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(json.elements)) {
        elements = json.elements;
        break;
      }
    } catch {
      // try next mirror
    } finally {
      clearTimeout(timer);
    }
  }

  if (!elements) {
    // Secondary REAL OpenStreetMap source: Nominatim bounded POI query around active coordinates
    const delta = Math.max(0.05, Math.min(0.16, radius / 111_320));
    const viewbox = `${(lng - delta).toFixed(4)},${(lat + delta).toFixed(4)},${(lng + delta).toFixed(4)},${(lat - delta).toFixed(4)}`;
    const queries: [string, FacilityType][] = [
      ['shelter', 'SHELTER'],
      ['community centre', 'SHELTER'],
      ['hospital', 'HOSPITAL'],
      ['fire station', 'FIRE_STATION'],
      ['police station', 'POLICE_STATION'],
    ];
    const nowIso = new Date().toISOString();
    const nomFacilities: DiscoveredFacility[] = [];
    const seenNom = new Set<string>();

    await Promise.all(
      queries.map(async ([term, fType]) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 5_500);
        try {
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(term)}&bounded=1&viewbox=${viewbox}&limit=8`;
          const r = await fetch(url, {
            signal: ctrl.signal,
            headers: {
              Accept: 'application/json',
              'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
            },
          });
          if (!r.ok) return;
          const items = (await r.json()) as {
            osm_type?: string;
            osm_id?: number;
            lat?: string;
            lon?: string;
            name?: string;
            display_name?: string;
          }[];
          for (const item of items) {
            const fLat = Number(item.lat);
            const fLng = Number(item.lon);
            const title = (item.name || item.display_name?.split(',')[0] || '').trim();
            if (!title || !Number.isFinite(fLat) || !Number.isFinite(fLng)) continue;
            const key = `${title.toLowerCase()}-${fLat.toFixed(3)}`;
            if (seenNom.has(key)) continue;
            seenNom.add(key);
            const osmType = (item.osm_type || 'node').toUpperCase();
            const osmIdNum = item.osm_id ?? Math.abs(Math.round(fLat * 10000));
            nomFacilities.push({
              id: `OSM-${osmType}-${osmIdNum}`,
              osmId: `${(item.osm_type || 'node').toLowerCase()}/${osmIdNum}`,
              regionId,
              name: title.slice(0, 140),
              facilityType: fType,
              coords: [Number(fLat.toFixed(5)), Number(fLng.toFixed(5))],
              address: (item.display_name || 'Mapped via OpenStreetMap').slice(0, 220),
              source: 'OPENSTREETMAP_OVERPASS',
              verificationStatus: 'COMMUNITY_REPORTED',
              operationalStatus: 'UNKNOWN',
              observedAt: nowIso,
            });
          }
        } catch {
          // ignore individual query failure
        } finally {
          clearTimeout(t);
        }
      }),
    );

    if (nomFacilities.length > 0) {
      facilityCache.set(cacheKey, nomFacilities);
      sendJson(res, 200, {
        available: true,
        provider: 'OPENSTREETMAP_NOMINATIM',
        facilities: nomFacilities,
        notice:
          'Real facilities discovered via OpenStreetMap Nominatim (Overpass busy). Operational status is UNKNOWN until verified.',
      });
      return;
    }

    sendJson(res, 200, {
      available: false,
      provider: 'UNAVAILABLE',
      facilities: [],
      notice:
        'OpenStreetMap facility services are temporarily busy. No synthetic facilities were fabricated.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const seenNames = new Set<string>();
  const facilities: DiscoveredFacility[] = [];

  for (const el of elements) {
    const fLat = el.lat ?? el.center?.lat;
    const fLng = el.lon ?? el.center?.lon;
    const tags = el.tags ?? {};
    const rawName = (tags.name || tags['name:en'] || '').trim();
    if (!rawName || typeof fLat !== 'number' || typeof fLng !== 'number') continue;
    const dedupeKey = `${rawName.toLowerCase()}-${fLat.toFixed(3)}`;
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);

    const addressParts = [
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:suburb'],
      tags['addr:city'],
    ].filter(Boolean);

    facilities.push({
      id: `OSM-${el.type.toUpperCase()}-${el.id}`,
      osmId: `${el.type}/${el.id}`,
      regionId,
      name: rawName.slice(0, 140),
      facilityType: mapAmenityToFacilityType(tags),
      coords: [Number(fLat.toFixed(5)), Number(fLng.toFixed(5))],
      address: addressParts.join(', ') || 'Mapped via OpenStreetMap',
      source: 'OPENSTREETMAP_OVERPASS',
      verificationStatus: 'COMMUNITY_REPORTED',
      operationalStatus: 'UNKNOWN',
      observedAt: nowIso,
    });

    if (facilities.length >= 44) break;
  }

  facilityCache.set(cacheKey, facilities);

  sendJson(res, 200, {
    available: true,
    provider: 'OPENSTREETMAP_OVERPASS',
    facilities,
    notice:
      'Real facilities discovered from OpenStreetMap Overpass. Operational status is UNKNOWN until verified by an authorised officer.',
  });
}
