import type {
  AgentProvenanceFinding,
  DataSourceRecord,
  EvidenceRecord,
  SourceClassification,
  VerificationStatus,
} from '../types/trust.ts';
import type { SimulationState, WeatherObservation } from '../types/domain.ts';

export const TRUST_ENGINE_VERSION = 'trust-engine-v1.0.0';

export function createDefaultDataSources(): DataSourceRecord[] {
  return [
    {
      id: 'SRC-SIM-CORRIDOR',
      name: 'Vijayawada Regional Exercise Baseline',
      organisation: 'ReliefMesh Demonstration Harness',
      sourceType: 'SIMULATED',
      freshnessPolicyMinutes: 60,
      isLiveFeed: false,
      notes: 'Simulated disaster corridor dataset for evaluation and training. Never labelled as live.',
    },
    {
      id: 'SRC-OPEN-METEO',
      name: 'Open-Meteo Weather API',
      organisation: 'Open-Meteo Public Forecast Service',
      sourceType: 'SENSOR_REPORTED',
      freshnessPolicyMinutes: 30,
      isLiveFeed: true,
      notes: 'Real-time meteorological readings when reachable; degrades explicitly to UNAVAILABLE on outage.',
    },
    {
      id: 'SRC-FIELD-PWA',
      name: 'Field Officer Offline-First PWA',
      organisation: 'AP State Disaster Response Field Teams',
      sourceType: 'FIELD_REPORTED',
      freshnessPolicyMinutes: 45,
      isLiveFeed: true,
      notes: 'Reports enter as UNVERIFIED until corroborated or verified by an authorised officer.',
    },
    {
      id: 'SRC-PARTNER-NET',
      name: 'Multi-Organisation Relief Exchange',
      organisation: 'Partner NGOs & Regional Suppliers',
      sourceType: 'PARTNER_REPORTED',
      freshnessPolicyMinutes: 45,
      isLiveFeed: true,
      notes: 'Partner stock pledges and shelter demand submissions scoped by organisation.',
    },
    {
      id: 'SRC-ROUTING-DERIVED',
      name: 'Deterministic Corridor Graph Engine',
      organisation: 'ReliefMesh Routing & Safety Kernel',
      sourceType: 'DERIVED',
      freshnessPolicyMinutes: 15,
      isLiveFeed: true,
      notes: 'Computed deterministically from road topology and active hazard polygons.',
    },
    {
      id: 'SRC-CAP-TEST',
      name: 'ITU-T X.1303 CAP XML Test Ingestion',
      organisation: 'Standards Interoperability Sandbox',
      sourceType: 'SIMULATED',
      freshnessPolicyMinutes: 60,
      isLiveFeed: false,
      notes: 'Unsigned or test CAP payloads are never elevated to authoritative government warnings.',
    },
  ];
}

