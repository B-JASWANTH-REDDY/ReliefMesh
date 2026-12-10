import type { HazardZone, LatLngTuple, ReliefCamp, WeatherObservation } from '../types/domain.ts';
import type {
  CampAvailableSupplies,
  CampCapacityStatus,
  CrowdsourcedReliefCamp,
  DiscoveredFacility,
  GlobalDisasterFeature,
  GlobalDisasterFeatureCollection,
  GlobalShelterFeature,
  GlobalShelterFeatureCollection,
  LiveDisasterAlert,
  LiveWeatherReport,
  OperationalRegion,
  OsrmRouteResult,
} from '../types/live.ts';
import { haversineDistanceKm, isPointInPolygon } from './geoUtils.ts';

const LS_DISASTERS_KEY = 'reliefmesh_global_disasters_v1';
const LS_SHELTERS_KEY = 'reliefmesh_global_shelters_v1';
const LS_VOLUNTEER_CAMPS_KEY = 'reliefmesh_volunteer_camps_v1';

function readLocalStorageJson<T>(key: string): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalStorageJson<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota or private mode
  }
}

export async function fetchLiveWeatherForRegion(
  region: OperationalRegion,
): Promise<LiveWeatherReport & WeatherObservation> {
  const qs = new URLSearchParams({
    lat: String(region.latitude),
    lng: String(region.longitude),
    label: region.name,
  });
  const res = await fetch(`/api/weather?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`Weather API failed (${res.status})`);
  }
  return (await res.json()) as LiveWeatherReport & WeatherObservation;
}

export async function searchGlobalRegions(query: string): Promise<{
  results: OperationalRegion[];
  provider: string;
  error?: string;
}> {
  const qs = new URLSearchParams({ q: query.trim() });
  const res = await fetch(`/api/regions?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`Region search failed (${res.status})`);
  }
  return (await res.json()) as {
    results: OperationalRegion[];
    provider: string;
    error?: string;
  };
}

export async function reverseGeocodeRegion(
  lat: number,
  lng: number,
): Promise<{ region: OperationalRegion; provider: string }> {
  const qs = new URLSearchParams({
    action: 'reverse',
    lat: String(lat),
    lng: String(lng),
  });
  const res = await fetch(`/api/regions?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`Reverse geocoding failed (${res.status})`);
  }
  return (await res.json()) as { region: OperationalRegion; provider: string };
}

export async function fetchOverpassFacilities(
  region: OperationalRegion,
  radiusMeters = 7500,
): Promise<{
  available: boolean;
  provider: string;
  facilities: DiscoveredFacility[];
  notice: string;
}> {
  const qs = new URLSearchParams({
    lat: String(region.latitude),
    lng: String(region.longitude),
    regionId: region.id,
    radius: String(radiusMeters),
  });
  const res = await fetch(`/api/facilities?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`Facilities API failed (${res.status})`);
  }
  return (await res.json()) as {
    available: boolean;
    provider: string;
    facilities: DiscoveredFacility[];
    notice: string;
  };
}

