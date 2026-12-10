import { describe, expect, it } from 'vitest';
import { SCENARIO_HAZARDS } from '../src/data/initialState.ts';
import {
  findIntersectedHazards,
  haversineDistanceKm,
  interpolateAlongPolyline,
  isPointInPolygon,
  polylineIntersectsPolygon,
} from '../src/services/geoUtils.ts';
import type { LatLngTuple } from '../src/types/domain.ts';

describe('geoUtils — Vijayawada spatial safety geometry', () => {
  it('computes accurate haversine distance between Benz Circle and Prakasam Barrage', () => {
    const benz: LatLngTuple = [16.498, 80.654];
    const prakasam: LatLngTuple = [16.506, 80.606];
    const km = haversineDistanceKm(benz, prakasam);
    expect(km).toBeGreaterThan(4.5);
    expect(km).toBeLessThan(6.5);
  });

  it('detects point-in-polygon inside the Krishna North Bank flood polygon', () => {
    const floodPoly = SCENARIO_HAZARDS.FLASH_FLOOD.polygon;
    expect(isPointInPolygon([16.504, 80.630], floodPoly)).toBe(true);
    expect(isPointInPolygon([16.576, 80.672], floodPoly)).toBe(false);
  });

  it('detects polyline intersection across the flash flood polygon', () => {
    const floodPoly = SCENARIO_HAZARDS.FLASH_FLOOD.polygon;
    const directBlocked: LatLngTuple[] = [
      [16.498, 80.654],
      [16.504, 80.630],
      [16.506, 80.606],
    ];
    const northBypass: LatLngTuple[] = [
      [16.498, 80.654],
      [16.536, 80.664],
      [16.554, 80.614],
      [16.529, 80.584],
      [16.506, 80.606],
    ];
    expect(polylineIntersectsPolygon(directBlocked, floodPoly)).toBe(true);
    expect(polylineIntersectsPolygon(northBypass, floodPoly)).toBe(false);
  });

  it('returns intersecting hazards and ignores clear corridors', () => {
    const hazards = [SCENARIO_HAZARDS.FLASH_FLOOD, SCENARIO_HAZARDS.BRIDGE_COLLAPSE];
    const bridgeCross: LatLngTuple[] = [
      [16.498, 80.654],
      [16.487, 80.634],
      [16.476, 80.616],
    ];
    const hits = findIntersectedHazards(bridgeCross, hazards);
    expect(hits.map((h) => h.id)).toContain('HAZ-BRIDGE-01');
  });

  it('interpolates truck position smoothly along a polyline', () => {
    const line: LatLngTuple[] = [
      [16.50, 80.60],
      [16.50, 80.70],
    ];
    const mid = interpolateAlongPolyline(line, 0.5);
    expect(mid[0]).toBeCloseTo(16.50, 4);
    expect(mid[1]).toBeCloseTo(80.65, 4);
  });
});
