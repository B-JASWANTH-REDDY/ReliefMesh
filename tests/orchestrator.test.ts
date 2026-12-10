import { describe, expect, it } from 'vitest';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';
import { createInitialSimulationState, SCENARIO_HAZARDS } from '../src/data/initialState.ts';
import { findIntersectedHazards } from '../src/services/geoUtils.ts';

describe('orchestrator — 4-agent sequential disaster coordination pipeline', () => {
  it('runs all 4 specialized agents in order and outputs a verified safe proposal for FLASH_FLOOD', () => {
    const state = createInitialSimulationState();
    state.hazards.push(SCENARIO_HAZARDS.FLASH_FLOOD);
    state.roadSegments.find((r) => r.id === 'ROAD-04')!.blocked = true;
    state.trucks.find((t) => t.id === 'TRK-01')!.status = 'BLOCKED';

    const run = executeDeterministicOrchestration({
      state,
      incidentType: 'FLASH_FLOOD',
      incidentTitle: 'Flash Flood Surge — Krishna North Bank',
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });

    expect(run.messages).toHaveLength(4);
    expect(run.messages.map((m) => m.role)).toEqual([
      'HAZARD',
      'INVENTORY',
      'ROUTE',
      'COORDINATOR',
    ]);
    expect(run.proposal).not.toBeNull();
    expect(run.proposal!.routeStatus).toBe('SAFE_DETOUR');
    expect(run.proposal!.status).toBe('PENDING_APPROVAL');
    expect(run.proposal!.explainable.whyWarehouse.length).toBeGreaterThan(5);
    expect(run.proposal!.explainable.hazardAvoided.length).toBeGreaterThan(5);

    const activeHazards = state.hazards.filter((h) => h.active);
    expect(findIntersectedHazards(run.proposal!.detourWaypoints, activeHazards)).toHaveLength(0);
  });

  it('reroutes to an online backup warehouse during WAREHOUSE_OUTAGE', () => {
    const state = createInitialSimulationState();
    state.warehouses.find((w) => w.id === 'WH-CENTRAL')!.status = 'OFFLINE';

    const run = executeDeterministicOrchestration({
      state,
      incidentType: 'WAREHOUSE_OUTAGE',
      incidentTitle: 'Warehouse Power Outage — Central Medical Depot',
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });

    expect(run.proposal).not.toBeNull();
    expect(run.proposal!.originWarehouseId).not.toBe('WH-CENTRAL');
  });
});