export async function fetchGdacsAlertsForRegion(
  region: OperationalRegion,
  radiusKm = 800,
): Promise<{
  available: boolean;
  provider: string;
  sachetAdapterStatus: string;
  fetchedAt: string;
  regionalAlerts: LiveDisasterAlert[];
  globalAlerts: LiveDisasterAlert[];
}> {
  const qs = new URLSearchParams({
    lat: String(region.latitude),
    lng: String(region.longitude),
    radiusKm: String(radiusKm),
  });
  const res = await fetch(`/api/alerts?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`Disaster alerts API failed (${res.status})`);
  }
  return (await res.json()) as {
    available: boolean;
    provider: string;
    sachetAdapterStatus: string;
    fetchedAt: string;
    regionalAlerts: LiveDisasterAlert[];
    globalAlerts: LiveDisasterAlert[];
  };
}

export async function fetchOsrmSafeRoute(params: {
  origin: LatLngTuple;
  destination: LatLngTuple;
  hazards?: {
    id?: string;
    center: LatLngTuple;
    radiusMeters?: number;
    polygon?: LatLngTuple[];
  }[];
}): Promise<OsrmRouteResult> {
  const res = await fetch('/api/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      origin: params.origin,
      destination: params.destination,
      hazards: params.hazards ?? [],
    }),
  });
  if (!res.ok) {
    throw new Error(`OSRM Route proxy failed (${res.status})`);
  }
  return (await res.json()) as OsrmRouteResult;
}

/**
 * Fetches normalized global disasters from /api/disasters (USGS + NASA EONET + GDACS + WMO SWIC + ReliefWeb)
 * with automatic localStorage persistence for offline emergency resilience.
 */
export async function fetchGlobalDisastersGeoJson(): Promise<GlobalDisasterFeatureCollection> {
  try {
    const res = await fetch('/api/disasters');
    if (!res.ok) throw new Error(`Disasters endpoint HTTP ${res.status}`);
    const data = (await res.json()) as GlobalDisasterFeatureCollection;
    writeLocalStorageJson(LS_DISASTERS_KEY, data);
    return data;
  } catch (err) {
    const cached = readLocalStorageJson<GlobalDisasterFeatureCollection>(LS_DISASTERS_KEY);
    if (cached && Array.isArray(cached.features)) {
      return cached;
    }
    throw err;
  }
}

/**
 * Fetches OpenStreetMap Overpass shelters, refugee camps, disaster help points, and hospitals
 * with 24-hour backend grid caching + localStorage offline persistence.
 */
export async function fetchGlobalSheltersGeoJson(
  lat: number,
  lng: number,
  radiusMeters = 12_000,
): Promise<GlobalShelterFeatureCollection> {
  const qs = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    radius: String(radiusMeters),
  });
  try {
    const res = await fetch(`/api/shelters?${qs.toString()}`);
    if (!res.ok) throw new Error(`Shelters endpoint HTTP ${res.status}`);
    const data = (await res.json()) as GlobalShelterFeatureCollection;
    writeLocalStorageJson(LS_SHELTERS_KEY, data);
    return data;
  } catch (err) {
    const cached = readLocalStorageJson<GlobalShelterFeatureCollection>(LS_SHELTERS_KEY);
    if (cached && Array.isArray(cached.features)) {
      return cached;
    }
    throw err;
  }
}

export async function fetchVolunteerCamps(): Promise<{
  camps: CrowdsourcedReliefCamp[];
  total: number;
  fetchedAt: string;
}> {
  try {
    const res = await fetch('/api/camps');
    if (!res.ok) throw new Error(`Volunteer camps HTTP ${res.status}`);
    const data = (await res.json()) as {
      camps: CrowdsourcedReliefCamp[];
      total: number;
      fetchedAt: string;
    };
    writeLocalStorageJson(LS_VOLUNTEER_CAMPS_KEY, data.camps);
    return data;
  } catch {
    const cached = readLocalStorageJson<CrowdsourcedReliefCamp[]>(LS_VOLUNTEER_CAMPS_KEY) ?? [];
    return {
      camps: cached,
      total: cached.length,
      fetchedAt: new Date().toISOString(),
    };
  }
}

export async function createVolunteerCampApi(params: {
  name: string;
  country: string;
  region: string;
  coordinates: LatLngTuple;
  capacityStatus: CampCapacityStatus;
  supplies: CampAvailableSupplies;
  reportedBy: string;
  contactOrNote?: string;
}): Promise<{ ok: boolean; camp: CrowdsourcedReliefCamp; camps: CrowdsourcedReliefCamp[] }> {
  const res = await fetch('/api/camps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'CREATE',
      ...params,
    }),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Failed to pin volunteer relief camp (${res.status})`);
  }
  const data = (await res.json()) as {
    ok: boolean;
    camp: CrowdsourcedReliefCamp;
    camps: CrowdsourcedReliefCamp[];
  };
  writeLocalStorageJson(LS_VOLUNTEER_CAMPS_KEY, data.camps);
  return data;
}