export function createInitialEvidenceRecords(now = new Date()): EvidenceRecord[] {
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
  const minsAhead = (m: number) => new Date(now.getTime() + m * 60_000).toISOString();

  return [
    {
      id: 'EV-001',
      title: 'Vijayawada 22-Corridor Road Graph Baseline',
      summary: '14 regional nodes and 22 highway/bridge segments indexed for deterministic pathfinding.',
      sourceId: 'SRC-SIM-CORRIDOR',
      sourceOrganisation: 'ReliefMesh Demonstration Harness',
      sourceType: 'SIMULATED',
      observedAt: minsAgo(8),
      receivedAt: minsAgo(8),
      lastVerifiedAt: minsAgo(5),
      expiresAt: minsAhead(55),
      freshnessPolicyMinutes: 60,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: ['GRAPH-VJA-22'],
      geographicAccuracyMeters: 25,
      coords: [16.512, 80.646],
      limitations: ['Simulated road topology exercise; no live municipal traffic telemetry connected.'],
    },
    {
      id: 'EV-002',
      title: 'Regional Warehouse Stock Ledger Snapshot',
      summary: 'Four hubs (North, Central, East, South) audited with unreserved stock and safety buffers.',
      sourceId: 'SRC-SIM-CORRIDOR',
      sourceOrganisation: 'APSDMA & Partner Warehouses (Simulated)',
      sourceType: 'SIMULATED',
      observedAt: minsAgo(4),
      receivedAt: minsAgo(4),
      lastVerifiedAt: minsAgo(3),
      expiresAt: minsAhead(40),
      freshnessPolicyMinutes: 45,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: ['WH-NORTH', 'WH-CENTRAL', 'WH-EAST', 'WH-SOUTH'],
      geographicAccuracyMeters: 15,
      coords: [16.498, 80.654],
      limitations: ['Simulated warehouse ledger; physical dock counts require barcode/handover scan.'],
    },
    {
      id: 'EV-003',
      title: 'Shelter Population & Unmet Supply Assessment',
      summary: 'Three evacuation shelters reporting 3,180 sheltered residents and critical medical/water gaps.',
      sourceId: 'SRC-PARTNER-NET',
      sourceOrganisation: 'Red Cross Krishna Chapter (Simulated)',
      sourceType: 'SIMULATED',
      observedAt: minsAgo(6),
      receivedAt: minsAgo(5),
      lastVerifiedAt: minsAgo(4),
      expiresAt: minsAhead(45),
      freshnessPolicyMinutes: 45,
      verificationStatus: 'CORROBORATED',
      dataQuality: 'MEDIUM',
      evidenceRefs: ['CAMP-PRAKASAM', 'CAMP-BHAVANI', 'CAMP-KANURU'],
      geographicAccuracyMeters: 30,
      coords: [16.506, 80.606],
      limitations: ['Aggregated camp totals only; no individual beneficiary PII stored or ranked.'],
    },
    {
      id: 'EV-004',
      title: 'Krishna River Hydrology & Low-Water Reference',
      summary: 'Hydrological watch polygon registered for central sandbar and Bandar Rd approach.',
      sourceId: 'SRC-SIM-CORRIDOR',
      sourceOrganisation: 'ReliefMesh Demonstration Harness',
      sourceType: 'SIMULATED',
      observedAt: minsAgo(12),
      receivedAt: minsAgo(11),
      lastVerifiedAt: minsAgo(10),
      expiresAt: minsAhead(48),
      freshnessPolicyMinutes: 60,
      verificationStatus: 'VERIFIED',
      dataQuality: 'MEDIUM',
      evidenceRefs: ['HAZ-ADVISORY-00'],
      geographicAccuracyMeters: 50,
      coords: [16.504, 80.630],
      limitations: ['No live government river gauge connected (documented under Future Integrations).'],
    },
  ];
}

export function computeEffectiveVerification(
  record: EvidenceRecord,
  nowMs = Date.now(),
): VerificationStatus {
  if (record.verificationStatus === 'REJECTED') return 'REJECTED';
  const expiresMs = Date.parse(record.expiresAt);
  if (!Number.isNaN(expiresMs) && nowMs > expiresMs) {
    return 'EXPIRED';
  }
  const observedMs = Date.parse(record.observedAt);
  if (!Number.isNaN(observedMs)) {
    const ageMinutes = (nowMs - observedMs) / 60_000;
    if (ageMinutes > record.freshnessPolicyMinutes) {
      return 'STALE';
    }
  }
  return record.verificationStatus;
}

export function isEvidenceFresh(record: EvidenceRecord, nowMs = Date.now()): boolean {
  const effective = computeEffectiveVerification(record, nowMs);
  return effective !== 'STALE' && effective !== 'EXPIRED' && effective !== 'REJECTED';
}

export function summarizeFreshnessAgeMinutes(isoTimestamp: string | undefined, nowMs = Date.now()): number | null {
  if (!isoTimestamp) return null;
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, Math.round((nowMs - parsed) / 60_000));
}

