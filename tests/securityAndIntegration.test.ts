import { describe, expect, it } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BoundedTtlCache,
  buildSafeOsmUrl,
  sanitizeExternalUrl,
} from '../src/lib/security.ts';
import {
  buildLiveRegionDataSources,
  buildLiveRegionEvidence,
} from '../src/services/liveProvenance.ts';
import {
  buildRealConnectedWorldState,
  buildRealRegionalCamps,
  buildRealRegionalWarehouses,
} from '../src/services/realRegionMapper.ts';
import { PRESET_REGIONS, type DiscoveredFacility } from '../src/types/live.ts';
import ordersHandler from '../api/orders.ts';
import simulationHandler from '../api/simulation.ts';
import regionsHandler from '../api/regions.ts';
import v1Handler from '../api/v1.ts';
import weatherHandler from '../api/weather.ts';
import facilitiesHandler from '../api/facilities.ts';
import routeHandler from '../api/route.ts';
import alertsHandler from '../api/alerts.ts';
import coordinateHandler from '../api/coordinate.ts';
import healthHandler from '../api/health.ts';
import campsHandler, { resetVolunteerCampsForTest } from '../api/camps.ts';
import sheltersHandler from '../api/shelters.ts';
import disastersHandler from '../api/disasters.ts';

function createMockReqRes(options: {
  method: string;
  url?: string;
  body?: unknown;
}) {
  const headers: Record<string, string> = {};
  let rawBody = '';

  const req = {
    method: options.method,
    url: options.url ?? '/',
    body: options.body,
    headers: { 'x-forwarded-for': `127.0.0.${Math.floor(Math.random() * 200) + 10}` },
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as IncomingMessage & { body?: unknown; method?: string; url?: string };

  const sseChunks: string[] = [];
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
    },
    write(chunk: string) {
      sseChunks.push(String(chunk));
      return true;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
    },
  } as unknown as ServerResponse;

  return {
    req,
    res,
    getStatus: () => res.statusCode,
    getHeaders: () => headers,
    getJson: () => (rawBody ? JSON.parse(rawBody) : null),
    getSseEvents: () =>
      sseChunks
        .join('')
        .split('\n\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('data: '))
        .map((line) => JSON.parse(line.slice(6))),
  };
}

describe('Security Utilities & Bounded Cache', () => {
  it('sanitizes external URLs and blocks dangerous protocols', () => {
    expect(sanitizeExternalUrl('https://www.gdacs.org/report.aspx?eventid=123')).toBe(
      'https://www.gdacs.org/report.aspx?eventid=123',
    );
    expect(sanitizeExternalUrl('http://example.org/alert')).toBe('http://example.org/alert');

    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('  JAVASCRIPT:void(0) ')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeExternalUrl('not-a-url')).toBeNull();
    expect(sanitizeExternalUrl('')).toBeNull();
  });

  it('builds strictly validated OpenStreetMap links only for valid OSM element IDs', () => {
    expect(buildSafeOsmUrl('node/12345678')).toBe('https://www.openstreetmap.org/node/12345678');
    expect(buildSafeOsmUrl('way/987654')).toBe('https://www.openstreetmap.org/way/987654');
    expect(buildSafeOsmUrl('relation/42')).toBe('https://www.openstreetmap.org/relation/42');

    expect(buildSafeOsmUrl('../etc/passwd')).toBeNull();
    expect(buildSafeOsmUrl('node/123?redirect=evil')).toBeNull();
    expect(buildSafeOsmUrl('javascript:alert(1)')).toBeNull();
  });

  it('enforces bounded entry capacity and TTL expiry in BoundedTtlCache', () => {
    const cache = new BoundedTtlCache<string, number>(2, 1000);
    cache.set('a', 1, 1000, 100);
    cache.set('b', 2, 1000, 100);
    expect(cache.size).toBe(2);

    // Adding a 3rd item evicts the oldest key ('a')
    cache.set('c', 3, 1000, 100);
    expect(cache.size).toBe(2);
    expect(cache.get('a', 200)).toBeUndefined();
    expect(cache.get('b', 200)).toBe(2);
    expect(cache.get('c', 200)).toBe(3);

    // Expired entries are purged on read
    expect(cache.get('b', 1200)).toBeUndefined();
  });
});

