import { describe, expect, it } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import disastersHandler, {
  normalizeEonetCategory,
  normalizeEonetSeverity,
  normalizeGdacsCategory,
  normalizeGdacsSeverity,
  normalizeUsgsSeverity,
} from '../api/disasters.ts';
import sheltersHandler, {
  buildGridCacheKey,
  classifyOsmShelterTags,
} from '../api/shelters.ts';
import campsHandler, { resetVolunteerCampsForTest } from '../api/camps.ts';
import {
  bearingToCompassDirection,
  buildGeometricFallbackSteps,
  computeInitialBearingDegrees,
} from '../api/route.ts';
import {
  findNearestSafeCamp,
  isLocationInsideDangerZone,
} from '../src/services/liveProviders.ts';
import type {
  CrowdsourcedReliefCamp,
  GlobalDisasterFeature,
  GlobalShelterFeature,
} from '../src/types/live.ts';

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

  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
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
  };
}

describe('Global Disaster Normalization (/api/disasters)', () => {
  it('maps USGS earthquake magnitudes and GDACS/EONET categories to unified GeoJSON schema', () => {
    expect(normalizeUsgsSeverity(7.2)).toBe('critical');
    expect(normalizeUsgsSeverity(6.1)).toBe('high');
    expect(normalizeUsgsSeverity(5.2)).toBe('moderate');
    expect(normalizeUsgsSeverity(4.2)).toBe('low');

    expect(normalizeGdacsSeverity('Red')).toBe('critical');
    expect(normalizeGdacsSeverity('Orange')).toBe('high');
    expect(normalizeGdacsSeverity('Green')).toBe('moderate');

    expect(normalizeGdacsCategory('EQ')).toBe('earthquake');
    expect(normalizeGdacsCategory('TC')).toBe('storm');
    expect(normalizeGdacsCategory('FL')).toBe('flood');
    expect(normalizeGdacsCategory('VO')).toBe('volcano');
    expect(normalizeGdacsCategory('TS')).toBe('tsunami');
    expect(normalizeGdacsCategory('DR')).toBe('drought');
    expect(normalizeGdacsCategory('WF')).toBe('wildfire');

    expect(normalizeEonetCategory('Wildfires')).toBe('wildfire');
    expect(normalizeEonetCategory('Severe Storms')).toBe('storm');
    expect(normalizeEonetCategory('Volcanoes')).toBe('volcano');
    expect(normalizeEonetSeverity('volcano', 10)).toBe('critical');
    expect(normalizeEonetSeverity('storm', 95)).toBe('critical');
  });

  it('rejects non-GET methods on /api/disasters', async () => {
    const postCtx = createMockReqRes({ method: 'POST', url: '/api/disasters' });
    await disastersHandler(postCtx.req, postCtx.res);
    expect(postCtx.getStatus()).toBe(405);
  });
});

describe('Global OSM Overpass Shelter Endpoint & 24h Grid Cache (/api/shelters)', () => {
  it('rounds coordinates into deterministic 0.05-degree grid keys and classifies OSM tags', () => {
    const key1 = buildGridCacheKey(35.6812, 139.7671, 12_000);
    const key2 = buildGridCacheKey(35.6899, 139.7611, 12_200);
    expect(key1).toBe(key2);

    expect(classifyOsmShelterTags({ amenity: 'refugee_site' }).category).toBe('refugee_site');
    expect(classifyOsmShelterTags({ emergency: 'disaster_help_point' }).category).toBe(
      'disaster_help_point',
    );
    expect(classifyOsmShelterTags({ emergency: 'assembly_point' }).category).toBe(
      'assembly_point',
    );
    expect(
      classifyOsmShelterTags({ amenity: 'social_facility', social_facility: 'shelter' }).category,
    ).toBe('social_facility_shelter');
    expect(classifyOsmShelterTags({ amenity: 'hospital' }).category).toBe('hospital');
    expect(classifyOsmShelterTags({ amenity: 'community_centre' }).category).toBe(
      'community_centre',
    );
  });

  it('validates lat/lng query parameters and HTTP methods on /api/shelters', async () => {
    const badMethod = createMockReqRes({ method: 'POST', url: '/api/shelters' });
    await sheltersHandler(badMethod.req, badMethod.res);
    expect(badMethod.getStatus()).toBe(405);

    const badCoords = createMockReqRes({
      method: 'GET',
      url: '/api/shelters?lat=250&lng=80',
    });
    await sheltersHandler(badCoords.req, badCoords.res);
    expect(badCoords.getStatus()).toBe(400);
  });
});

