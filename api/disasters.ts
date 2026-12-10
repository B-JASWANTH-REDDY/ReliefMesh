import type { IncomingMessage, ServerResponse } from 'node:http';
import { BoundedTtlCache, sanitizeExternalUrl } from '../src/lib/security.ts';
import type {
  DisasterCategory,
  DisasterGeoJsonGeometry,
  DisasterSeverity,
  GlobalDisasterFeature,
  GlobalDisasterFeatureCollection,
} from '../src/types/live.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string; url?: string };
type ApiResponse = ServerResponse;

// 3-Minute TTL cache for unlimited concurrent traffic with zero external rate-limit exhaustion
const CACHE_TTL_MS = 3 * 60_000;
const FETCH_TIMEOUT_MS = 6_500;

const mergedGeoJsonCache = new BoundedTtlCache<string, GlobalDisasterFeatureCollection>(
  10,
  CACHE_TTL_MS,
);

// Per-source Last-Known-Good (LKG) caches so if one external feed times out,
// we serve the remaining live feeds + the last known good cache for the failed source.
const lastGoodBySource: {
  USGS: GlobalDisasterFeature[];
  'NASA EONET': GlobalDisasterFeature[];
  GDACS: GlobalDisasterFeature[];
  'WMO SWIC': GlobalDisasterFeature[];
  'UN OCHA ReliefWeb': GlobalDisasterFeature[];
} = {
  USGS: [],
  'NASA EONET': [],
  GDACS: [],
  'WMO SWIC': [],
  'UN OCHA ReliefWeb': [],
};

// Coalesce concurrent cold-cache requests so 1,000 simultaneous visitors trigger only 1 upstream fetch
let inFlightIngestion: Promise<GlobalDisasterFeatureCollection> | null = null;

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=180, stale-while-revalidate=60');
  res.end(JSON.stringify(payload));
}

export function normalizeUsgsSeverity(mag: number): DisasterSeverity {
  if (mag >= 6.5) return 'critical';
  if (mag >= 5.5) return 'high';
  if (mag >= 4.5) return 'moderate';
  return 'low';
}

export function normalizeGdacsSeverity(alertLevel?: string): DisasterSeverity {
  const lvl = (alertLevel || '').trim().toUpperCase();
  if (lvl === 'RED') return 'critical';
  if (lvl === 'ORANGE') return 'high';
  if (lvl === 'GREEN') return 'moderate';
  return 'low';
}

export function normalizeGdacsCategory(eventType?: string): DisasterCategory {
  switch ((eventType || '').trim().toUpperCase()) {
    case 'EQ':
      return 'earthquake';
    case 'WF':
      return 'wildfire';
    case 'TC':
      return 'storm';
    case 'FL':
      return 'flood';
    case 'VO':
      return 'volcano';
    case 'TS':
      return 'tsunami';
    case 'DR':
      return 'drought';
    default:
      return 'other';
  }
}

export function normalizeEonetCategory(rawCategory?: string): DisasterCategory {
  const text = (rawCategory || '').toLowerCase();
  if (text.includes('wildfire') || text.includes('fire')) return 'wildfire';
  if (
    text.includes('storm') ||
    text.includes('cyclone') ||
    text.includes('hurricane') ||
    text.includes('typhoon') ||
    text.includes('dust')
  ) {
    return 'storm';
  }
  if (text.includes('flood')) return 'flood';
  if (text.includes('volcano') || text.includes('eruption')) return 'volcano';
  if (text.includes('tsunami')) return 'tsunami';
  if (text.includes('drought')) return 'drought';
  if (text.includes('earthquake') || text.includes('seismic')) return 'earthquake';
  return 'other';
}

export function normalizeEonetSeverity(
  category: DisasterCategory,
  magnitudeValue?: number | null,
): DisasterSeverity {
  if (category === 'volcano' || category === 'tsunami') return 'critical';
  if (category === 'storm') {
    if (typeof magnitudeValue === 'number' && magnitudeValue >= 95) return 'critical';
    return 'high';
  }
  if (category === 'wildfire' || category === 'flood' || category === 'earthquake') return 'high';
  return 'moderate';
}

