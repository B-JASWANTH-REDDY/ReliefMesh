import type {
  LatLngTuple,
  MapLayerDefinition,
  SimulationState,
  SupplyStock,
} from '../types/domain.ts';

export interface GeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: [number, number][] }
    | { type: 'Polygon'; coordinates: [number, number][][] };
  properties: Record<string, unknown>;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  generatedAt: string;
  sourceClassification: 'SIMULATED' | 'MIXED_WITH_LIVE_WEATHER';
  features: GeoJsonFeature[];
}

function toGeoJsonCoord([lat, lng]: LatLngTuple): [number, number] {
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

/**
 * Exports ReliefMesh operational entities (hazards, warehouses, camps, vehicles, routes)
 * as RFC 7946 GeoJSON with explicit source & freshness metadata.
 */
export function exportStateToGeoJson(state: SimulationState): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];

  for (const hz of state.hazards) {
    const ring = hz.polygon.map(toGeoJsonCoord);
    if (ring.length > 0) ring.push(ring[0]);
    features.push({
      type: 'Feature',
      id: hz.id,
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: {
        entityType: 'HAZARD_ZONE',
        name: hz.name,
        hazardType: hz.type,
        severity: hz.severity,
        active: hz.active,
        affectedCorridor: hz.affectedCorridor,
        sourceType: hz.source === 'OPEN_METEO' ? 'SENSOR_REPORTED' : 'SIMULATED',
        observedAt: hz.detectedAt,
      },
    });
  }

  for (const wh of state.warehouses) {
    features.push({
      type: 'Feature',
      id: wh.id,
      geometry: { type: 'Point', coordinates: toGeoJsonCoord(wh.coords) },
      properties: {
        entityType: 'WAREHOUSE',
        name: wh.name,
        region: wh.region,
        status: wh.status,
        organisationId: wh.organisationId ?? 'ORG-APSDMA',
        medicalKits: wh.stock.medicalKits,
        drinkingWaterL: wh.stock.drinkingWaterL,
        foodPacks: wh.stock.foodPacks,
        powerGenerators: wh.stock.powerGenerators,
        sourceType: 'SIMULATED',
        lastUpdated: wh.lastUpdated,
      },
    });
  }

  for (const camp of state.camps) {
    features.push({
      type: 'Feature',
      id: camp.id,
      geometry: { type: 'Point', coordinates: toGeoJsonCoord(camp.coords) },
      properties: {
        entityType: 'RELIEF_CAMP',
        name: camp.name,
        sector: camp.sector,
        priority: camp.priority,
        population: camp.population,
        unmetMedicalKits: camp.unmetDemand.medicalKits,
        unmetDrinkingWaterL: camp.unmetDemand.drinkingWaterL,
        sourceType: 'SIMULATED',
      },
    });
  }

  for (const trk of state.trucks) {
    features.push({
      type: 'Feature',
      id: trk.id,
      geometry: { type: 'Point', coordinates: toGeoJsonCoord(trk.currentCoords) },
      properties: {
        entityType: 'VEHICLE',
        callsign: trk.callsign,
        status: trk.status,
        etaMinutes: trk.etaMinutes,
        originWarehouseId: trk.originWarehouseId,
        destinationCampId: trk.destinationCampId,
        sourceType: 'SIMULATED',
      },
    });
    if (trk.routeWaypoints.length >= 2) {
      features.push({
        type: 'Feature',
        id: `${trk.id}-ROUTE`,
        geometry: {
          type: 'LineString',
          coordinates: trk.routeWaypoints.map(toGeoJsonCoord),
        },
        properties: {
          entityType: 'DELIVERY_ROUTE',
          truckId: trk.id,
          status: trk.status,
          sourceType: 'DERIVED',
        },
      });
    }
  }

  return {
    type: 'FeatureCollection',
    generatedAt: new Date().toISOString(),
    sourceClassification: 'SIMULATED',
    features,
  };
}

