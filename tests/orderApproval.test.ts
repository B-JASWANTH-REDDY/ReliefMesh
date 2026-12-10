import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyDisasterEventInStore,
  getWorldState,
  resetWorldState,
  resolveProposalInStore,
  setPendingProposalInStore,
} from '../api/_store.ts';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';

describe('orderApproval — RBAC, idempotency, atomic stock deduction & safe override', () => {
  beforeEach(() => {
    resetWorldState();
  });

  it('blocks VIEWER role from approving a pending dispatch proposal (403)', () => {
    const applied = applyDisasterEventInStore('FLASH_FLOOD');
    const run = executeDeterministicOrchestration({
      state: getWorldState(),
      incidentType: 'FLASH_FLOOD',
      incidentTitle: applied.incidentTitle,
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });
    setPendingProposalInStore(run.proposal);

    const res = resolveProposalInStore({
      proposalId: run.proposal!.id,
      idempotencyKey: run.proposal!.idempotencyKey,
      decision: 'APPROVE',
      operatorRole: 'VIEWER',
    });

    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('deducts warehouse stock atomically on approval and rejects duplicate submission (409)', () => {
    const applied = applyDisasterEventInStore('FLASH_FLOOD');
    const run = executeDeterministicOrchestration({
      state: getWorldState(),
      incidentType: 'FLASH_FLOOD',
      incidentTitle: applied.incidentTitle,
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });
    setPendingProposalInStore(run.proposal);

    const whBefore = getWorldState().warehouses.find(
      (w) => w.id === run.proposal!.originWarehouseId,
    )!;
    const medBefore = whBefore.stock.medicalKits;

    const first = resolveProposalInStore({
      proposalId: run.proposal!.id,
      idempotencyKey: run.proposal!.idempotencyKey,
      decision: 'APPROVE',
      operatorRole: 'DISPATCHER',
    });
    expect(first.ok).toBe(true);
    expect(first.order?.rerouteStatus).toBe('REROUTED');

    const whAfter = getWorldState().warehouses.find(
      (w) => w.id === run.proposal!.originWarehouseId,
    )!;
    expect(whAfter.stock.medicalKits).toBe(medBefore - run.proposal!.cargo.medicalKits);

    const duplicate = resolveProposalInStore({
      proposalId: run.proposal!.id,
      idempotencyKey: run.proposal!.idempotencyKey,
      decision: 'APPROVE',
      operatorRole: 'DISPATCHER',
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.statusCode).toBe(409);
  });

  it('validates controlled safe override with alternate online warehouse and logs audit trail', () => {
    const applied = applyDisasterEventInStore('BRIDGE_COLLAPSE');
    const run = executeDeterministicOrchestration({
      state: getWorldState(),
      incidentType: 'BRIDGE_COLLAPSE',
      incidentTitle: applied.incidentTitle,
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });
    setPendingProposalInStore(run.proposal);

    const res = resolveProposalInStore({
      proposalId: run.proposal!.id,
      idempotencyKey: run.proposal!.idempotencyKey,
      decision: 'OVERRIDE',
      operatorRole: 'ADMIN',
      overrideWarehouseId: 'WH-EAST',
      overrideTruckId: 'TRK-04',
      note: 'Using Gannavaram reserve to shorten eastern approach.',
    });

    expect(res.ok).toBe(true);
    expect(res.order?.rerouteStatus).toBe('OVERRIDDEN');
    expect(res.order?.originWarehouseId).toBe('WH-EAST');
    expect(getWorldState().auditLogs[0]?.action).toBe('CONTROLLED_OVERRIDE_EXECUTED');
  });
});