function isValidLonLat(pair: unknown): pair is [number, number] {
  return (
    Array.isArray(pair) &&
    pair.length >= 2 &&
    typeof pair[0] === 'number' &&
    typeof pair[1] === 'number' &&
    Number.isFinite(pair[0]) &&
    Number.isFinite(pair[1]) &&
    pair[0] >= -180 &&
    pair[0] <= 180 &&
    pair[1] >= -90 &&
    pair[1] <= 90
  );
}

function normalizeGeometry(rawGeom: unknown): DisasterGeoJsonGeometry | null {
  if (!rawGeom || typeof rawGeom !== 'object') return null;
  const g = rawGeom as { type?: string; coordinates?: unknown };

  if (g.type === 'Point' && isValidLonLat(g.coordinates)) {
    return {
      type: 'Point',
      coordinates: [Number(g.coordinates[0].toFixed(5)), Number(g.coordinates[1].toFixed(5))],
    };
  }

  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
    const rings: [number, number][][] = [];
    for (const ring of g.coordinates) {
      if (!Array.isArray(ring)) continue;
      const pts = ring
        .filter(isValidLonLat)
        .map(([lon, lat]) => [Number(lon.toFixed(5)), Number(lat.toFixed(5))] as [number, number]);
      if (pts.length >= 3) rings.push(pts);
    }
    if (rings.length > 0) {
      return { type: 'Polygon', coordinates: rings };
    }
  }

  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
    const polys: [number, number][][][] = [];
    for (const poly of g.coordinates) {
      if (!Array.isArray(poly)) continue;
      const rings: [number, number][][] = [];
      for (const ring of poly) {
        if (!Array.isArray(ring)) continue;
        const pts = ring
          .filter(isValidLonLat)
          .map(([lon, lat]) => [Number(lon.toFixed(5)), Number(lat.toFixed(5))] as [number, number]);
        if (pts.length >= 3) rings.push(pts);
      }
      if (rings.length > 0) polys.push(rings);
    }
    if (polys.length > 0) {
      return { type: 'MultiPolygon', coordinates: polys };
    }
  }

  return null;
}

// 1. Fetch & Normalize USGS Live Earthquakes (Global M4.5+ Past 24 Hours)
async function fetchUsgsFeatures(): Promise<GlobalDisasterFeature[]> {
  const url = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ReliefMeshAI/2.4 (Global Disaster Tracking Engine)',
    },
  });
  if (!response.ok) throw new Error(`USGS HTTP ${response.status}`);

  const data = (await response.json()) as {
    features?: {
      id?: string;
      geometry?: unknown;
      properties?: {
        mag?: number;
        place?: string;
        time?: number;
        url?: string;
        title?: string;
        tsunami?: number;
      };
    }[];
  };

  const features: GlobalDisasterFeature[] = [];
  const seen = new Set<string>();

  for (const item of data.features ?? []) {
    const rawId = (item.id || '').trim();
    if (!rawId) continue;
    const id = `usgs-${rawId}`;
    if (seen.has(id)) continue;

    const geometry = normalizeGeometry(item.geometry);
    if (!geometry) continue;
    seen.add(id);

    const mag = typeof item.properties?.mag === 'number' ? item.properties.mag : 4.5;
    const place = (item.properties?.place || 'Global Seismic Zone').trim();
    const title = (item.properties?.title || `M${mag.toFixed(1)} - ${place}`).slice(0, 180);
    const timestamp =
      typeof item.properties?.time === 'number'
        ? new Date(item.properties.time).toISOString()
        : new Date().toISOString();
    const safeUrl =
      sanitizeExternalUrl(item.properties?.url) || 'https://earthquake.usgs.gov/earthquakes/map/';
    const hasTsunamiFlag = item.properties?.tsunami === 1;

    features.push({
      type: 'Feature',
      id,
      geometry,
      properties: {
        id,
        title,
        country: place.split(',').pop()?.trim().slice(0, 80) || 'Global',
        category: hasTsunamiFlag && mag >= 6.5 ? 'tsunami' : 'earthquake',
        severity: normalizeUsgsSeverity(mag),
        timestamp,
        source: 'USGS',
        url: safeUrl,
        description: `Magnitude ${mag.toFixed(1)} seismic event near ${place}.`,
        magnitudeOrLevel: `M${mag.toFixed(1)}`,
        affectedRadiusKm: Math.round(Math.max(25, (mag - 3.5) * 45)),
      },
    });
  }

  return features;
}

