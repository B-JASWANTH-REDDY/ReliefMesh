import { describe, expect, it } from 'vitest';
import { createInitialSimulationState } from '../src/data/initialState.ts';
import {
  createDefaultAllocationPolicy,
  evaluateFairShareAllocation,
} from '../src/services/fairShareEngine.ts';
import {
  runWhatIfScenario,
  WHAT_IF_SCENARIOS,
} from '../src/services/scenarioSimulationEngine.ts';

describe('FairShare Resource Allocation Engine', () => {
  it('preserves configurable regional reserves and enforces single-camp concentration cap', () => {
    const state = createInitialSimulationState();
    const policy = {
      ...createDefaultAllocationPolicy(),
      regionalReserveRatioPct: 20,
      maxSingleCampConcentrationPct: 45,
    };

    const result = evaluateFairShareAllocation(state, policy);

    expect(result.camps.length).toBe(state.camps.length);
    // Reserve buffer equals ~20% of available online stock
    expect(result.regionalReserveStock.medicalKits).toBe(
      Math.round(result.totalAvailableStock.medicalKits * 0.2),
    );
    // Every camp share obeys the 45% single-camp cap (with rounding tolerance)
    for (const c of result.camps) {
      expect(c.recommendedSharePct).toBeLessThanOrEqual(46);
    }
    // Methodology explicitly states configurable policy
    expect(result.methodologyNote.toLowerCase()).toContain('configurable');
  });

  it('applies anti-starvation boost to camps waiting beyond threshold and recommends partial supply under scarcity', () => {
    const state = createInitialSimulationState();
    // Simulate scarce supply so partial staged allocation triggers
    for (const wh of state.warehouses) {
      wh.stock.medicalKits = wh.reservedStock.medicalKits + 40;
      wh.stock.drinkingWaterL = wh.reservedStock.drinkingWaterL + 500;
    }

    const policy = {
      ...createDefaultAllocationPolicy(),
      antiStarvationWaitThresholdMins: 40,
      allowPartialAllocation: true,
    };

    const result = evaluateFairShareAllocation(state, policy);

    expect(result.camps.some((c) => c.antiStarvationBoost > 0)).toBe(true);
    expect(result.camps.some((c) => c.partialSupplyRecommended)).toBe(true);
  });
});

describe('Counterfactual What-If Disaster Simulator', () => {
  it('runs all 8 scenarios with 3 comparative plans and NEVER mutates live operational state', () => {
    const liveState = createInitialSimulationState();
    const beforeSnapshot = JSON.stringify(liveState);

    for (const scenario of WHAT_IF_SCENARIOS) {
      const res = runWhatIfScenario({
        liveState,
        scenarioId: scenario.id,
        seed: 202612,
      });

      expect(res.mutatedLiveState).toBe(false);
      expect(res.plans).toHaveLength(3);
      expect(res.plans.map((p) => p.label)).toEqual([
        'CURRENT PLAN',
        'ALTERNATIVE PLAN A',
        'ALTERNATIVE PLAN B',
      ]);
      expect(res.timeline.length).toBeGreaterThanOrEqual(3);
      expect(res.plans.some((p) => p.recommended)).toBe(true);
    }

    // Strict guarantee: live state is byte-for-byte identical after all 8 simulations
    expect(JSON.stringify(liveState)).toBe(beforeSnapshot);
  });

  it('produces identical reproducible outputs for the same seed', () => {
    const liveState = createInitialSimulationState();
    const runA = runWhatIfScenario({
      liveState,
      scenarioId: 'MULTI_BRIDGE_FAILURE',
      seed: 987654,
    });
    const runB = runWhatIfScenario({
      liveState,
      scenarioId: 'MULTI_BRIDGE_FAILURE',
      seed: 987654,
    });

    expect(runA.plans.map((p) => ({ eta: p.etaMinutes, cov: p.campDemandCoveragePct, rec: p.recommended }))).toEqual(
      runB.plans.map((p) => ({ eta: p.etaMinutes, cov: p.campDemandCoveragePct, rec: p.recommended })),
    );
    expect(runA.recommendationRationale).toBe(runB.recommendationRationale);
  });
});
