import { beforeEach, describe, expect, it } from 'vitest';
import {
  attachConflictToMutation,
  clearAllQueuedMutations,
  createQueuedMutation,
  enqueueOfflineMutation,
  listQueuedMutations,
  removeQueuedMutation,
  updateQueuedMutation,
} from '../src/services/offlineQueue.ts';
import {
  generateHandoverOtp,
  generateQrMatrix,
} from '../src/services/qrMatrix.ts';
import {
  adjustStockInStore,
  getWorldState,
  recordDeliveryProofInStore,
  resetWorldState,
  syncOfflineMutationsInStore,
} from '../api/_store.ts';

describe('Offline PWA Queue & Conflict-Aware Synchronization', () => {
  beforeEach(async () => {
    resetWorldState();
    await clearAllQueuedMutations();
  });

  it('queues, lists, updates, attaches conflicts, and clears mutations offline', async () => {
    const mut = createQueuedMutation({
      type: 'ROAD_DAMAGE_REPORT',
      organisationId: 'ORG-APSDMA',
      actorRole: 'FIELD_OFFICER',
      payload: { title: 'Culvert washout', coords: [16.512, 80.646] },
    });

    await enqueueOfflineMutation(mut);
    let rows = await listQueuedMutations();
    expect(rows).toHaveLength(1);
    expect(rows[0].idempotencyKey).toBe(mut.idempotencyKey);

    const conflicted = attachConflictToMutation(mut, {
      conflictId: 'CNF-1',
      mutationId: mut.id,
      entityType: 'WAREHOUSE',
      entityId: 'WH-CENTRAL',
      reason: 'Server updated after offline edit',
      serverSnapshot: {},
      clientSnapshot: {},
      detectedAt: new Date().toISOString(),
    });
    await updateQueuedMutation(mut.id, conflicted);
    rows = await listQueuedMutations();
    expect(rows[0].status).toBe('CONFLICT');

    await removeQueuedMutation(mut.id);
    expect(await listQueuedMutations()).toHaveLength(0);
  });

  it('deduplicates replayed offline mutations via idempotency keys', () => {
    const mut = createQueuedMutation({
      type: 'ROAD_DAMAGE_REPORT',
      organisationId: 'ORG-REDCROSS',
      actorRole: 'FIELD_OFFICER',
      idempotencyKey: 'OFF-DUP-KEY-001',
      payload: {
        title: 'Waterlogged underpass near Eluru Rd',
        description: 'Waist-deep water blocking heavy trucks.',
        coords: [16.528, 80.652],
      },
    });

    const first = syncOfflineMutationsInStore({ mutations: [mut] });
    expect(first.results[0].outcome).toBe('APPLIED');

    const replay = syncOfflineMutationsInStore({ mutations: [mut] });
    expect(replay.results[0].outcome).toBe('DUPLICATE_IGNORED');
  });

  it('detects stale warehouse stock version conflicts and refuses blind last-write-wins', () => {
    // Move server timestamp forward with a fresh adjustment
    const adj = adjustStockInStore('WH-CENTRAL', 'medicalKits', 20, 'DISPATCHER');
    expect(adj.ok).toBe(true);
    const serverStockAfterAdj = getWorldState().warehouses.find((w) => w.id === 'WH-CENTRAL')!.stock.medicalKits;

    // Submit an offline edit with an older baseVersionTimestamp
    const staleMutation = createQueuedMutation({
      type: 'WAREHOUSE_STOCK_UPDATE',
      organisationId: 'ORG-APSDMA',
      actorRole: 'DISPATCHER',
      baseVersionTimestamp: '2025-01-01T00:00:00.000Z',
      payload: {
        warehouseId: 'WH-CENTRAL',
        supplyKey: 'medicalKits',
        delta: -35,
      },
    });

    const conflictSync = syncOfflineMutationsInStore({ mutations: [staleMutation] });
    expect(conflictSync.results[0].outcome).toBe('CONFLICT');
    expect(conflictSync.results[0].conflict).toBeDefined();

    // Server stock must NOT have been silently overwritten
    const currentStock = getWorldState().warehouses.find((w) => w.id === 'WH-CENTRAL')!.stock.medicalKits;
    expect(currentStock).toBe(serverStockAfterAdj);

    // Explicit resolution: KEEP_SERVER leaves server stock untouched
    const keepServer = syncOfflineMutationsInStore({
      mutations: [staleMutation],
      resolutionOverrides: { [staleMutation.id]: 'KEEP_SERVER' },
    });
    expect(keepServer.results[0].outcome).toBe('APPLIED');
    expect(getWorldState().warehouses.find((w) => w.id === 'WH-CENTRAL')!.stock.medicalKits).toBe(
      serverStockAfterAdj,
    );

    // Explicit resolution: APPLY_CLIENT_DELTA applies a new conflicting delta intentionally
    const staleMutation2 = createQueuedMutation({
      type: 'WAREHOUSE_STOCK_UPDATE',
      organisationId: 'ORG-APSDMA',
      actorRole: 'DISPATCHER',
      baseVersionTimestamp: '2025-01-01T00:00:00.000Z',
      payload: {
        warehouseId: 'WH-CENTRAL',
        supplyKey: 'medicalKits',
        delta: 15,
      },
    });
    const applyDelta = syncOfflineMutationsInStore({
      mutations: [staleMutation2],
      resolutionOverrides: { [staleMutation2.id]: 'APPLY_CLIENT_DELTA' },
    });
    expect(applyDelta.results[0].outcome).toBe('APPLIED');
    expect(getWorldState().warehouses.find((w) => w.id === 'WH-CENTRAL')!.stock.medicalKits).toBe(
      serverStockAfterAdj + 15,
    );
  });
});