// 2. Fetch & Normalize NASA EONET v3 Live Natural Events (Global Wildfires, Severe Storms, Volcanoes, Floods, Dust)
async function fetchNasaEonetFeatures(): Promise<GlobalDisasterFeature[]> {
  const url = 'https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open&limit=45';
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ReliefMeshAI/2.4 (Global Disaster Tracking Engine)',
    },
  });
  if (!response.ok) throw new Error(`NASA EONET HTTP ${response.status}`);

  const data = (await response.json()) as {
    features?: {
      id?: string;
      geometry?: {
        type?: string;
        coordinates?: unknown;
        geometries?: { type?: string; coordinates?: unknown }[];
      };
      properties?: {
        id?: string;
        title?: string;
        date?: string;
        link?: string;
        magnitudeValue?: number | null;
        magnitudeUnit?: string | null;
        categories?: { id?: string; title?: string }[];
        sources?: { id?: string; url?: string }[];
      };
    }[];
  };

  const features: GlobalDisasterFeature[] = [];
  const seen = new Set<string>();

  for (const item of data.features ?? []) {
    const p = item.properties ?? {};
    const rawId = (p.id || item.id || '').trim();
    if (!rawId) continue;
    const id = `eonet-${rawId}`;
    if (seen.has(id)) continue;

    let geometry: DisasterGeoJsonGeometry | null = null;
    if (item.geometry?.type === 'GeometryCollection' && Array.isArray(item.geometry.geometries)) {
      const geoms = item.geometry.geometries;
      for (let i = geoms.length - 1; i >= 0; i -= 1) {
        geometry = normalizeGeometry(geoms[i]);
        if (geometry) break;
      }
    } else {
      geometry = normalizeGeometry(item.geometry);
    }

    if (!geometry) continue;
    seen.add(id);

    const catTitle = p.categories?.[0]?.title || p.categories?.[0]?.id || 'other';
    const category = normalizeEonetCategory(catTitle);
    const severity = normalizeEonetSeverity(category, p.magnitudeValue);
    const timestamp = p.date ? new Date(p.date).toISOString() : new Date().toISOString();
    const rawSourceUrl = p.sources?.[0]?.url || p.link;
    const safeUrl = sanitizeExternalUrl(rawSourceUrl) || 'https://eonet.gsfc.nasa.gov/';
    const magLabel =
      typeof p.magnitudeValue === 'number'
        ? `${p.magnitudeValue}${p.magnitudeUnit ? ` ${p.magnitudeUnit}` : ''}`
        : undefined;
    const titleStr = (p.title || `NASA EONET ${catTitle}`).slice(0, 180);
    const countryGuess = titleStr.includes(',')
      ? titleStr.split(',').pop()?.trim().slice(0, 80) || 'Global Satellite'
      : 'Global Satellite';

    features.push({
      type: 'Feature',
      id,
      geometry,
      properties: {
        id,
        title: titleStr,
        country: countryGuess,
        category,
        severity,
        timestamp,
        source: 'NASA EONET',
        url: safeUrl,
        description: `Active ${catTitle} tracked by NASA Earth Observatory Natural Event Tracker (EONET).`,
        magnitudeOrLevel: magLabel,
        affectedRadiusKm: category === 'storm' ? 120 : category === 'wildfire' ? 35 : 45,
      },
    });
  }

  return features;
}

