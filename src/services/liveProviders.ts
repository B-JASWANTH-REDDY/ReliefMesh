import type { LatLngTuple, WeatherObservation } from '../types/domain.ts';
import type {
  DiscoveredFacility,
  LiveDisasterAlert,
  LiveWeatherReport,
  OperationalRegion,
  OsrmRouteResult,
} from '../types/live.ts';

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