export function validateGeoJsonImport(raw: unknown): {
  valid: boolean;
  featureCount: number;
  importedHazardPolygons: { name: string; polygon: LatLngTuple[]; severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE' }[];
  errors: string[];
} {
  const errors: string[] = [];
  const importedHazardPolygons: {
    name: string;
    polygon: LatLngTuple[];
    severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE';
  }[] = [];

  if (!raw || typeof raw !== 'object') {
    return { valid: false, featureCount: 0, importedHazardPolygons, errors: ['GeoJSON payload must be a JSON object.'] };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.type !== 'FeatureCollection' || !Array.isArray(obj.features)) {
    return {
      valid: false,
      featureCount: 0,
      importedHazardPolygons,
      errors: ['GeoJSON must be a FeatureCollection with a features array.'],
    };
  }

  if (obj.features.length > 200) {
    return {
      valid: false,
      featureCount: 0,
      importedHazardPolygons,
      errors: ['GeoJSON exceeds 200-feature safety limit.'],
    };
  }

  for (let i = 0; i < obj.features.length; i += 1) {
    const f = obj.features[i] as Record<string, unknown>;
    if (!f || f.type !== 'Feature' || !f.geometry || typeof f.geometry !== 'object') {
      errors.push(`Feature[${i}] missing valid type/geometry.`);
      continue;
    }
    const geom = f.geometry as Record<string, unknown>;
    const props = (f.properties && typeof f.properties === 'object' ? f.properties : {}) as Record<string, unknown>;

    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
      const ring = geom.coordinates[0] as unknown[];
      const poly: LatLngTuple[] = [];
      for (const pair of ring) {
        if (
          Array.isArray(pair) &&
          pair.length >= 2 &&
          typeof pair[0] === 'number' &&
          typeof pair[1] === 'number' &&
          pair[1] >= -90 &&
          pair[1] <= 90 &&
          pair[0] >= -180 &&
          pair[0] <= 180
        ) {
          poly.push([pair[1], pair[0]]);
        } else {
          errors.push(`Feature[${i}] contains out-of-range coordinates.`);
          break;
        }
      }
      if (poly.length >= 3) {
        const rawSev = String(props.severity ?? 'HIGH').toUpperCase();
        const severity =
          rawSev === 'CRITICAL' || rawSev === 'SEVERE' || rawSev === 'HIGH' || rawSev === 'MODERATE'
            ? rawSev
            : 'HIGH';
        importedHazardPolygons.push({
          name: String(props.name ?? `Imported Hazard #${i + 1}`).slice(0, 80),
          polygon: poly,
          severity,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    featureCount: obj.features.length,
    importedHazardPolygons,
    errors,
  };
}

export function exportInventoryToCsv(state: SimulationState): string {
  const header = [
    'warehouse_id',
    'warehouse_name',
    'organisation_id',
    'status',
    'medical_kits',
    'drinking_water_l',
    'food_packs',
    'power_generators',
    'last_updated',
    'data_source',
  ].join(',');

  const rows = state.warehouses.map((w) =>
    [
      w.id,
      `"${w.name.replace(/"/g, '""')}"`,
      w.organisationId ?? 'ORG-APSDMA',
      w.status,
      w.stock.medicalKits,
      w.stock.drinkingWaterL,
      w.stock.foodPacks,
      w.stock.powerGenerators,
      w.lastUpdated,
      'SIMULATED',
    ].join(','),
  );

  return [header, ...rows].join('\n');
}

export function parseInventoryCsvImport(csvText: string): {
  valid: boolean;
  updates: { warehouseId: string; stock: SupplyStock }[];
  errors: string[];
} {
  const errors: string[] = [];
  const updates: { warehouseId: string; stock: SupplyStock }[] = [];

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { valid: false, updates, errors: ['CSV requires a header row and at least one warehouse data row.'] };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idIdx = headers.indexOf('warehouse_id');
  const medIdx = headers.indexOf('medical_kits');
  const waterIdx = headers.indexOf('drinking_water_l');
  const foodIdx = headers.indexOf('food_packs');
  const genIdx = headers.indexOf('power_generators');

  if (idIdx === -1 || medIdx === -1 || waterIdx === -1 || foodIdx === -1 || genIdx === -1) {
    return {
      valid: false,
      updates,
      errors: [
        'CSV missing required columns: warehouse_id, medical_kits, drinking_water_l, food_packs, power_generators.',
      ],
    };
  }

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const warehouseId = cols[idIdx];
    const medicalKits = Number(cols[medIdx]);
    const drinkingWaterL = Number(cols[waterIdx]);
    const foodPacks = Number(cols[foodIdx]);
    const powerGenerators = Number(cols[genIdx]);

    if (!warehouseId) {
      errors.push(`Row ${i + 1}: missing warehouse_id.`);
      continue;
    }
    if (
      [medicalKits, drinkingWaterL, foodPacks, powerGenerators].some(
        (n) => !Number.isInteger(n) || n < 0,
      )
    ) {
      errors.push(`Row ${i + 1} (${warehouseId}): supply quantities must be non-negative integers.`);
      continue;
    }
    updates.push({
      warehouseId,
      stock: { medicalKits, drinkingWaterL, foodPacks, powerGenerators },
    });
  }

  return { valid: errors.length === 0 && updates.length > 0, updates, errors };
}

export const MAP_LAYER_DEFINITIONS: MapLayerDefinition[] = [
  {
    id: 'OPERATIONAL_ASSETS',
    label: 'Warehouses, Camps & Fleet',
    sourceName: 'ReliefMesh Operational State',
    sourceType: 'SIMULATED',
    freshnessLabel: 'Live session sync',
    defaultEnabled: true,
  },
  {
    id: 'ACTIVE_HAZARDS',
    label: 'Active Hazards & Blocked Corridors',
    sourceName: 'Hazard Monitor Engine',
    sourceType: 'SIMULATED',
    freshnessLabel: 'TTL 20m',
    defaultEnabled: true,
  },
  {
    id: 'AFFECTED_POPULATION',
    label: 'Affected Population Density',
    sourceName: 'District Camp Census',
    sourceType: 'SIMULATED',
    freshnessLabel: 'TTL 60m',
    defaultEnabled: false,
  },
  {
    id: 'UNMET_DEMAND',
    label: 'Unmet Demand Heatmap',
    sourceName: 'FairShare Engine',
    sourceType: 'DERIVED',
    freshnessLabel: 'Real-time derived',
    defaultEnabled: false,
  },
  {
    id: 'WAREHOUSE_CAPACITY',
    label: 'Warehouse Capacity & Reserve',
    sourceName: 'Hub Inventory Ledger',
    sourceType: 'SIMULATED',
    freshnessLabel: 'TTL 30m',
    defaultEnabled: false,
  },
  {
    id: 'ROAD_ACCESSIBILITY',
    label: 'Road Network Accessibility',
    sourceName: 'Vijayawada Graph (22 Corridors)',
    sourceType: 'DERIVED',
    freshnessLabel: 'Continuous geometry check',
    defaultEnabled: false,
  },
  {
    id: 'PARTNER_ORGANISATIONS',
    label: 'Partner Organisations',
    sourceName: 'Multi-Org Relief Directory',
    sourceType: 'PARTNER_REPORTED',
    freshnessLabel: 'Verified partner roster',
    defaultEnabled: false,
  },
  {
    id: 'DELIVERY_COVERAGE',
    label: 'Delivery Coverage Zones',
    sourceName: 'Dispatch Audit Ledger',
    sourceType: 'DERIVED',
    freshnessLabel: 'Updated on confirmation',
    defaultEnabled: false,
  },
  {
    id: 'DATA_RELIABILITY',
    label: 'Data Reliability & Freshness',
    sourceName: 'ReliefMesh Trust Engine',
    sourceType: 'DERIVED',
    freshnessLabel: 'Continuous TTL audit',
    defaultEnabled: false,
  },
  {
    id: 'OFFLINE_FIELD_REPORTS',
    label: 'Field Reports (Verified vs. Unverified)',
    sourceName: 'Field Officer Mobile PWA',
    sourceType: 'FIELD_REPORTED',
    freshnessLabel: 'Awaiting corroboration badge',
    defaultEnabled: true,
  },
];

export const OPENAPI_V1_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'ReliefMesh AI — Emergency Coordination API',
    version: '1.0.0',
    description:
      'Versioned REST API for evidence-backed 4-agent disaster coordination, Safety Governor verification, FairShare allocation, CAP 1.2 XML ingestion, GeoJSON exchange, last-mile QR/OTP handover, and offline conflict-aware synchronization.',
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/openapi': {
      get: { summary: 'Retrieve OpenAPI 3.1 contract document' },
    },
    '/geojson': {
      get: { summary: 'Export active hazards, hubs, camps, fleet, and routes as RFC 7946 GeoJSON' },
      post: { summary: 'Import validated GeoJSON hazard polygons with provenance metadata' },
    },
    '/cap/ingest': {
      post: { summary: 'Parse and validate CAP 1.2 (ITU-T X.1303) XML alert payloads' },
    },
    '/delivery': {
      post: { summary: 'Record delivery checkpoint, QR/OTP handover confirmation, partial delivery, or failure reassessment' },
    },
    '/reports': {
      post: { summary: 'Submit field hazard report with duplicate detection or verify/corroborate/reject existing report' },
    },
    '/sync': {
      post: { summary: 'Synchronize queued offline PWA mutations with idempotency keys and explicit conflict detection' },
    },
    '/fairshare': {
      get: { summary: 'Evaluate FairShare camp coverage and regional reserve guardrails' },
      post: { summary: 'Update transparent AllocationPolicy weights and reserve ratios (Dispatcher/Admin)' },
    },
    '/network': {
      post: { summary: 'Publish or atomically pledge partner organisation resource offers' },
    },
    '/scenario': {
      post: { summary: 'Execute isolated counterfactual What-If disaster simulation without mutating live state' },
    },
    '/feedback': {
      post: { summary: 'Record structured operator review feedback on a Decision Replay (no automatic retraining)' },
    },
    '/frontier/telemetry': {
      get: { summary: 'Fetch 17-layer Frontier Resilience & Swarm telemetry (Copernicus DEM elevation, wind/air plume safety, OpenSky ADS-B deconfliction, 48h camp stockout forecast, cold-chain, RFC 9171 DTN bundle)' },
    },
    '/frontier/fhir-bundle': {
      get: { summary: 'Export HL7 FHIR R4 Hospital ICU Bed, Oxygen & Triage Capacity MeasureReport Bundle' },
    },
    '/frontier/edxl-envelope': {
      get: { summary: 'Export OASIS EDXL-DE 2.0 XML distribution envelope wrapping CAP 1.2 alert for UN/Gov EOC exchange' },
    },
    '/frontier/verify-handshake': {
      post: { summary: 'Generate or cryptographically verify W3C WebCrypto SHA-256 Tamper-Proof Aid Handshake QR receipt' },
    },
    '/frontier/dtn-bundle': {
      post: { summary: 'Generate RFC 9171 DTN Bundle Protocol v7 store-carry-forward data-mule packet with Yjs CRDT state vector' },
    },
  },
};

