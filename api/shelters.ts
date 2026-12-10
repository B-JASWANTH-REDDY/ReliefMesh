import type { IncomingMessage, ServerResponse } from 'node:http';
import { BoundedTtlCache, buildSafeOsmUrl } from '../src/lib/security.ts';
import type {
  GlobalShelterCategory,
  GlobalShelterFeature,
  GlobalShelterFeatureCollection,
} from '../src/types/live.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

const CACHE_TTL_24H_MS = 24 * 60 * 60_000; // 24-hour TTL
const FETCH_TIMEOUT_MS = 9_000;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const shelterGridCache = new BoundedTtlCache<string, GlobalShelterFeatureCollection>(
  250,
  CACHE_TTL_24H_MS,
);
const inFlightQueries = new Map<string, Promise<GlobalShelterFeatureCollection>>();

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.end(JSON.stringify(payload));
}

export function buildGridCacheKey(lat: number, lng: number, radiusMeters: number): string {
  const latGrid = (Math.round(lat * 20) / 20).toFixed(2);
  const lngGrid = (Math.round(lng * 20) / 20).toFixed(2);
  const radiusKm = Math.max(1, Math.round(radiusMeters / 1000));
  return `grid:${latGrid},${lngGrid}:${radiusKm}km`;
}

export function classifyOsmShelterTags(tags: Record<string, string>): {
  category: GlobalShelterCategory;
  defaultLabel: string;
} {
  const amenity = (tags.amenity ?? '').toLowerCase();
  const emergency = (tags.emergency ?? '').toLowerCase();
  const socialFacility = (tags.social_facility ?? '').toLowerCase();

  if (amenity === 'refugee_site') {
    return { category: 'refugee_site', defaultLabel: 'Refugee & Displaced Person Camp' };
  }
  if (emergency === 'disaster_help_point') {
    return { category: 'disaster_help_point', defaultLabel: 'Emergency Disaster Help Point' };
  }
  if (emergency === 'assembly_point') {
    return { category: 'assembly_point', defaultLabel: 'Emergency Assembly Point' };
  }
  if (amenity === 'social_facility' || socialFacility === 'shelter' || amenity === 'shelter') {
    return { category: 'social_facility_shelter', defaultLabel: 'Emergency Social Shelter' };
  }
  if (amenity === 'hospital' || amenity === 'clinic') {
    return { category: 'hospital', defaultLabel: 'Emergency Medical Hospital' };
  }
  return { category: 'community_centre', defaultLabel: 'Community Evacuation & Relief Centre' };
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

async function queryOverpassShelters(
  lat: number,
  lng: number,
  radiusMeters: number,
): Promise<{ elements: OverpassElement[]; endpoint: string }> {
  const query = `
    [out:json][timeout:10];
    (
      node["amenity"="social_facility"]["social_facility"~"shelter|refugee|group_home|assisted_living"](around:${radiusMeters},${lat},${lng});
      way["amenity"="social_facility"]["social_facility"~"shelter|refugee|group_home|assisted_living"](around:${radiusMeters},${lat},${lng});
      node["amenity"="shelter"](around:${radiusMeters},${lat},${lng});
      way["amenity"="shelter"](around:${radiusMeters},${lat},${lng});
      node["emergency"="disaster_help_point"](around:${radiusMeters},${lat},${lng});
      way["emergency"="disaster_help_point"](around:${radiusMeters},${lat},${lng});
      node["emergency"="assembly_point"](around:${radiusMeters},${lat},${lng});
      way["emergency"="assembly_point"](around:${radiusMeters},${lat},${lng});
      node["amenity"="refugee_site"](around:${radiusMeters},${lat},${lng});
      way["amenity"="refugee_site"](around:${radiusMeters},${lat},${lng});
      node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
      way["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
      node["amenity"="community_centre"](around:${radiusMeters},${lat},${lng});
      way["amenity"="community_centre"](around:${radiusMeters},${lat},${lng});
    );
    out center 100;
  `.trim();

  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
          'User-Agent': 'ReliefMeshAI/2.4 (Global Emergency Shelter & Relief Camp Mapper)',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) {
        throw new Error(`Overpass HTTP ${response.status} from ${endpoint}`);
      }
      const parsed = (await response.json()) as { elements?: OverpassElement[] };
      return { elements: parsed.elements ?? [], endpoint };
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error('All Overpass endpoints failed');
}