// 3. Fetch & Normalize GDACS Global Alerts (UN/EU — Earthquakes, Tropical Cyclones, Floods, Tsunamis, Volcanoes, Droughts)
async function fetchGdacsFeatures(): Promise<GlobalDisasterFeature[]> {
  const url =
    'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ,TC,FL,VO,DR,WF,TS&alertlevel=Green;Orange;Red&limit=35';
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ReliefMeshAI/2.4 (Global Disaster Tracking Engine)',
    },
  });
  if (!response.ok) throw new Error(`GDACS HTTP ${response.status}`);

  const data = (await response.json()) as {
    features?: {
      geometry?: unknown;
      bbox?: [number, number, number, number];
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

  const features: GlobalDisasterFeature[] = [];
  const seen = new Set<string>();

  for (const item of data.features ?? []) {
    const p = item.properties ?? {};
    const rawId = `${p.eventtype || 'EV'}-${p.eventid || ''}`.trim();
    if (!p.eventid) continue;
    const id = `gdacs-${rawId.toLowerCase()}`;
    if (seen.has(id)) continue;

    let geometry = normalizeGeometry(item.geometry);
    if (
      geometry?.type === 'Point' &&
      Array.isArray(item.bbox) &&
      item.bbox.length === 4 &&
      item.bbox.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      const [minLon, minLat, maxLon, maxLat] = item.bbox;
      const spanLon = Math.abs(maxLon - minLon);
      const spanLat = Math.abs(maxLat - minLat);
      if (spanLon >= 0.08 && spanLon <= 18 && spanLat >= 0.08 && spanLat <= 18) {
        geometry = {
          type: 'Polygon',
          coordinates: [
            [
              [Number(minLon.toFixed(4)), Number(minLat.toFixed(4))],
              [Number(maxLon.toFixed(4)), Number(minLat.toFixed(4))],
              [Number(maxLon.toFixed(4)), Number(maxLat.toFixed(4))],
              [Number(minLon.toFixed(4)), Number(maxLat.toFixed(4))],
              [Number(minLon.toFixed(4)), Number(minLat.toFixed(4))],
            ],
          ],
        };
      }
    }

    if (!geometry) continue;
    seen.add(id);

    const category = normalizeGdacsCategory(p.eventtype);
    const severity = normalizeGdacsSeverity(p.alertlevel);
    const timestamp = p.fromdate ? new Date(p.fromdate).toISOString() : new Date().toISOString();
    const safeUrl = sanitizeExternalUrl(p.url?.report) || 'https://www.gdacs.org/';

    features.push({
      type: 'Feature',
      id,
      geometry,
      properties: {
        id,
        title: (p.name || p.description || `GDACS ${category.toUpperCase()} Alert`).slice(0, 180),
        country: (p.country || 'International').slice(0, 80),
        category,
        severity,
        timestamp,
        source: 'GDACS',
        url: safeUrl,
        description: (p.description || `${category} alert issued by GDACS.`).slice(0, 320),
        magnitudeOrLevel: p.alertlevel ? `GDACS ${p.alertlevel}` : undefined,
        affectedRadiusKm:
          severity === 'critical' ? 140 : severity === 'high' ? 85 : 45,
      },
    });
  }

  return features;
}

// 4. Fetch & Normalize WMO Severe Weather Information Centre (SWIC) / Official CAP Warnings
async function fetchWmoSwicCapFeatures(): Promise<GlobalDisasterFeature[]> {
  // Primary WMO SWIC CAP JSON / GeoJSON feed + Official CAP active severe weather alerts feed
  const wmoEndpoints = [
    'https://severeweather.wmo.int/v2/json/wmo_warnings.json',
    'https://api.weather.gov/alerts/active?severity=Extreme,Severe&limit=18',
  ];

  for (const endpoint of wmoEndpoints) {
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(5_500),
        headers: {
          Accept: 'application/geo+json, application/json',
          'User-Agent': 'ReliefMeshAI/2.4 (WMO CAP Emergency Coordinator; contact@reliefmesh.org)',
        },
      });
      if (!response.ok) continue;
      const json = (await response.json()) as {
        features?: {
          id?: string;
          geometry?: unknown;
          properties?: {
            id?: string;
            event?: string;
            headline?: string;
            areaDesc?: string;
            severity?: string;
            effective?: string;
            sent?: string;
            web?: string;
            senderName?: string;
          };
        }[];
        warnings?: {
          id?: string;
          event?: string;
          country?: string;
          lat?: number;
          lon?: number;
          level?: string;
          published?: string;
          url?: string;
        }[];
      };

      const features: GlobalDisasterFeature[] = [];
      const seen = new Set<string>();

      if (Array.isArray(json.warnings)) {
        for (const w of json.warnings.slice(0, 25)) {
          if (typeof w.lat !== 'number' || typeof w.lon !== 'number') continue;
          const id = `wmo-${(w.id || `${w.lat.toFixed(2)}-${w.lon.toFixed(2)}`).replace(/[^a-zA-Z0-9_-]/g, '')}`;
          if (seen.has(id)) continue;
          seen.add(id);

          const evLower = (w.event || 'Severe Weather').toLowerCase();
          const category: DisasterCategory = evLower.includes('flood')
            ? 'flood'
            : evLower.includes('fire')
              ? 'wildfire'
              : evLower.includes('tsunami')
                ? 'tsunami'
                : evLower.includes('drought')
                  ? 'drought'
                  : 'storm';
          const lvl = (w.level || '').toLowerCase();
          const severity: DisasterSeverity =
            lvl.includes('red') || lvl.includes('extreme')
              ? 'critical'
              : lvl.includes('orange') || lvl.includes('severe')
                ? 'high'
                : 'moderate';

          features.push({
            type: 'Feature',
            id,
            geometry: {
              type: 'Point',
              coordinates: [Number(w.lon.toFixed(5)), Number(w.lat.toFixed(5))],
            },
            properties: {
              id,
              title: `${w.event || 'Official Meteorological Warning'} — ${w.country || 'WMO SWIC'}`.slice(0, 180),
              country: (w.country || 'WMO Member State').slice(0, 80),
              category,
              severity,
              timestamp: w.published ? new Date(w.published).toISOString() : new Date().toISOString(),
              source: 'WMO SWIC',
              url: sanitizeExternalUrl(w.url) || 'https://severeweather.wmo.int/',
              description: `Official National Meteorological & Hydrological Service CAP warning distributed via WMO SWIC.`,
              magnitudeOrLevel: 'CAP Official Warning',
              affectedRadiusKm: 65,
            },
          });
        }
      }

      if (Array.isArray(json.features)) {
        for (const f of json.features) {
          const geometry = normalizeGeometry(f.geometry);
          if (!geometry) continue;
          const p = f.properties ?? {};
          const rawId = (p.id || f.id || '').split('/').pop() || Math.random().toString(36).slice(2, 9);
          const id = `wmo-${rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
          if (seen.has(id)) continue;
          seen.add(id);

          const ev = p.event || 'Severe Weather Alert';
          const evLower = ev.toLowerCase();
          const category: DisasterCategory = evLower.includes('flood')
            ? 'flood'
            : evLower.includes('fire')
              ? 'wildfire'
              : evLower.includes('tsunami')
                ? 'tsunami'
                : evLower.includes('volcano')
                  ? 'volcano'
                  : evLower.includes('earthquake')
                    ? 'earthquake'
                    : 'storm';

          const sevLower = (p.severity || '').toLowerCase();
          const severity: DisasterSeverity =
            sevLower === 'extreme' ? 'critical' : sevLower === 'severe' ? 'high' : 'moderate';

          features.push({
            type: 'Feature',
            id,
            geometry,
            properties: {
              id,
              title: (p.headline || `${ev} — ${p.areaDesc || 'CAP Alert Zone'}`).slice(0, 180),
              country: (p.senderName || p.areaDesc?.split(';')[0] || 'National Met Service').slice(0, 80),
              category,
              severity,
              timestamp: p.effective || p.sent || new Date().toISOString(),
              source: 'WMO SWIC',
              url: sanitizeExternalUrl(p.web) || 'https://severeweather.wmo.int/',
              description: `Official CAP 1.2 meteorological warning: ${ev} (${p.areaDesc || 'Active Warning Polygon'}).`.slice(0, 320),
              magnitudeOrLevel: `CAP ${p.severity || 'Severe'}`,
              affectedRadiusKm: 55,
            },
          });
        }
      }

      if (features.length > 0) return features;
    } catch {
      // Try next CAP feed endpoint
    }
  }

  return [];
}

// 5. Fetch & Normalize UN OCHA ReliefWeb API (Global Humanitarian Disasters & Emergencies)
async function fetchReliefWebFeatures(): Promise<GlobalDisasterFeature[]> {
  const url =
    'https://api.reliefweb.int/v1/disasters?appname=reliefmesh-ai&profile=full&preset=latest&limit=20';
  const response = await fetch(url, {
    signal: AbortSignal.timeout(5_500),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ReliefMeshAI/2.4 (UN OCHA ReliefWeb Humanitarian Monitor)',
    },
  });
  if (!response.ok) throw new Error(`ReliefWeb HTTP ${response.status}`);

  const json = (await response.json()) as {
    data?: {
      id?: string | number;
      fields?: {
        name?: string;
        status?: string;
        url?: string;
        date?: { created?: string };
        primary_country?: {
          name?: string;
          location?: { lat?: number; lon?: number };
        };
        primary_type?: { name?: string };
      };
    }[];
  };

  const features: GlobalDisasterFeature[] = [];
  const seen = new Set<string>();

  for (const item of json.data ?? []) {
    const rawId = String(item.id || '').trim();
    if (!rawId) continue;
    const id = `reliefweb-${rawId}`;
    if (seen.has(id)) continue;

    const f = item.fields ?? {};
    const lat = f.primary_country?.location?.lat;
    const lon = f.primary_country?.location?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }
    seen.add(id);

    const typeName = (f.primary_type?.name || 'Humanitarian Emergency').toLowerCase();
    const category: DisasterCategory = typeName.includes('flood')
      ? 'flood'
      : typeName.includes('earthquake')
        ? 'earthquake'
        : typeName.includes('fire')
          ? 'wildfire'
          : typeName.includes('volcano')
            ? 'volcano'
            : typeName.includes('tsunami')
              ? 'tsunami'
              : typeName.includes('drought')
                ? 'drought'
                : typeName.includes('cyclone') || typeName.includes('storm') || typeName.includes('typhoon')
                  ? 'storm'
                  : 'other';

    const severity: DisasterSeverity =
      f.status === 'alert' || f.status === 'current' ? 'high' : 'moderate';

    features.push({
      type: 'Feature',
      id,
      geometry: {
        type: 'Point',
        coordinates: [Number(lon.toFixed(5)), Number(lat.toFixed(5))],
      },
      properties: {
        id,
        title: (f.name || `UN OCHA ReliefWeb Emergency #${rawId}`).slice(0, 180),
        country: (f.primary_country?.name || 'Global').slice(0, 80),
        category,
        severity,
        timestamp: f.date?.created ? new Date(f.date.created).toISOString() : new Date().toISOString(),
        source: 'UN OCHA ReliefWeb',
        url: sanitizeExternalUrl(f.url) || 'https://reliefweb.int/disasters',
        description: `UN OCHA ReliefWeb tracked humanitarian disaster (${f.primary_type?.name || 'Emergency'}).`,
        magnitudeOrLevel: f.primary_type?.name || 'UN OCHA Alert',
        affectedRadiusKm: 75,
      },
    });
  }

  return features;
}