describe('Live Region Provenance Builder', () => {
  it('builds honest live evidence records without simulated tags or fabricated weather', () => {
    const tokyo = PRESET_REGIONS.find((r) => r.name === 'Tokyo')!;
    const records = buildLiveRegionEvidence({
      activeRegion: tokyo,
      liveWeather: undefined,
      mergedFacilityCount: 14,
      verifiedFacilityCount: 2,
      gdacsData: undefined,
      liveOsrmRoute: null,
      warehouseCount: 1,
      campCount: 1,
      truckCount: 2,
      incidentCount: 0,
      orderCount: 1,
      nowMs: Date.parse('2026-12-10T10:00:00.000Z'),
    });

    // No weather record fabricated when liveWeather is unavailable
    expect(records.some((r) => r.sourceId === 'SRC-OPEN-METEO')).toBe(false);
    // Never emits SIMULATED classification in Real Connected Mode
    expect(records.every((r) => r.sourceType !== 'SIMULATED')).toBe(true);
    expect(records.some((r) => r.id.includes('TOKYO'))).toBe(true);

    const sources = buildLiveRegionDataSources('Tokyo');
    expect(sources.every((s) => s.isLiveFeed)).toBe(true);
  });
});

describe('Real Regional Camp & World State Mapper (Zero Demo Leakage)', () => {
  it('surfaces real OSM shelters/hospitals with honest unverified metrics and prioritizes shelters first', () => {
    const tokyo = PRESET_REGIONS.find((r) => r.name === 'Tokyo')!;
    const discovered: DiscoveredFacility[] = [
      {
        id: 'osm-hosp-1',
        osmId: 'node/1001',
        name: 'Tokyo Metropolitan Hospital',
        facilityType: 'HOSPITAL',
        coords: [35.681, 139.752],
        address: 'Chiyoda, Tokyo',
        source: 'OPENSTREETMAP_OVERPASS',
        verificationStatus: 'UNVERIFIED',
        operationalStatus: 'UNKNOWN',
        observedAt: '2026-12-10T10:00:00.000Z',
        regionId: tokyo.id,
      },
      {
        id: 'osm-shelter-1',
        osmId: 'node/1002',
        name: 'Shinjuku Central Evacuation Shelter',
        facilityType: 'SHELTER',
        coords: [35.69, 139.701],
        address: 'Shinjuku, Tokyo',
        source: 'OPENSTREETMAP_OVERPASS',
        verificationStatus: 'UNVERIFIED',
        operationalStatus: 'OPEN',
        observedAt: '2026-12-10T10:00:00.000Z',
        regionId: tokyo.id,
      },
    ];

    const camps = buildRealRegionalCamps({
      activeRegion: tokyo,
      firestoreCamps: [],
      discoveredFacilities: discovered,
    });
    expect(camps.length).toBe(2);
    // Shelters prioritized before hospitals
    expect(camps[0].id).toBe('osm-shelter-1');
    expect(camps[0].population).toBe(0);
    expect(camps[0].sourceType).toBe('PARTNER_REPORTED');

    const hubs = buildRealRegionalWarehouses({
      activeRegion: tokyo,
      firestoreWarehouses: [],
      discoveredFacilities: discovered,
    });
    expect(hubs.length).toBe(1);
    expect(hubs[0].name).toBe('Tokyo Metropolitan Hospital');

    const world = buildRealConnectedWorldState({
      activeRegion: tokyo,
      warehouses: hubs,
      camps,
      trucks: [],
      hazards: [],
      orders: [],
      incidents: [],
      agentFeed: [],
      pendingProposal: null,
      kpis: {
        suppliesDelivered: 0,
        activeReroutes: 0,
        timeSavedMins: 0,
        livesReached: 0,
        threatLevel: 'NOMINAL',
      },
      evidenceRecords: [],
      dataSources: [],
      organisationId: 'ORG-TOKYO',
    });

    expect(world.camps.every((c) => !c.name.includes('Prakasam'))).toBe(true);
    expect(world.warehouses.every((w) => !w.name.includes('Vijayawada'))).toBe(true);
    expect(world.allocationPolicy?.name).toContain('Tokyo');
  });
});

