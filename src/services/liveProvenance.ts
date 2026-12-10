import type { DataSourceRecord, EvidenceRecord } from '../types/domain.ts';
import type {
  LiveDisasterAlert,
  LiveWeatherReport,
  OperationalRegion,
  OsrmRouteResult,
} from '../types/live.ts';

export interface LiveProvenanceInputs {
  activeRegion: OperationalRegion;
  liveWeather?: LiveWeatherReport;
  mergedFacilityCount: number;
  verifiedFacilityCount: number;
  gdacsData?: {
    available: boolean;
    fetchedAt: string;
    regionalAlerts: LiveDisasterAlert[];
  };
  liveOsrmRoute: OsrmRouteResult | null;
  warehouseCount: number;
  campCount: number;
  truckCount: number;
  incidentCount: number;
  orderCount: number;
  nowMs?: number;
}

/**
 * Constructs honest, timestamped provenance evidence records from real active feeds
 * so Real Connected Mode never displays simulated baseline records.
 */
export function buildLiveRegionEvidence(input: LiveProvenanceInputs): EvidenceRecord[] {
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { activeRegion, liveWeather, gdacsData, liveOsrmRoute } = input;
  const regionCode = activeRegion.id.toUpperCase();
  const records: EvidenceRecord[] = [];

  if (liveWeather?.available) {
    const obs = liveWeather.observedAt || nowIso;
    records.push({
      id: `EV-WX-${regionCode}`,
      title: `Live Meteorological Telemetry — ${activeRegion.name}`,
      summary: `${liveWeather.condition}, ${liveWeather.temperatureC?.toFixed(1) ?? '—'}°C, precipitation ${liveWeather.precipitationMm ?? 0} mm/hr, wind ${liveWeather.windSpeedKmh ?? 0} km/h. Derived flood/storm risk ${liveWeather.floodStormRiskScore ?? 0}/100 (${liveWeather.floodStormRiskLevel}).`,
      sourceId: 'SRC-OPEN-METEO',
      sourceOrganisation: 'Open-Meteo Live Weather API',
      sourceType: 'OFFICIAL_SOURCE',
      observedAt: obs,
      receivedAt: nowIso,
      lastVerifiedAt: obs,
      expiresAt: new Date(nowMs + 20 * 60_000).toISOString(),
      freshnessPolicyMinutes: 20,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: ['https://api.open-meteo.com/v1/forecast'],
      coords: [activeRegion.latitude, activeRegion.longitude],
      limitations: [
        'Derived Flood & Storm Risk Index combines real precipitation & wind metrics; verify local drainage conditions before dispatch.',
      ],
    });
  }

  records.push({
    id: `EV-OSM-${regionCode}`,
    title: `Regional Infrastructure Directory — ${activeRegion.name}`,
    summary: `${input.mergedFacilityCount} real regional hospitals, clinics, emergency depots, and shelters indexed via OpenStreetMap Overpass (${input.verifiedFacilityCount} operator-verified in Firestore).`,
    sourceId: 'SRC-OSM-OVERPASS',
    sourceOrganisation: 'OpenStreetMap Contributors (Overpass API)',
    sourceType: 'PARTNER_REPORTED',
    observedAt: nowIso,
    receivedAt: nowIso,
    lastVerifiedAt: input.verifiedFacilityCount > 0 ? nowIso : null,
    expiresAt: new Date(nowMs + 60 * 60_000).toISOString(),
    freshnessPolicyMinutes: 60,
    verificationStatus: input.verifiedFacilityCount > 0 ? 'CORROBORATED' : 'UNVERIFIED',
    dataQuality: input.mergedFacilityCount > 0 ? 'HIGH' : 'MEDIUM',
    evidenceRefs: ['https://overpass-api.de/api/interpreter'],
    coords: [activeRegion.latitude, activeRegion.longitude],
    limitations: [
      'Community-mapped facilities remain COMMUNITY_REPORTED until explicitly verified by an authenticated ReliefMesh operator.',
    ],
  });

  const regionalAlerts = gdacsData?.regionalAlerts ?? [];
  records.push({
    id: `EV-ALERTS-${regionCode}`,
    title: `Global Hazard & Disaster Feeds — ${activeRegion.name}`,
    summary:
      regionalAlerts.length > 0
        ? `${regionalAlerts.length} active regional hazard alert(s) detected within 800 km from GDACS, NASA EONET, and USGS Earthquake feeds.`
        : `No critical disaster alerts within 800 km of ${activeRegion.name} across GDACS, NASA EONET, and USGS live feeds.`,
    sourceId: 'SRC-GLOBAL-ALERTS',
    sourceOrganisation: 'GDACS · NASA EONET · USGS',
    sourceType: 'OFFICIAL_SOURCE',
    observedAt: gdacsData?.fetchedAt || nowIso,
    receivedAt: nowIso,
    lastVerifiedAt: gdacsData?.fetchedAt || nowIso,
    expiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
    freshnessPolicyMinutes: 30,
    verificationStatus: gdacsData?.available ? 'VERIFIED' : 'STALE',
    dataQuality: gdacsData?.available ? 'HIGH' : 'LOW',
    evidenceRefs: ['GDACS RSS', 'NASA EONET v3', 'USGS GeoJSON'],
    coords: [activeRegion.latitude, activeRegion.longitude],
    limitations: [],
  });

  if (liveOsrmRoute) {
    records.push({
      id: `EV-OSRM-${regionCode}`,
      title: `OSRM Road-Network Route Geometry — ${activeRegion.name}`,
      summary: `Calculated ${liveOsrmRoute.distanceKm} km road corridor (${liveOsrmRoute.etaMinutes} min ETA${liveOsrmRoute.detourApplied ? ', hazard detour active' : ''}).`,
      sourceId: 'SRC-OSRM',
      sourceOrganisation: 'Project OSRM Driving Router',
      sourceType: 'DERIVED',
      observedAt: nowIso,
      receivedAt: nowIso,
      lastVerifiedAt: nowIso,
      expiresAt: new Date(nowMs + 15 * 60_000).toISOString(),
      freshnessPolicyMinutes: 15,
      verificationStatus: 'CORROBORATED',
      dataQuality: 'HIGH',
      evidenceRefs: ['https://router.project-osrm.org/route/v1/driving'],
      limitations: ['Road passability under flash flooding requires field officer confirmation.'],
    });
  }

  records.push({
    id: `EV-FS-${regionCode}`,
    title: 'Firebase Firestore Live Operational Ledger',
    summary: `${input.warehouseCount} registered warehouse(s), ${input.campCount} relief camp(s), ${input.truckCount} vehicle(s), ${input.incidentCount} live SOS incident(s), and ${input.orderCount} dispatch order(s) synced in real time.`,
    sourceId: 'SRC-FIRESTORE',
    sourceOrganisation: 'ReliefMesh Firebase Firestore',
    sourceType: 'OPERATOR_VERIFIED',
    observedAt: nowIso,
    receivedAt: nowIso,
    lastVerifiedAt: nowIso,
    expiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
    freshnessPolicyMinutes: 30,
    verificationStatus: 'VERIFIED',
    dataQuality: 'HIGH',
    evidenceRefs: [`region:${activeRegion.id}`],
    limitations: [],
  });

  return records;
}