export function buildWeatherEvidenceRecord(
  weather: WeatherObservation | undefined,
  now = new Date(),
): EvidenceRecord {
  const nowIso = now.toISOString();
  if (!weather || !weather.available) {
    return {
      id: 'EV-WX-UNAVAIL',
      title: 'Meteorological Feed Unavailable',
      summary: 'Live Open-Meteo weather telemetry is unavailable; missing values are not coerced to zero.',
      sourceId: 'SRC-OPEN-METEO',
      sourceOrganisation: 'Open-Meteo Public Forecast Service',
      sourceType: 'UNKNOWN',
      observedAt: weather?.fetchedAt ?? nowIso,
      receivedAt: nowIso,
      lastVerifiedAt: null,
      expiresAt: nowIso,
      freshnessPolicyMinutes: 30,
      verificationStatus: 'STALE',
      dataQuality: 'INSUFFICIENT',
      evidenceRefs: ['WEATHER-UNAVAILABLE'],
      limitations: ['External weather API unreachable; field observation required before wet-zone transit.'],
    };
  }

  return {
    id: `EV-WX-${now.getTime().toString().slice(-4)}`,
    title: `Open-Meteo Observation (${weather.condition})`,
    summary: `Temp ${weather.temperatureC ?? 'N/A'}°C · Rain ${weather.precipitationMm ?? 'N/A'} mm · Wind ${weather.windSpeedKmh ?? 'N/A'} km/h.`,
    sourceId: 'SRC-OPEN-METEO',
    sourceOrganisation: 'Open-Meteo Public Forecast Service',
    sourceType: 'SENSOR_REPORTED',
    observedAt: weather.fetchedAt,
    receivedAt: nowIso,
    lastVerifiedAt: nowIso,
    expiresAt: new Date(Date.parse(weather.fetchedAt) + 30 * 60_000).toISOString(),
    freshnessPolicyMinutes: 30,
    verificationStatus: 'VERIFIED',
    dataQuality: 'HIGH',
    evidenceRefs: ['OPEN-METEO-VJA'],
    coords: [16.512, 80.646],
    limitations: ['Point forecast for Vijayawada corridor; micro-basin flash flooding requires field check.'],
  };
}

export function buildAgentProvenanceFinding(params: {
  finding: string;
  decision: string;
  evidenceIds: string[];
  evidenceRecords: EvidenceRecord[];
  defaultSource?: SourceClassification;
  extraLimitations?: string[];
  nowIso?: string;
}): AgentProvenanceFinding {
  const matched = params.evidenceRecords.filter((e) => params.evidenceIds.includes(e.id));
  const primary = matched[0];
  const source: SourceClassification = primary?.sourceType ?? params.defaultSource ?? 'SIMULATED';
  const verification: VerificationStatus = primary
    ? computeEffectiveVerification(primary)
    : 'UNVERIFIED';

  const limitations = new Set<string>(params.extraLimitations ?? []);
  if (source === 'SIMULATED') {
    limitations.add('Derived from simulated demonstration dataset; not a live government feed.');
  }
  if (verification === 'UNVERIFIED' || verification === 'STALE' || verification === 'EXPIRED') {
    limitations.add(`Supporting evidence is ${verification}; field confirmation advised.`);
  }
  for (const ev of matched) {
    for (const lim of ev.limitations) {
      limitations.add(lim);
    }
  }

  return {
    finding: params.finding,
    source,
    observedAt: primary?.observedAt ?? params.nowIso ?? new Date().toISOString(),
    verification,
    evidenceIds: params.evidenceIds.length > 0 ? params.evidenceIds : ['EV-001'],
    decision: params.decision,
    limitations: Array.from(limitations).slice(0, 3),
  };
}

export function collectEvidenceIdsForState(state: SimulationState): {
  hazardEvidenceIds: string[];
  inventoryEvidenceIds: string[];
  routingEvidenceIds: string[];
  coordinatorEvidenceIds: string[];
} {
  const all = state.evidenceRecords ?? [];
  const byPrefix = (match: (e: EvidenceRecord) => boolean, fallback: string[]) => {
    const ids = all.filter(match).map((e) => e.id);
    return ids.length > 0 ? ids.slice(0, 4) : fallback;
  };

  const hazardEvidenceIds = byPrefix(
    (e) => e.id === 'EV-004' || e.id.startsWith('EV-HAZ') || e.id.startsWith('EV-CAP') || e.id.startsWith('EV-RPT'),
    ['EV-001', 'EV-004'],
  );
  const inventoryEvidenceIds = byPrefix(
    (e) => e.id === 'EV-002' || e.id === 'EV-003' || e.id.startsWith('EV-INV'),
    ['EV-002', 'EV-003'],
  );
  const routingEvidenceIds = byPrefix(
    (e) => e.id === 'EV-001' || e.id === 'EV-004' || e.id.startsWith('EV-HAZ'),
    ['EV-001', 'EV-004'],
  );
  const coordinatorEvidenceIds = Array.from(
    new Set([...hazardEvidenceIds.slice(0, 2), ...inventoryEvidenceIds.slice(0, 2), ...routingEvidenceIds.slice(0, 1)]),
  );

  return {
    hazardEvidenceIds,
    inventoryEvidenceIds,
    routingEvidenceIds,
    coordinatorEvidenceIds,
  };
}