export interface FutureIntegrationItem {
  id: string;
  title: string;
  category: 'PRIORITY_C_ROADMAP';
  status: 'FUTURE_INTEGRATION_NOT_CONNECTED';
  description: string;
  prerequisite: string;
}

export const FUTURE_INTEGRATIONS_CATALOG: FutureIntegrationItem[] = [
  {
    id: 'FUT-NDMA-CAP',
    title: 'Live Government CAP Feeds (NDMA SACHET / IMD)',
    category: 'PRIORITY_C_ROADMAP',
    status: 'FUTURE_INTEGRATION_NOT_CONNECTED',
    description: 'Authenticated polling and XML digital signature verification against official state and national CAP feeds.',
    prerequisite: 'Official agency API credentials & public key trust store.',
  },
  {
    id: 'FUT-IOT-SENSORS',
    title: 'Hardware Water-Level & River Gauge IoT Sensors',
    category: 'PRIORITY_C_ROADMAP',
    status: 'FUTURE_INTEGRATION_NOT_CONNECTED',
    description: 'Direct telemetry ingestion from hydrological river barrage sensors and automated weather stations.',
    prerequisite: 'Field MQTT/HTTPS sensor gateway onboarding.',
  },
  {
    id: 'FUT-SATELLITE',
    title: 'Satellite SAR Flood Extent Imagery (Sentinel-1 / NISAR)',
    category: 'PRIORITY_C_ROADMAP',
    status: 'FUTURE_INTEGRATION_NOT_CONNECTED',
    description: 'Automated flood inundation polygon extraction from Earth-observation radar passes.',
    prerequisite: 'Cloud raster pipeline and licensed satellite tasking.',
  },
  {
    id: 'FUT-FEDERATION',
    title: 'Cross-Agency Production Federation (OAuth / SAML)',
    category: 'PRIORITY_C_ROADMAP',
    status: 'FUTURE_INTEGRATION_NOT_CONNECTED',
    description: 'Federated identity across municipal EOCs, NGOs, and commercial logistics ERPs.',
    prerequisite: 'Inter-agency data sharing MOU and IdP federation.',
  },
];