export async function upvoteVolunteerCampApi(
  campId: string,
): Promise<{ ok: boolean; camp: CrowdsourcedReliefCamp; camps: CrowdsourcedReliefCamp[] }> {
  const res = await fetch('/api/camps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'UPVOTE',
      campId,
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to upvote volunteer relief camp (${res.status})`);
  }
  const data = (await res.json()) as {
    ok: boolean;
    camp: CrowdsourcedReliefCamp;
    camps: CrowdsourcedReliefCamp[];
  };
  writeLocalStorageJson(LS_VOLUNTEER_CAMPS_KEY, data.camps);
  return data;
}

export interface SafeCampCandidate {
  id: string;
  name: string;
  categoryLabel: string;
  sourceLabel: 'OSM_SHELTER' | 'VOLUNTEER_CAMP' | 'REGIONAL_CAMP';
  coords: LatLngTuple;
  distanceKm: number;
}

/**
 * Checks whether a candidate coordinate lies inside an active disaster's danger polygon
 * or within a high/critical point disaster's danger radius, or inside a local active HazardZone.
 */
export function isLocationInsideDangerZone(
  point: LatLngTuple,
  disasters: GlobalDisasterFeature[],
  hazards: HazardZone[],
): boolean {
  // Check local active hazard polygons
  for (const h of hazards) {
    if (!h.active) continue;
    if (h.polygon && h.polygon.length >= 3 && isPointInPolygon(point, h.polygon)) {
      return true;
    }
    if (haversineDistanceKm(point, h.center) <= 0.9) {
      return true;
    }
  }

  // Check global disaster geometries & danger radii
  for (const d of disasters) {
    const geom = d.geometry;
    if (geom.type === 'Polygon') {
      const outerRing = geom.coordinates[0];
      if (Array.isArray(outerRing) && outerRing.length >= 3) {
        const latLngPoly: LatLngTuple[] = outerRing.map(([lng, lat]) => [lat, lng]);
        if (isPointInPolygon(point, latLngPoly)) return true;
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        const outerRing = poly[0];
        if (Array.isArray(outerRing) && outerRing.length >= 3) {
          const latLngPoly: LatLngTuple[] = outerRing.map(([lng, lat]) => [lat, lng]);
          if (isPointInPolygon(point, latLngPoly)) return true;
        }
      }
    } else if (geom.type === 'Point') {
      const [lng, lat] = geom.coordinates;
      const dCenter: LatLngTuple = [lat, lng];
      const dangerRadiusKm =
        d.properties.affectedRadiusKm ??
        (d.properties.severity === 'critical'
          ? 25
          : d.properties.severity === 'high'
            ? 12
            : 4);
      if (haversineDistanceKm(point, dCenter) <= dangerRadiusKm) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Finds the nearest safe relief camp or official OSM shelter outside all active disaster
 * danger polygons and local hazard zones.
 */
export function findNearestSafeCamp(params: {
  origin: LatLngTuple;
  shelters: GlobalShelterFeature[];
  volunteerCamps: CrowdsourcedReliefCamp[];
  regionalCamps: ReliefCamp[];
  disasters: GlobalDisasterFeature[];
  hazards: HazardZone[];
}): {
  nearestSafe: SafeCampCandidate | null;
  excludedUnsafeCount: number;
  totalEvaluated: number;
} {
  const { origin, shelters, volunteerCamps, regionalCamps, disasters, hazards } = params;
  const rawCandidates: Omit<SafeCampCandidate, 'distanceKm'>[] = [];

  for (const s of shelters) {
    const [lng, lat] = s.geometry.coordinates;
    rawCandidates.push({
      id: s.id,
      name: s.properties.name,
      categoryLabel: s.properties.category.replace(/_/g, ' ').toUpperCase(),
      sourceLabel: 'OSM_SHELTER',
      coords: [lat, lng],
    });
  }

  for (const vc of volunteerCamps) {
    if (vc.capacityStatus === 'full') continue; // Exclude full camps
    rawCandidates.push({
      id: vc.id,
      name: vc.name,
      categoryLabel: vc.verifiedByCommunity ? 'VERIFIED VOLUNTEER CAMP' : 'VOLUNTEER RELIEF CAMP',
      sourceLabel: 'VOLUNTEER_CAMP',
      coords: vc.coordinates,
    });
  }

  for (const rc of regionalCamps) {
    rawCandidates.push({
      id: rc.id,
      name: rc.name,
      categoryLabel: 'REGIONAL RELIEF CAMP',
      sourceLabel: 'REGIONAL_CAMP',
      coords: rc.coords,
    });
  }

  let excludedUnsafeCount = 0;
  const safeCandidates: SafeCampCandidate[] = [];

  for (const cand of rawCandidates) {
    if (isLocationInsideDangerZone(cand.coords, disasters, hazards)) {
      excludedUnsafeCount += 1;
      continue;
    }
    safeCandidates.push({
      ...cand,
      distanceKm: Math.round(haversineDistanceKm(origin, cand.coords) * 100) / 100,
    });
  }

  safeCandidates.sort((a, b) => a.distanceKm - b.distanceKm);

  return {
    nearestSafe: safeCandidates[0] ?? null,
    excludedUnsafeCount,
    totalEvaluated: rawCandidates.length,
  };
}
