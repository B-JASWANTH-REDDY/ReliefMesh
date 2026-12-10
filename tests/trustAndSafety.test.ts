import { describe, expect, it } from 'vitest';
import { createInitialSimulationState } from '../src/data/initialState.ts';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';
import {
  buildAgentProvenanceFinding,
  buildWeatherEvidenceRecord,
  computeEffectiveVerification,
  isEvidenceFresh,
} from '../src/services/provenanceEngine.ts';
import { evaluateDispatchSafety } from '../src/services/decisionSafetyGuard.ts';
import { doesPolylineIntersectPolygon } from '../src/services/geoUtils.ts';
import { findSafestShortestPath } from '../src/services/routeEngine.ts';
import { deductWarehouseStock } from '../src/services/stockAllocator.ts';
import type { EvidenceRecord } from '../src/types/domain.ts';

describe('Data Trust & Provenance Engine', () => {
  it('classifies fresh, stale, expired, and rejected evidence deterministically', () => {
    const nowMs = Date.parse('2026-12-10T12:00:00.000Z');
    const base: EvidenceRecord = {
      id: 'EV-TEST-1',
      title: 'Corridor Check',
      summary: 'Test record',
      sourceId: 'SRC-SIM-CORRIDOR',
      sourceOrganisation: 'ReliefMesh Test',
      sourceType: 'SIMULATED',
      observedAt: '2026-12-10T11:45:00.000Z',
      receivedAt: '2026-12-10T11:46:00.000Z',
      lastVerifiedAt: '2026-12-10T11:50:00.000Z',
      expiresAt: '2026-12-10T13:00:00.000Z',
      freshnessPolicyMinutes: 30,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: ['REF-1'],
      limitations: [],
    };

    expect(computeEffectiveVerification(base, nowMs)).toBe('VERIFIED');
    expect(isEvidenceFresh(base, nowMs)).toBe(true);

    const staleRecord: EvidenceRecord = {
      ...base,
      observedAt: '2026-12-10T10:00:00.000Z',
    };
    expect(computeEffectiveVerification(staleRecord, nowMs)).toBe('STALE');
    expect(isEvidenceFresh(staleRecord, nowMs)).toBe(false);

    const expiredRecord: EvidenceRecord = {
      ...base,
      expiresAt: '2026-12-10T11:55:00.000Z',
    };
    expect(computeEffectiveVerification(expiredRecord, nowMs)).toBe('EXPIRED');
    expect(isEvidenceFresh(expiredRecord, nowMs)).toBe(false);

    const rejectedRecord: EvidenceRecord = {
      ...base,
      verificationStatus: 'REJECTED',
    };
    expect(computeEffectiveVerification(rejectedRecord, nowMs)).toBe('REJECTED');
  });

  it('never coerces unavailable weather readings into zero', () => {
    const ev = buildWeatherEvidenceRecord({
      available: false,
      location: 'Vijayawada',
      temperatureC: null,
      precipitationMm: null,
      windSpeedKmh: null,
      condition: 'Unavailable',
      source: 'UNAVAILABLE',
      fetchedAt: '2026-12-10T12:00:00.000Z',
    });

    expect(ev.sourceType).toBe('UNKNOWN');
    expect(ev.verificationStatus).toBe('STALE');
    expect(ev.dataQuality).toBe('INSUFFICIENT');
    expect(ev.summary).toContain('not coerced to zero');
  });

  it('attaches evidence references and explicit simulated limitations to agent findings', () => {
    const state = createInitialSimulationState();
    const finding = buildAgentProvenanceFinding({
      finding: 'Bandar Rd West submerged',
      decision: 'Reroute via Inner Ring Road',
      evidenceIds: ['EV-001', 'EV-004'],
      evidenceRecords: state.evidenceRecords ?? [],
    });

    expect(finding.source).toBe('SIMULATED');
    expect(finding.evidenceIds).toEqual(['EV-001', 'EV-004']);
    expect(finding.limitations.some((l) => l.toLowerCase().includes('simulated'))).toBe(true);
  });
});