export function buildLiveRegionDataSources(regionName: string): DataSourceRecord[] {
  return [
    {
      id: 'SRC-OPEN-METEO',
      name: 'Open-Meteo Live Weather',
      organisation: 'Open-Meteo',
      sourceType: 'OFFICIAL_SOURCE',
      freshnessPolicyMinutes: 20,
      isLiveFeed: true,
      notes: `Real-time temperature, rain, and wind telemetry for ${regionName}.`,
    },
    {
      id: 'SRC-OSM-OVERPASS',
      name: 'OpenStreetMap Overpass & Nominatim',
      organisation: 'OpenStreetMap Foundation',
      sourceType: 'PARTNER_REPORTED',
      freshnessPolicyMinutes: 60,
      isLiveFeed: true,
      notes: 'Global city geocoding and live hospital, shelter, and depot discovery.',
    },
    {
      id: 'SRC-OSRM',
      name: 'Project OSRM Road Routing',
      organisation: 'OSRM',
      sourceType: 'DERIVED',
      freshnessPolicyMinutes: 15,
      isLiveFeed: true,
      notes: 'Real driving-network polylines, distances, ETAs, and hazard-bypass detours.',
    },
    {
      id: 'SRC-GLOBAL-ALERTS',
      name: 'GDACS · NASA EONET · USGS',
      organisation: 'UN / EC / NASA / USGS',
      sourceType: 'OFFICIAL_SOURCE',
      freshnessPolicyMinutes: 30,
      isLiveFeed: true,
      notes: 'Worldwide multi-hazard disaster, wildfire, storm, and seismic advisories.',
    },
    {
      id: 'SRC-FIRESTORE',
      name: 'Firebase Firestore Real-Time Sync',
      organisation: 'ReliefMesh Cloud Ledger',
      sourceType: 'OPERATOR_VERIFIED',
      freshnessPolicyMinutes: 30,
      isLiveFeed: true,
      notes: 'Multi-device real-time persistence for depots, camps, fleet, orders, and field SOS.',
    },
  ];
}