describe('Last-Mile Delivery Proof, QR/OTP, Partial Delivery & Failure Reassessment', () => {
  beforeEach(() => {
    resetWorldState();
  });

  it('generates deterministic 6-digit handover OTPs and 21x21 QR matrices', () => {
    const otp1 = generateHandoverOtp('ORD-2601');
    const otp2 = generateHandoverOtp('ORD-2601');
    expect(otp1).toBe(otp2);
    expect(otp1).toMatch(/^\d{6}$/);

    const matrix = generateQrMatrix(`RELIEFMESH:ORD-2601:${otp1}`);
    expect(matrix).toHaveLength(21);
    expect(matrix[0]).toHaveLength(21);
  });

  it('rejects invalid handover OTP and confirms valid OTP delivery', () => {
    const order = getWorldState().orders[0];
    const validOtp = order.handoverOtp || generateHandoverOtp(order.id);

    const bad = recordDeliveryProofInStore({
      orderId: order.id,
      action: 'CONFIRM_FULL',
      otpCode: '000000',
      confirmationMethod: 'OTP_CODE',
      actorRef: 'Camp Officer Ravi',
      actorRole: 'FIELD_OFFICER',
    });
    expect(bad.ok).toBe(false);
    expect(bad.statusCode).toBe(400);

    const good = recordDeliveryProofInStore({
      orderId: order.id,
      action: 'CONFIRM_FULL',
      otpCode: validOtp,
      confirmationMethod: 'QR_SCAN',
      actorRef: 'Camp Officer Ravi',
      actorRole: 'FIELD_OFFICER',
    });
    expect(good.ok).toBe(true);
    expect(good.order?.deliveryStage).toBe('DELIVERED');
    expect(good.order?.rerouteStatus).toBe('DELIVERED');
  });

  it('records partial delivery and restores exact undelivered shortfall to camp unmetDemand', () => {
    const state = getWorldState();
    const order = state.orders[0];
    const camp = state.camps.find((c) => c.id === order.destinationCampId)!;
    const unmetBefore = camp.unmetDemand.medicalKits;
    const validOtp = order.handoverOtp || generateHandoverOtp(order.id);

    const deliveredMed = Math.floor(order.cargo.medicalKits / 2);
    const shortfallMed = order.cargo.medicalKits - deliveredMed;

    const partial = recordDeliveryProofInStore({
      orderId: order.id,
      action: 'CONFIRM_PARTIAL',
      otpCode: validOtp,
      confirmationMethod: 'OTP_CODE',
      deliveredCargo: {
        medicalKits: deliveredMed,
        drinkingWaterL: order.cargo.drinkingWaterL,
        foodPacks: order.cargo.foodPacks,
        powerGenerators: order.cargo.powerGenerators,
      },
      actorRef: 'Camp Officer Meera',
      actorRole: 'FIELD_OFFICER',
    });

    expect(partial.ok).toBe(true);
    expect(partial.order?.deliveryStage).toBe('PARTIALLY_DELIVERED');
    const campAfter = getWorldState().camps.find((c) => c.id === order.destinationCampId)!;
    expect(campAfter.unmetDemand.medicalKits).toBe(unmetBefore + shortfallMed);
  });

  it('records delivery failure, restores full camp demand, and triggers Coordinator reassessment', () => {
    const state = getWorldState();
    const order = state.orders[0];
    const campBefore = state.camps.find((c) => c.id === order.destinationCampId)!.unmetDemand.medicalKits;

    const failed = recordDeliveryProofInStore({
      orderId: order.id,
      action: 'REPORT_FAILURE',
      failureReason: 'ROAD_BLOCKED',
      actorRef: 'Driver Unit-01',
      actorRole: 'FIELD_OFFICER',
      note: 'Bridge washed out 1.2km before shelter.',
    });

    expect(failed.ok).toBe(true);
    expect(failed.order?.deliveryStage).toBe('DELIVERY_FAILED');
    const updated = getWorldState();
    const campAfter = updated.camps.find((c) => c.id === order.destinationCampId)!;
    expect(campAfter.unmetDemand.medicalKits).toBe(campBefore + order.cargo.medicalKits);
    expect(updated.agentFeed[0].headline).toContain('Reassessment Triggered');
  });
});