describe('Independent Deterministic Safety Governor', () => {
  function buildBaselineProposal() {
    const state = createInitialSimulationState();
    // Clear unverified reports to isolate clean baseline checks
    state.operationalReports = [];
    const run = executeDeterministicOrchestration({
      state,
      incidentType: 'MANUAL_DISPATCH',
      incidentTitle: 'Safety Governor Baseline Check',
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });
    expect(run.proposal).not.toBeNull();
    return { state, proposal: run.proposal! };
  }

  it('passes a geometrically safe, stock-sufficient, authorised dispatch', () => {
    const { state, proposal } = buildBaselineProposal();
    const evalRes = evaluateDispatchSafety({
      state,
      proposal,
      operatorRole: 'DISPATCHER',
      organisationId: 'ORG-APSDMA',
    });

    expect(evalRes.allowApproval).toBe(true);
    expect(evalRes.blockingReasons).toHaveLength(0);
    expect(evalRes.checks.length).toBe(14);
  });

  it('blocks a dispatch whose route intersects an active hazard polygon', () => {
    const { state, proposal } = buildBaselineProposal();
    const hazard = state.hazards[0];
    hazard.active = true;
    const unsafeProposal = {
      ...proposal,
      detourWaypoints: [hazard.center, [hazard.center[0] + 0.001, hazard.center[1] + 0.001]] as [number, number][],
    };

    const evalRes = evaluateDispatchSafety({
      state,
      proposal: unsafeProposal,
      operatorRole: 'DISPATCHER',
    });

    expect(evalRes.verdict).toBe('BLOCKED');
    expect(evalRes.allowApproval).toBe(false);
    expect(evalRes.allowOrdinaryOverride).toBe(false);
    expect(evalRes.blockingReasons.some((r) => r.includes('active hazard polygon'))).toBe(true);
  });

  it('blocks a dispatch traversing a closed/blocked road segment', () => {
    const { state, proposal } = buildBaselineProposal();
    const firstRoadId = proposal.detourRoadIds[0];
    const seg = state.roadSegments.find((s) => s.id === firstRoadId);
    if (seg) seg.blocked = true;

    const evalRes = evaluateDispatchSafety({
      state,
      proposal,
      operatorRole: 'DISPATCHER',
    });

    expect(evalRes.verdict).toBe('BLOCKED');
    expect(evalRes.blockingReasons.some((r) => r.includes('blocked road segment'))).toBe(true);
  });

  it('blocks offline warehouse, insufficient stock, excessive truck cargo, and unauthorised roles', () => {
    const { state, proposal } = buildBaselineProposal();

    // Unauthorised role (VIEWER & FIELD_OFFICER)
    expect(
      evaluateDispatchSafety({ state, proposal, operatorRole: 'VIEWER' }).verdict,
    ).toBe('BLOCKED');
    expect(
      evaluateDispatchSafety({ state, proposal, operatorRole: 'FIELD_OFFICER' }).verdict,
    ).toBe('BLOCKED');

    // Excessive vehicle cargo
    const overloaded = evaluateDispatchSafety({
      state,
      proposal: {
        ...proposal,
        cargo: { medicalKits: 900, drinkingWaterL: 20000, foodPacks: 4000, powerGenerators: 50 },
      },
      operatorRole: 'DISPATCHER',
    });
    expect(overloaded.verdict).toBe('BLOCKED');
    expect(overloaded.blockingReasons.some((r) => r.includes('cargo capacity'))).toBe(true);

    // Offline warehouse
    const wh = state.warehouses.find((w) => w.id === proposal.originWarehouseId)!;
    wh.status = 'OFFLINE';
    const offlineRes = evaluateDispatchSafety({ state, proposal, operatorRole: 'DISPATCHER' });
    expect(offlineRes.verdict).toBe('BLOCKED');

    // Insufficient stock
    wh.status = 'ONLINE';
    wh.stock = { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 };
    const noStockRes = evaluateDispatchSafety({ state, proposal, operatorRole: 'DISPATCHER' });
    expect(noStockRes.verdict).toBe('BLOCKED');
    expect(noStockRes.blockingReasons.some((r) => r.includes('Insufficient unreserved stock'))).toBe(true);
  });

  it('requires field confirmation and never returns clean PASS when evidence is stale', () => {
    const { state, proposal } = buildBaselineProposal();
    if (state.evidenceRecords && state.evidenceRecords[0]) {
      state.evidenceRecords[0].observedAt = '2025-01-01T00:00:00.000Z';
    }

    const evalRes = evaluateDispatchSafety({
      state,
      proposal,
      operatorRole: 'DISPATCHER',
    });

    expect(evalRes.verdict).toBe('REQUIRES_FIELD_CONFIRMATION');
    expect(evalRes.routeSafetyClassification).toBe('AWAITING_FIELD_CONFIRMATION');
  });
});

describe('Property-Based Safety & Inventory Invariants', () => {
  it('never produces negative warehouse stock across 50 randomized deduction trials', () => {
    let seed = 424242;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 50; i += 1) {
      const current = {
        medicalKits: Math.floor(nextRand() * 500),
        drinkingWaterL: Math.floor(nextRand() * 10000),
        foodPacks: Math.floor(nextRand() * 2000),
        powerGenerators: Math.floor(nextRand() * 25),
      };
      const delta = {
        medicalKits: Math.floor(nextRand() * 800),
        drinkingWaterL: Math.floor(nextRand() * 15000),
        foodPacks: Math.floor(nextRand() * 3000),
        powerGenerators: Math.floor(nextRand() * 40),
      };
      const after = deductWarehouseStock(current, delta);
      expect(after.medicalKits).toBeGreaterThanOrEqual(0);
      expect(after.drinkingWaterL).toBeGreaterThanOrEqual(0);
      expect(after.foodPacks).toBeGreaterThanOrEqual(0);
      expect(after.powerGenerators).toBeGreaterThanOrEqual(0);
    }
  });

  it('guarantees every SAFE_ROUTE returned across randomized active hazards avoids all active polygons', () => {
    const baseState = createInitialSimulationState();
    for (let trial = 0; trial < 20; trial += 1) {
      const state = createInitialSimulationState();
      const wh = state.warehouses[trial % state.warehouses.length];
      const camp = state.camps[(trial + 1) % state.camps.length];
      // Activate hazard 0 on even trials
      if (trial % 2 === 0 && state.hazards[0]) {
        state.hazards[0].active = true;
      }

      const route = findSafestShortestPath({
        startNodeId: wh.nodeId,
        endNodeId: camp.nodeId,
        nodes: baseState.roadNodes,
        segments: state.roadSegments,
        hazards: state.hazards,
      });

      if (route.status === 'SAFE_ROUTE') {
        const activePolygons = state.hazards.filter((h) => h.active);
        for (const hz of activePolygons) {
          expect(doesPolylineIntersectPolygon(route.waypoints, hz.polygon)).toBe(false);
        }
      }
    }
  });
});
