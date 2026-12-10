import { describe, expect, it } from 'vitest';
import { createInitialSimulationState, SCENARIO_HAZARDS } from '../src/data/initialState.ts';
import { findIntersectedHazards } from '../src/services/geoUtils.ts';
import { findSafestShortestPath } from '../src/services/routeEngine.ts';

describe('routeEngine — deterministic Dijkstra safety routing', () => {
  it('computes shortest direct path from Benz Circle to Prakasam when no flood is active', () => {
    const state = createInitialSimulationState();
    const result = findSafestShortestPath({
      startNodeId: 'N-BENZ',
      endNodeId: 'N-PRAKASAM',
      nodes: state.roadNodes,
      segments: state.roadSegments,
      hazards: state.hazards,
    });
    expect(result.status).toBe('SAFE_ROUTE');
    expect(result.roadIds).toEqual(['ROAD-04']);
    expect(result.distanceKm).toBeCloseTo(5.6, 1);
  });

  it('detours around Krishna North Bank Flash Flood with ZERO polygon intersection', () => {
    const state = createInitialSimulationState();
    state.hazards.push(SCENARIO_HAZARDS.FLASH_FLOOD);
    state.roadSegments.find((r) => r.id === 'ROAD-04')!.blocked = true;

    const result = findSafestShortestPath({
      startNodeId: 'N-BENZ',
      endNodeId: 'N-PRAKASAM',
      nodes: state.roadNodes,
      segments: state.roadSegments,
      hazards: state.hazards,
    });

    expect(result.status).toBe('SAFE_ROUTE');
    expect(result.roadIds).not.toContain('ROAD-04');
    const activeHazards = state.hazards.filter((h) => h.active);
    expect(findIntersectedHazards(result.waypoints, activeHazards)).toHaveLength(0);
  });

  it('returns NO_SAFE_ROUTE when every road connected to destination is blocked', () => {
    const state = createInitialSimulationState();
    for (const seg of state.roadSegments) {
      if (seg.from === 'N-PRAKASAM' || seg.to === 'N-PRAKASAM') {
        seg.blocked = true;
      }
    }
    const result = findSafestShortestPath({
      startNodeId: 'N-NUNNA',
      endNodeId: 'N-PRAKASAM',
      nodes: state.roadNodes,
      segments: state.roadSegments,
      hazards: state.hazards,
    });
    expect(result.status).toBe('NO_SAFE_ROUTE');
    expect(result.waypoints).toHaveLength(0);
  });
});