async function queryNominatimShelterFallback(
  lat: number,
  lng: number,
  radiusMeters: number,
): Promise<GlobalShelterFeature[]> {
  const deltaDeg = Math.max(0.06, radiusMeters / 111_000);
  const viewbox = `${(lng - deltaDeg).toFixed(4)},${(lat + deltaDeg).toFixed(4)},${(lng + deltaDeg).toFixed(4)},${(lat - deltaDeg).toFixed(4)}`;
  const searchTerms: { q: string; category: GlobalShelterCategory; label: string }[] = [
    { q: 'shelter', category: 'social_facility_shelter', label: 'Emergency Shelter' },
    { q: 'hospital', category: 'hospital', label: 'Hospital' },
    { q: 'community centre', category: 'community_centre', label: 'Community Relief Centre' },
  ];
  const nowIso = new Date().toISOString();

  const settled = await Promise.allSettled(
    searchTerms.map(async (item) => {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(item.q)}&viewbox=${viewbox}&bounded=1&limit=8`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_500);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'ReliefMeshAI/2.4 (Global Emergency Shelter Failover)',
          },
        });
        if (!res.ok) return [];
        const rows = (await res.json()) as {
          osm_id?: number;
          osm_type?: string;
          lat?: string;
          lon?: string;
          name?: string;
          display_name?: string;
        }[];
        const features: GlobalShelterFeature[] = [];
        for (const r of rows) {
          const rLat = Number(r.lat);
          const rLng = Number(r.lon);
          if (!Number.isFinite(rLat) || !Number.isFinite(rLng) || !r.osm_id) continue;
          const osmType =
            r.osm_type === 'way' || r.osm_type === 'relation' ? r.osm_type : 'node';
          const osmIdStr = `${osmType}/${r.osm_id}`;
          const name = (r.name || r.display_name?.split(',')[0] || item.label).trim();
          features.push({
            type: 'Feature',
            id: `osm-${osmType}-${r.osm_id}`,
            geometry: {
              type: 'Point',
              coordinates: [Number(rLng.toFixed(5)), Number(rLat.toFixed(5))],
            },
            properties: {
              id: `osm-${osmType}-${r.osm_id}`,
              osmId: osmIdStr,
              name,
              category: item.category,
              address: r.display_name?.split(',').slice(1, 4).join(',').trim() || 'OpenStreetMap Verified Location',
              source: 'OPENSTREETMAP_NOMINATIM',
              capacityStatus: 'open',
              timestamp: nowIso,
              osmUrl: buildSafeOsmUrl(osmIdStr) ?? 'https://www.openstreetmap.org',
            },
          });
        }
        return features;
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  const merged: GlobalShelterFeature[] = [];
  const seen = new Set<string>();
  for (const s of settled) {
    if (s.status === 'fulfilled') {
      for (const f of s.value) {
        if (!seen.has(f.id)) {
          seen.add(f.id);
          merged.push(f);
        }
      }
    }
  }
  return merged;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'shelters', 90, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const reqUrl = new URL(req.url ?? '/api/shelters', 'http://localhost');
  const lat = Number(reqUrl.searchParams.get('lat'));
  const lng = Number(reqUrl.searchParams.get('lng'));
  const rawRadius = Number(reqUrl.searchParams.get('radius') ?? '12000');

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    sendJson(res, 400, {
      error: 'Valid lat [-90..90] and lng [-180..180] query parameters are required.',
    });
    return;
  }

  const radiusMeters = Math.min(50_000, Math.max(1_000, Number.isFinite(rawRadius) ? rawRadius : 12_000));
  const gridKey = buildGridCacheKey(lat, lng, radiusMeters);

  const cached = shelterGridCache.get(gridKey);
  if (cached) {
    sendJson(res, 200, {
      ...cached,
      meta: {
        ...cached.meta,
        cached: true,
      },
    });
    return;
  }

  let pending = inFlightQueries.get(gridKey);
  if (!pending) {
    pending = (async (): Promise<GlobalShelterFeatureCollection> => {
      const nowIso = new Date().toISOString();
      const ttlSeconds = Math.round(CACHE_TTL_24H_MS / 1000);

      try {
        const { elements } = await queryOverpassShelters(lat, lng, radiusMeters);
        const features: GlobalShelterFeature[] = [];
        const seen = new Set<string>();

        for (const el of elements) {
          const elLat = el.lat ?? el.center?.lat;
          const elLng = el.lon ?? el.center?.lon;
          if (typeof elLat !== 'number' || typeof elLng !== 'number') continue;

          const tags = el.tags ?? {};
          const { category, defaultLabel } = classifyOsmShelterTags(tags);
          const rawName = (tags['name:en'] || tags.name || tags.operator || defaultLabel).trim();
          const featureId = `osm-${el.type}-${el.id}`;
          if (seen.has(featureId)) continue;
          seen.add(featureId);

          const osmIdStr = `${el.type}/${el.id}`;
          const address =
            [
              tags['addr:street'],
              tags['addr:suburb'] || tags['addr:district'],
              tags['addr:city'],
            ]
              .filter(Boolean)
              .join(', ') || 'OpenStreetMap Verified Facility';

          features.push({
            type: 'Feature',
            id: featureId,
            geometry: {
              type: 'Point',
              coordinates: [Number(elLng.toFixed(5)), Number(elLat.toFixed(5))],
            },
            properties: {
              id: featureId,
              osmId: osmIdStr,
              name: rawName,
              category,
              address,
              country: tags['addr:country'] || undefined,
              source: 'OPENSTREETMAP_OVERPASS',
              capacityStatus: 'open',
              timestamp: nowIso,
              osmUrl: buildSafeOsmUrl(osmIdStr) ?? 'https://www.openstreetmap.org',
            },
          });
        }

        const sliced = features.slice(0, 120);
        const collection: GlobalShelterFeatureCollection = {
          type: 'FeatureCollection',
          features: sliced,
          meta: {
            cached: false,
            ttlSeconds,
            gridKey,
            provider: 'OPENSTREETMAP_OVERPASS',
            fetchedAt: nowIso,
            totalFeatures: sliced.length,
          },
        };
        shelterGridCache.set(gridKey, collection);
        return collection;
      } catch {
        try {
          const fallbackFeatures = await queryNominatimShelterFallback(lat, lng, radiusMeters);
          const collection: GlobalShelterFeatureCollection = {
            type: 'FeatureCollection',
            features: fallbackFeatures,
            meta: {
              cached: false,
              ttlSeconds,
              gridKey,
              provider: 'OPENSTREETMAP_NOMINATIM',
              fetchedAt: nowIso,
              totalFeatures: fallbackFeatures.length,
            },
          };
          if (fallbackFeatures.length > 0) {
            shelterGridCache.set(gridKey, collection);
          }
          return collection;
        } catch {
          return {
            type: 'FeatureCollection',
            features: [],
            meta: {
              cached: false,
              ttlSeconds,
              gridKey,
              provider: 'UNAVAILABLE',
              fetchedAt: nowIso,
              totalFeatures: 0,
            },
          };
        }
      }
    })();

    inFlightQueries.set(gridKey, pending);
  }

  try {
    const result = await pending;
    sendJson(res, 200, result);
  } finally {
    inFlightQueries.delete(gridKey);
  }
}