async function ingestAndMergeDisasters(): Promise<GlobalDisasterFeatureCollection> {
  const sourcesStatus: GlobalDisasterFeatureCollection['meta']['sources'] = {
    USGS: 'UNAVAILABLE',
    'NASA EONET': 'UNAVAILABLE',
    GDACS: 'UNAVAILABLE',
    'WMO SWIC': 'UNAVAILABLE',
    'UN OCHA ReliefWeb': 'UNAVAILABLE',
  };

  const [usgsSettled, eonetSettled, gdacsSettled, wmoSettled, reliefWebSettled] =
    await Promise.allSettled([
      fetchUsgsFeatures(),
      fetchNasaEonetFeatures(),
      fetchGdacsFeatures(),
      fetchWmoSwicCapFeatures(),
      fetchReliefWebFeatures(),
    ]);

  let usgsFeatures: GlobalDisasterFeature[] = [];
  if (usgsSettled.status === 'fulfilled' && usgsSettled.value.length > 0) {
    usgsFeatures = usgsSettled.value;
    lastGoodBySource.USGS = usgsFeatures;
    sourcesStatus.USGS = 'LIVE';
  } else if (lastGoodBySource.USGS.length > 0) {
    usgsFeatures = lastGoodBySource.USGS;
    sourcesStatus.USGS = 'CACHED_FALLBACK';
  }

  let eonetFeatures: GlobalDisasterFeature[] = [];
  if (eonetSettled.status === 'fulfilled' && eonetSettled.value.length > 0) {
    eonetFeatures = eonetSettled.value;
    lastGoodBySource['NASA EONET'] = eonetFeatures;
    sourcesStatus['NASA EONET'] = 'LIVE';
  } else if (lastGoodBySource['NASA EONET'].length > 0) {
    eonetFeatures = lastGoodBySource['NASA EONET'];
    sourcesStatus['NASA EONET'] = 'CACHED_FALLBACK';
  }

  let gdacsFeatures: GlobalDisasterFeature[] = [];
  if (gdacsSettled.status === 'fulfilled' && gdacsSettled.value.length > 0) {
    gdacsFeatures = gdacsSettled.value;
    lastGoodBySource.GDACS = gdacsFeatures;
    sourcesStatus.GDACS = 'LIVE';
  } else if (lastGoodBySource.GDACS.length > 0) {
    gdacsFeatures = lastGoodBySource.GDACS;
    sourcesStatus.GDACS = 'CACHED_FALLBACK';
  }

  let wmoFeatures: GlobalDisasterFeature[] = [];
  if (wmoSettled.status === 'fulfilled' && wmoSettled.value.length > 0) {
    wmoFeatures = wmoSettled.value;
    lastGoodBySource['WMO SWIC'] = wmoFeatures;
    sourcesStatus['WMO SWIC'] = 'LIVE';
  } else if (lastGoodBySource['WMO SWIC'].length > 0) {
    wmoFeatures = lastGoodBySource['WMO SWIC'];
    sourcesStatus['WMO SWIC'] = 'CACHED_FALLBACK';
  }

  let reliefWebFeatures: GlobalDisasterFeature[] = [];
  if (reliefWebSettled.status === 'fulfilled' && reliefWebSettled.value.length > 0) {
    reliefWebFeatures = reliefWebSettled.value;
    lastGoodBySource['UN OCHA ReliefWeb'] = reliefWebFeatures;
    sourcesStatus['UN OCHA ReliefWeb'] = 'LIVE';
  } else if (lastGoodBySource['UN OCHA ReliefWeb'].length > 0) {
    reliefWebFeatures = lastGoodBySource['UN OCHA ReliefWeb'];
    sourcesStatus['UN OCHA ReliefWeb'] = 'CACHED_FALLBACK';
  }

  const severityRank: Record<DisasterSeverity, number> = {
    critical: 4,
    high: 3,
    moderate: 2,
    low: 1,
  };

  const merged = [
    ...gdacsFeatures,
    ...wmoFeatures,
    ...usgsFeatures,
    ...eonetFeatures,
    ...reliefWebFeatures,
  ].sort((a, b) => {
    const rankDiff = severityRank[b.properties.severity] - severityRank[a.properties.severity];
    if (rankDiff !== 0) return rankDiff;
    return Date.parse(b.properties.timestamp) - Date.parse(a.properties.timestamp);
  });

  const nowMs = Date.now();
  const collection: GlobalDisasterFeatureCollection = {
    type: 'FeatureCollection',
    features: merged,
    meta: {
      cached: false,
      ttlSeconds: Math.round(CACHE_TTL_MS / 1000),
      generatedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + CACHE_TTL_MS).toISOString(),
      totalFeatures: merged.length,
      sources: sourcesStatus,
    },
  };

  if (merged.length > 0) {
    mergedGeoJsonCache.set('global_geojson', collection, CACHE_TTL_MS);
  }

  return collection;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'disasters', 180, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const parsedUrl = new URL(req.url || '/api/disasters', 'http://localhost');
  const categoryFilter = parsedUrl.searchParams.get('category')?.toLowerCase().trim();

  const cached = mergedGeoJsonCache.get('global_geojson');
  let collection: GlobalDisasterFeatureCollection;

  if (cached) {
    collection = {
      ...cached,
      meta: {
        ...cached.meta,
        cached: true,
      },
    };
  } else {
    if (!inFlightIngestion) {
      inFlightIngestion = ingestAndMergeDisasters().finally(() => {
        inFlightIngestion = null;
      });
    }
    collection = await inFlightIngestion;
  }

  if (categoryFilter && categoryFilter !== 'all') {
    const allowedCategories = new Set(
      categoryFilter
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
    );
    const filtered = collection.features.filter((f) =>
      allowedCategories.has(f.properties.category),
    );
    sendJson(res, 200, {
      ...collection,
      features: filtered,
      meta: {
        ...collection.meta,
        totalFeatures: filtered.length,
      },
    });
    return;
  }

  sendJson(res, 200, collection);
}