describe('API Route Integration Tests (Validation, Methods, Responses)', () => {
  it('GET /api/health returns service status and rejects non-GET methods', () => {
    const getHealth = createMockReqRes({ method: 'GET', url: '/api/health' });
    healthHandler(getHealth.req, getHealth.res);
    expect(getHealth.getStatus()).toBe(200);
    expect(getHealth.getJson().ok).toBe(true);
    expect(getHealth.getJson().service).toBe('reliefmesh-ai');

    const badHealth = createMockReqRes({ method: 'POST', url: '/api/health' });
    healthHandler(badHealth.req, badHealth.res);
    expect(badHealth.getStatus()).toBe(405);
  });

  it('GET /api/orders returns orders and rejects invalid POST/method calls', async () => {
    const getCtx = createMockReqRes({ method: 'GET', url: '/api/orders' });
    await ordersHandler(getCtx.req, getCtx.res);
    expect(getCtx.getStatus()).toBe(200);
    expect(Array.isArray(getCtx.getJson().orders)).toBe(true);

    const badPost = createMockReqRes({
      method: 'POST',
      url: '/api/orders',
      body: { campId: '', medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
    });
    await ordersHandler(badPost.req, badPost.res);
    expect(badPost.getStatus()).toBe(400);

    const badMethod = createMockReqRes({ method: 'DELETE', url: '/api/orders' });
    await ordersHandler(badMethod.req, badMethod.res);
    expect(badMethod.getStatus()).toBe(405);
  });

  it('POST /api/simulation validates events and rejects GET requests', async () => {
    const badMethod = createMockReqRes({ method: 'GET', url: '/api/simulation' });
    await simulationHandler(badMethod.req, badMethod.res);
    expect(badMethod.getStatus()).toBe(405);

    const badBody = createMockReqRes({
      method: 'POST',
      url: '/api/simulation',
      body: { event: 'INVALID_EVENT_NAME' },
    });
    await simulationHandler(badBody.req, badBody.res);
    expect(badBody.getStatus()).toBe(400);

    const resetCtx = createMockReqRes({
      method: 'POST',
      url: '/api/simulation',
      body: { event: 'RESET_SIMULATION' },
    });
    await simulationHandler(resetCtx.req, resetCtx.res);
    expect(resetCtx.getStatus()).toBe(200);
    expect(resetCtx.getJson().state).toBeDefined();
  });

  it('GET /api/regions returns global presets and rejects out-of-range reverse geocode coords', async () => {
    const presetsCtx = createMockReqRes({ method: 'GET', url: '/api/regions' });
    await regionsHandler(presetsCtx.req, presetsCtx.res);
    expect(presetsCtx.getStatus()).toBe(200);
    expect(presetsCtx.getJson().results.length).toBeGreaterThanOrEqual(10);

    const badCoords = createMockReqRes({
      method: 'GET',
      url: '/api/regions?action=reverse&lat=999&lng=-500',
    });
    await regionsHandler(badCoords.req, badCoords.res);
    expect(badCoords.getStatus()).toBe(400);
  });

  it('GET /api/v1/openapi serves OpenAPI 3.1 spec and POST /api/v1/cap rejects invalid XML', async () => {
    const specCtx = createMockReqRes({ method: 'GET', url: '/api/v1/openapi' });
    await v1Handler(specCtx.req, specCtx.res);
    expect(specCtx.getStatus()).toBe(200);
    expect(specCtx.getJson().openapi).toMatch(/^3\./);

    const badCap = createMockReqRes({
      method: 'POST',
      url: '/api/v1/cap/ingest',
      body: { xml: 'bad' },
    });
    await v1Handler(badCap.req, badCap.res);
    expect(badCap.getStatus()).toBe(400);
  });

  it('validates input coordinates and HTTP methods across /api/weather, /api/facilities, /api/route, and /api/alerts', async () => {
    const badWxMethod = createMockReqRes({ method: 'POST', url: '/api/weather' });
    await weatherHandler(badWxMethod.req, badWxMethod.res);
    expect(badWxMethod.getStatus()).toBe(405);

    const badWxCoords = createMockReqRes({
      method: 'GET',
      url: '/api/weather?lat=190&lng=78.48',
    });
    await weatherHandler(badWxCoords.req, badWxCoords.res);
    expect(badWxCoords.getStatus()).toBe(400);

    const badFacCoords = createMockReqRes({
      method: 'GET',
      url: '/api/facilities?lat=-999&lng=80.6',
    });
    await facilitiesHandler(badFacCoords.req, badFacCoords.res);
    expect(badFacCoords.getStatus()).toBe(400);

    const badRoutePayload = createMockReqRes({
      method: 'POST',
      url: '/api/route',
      body: { origin: [200, 80], destination: [17.38, 78.48] },
    });
    await routeHandler(badRoutePayload.req, badRoutePayload.res);
    expect(badRoutePayload.getStatus()).toBe(400);

    const badAlertsMethod = createMockReqRes({ method: 'DELETE', url: '/api/alerts' });
    await alertsHandler(badAlertsMethod.req, badAlertsMethod.res);
    expect(badAlertsMethod.getStatus()).toBe(405);
  });

  it('executes full end-to-end 4-agent SSE stream on POST /api/coordinate for real global regional context', async () => {
    const sseCtx = createMockReqRes({
      method: 'POST',
      url: '/api/coordinate',
      body: {
        incidentType: 'MANUAL_DISPATCH',
        liveAiEnabled: false,
        liveContext: {
          regionName: 'Hyderabad',
          weatherSummary: 'Heavy Rain, 26.2°C, Rain 14.5 mm/hr, Wind 34 km/h, Risk 78/100 (CRITICAL)',
          originWarehouse: {
            id: 'WH-HYD-01',
            name: 'Hyderabad Central Relief Depot',
            coords: [17.385, 78.4867],
            medicalKits: 240,
            drinkingWaterL: 6500,
            foodPacks: 900,
            powerGenerators: 6,
          },
          destinationCamp: {
            id: 'CAMP-HYD-01',
            name: 'Secunderabad Flood Evacuation Shelter',
            coords: [17.4399, 78.4983],
            population: 820,
            priority: 'CRITICAL',
          },
          truck: {
            id: 'TRK-HYD-01',
            callsign: 'Response Unit HYD-01',
          },
          osrmRoute: {
            status: 'OSRM_LIVE',
            provider: 'OSRM_PUBLIC',
            waypoints: [
              [17.385, 78.4867],
              [17.412, 78.492],
              [17.4399, 78.4983],
            ],
            distanceKm: 7.4,
            etaMinutes: 14,
            roadSummary: 'Tank Bund Corridor → Rashtrapati Rd',
            detourApplied: true,
            avoidedHazardIds: ['HZ-Musi-Flood'],
          },
          activeHazardsCount: 1,
          incidentSummary: 'Triggered by live Driver SOS: Underpass flooded near Musi corridor',
        },
      },
    });

    await coordinateHandler(sseCtx.req, sseCtx.res);
    expect(sseCtx.getStatus()).toBe(200);

    const events = sseCtx.getSseEvents();
    const agentMsgs = events.filter((e) => e.type === 'agent_message');
    expect(agentMsgs.length).toBe(4);
    expect(agentMsgs.map((e) => e.message.role)).toEqual([
      'HAZARD',
      'INVENTORY',
      'ROUTE',
      'COORDINATOR',
    ]);

    const proposalEvt = events.find((e) => e.type === 'proposal_ready');
    expect(proposalEvt?.proposal).toBeDefined();
    expect(proposalEvt?.proposal.destinationCampName).toBe('Secunderabad Flood Evacuation Shelter');
    expect(proposalEvt?.proposal.safetyEvaluation.verdict).toBeDefined();
    expect(events.some((e) => e.type === 'complete')).toBe(true);
  });

  it('handles crowdsourced volunteer relief camps creation, radius filtering, and community upvote verification on /api/camps', async () => {
    resetVolunteerCampsForTest();

    const createCtx = createMockReqRes({
      method: 'POST',
      url: '/api/camps',
      body: {
        name: 'St. Mary High Ground Evacuation Center',
        country: 'India',
        region: 'Hyderabad',
        coordinates: [17.385, 78.4867],
        capacityStatus: 'open',
        supplies: { water: true, food: true, medical: true, power: false },
        reportedBy: 'Field Volunteer HYD',
        contactOrNote: 'Entry via Gate B',
      },
    });
    await campsHandler(createCtx.req, createCtx.res);
    expect(createCtx.getStatus()).toBe(201);
    const createdCamp = createCtx.getJson().camp;
    expect(createdCamp.id).toMatch(/^VCAMP-/);
    expect(createdCamp.verifiedByCommunity).toBe(false);

    // Upvote twice so total upvotes reaches 3 and verifiedByCommunity flips to true
    for (let i = 0; i < 2; i += 1) {
      const upvoteCtx = createMockReqRes({
        method: 'POST',
        url: '/api/camps',
        body: { action: 'UPVOTE', campId: createdCamp.id },
      });
      await campsHandler(upvoteCtx.req, upvoteCtx.res);
      expect(upvoteCtx.getStatus()).toBe(200);
    }

    const listCtx = createMockReqRes({
      method: 'GET',
      url: '/api/camps?lat=17.385&lng=78.4867&radiusKm=25',
    });
    await campsHandler(listCtx.req, listCtx.res);
    expect(listCtx.getStatus()).toBe(200);
    expect(listCtx.getJson().camps[0].verifiedByCommunity).toBe(true);
  });

  it('serves all 17-Layer Frontier Resilience & Swarm endpoints on /api/v1/frontier/*', async () => {
    // 1. GET /api/v1/frontier/fhir-bundle
    const fhirCtx = createMockReqRes({
      method: 'GET',
      url: '/api/v1/frontier/fhir-bundle?region=Hyderabad',
    });
    await v1Handler(fhirCtx.req, fhirCtx.res);
    expect(fhirCtx.getStatus()).toBe(200);
    expect(fhirCtx.getJson().resourceType).toBe('Bundle');
    expect(fhirCtx.getJson().entry[0].resource.measure).toContain('hl7.org/fhir');

    // 2. GET /api/v1/frontier/edxl-envelope (JSON mode)
    const edxlCtx = createMockReqRes({
      method: 'GET',
      url: '/api/v1/frontier/edxl-envelope?region=Hyderabad&format=json',
    });
    await v1Handler(edxlCtx.req, edxlCtx.res);
    expect(edxlCtx.getStatus()).toBe(200);
    expect(edxlCtx.getJson().standard).toContain('OASIS EDXL-DE 2.0');
    expect(edxlCtx.getJson().xml).toContain('<EDXLDistribution');

    // 3. POST /api/v1/frontier/verify-handshake (GENERATE + VERIFY roundtrip)
    const genCtx = createMockReqRes({
      method: 'POST',
      url: '/api/v1/frontier/verify-handshake',
      body: {
        mode: 'GENERATE',
        orderId: 'ORD-HYD-101',
        campId: 'CAMP-HYD-01',
        campName: 'Secunderabad Flood Evacuation Shelter',
        cargoSummary: '50 Med Kits, 2000L Water',
      },
    });
    await v1Handler(genCtx.req, genCtx.res);
    expect(genCtx.getStatus()).toBe(200);
    const signedHandshake = genCtx.getJson();
    expect(signedHandshake.sha256DigestHex).toMatch(/^[0-9a-f]{64}$/);

    const verifyCtx = createMockReqRes({
      method: 'POST',
      url: '/api/v1/frontier/verify-handshake',
      body: {
        mode: 'VERIFY',
        ...signedHandshake,
      },
    });
    await v1Handler(verifyCtx.req, verifyCtx.res);
    expect(verifyCtx.getStatus()).toBe(200);
    expect(verifyCtx.getJson().valid).toBe(true);

    // 4. POST /api/v1/frontier/dtn-bundle
    const dtnCtx = createMockReqRes({
      method: 'POST',
      url: '/api/v1/frontier/dtn-bundle',
      body: { regionName: 'Hyderabad' },
    });
    await v1Handler(dtnCtx.req, dtnCtx.res);
    expect(dtnCtx.getStatus()).toBe(200);
    expect(dtnCtx.getJson().bundle.bpVersion).toBe(7);

    // 5. Rejects invalid methods on /api/disasters and invalid coords on /api/shelters
    const badDisastersMethod = createMockReqRes({ method: 'DELETE', url: '/api/disasters' });
    await disastersHandler(badDisastersMethod.req, badDisastersMethod.res);
    expect(badDisastersMethod.getStatus()).toBe(405);

    const badSheltersCoords = createMockReqRes({
      method: 'GET',
      url: '/api/shelters?lat=999&lng=78.48',
    });
    await sheltersHandler(badSheltersCoords.req, badSheltersCoords.res);
    expect(badSheltersCoords.getStatus()).toBe(400);
  });
});