describe('Global Crowdsourced / Volunteer Live Camp Reporting (/api/camps)', () => {
  it('creates a volunteer camp, lists camps, and increments community verification upvotes', async () => {
    resetVolunteerCampsForTest();

    const createCtx = createMockReqRes({
      method: 'POST',
      url: '/api/camps',
      body: {
        action: 'CREATE',
        name: 'High Ground Community Evacuation Camp',
        country: 'Japan',
        region: 'Tokyo - Shinjuku',
        coordinates: [35.6895, 139.6917],
        capacityStatus: 'open',
        supplies: {
          water: true,
          food: true,
          medical: true,
          power: false,
        },
        reportedBy: 'Shinjuku Civil Defense Volunteer',
        contactOrNote: 'Intake Gate A open 24/7',
      },
    });
    await campsHandler(createCtx.req, createCtx.res);
    expect(createCtx.getStatus()).toBe(201);
    const createdCamp = createCtx.getJson().camp as CrowdsourcedReliefCamp;
    expect(createdCamp.id).toMatch(/^VCAMP-/);
    expect(createdCamp.upvotes).toBe(1);
    expect(createdCamp.verifiedByCommunity).toBe(false);

    // Upvote twice -> total 3 upvotes -> verifiedByCommunity becomes true
    const up1 = createMockReqRes({
      method: 'POST',
      url: '/api/camps',
      body: { action: 'UPVOTE', campId: createdCamp.id },
    });
    await campsHandler(up1.req, up1.res);
    expect(up1.getStatus()).toBe(200);
    expect(up1.getJson().camp.upvotes).toBe(2);
    expect(up1.getJson().camp.verifiedByCommunity).toBe(false);

    const up2 = createMockReqRes({
      method: 'POST',
      url: '/api/camps',
      body: { action: 'UPVOTE', campId: createdCamp.id },
    });
    await campsHandler(up2.req, up2.res);
    expect(up2.getStatus()).toBe(200);
    expect(up2.getJson().camp.upvotes).toBe(3);
    expect(up2.getJson().camp.verifiedByCommunity).toBe(true);

    // GET /api/camps returns the verified camp
    const getCtx = createMockReqRes({ method: 'GET', url: '/api/camps' });
    await campsHandler(getCtx.req, getCtx.res);
    expect(getCtx.getStatus()).toBe(200);
    expect(getCtx.getJson().total).toBe(1);
    expect(getCtx.getJson().camps[0].verifiedByCommunity).toBe(true);
  });
});

describe('Step-by-Step OSRM Turn Maneuvers & Nearest Safe Camp Solver', () => {
  it('computes compass bearings and step-by-step evacuation waypoints', () => {
    expect(bearingToCompassDirection(0)).toBe('N');
    expect(bearingToCompassDirection(45)).toBe('NE');
    expect(bearingToCompassDirection(90)).toBe('E');
    expect(bearingToCompassDirection(180)).toBe('S');
    expect(bearingToCompassDirection(270)).toBe('W');
    expect(bearingToCompassDirection(315)).toBe('NW');

    const brng = computeInitialBearingDegrees([17.385, 78.4867], [17.4399, 78.4867]);
    expect(brng).toBe(0);

    const steps = buildGeometricFallbackSteps([
      [17.385, 78.4867],
      [17.412, 78.492],
      [17.4399, 78.4983],
    ]);
    expect(steps.length).toBe(3);
    expect(steps[0].stepNumber).toBe(1);
    expect(steps[0].maneuverType).toBe('depart');
    expect(steps[2].maneuverType).toBe('arrive');
    expect(steps[2].cumulativeDistanceKm).toBeGreaterThan(steps[0].distanceKm);
  });

  it('excludes shelters located inside active disaster danger polygons or full camps when finding nearest safe camp', () => {
    const activeFloodPolygon: GlobalDisasterFeature = {
      type: 'Feature',
      id: 'gdacs-FL-999',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [78.47, 17.37],
            [78.51, 17.37],
            [78.51, 17.41],
            [78.47, 17.41],
            [78.47, 17.37],
          ],
        ],
      },
      properties: {
        id: 'gdacs-FL-999',
        title: 'Severe River Flood Zone',
        country: 'India',
        category: 'flood',
        severity: 'critical',
        timestamp: new Date().toISOString(),
        source: 'GDACS',
        url: 'https://www.gdacs.org',
      },
    };

    // Shelter A is closer to origin [17.39, 78.49] but lies INSIDE the flood danger polygon
    const unsafeCloseShelter: GlobalShelterFeature = {
      type: 'Feature',
      id: 'osm-node-unsafe',
      geometry: { type: 'Point', coordinates: [78.492, 17.392] },
      properties: {
        id: 'osm-node-unsafe',
        osmId: 'node/1',
        name: 'Inundated Lowland Shelter',
        category: 'social_facility_shelter',
        address: 'Lowland Sector',
        source: 'OPENSTREETMAP_OVERPASS',
        capacityStatus: 'open',
        timestamp: new Date().toISOString(),
        osmUrl: 'https://www.openstreetmap.org/node/1',
      },
    };

    // Shelter B is outside the flood polygon and safe
    const safeHighGroundShelter: GlobalShelterFeature = {
      type: 'Feature',
      id: 'osm-node-safe',
      geometry: { type: 'Point', coordinates: [78.545, 17.455] },
      properties: {
        id: 'osm-node-safe',
        osmId: 'node/2',
        name: 'Upland Safe Refugee & Relief Shelter',
        category: 'refugee_site',
        address: 'Upland Sector',
        source: 'OPENSTREETMAP_OVERPASS',
        capacityStatus: 'open',
        timestamp: new Date().toISOString(),
        osmUrl: 'https://www.openstreetmap.org/node/2',
      },
    };

    expect(
      isLocationInsideDangerZone([17.392, 78.492], [activeFloodPolygon], []),
    ).toBe(true);
    expect(
      isLocationInsideDangerZone([17.455, 78.545], [activeFloodPolygon], []),
    ).toBe(false);

    const solved = findNearestSafeCamp({
      origin: [17.39, 78.49],
      shelters: [unsafeCloseShelter, safeHighGroundShelter],
      volunteerCamps: [],
      regionalCamps: [],
      disasters: [activeFloodPolygon],
      hazards: [],
    });

    expect(solved.excludedUnsafeCount).toBe(1);
    expect(solved.nearestSafe).not.toBeNull();
    expect(solved.nearestSafe?.id).toBe('osm-node-safe');
    expect(solved.nearestSafe?.name).toBe('Upland Safe Refugee & Relief Shelter');
  });
});
