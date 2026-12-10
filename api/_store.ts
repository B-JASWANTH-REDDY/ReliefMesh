import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { createInitialSimulationState, SCENARIO_HAZARDS } from '../src/data/initialState.ts';
import { findSafestShortestPath } from '../src/services/routeEngine.ts';
import {
  deductWarehouseStock,
  evaluateWarehouseStatus,
  hasSufficientStock,
} from '../src/services/stockAllocator.ts';
import { evaluateDispatchSafety } from '../src/services/decisionSafetyGuard.ts';
import { haversineDistanceKm } from '../src/services/geoUtils.ts';
import { generateHandoverOtp } from '../src/services/qrMatrix.ts';
import {
  countTotalSupplyUnits,
  type AgentMessage,
  type AllocationPolicy,
  type AuditLogEntry,
  type CapAlertParsed,
  type DecisionReplayRecord,
  type DeliveryCheckpoint,
  type DeliveryConfirmation,
  type DeliveryFailureReason,
  type DeliveryStage,
  type DispatchProposal,
  type EvidenceRecord,
  type FieldReportCategory,
  type IncidentType,
  type LatLngTuple,
  type OperationalReport,
  type OperatorFeedbackCategory,
  type OperatorFeedbackRecord,
  type OperatorRole,
  type QueuedMutation,
  type ReliefOrder,
  type ResourceOffer,
  type SimulationState,
  type SupplyKey,
  type SupplyStock,
  type SyncConflict,
  type SyncEventRecord,
  type WarehouseStatus,
} from '../src/types/domain.ts';

const STATE_FILE = path.resolve(process.cwd(), '.reliefmesh-v2-state.json');

const rateLimitBuckets = new Map<string, number[]>();
const processedIdempotencyKeys = new Set<string>();

export function checkRateLimit(
  req: IncomingMessage,
  bucketName: string,
  maxRequests = 40,
  windowMs = 60_000,
): { allowed: boolean; retryAfterSec: number } {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0])?.trim() ||
    req.socket?.remoteAddress ||
    'local';
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  const timestamps = (rateLimitBuckets.get(key) ?? []).filter((t) => now - t < windowMs);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateLimitBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

function hydrateDefaults(parsed: SimulationState): SimulationState {
  const seed = createInitialSimulationState();
  return {
    ...seed,
    ...parsed,
    dataSources: parsed.dataSources ?? seed.dataSources,
    evidenceRecords: parsed.evidenceRecords ?? seed.evidenceRecords,
    allocationPolicy: parsed.allocationPolicy ?? seed.allocationPolicy,
    organisations: parsed.organisations ?? seed.organisations,
    resourceOffers: parsed.resourceOffers ?? seed.resourceOffers,
    inventoryReservations: parsed.inventoryReservations ?? seed.inventoryReservations,
    operationalReports: parsed.operationalReports ?? seed.operationalReports,
    reportVerifications: parsed.reportVerifications ?? seed.reportVerifications,
    syncEvents: parsed.syncEvents ?? [],
    decisionReplays: parsed.decisionReplays ?? seed.decisionReplays,
    operatorFeedback: parsed.operatorFeedback ?? [],
    capAlerts: parsed.capAlerts ?? [],
    lastCoordinationTiming: parsed.lastCoordinationTiming ?? seed.lastCoordinationTiming,
  };
}

let worldState: SimulationState = loadStateFromDisk();

function loadStateFromDisk(): SimulationState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as SimulationState;
      if (
        parsed &&
        Array.isArray(parsed.warehouses) &&
        Array.isArray(parsed.roadSegments) &&
        Array.isArray(parsed.auditLogs) &&
        parsed.kpis?.threatLevel
      ) {
        return hydrateDefaults(parsed);
      }
    }
  } catch {
    // Fall back to fresh seeded state
  }
  return createInitialSimulationState();
}

export function persistWorldState(): void {
  worldState.lastSyncedAt = new Date().toISOString();
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(worldState, null, 2), 'utf-8');
  } catch {
    // Serverless environments outside /tmp are read-only; in-memory state remains active
  }
}

export function getWorldState(): SimulationState {
  return worldState;
}

export function resetWorldState(): SimulationState {
  worldState = createInitialSimulationState();
  processedIdempotencyKeys.clear();
  try {
    if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  } catch {
    // ignore
  }
  persistWorldState();
  return worldState;
}

function recordAudit(
  orderId: string,
  actor: string,
  actorRole: OperatorRole,
  action: string,
  details: string,
): void {
  const entry: AuditLogEntry = {
    id: `AUD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
    timestamp: new Date().toISOString(),
    orderId,
    actor,
    actorRole,
    action,
    details,
  };
  worldState.auditLogs.unshift(entry);
  if (worldState.auditLogs.length > 150) {
    worldState.auditLogs = worldState.auditLogs.slice(0, 150);
  }
}

function appendEvidence(ev: EvidenceRecord): void {
  worldState.evidenceRecords = [ev, ...(worldState.evidenceRecords ?? [])].slice(0, 80);
}

export function recomputeThreatLevel(): void {
  const activeSevere = worldState.hazards.filter(
    (h) => h.active && (h.severity === 'CRITICAL' || h.severity === 'SEVERE'),
  ).length;
  const offlineWarehouses = worldState.warehouses.filter((w) => w.status === 'OFFLINE').length;
  const blockedTrucks = worldState.trucks.filter((t) => t.status === 'BLOCKED').length;

  if (blockedTrucks > 0 || activeSevere >= 2 || (activeSevere >= 1 && offlineWarehouses >= 1)) {
    worldState.kpis.threatLevel = 'CRITICAL';
  } else if (activeSevere >= 1 || offlineWarehouses >= 1) {
    worldState.kpis.threatLevel = 'SEVERE';
  } else if (worldState.hazards.some((h) => h.active)) {
    worldState.kpis.threatLevel = 'ELEVATED';
  } else {
    worldState.kpis.threatLevel = 'ELEVATED';
  }
}

function canMutateInventory(role: OperatorRole): boolean {
  return (
    role === 'PLATFORM_ADMIN' ||
    role === 'ORGANISATION_ADMIN' ||
    role === 'ADMIN' ||
    role === 'DISPATCHER' ||
    role === 'SUPPLIER'
  );
}

export function toggleWarehouseInStore(
  warehouseId: string,
  operatorRole: OperatorRole,
  desired?: 'ONLINE' | 'OFFLINE',
): { ok: boolean; error?: string; state: SimulationState } {
  if (!canMutateInventory(operatorRole)) {
    return { ok: false, error: `${operatorRole} role cannot modify warehouse availability.`, state: worldState };
  }
  const wh = worldState.warehouses.find((w) => w.id === warehouseId);
  if (!wh) return { ok: false, error: 'Warehouse not found.', state: worldState };

  const base: WarehouseStatus = desired ?? (wh.status === 'OFFLINE' ? 'ONLINE' : 'OFFLINE');
  wh.status =
    base === 'OFFLINE' ? 'OFFLINE' : evaluateWarehouseStatus(wh.stock, wh.capacity, 'ONLINE');
  wh.lastUpdated = new Date().toISOString();

  recordAudit(
    'SYSTEM',
    `Operator (${operatorRole})`,
    operatorRole,
    'WAREHOUSE_STATUS_CHANGED',
    `${wh.name} (${wh.id}) set to ${wh.status}.`,
  );
  recomputeThreatLevel();
  persistWorldState();
  return { ok: true, state: worldState };
}

export function adjustStockInStore(
  warehouseId: string,
  supplyKey: SupplyKey,
  delta: number,
  operatorRole: OperatorRole,
): { ok: boolean; error?: string; state: SimulationState } {
  if (!canMutateInventory(operatorRole)) {
    return { ok: false, error: `${operatorRole} role cannot adjust inventory.`, state: worldState };
  }
  const wh = worldState.warehouses.find((w) => w.id === warehouseId);
  if (!wh) return { ok: false, error: 'Warehouse not found.', state: worldState };

  const nextVal = wh.stock[supplyKey] + delta;
  if (nextVal < wh.reservedStock[supplyKey]) {
    return {
      ok: false,
      error: 'Cannot reduce stock below existing active reservations.',
      state: worldState,
    };
  }

  wh.stock[supplyKey] = Math.min(wh.capacity[supplyKey], Math.max(0, nextVal));
  wh.status = evaluateWarehouseStatus(wh.stock, wh.capacity, wh.status);
  wh.lastUpdated = new Date().toISOString();

  recordAudit(
    'SYSTEM',
    `Operator (${operatorRole})`,
    operatorRole,
    'INVENTORY_ADJUSTED',
    `${wh.id} ${supplyKey} adjusted by ${delta >= 0 ? `+${delta}` : delta} → ${wh.stock[supplyKey]}.`,
  );
  persistWorldState();
  return { ok: true, state: worldState };
}

export function applyDisasterEventInStore(
  incidentType: Exclude<IncidentType, 'MANUAL_DISPATCH'>,
  customWarehouseId?: string,
): { incidentTitle: string; affectedTruckId: string } {
  const nowIso = new Date().toISOString();

  if (incidentType === 'FLASH_FLOOD') {
    const existing = worldState.hazards.find((h) => h.id === SCENARIO_HAZARDS.FLASH_FLOOD.id);
    if (!existing) {
      worldState.hazards.push({
        ...SCENARIO_HAZARDS.FLASH_FLOOD,
        startedAt: nowIso,
        detectedAt: nowIso,
      });
    } else {
      existing.active = true;
      existing.detectedAt = nowIso;
    }

    const road = worldState.roadSegments.find((s) => s.id === 'ROAD-04');
    if (road) road.blocked = true;

    const truck = worldState.trucks.find((t) => t.id === 'TRK-01') ?? worldState.trucks[0];
    truck.status = 'BLOCKED';
    truck.currentCoords = [16.501, 80.644];
    truck.blockedRouteWaypoints = [
      [16.498, 80.654],
      [16.504, 80.630],
      [16.506, 80.606],
    ];
    truck.etaMinutes = 48;
    truck.lastNote = 'Halted east of Krishna North Bank floodwater (4.6 ft).';
    worldState.activeIncidentTitle = 'Flash Flood Surge — Krishna North Bank (Bandar Rd West)';

    appendEvidence({
      id: `EV-HAZ-FLOOD-${Date.now().toString().slice(-4)}`,
      title: 'Simulated Flash Flood Polygon — Krishna North Bank',
      summary: '4.6 ft simulated inundation across Bandar Rd West (ROAD-04).',
      sourceId: 'SRC-SIM-ENGINE',
      sourceOrganisation: 'ReliefMesh Demonstration Sandbox',
      sourceType: 'SIMULATED',
      observedAt: nowIso,
      receivedAt: nowIso,
      lastVerifiedAt: nowIso,
      expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      freshnessPolicyMinutes: 20,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: ['HAZ-FLOOD-01', 'ROAD-04'],
      coords: [16.504, 80.63],
      relatedEntityId: 'HAZ-FLOOD-01',
      limitations: ['Simulated crisis trigger for operational exercise — not a live government warning.'],
    });

    recomputeThreatLevel();
    persistWorldState();
    return { incidentTitle: worldState.activeIncidentTitle, affectedTruckId: truck.id };
  }

  if (incidentType === 'WAREHOUSE_OUTAGE') {
    const targetId = customWarehouseId || 'WH-CENTRAL';
    const wh = worldState.warehouses.find((w) => w.id === targetId) ?? worldState.warehouses[1];
    wh.status = 'OFFLINE';
    wh.lastUpdated = nowIso;

    const truck = worldState.trucks.find((t) => t.id === 'TRK-02') ?? worldState.trucks[1];
    truck.status = 'BLOCKED';
    truck.currentCoords = [16.502, 80.656];
    truck.blockedRouteWaypoints = [...truck.routeWaypoints];
    truck.etaMinutes = 52;
    truck.lastNote = `${wh.name} offline; cold-chain dock power severed.`;
    worldState.activeIncidentTitle = `Warehouse Power Outage — ${wh.name}`;

    appendEvidence({
      id: `EV-OUTAGE-${Date.now().toString().slice(-4)}`,
      title: `Simulated Warehouse Outage — ${wh.name}`,
      summary: `${wh.id} marked OFFLINE following simulated power loss.`,
      sourceId: 'SRC-WAREHOUSE-SUB',
      sourceOrganisation: 'Regional Logistics Hubs (Simulated)',
      sourceType: 'SIMULATED',
      observedAt: nowIso,
      receivedAt: nowIso,
      lastVerifiedAt: nowIso,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      freshnessPolicyMinutes: 30,
      verificationStatus: 'VERIFIED',
      dataQuality: 'HIGH',
      evidenceRefs: [wh.id],
      coords: wh.coords,
      relatedEntityId: wh.id,
      limitations: ['Simulated facility outage trigger.'],
    });

    recomputeThreatLevel();
    persistWorldState();
    return { incidentTitle: worldState.activeIncidentTitle, affectedTruckId: truck.id };
  }

  // BRIDGE_COLLAPSE
  const existing = worldState.hazards.find((h) => h.id === SCENARIO_HAZARDS.BRIDGE_COLLAPSE.id);
  if (!existing) {
    worldState.hazards.push({
      ...SCENARIO_HAZARDS.BRIDGE_COLLAPSE,
      startedAt: nowIso,
      detectedAt: nowIso,
    });
  } else {
    existing.active = true;
    existing.detectedAt = nowIso;
  }

  const bridge = worldState.roadSegments.find((s) => s.id === 'ROAD-09');
  if (bridge) bridge.blocked = true;

  const truck = worldState.trucks.find((t) => t.id === 'TRK-03') ?? worldState.trucks[2];
  truck.status = 'BLOCKED';
  truck.currentCoords = [16.476, 80.616];
  truck.blockedRouteWaypoints = [
    [16.438, 80.588],
    [16.476, 80.616],
    [16.487, 80.634],
    [16.498, 80.654],
    [16.491, 80.674],
    [16.493, 80.696],
  ];
  truck.etaMinutes = 59;
  truck.lastNote = 'Kanaka Durga Varadhi closed; staged at Tadepalli South Bank.';
  worldState.activeIncidentTitle = 'Bridge Collapse — Kanaka Durga Varadhi (ROAD-09)';

  appendEvidence({
    id: `EV-HAZ-BRIDGE-${Date.now().toString().slice(-4)}`,
    title: 'Simulated Structural Bridge Closure — Kanaka Durga Varadhi',
    summary: 'ROAD-09 river crossing closed following simulated pier scour alert.',
    sourceId: 'SRC-SIM-ENGINE',
    sourceOrganisation: 'ReliefMesh Demonstration Sandbox',
    sourceType: 'SIMULATED',
    observedAt: nowIso,
    receivedAt: nowIso,
    lastVerifiedAt: nowIso,
    expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    freshnessPolicyMinutes: 20,
    verificationStatus: 'VERIFIED',
    dataQuality: 'HIGH',
    evidenceRefs: ['HAZ-BRIDGE-01', 'ROAD-09'],
    coords: [16.487, 80.634],
    relatedEntityId: 'HAZ-BRIDGE-01',
    limitations: ['Simulated structural closure trigger.'],
  });

  recomputeThreatLevel();
  persistWorldState();
  return { incidentTitle: worldState.activeIncidentTitle, affectedTruckId: truck.id };
}

export function appendAgentMessageInStore(message: AgentMessage): void {
  worldState.agentFeed.unshift(message);
  if (worldState.agentFeed.length > 48) {
    worldState.agentFeed = worldState.agentFeed.slice(0, 48);
  }
  persistWorldState();
}

export function setPendingProposalInStore(proposal: DispatchProposal | null): void {
  worldState.pendingProposal = proposal;
  persistWorldState();
}

export function recordDecisionReplayInStore(replay: DecisionReplayRecord): void {
  worldState.decisionReplays = [replay, ...(worldState.decisionReplays ?? [])].slice(0, 40);
  worldState.lastCoordinationTiming = {
    orderId: replay.orderId,
    manualBaselineMins: 42,
    aiResponseSeconds: Math.max(0.4, Number((replay.coordinationDurationMs / 1000).toFixed(2))),
    completedAt: replay.createdAt,
  };
  persistWorldState();
}

/**
 * Atomic approval/override transition with Independent Deterministic Safety Governor,
 * operator RBAC, idempotency protection, live stock re-check, atomic reservations,
 * and mandatory route safety re-verification.
 */
export function resolveProposalInStore(params: {
  proposalId: string;
  idempotencyKey?: string;
  decision: 'APPROVE' | 'OVERRIDE' | 'CANCEL';
  operatorRole: OperatorRole;
  organisationId?: string;
  overrideWarehouseId?: string;
  overrideTruckId?: string;
  note?: string;
}): { ok: boolean; statusCode: number; error?: string; state: SimulationState; order: ReliefOrder | null } {
  const {
    proposalId,
    idempotencyKey,
    decision,
    operatorRole,
    organisationId = 'ORG-APSDMA',
    overrideWarehouseId,
    overrideTruckId,
    note,
  } = params;

  const canApprove =
    operatorRole === 'PLATFORM_ADMIN' ||
    operatorRole === 'ORGANISATION_ADMIN' ||
    operatorRole === 'ADMIN' ||
    operatorRole === 'DISPATCHER';

  if (!canApprove) {
    return {
      ok: false,
      statusCode: 403,
      error: `${operatorRole} role cannot approve or override dispatches. Switch to Dispatcher or Admin.`,
      state: worldState,
      order: null,
    };
  }

  const keyToCheck = idempotencyKey || proposalId;
  if (processedIdempotencyKeys.has(keyToCheck)) {
    return {
      ok: false,
      statusCode: 409,
      error: 'Duplicate approval rejected: this proposal has already been processed.',
      state: worldState,
      order: null,
    };
  }

  const proposal = worldState.pendingProposal;
  if (!proposal || proposal.id !== proposalId) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Pending proposal not found or already resolved.',
      state: worldState,
      order: null,
    };
  }

  const orderNumber = 2603 + worldState.orders.length;
  const orderId = `ORD-${orderNumber}`;
  const orderUuid = `33333333-3333-4333-8333-${String(Date.now()).slice(-12).padStart(12, '0')}`;
  const nowIso = new Date().toISOString();

  // CANCEL decision
  if (decision === 'CANCEL') {
    processedIdempotencyKeys.add(keyToCheck);
    const cancelledOrder: ReliefOrder = {
      id: orderId,
      uuid: orderUuid,
      timestamp: nowIso,
      incidentType: proposal.incidentType,
      originWarehouseId: proposal.originWarehouseId,
      originWarehouseName: proposal.originWarehouseName,
      destinationCampId: proposal.destinationCampId,
      destinationCampName: proposal.destinationCampName,
      truckId: proposal.truckId,
      truckCallsign: proposal.truckCallsign,
      cargo: { ...proposal.cargo },
      rerouteStatus: 'CANCELLED',
      etaMinutes: 0,
      routeDistanceKm: proposal.alternativeDistanceKm,
      distanceDeltaKm: proposal.distanceDeltaKm,
      corridorName: 'Cancelled by Operator',
      justification: proposal.justification,
      explainable: proposal.explainable,
      approver: `Operator (${operatorRole})`,
      modelUsed: proposal.modelUsed,
      mode: proposal.mode,
      overrideNote: (note || 'Proposal cancelled during review.').trim(),
      organisationId,
      deliveryStage: 'RETURNED',
      evidenceIds: proposal.evidenceIds,
      replayId: proposal.replayId,
    };
    worldState.orders.unshift(cancelledOrder);
    const matchingReplay = (worldState.decisionReplays ?? []).find((r) => r.id === proposal.replayId);
    if (matchingReplay) {
      matchingReplay.finalDecision = 'CANCELLED';
      matchingReplay.orderId = orderId;
      matchingReplay.resolvedAt = nowIso;
      matchingReplay.executionResult = 'Cancelled by human operator during review.';
    }
    recordAudit(orderId, `Operator (${operatorRole})`, operatorRole, 'ORDER_CANCELLED', cancelledOrder.overrideNote ?? '');
    worldState.pendingProposal = null;
    worldState.activeIncidentTitle = null;
    recomputeThreatLevel();
    persistWorldState();
    return { ok: true, statusCode: 200, state: worldState, order: cancelledOrder };
  }

  // Resolve target warehouse & truck (supports controlled Override with alternate hub/truck)
  const selectedWarehouseId =
    decision === 'OVERRIDE' && overrideWarehouseId
      ? overrideWarehouseId
      : proposal.originWarehouseId;
  const selectedTruckId =
    decision === 'OVERRIDE' && overrideTruckId ? overrideTruckId : proposal.truckId;

  const warehouse = worldState.warehouses.find((w) => w.id === selectedWarehouseId);
  const camp = worldState.camps.find((c) => c.id === proposal.destinationCampId);
  const truck = worldState.trucks.find((t) => t.id === selectedTruckId);

  if (!warehouse || !camp || !truck) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Selected warehouse, truck, or relief camp is invalid.',
      state: worldState,
      order: null,
    };
  }

  // Re-verify warehouse availability & stock atomically before committing
  if (warehouse.status === 'OFFLINE') {
    return {
      ok: false,
      statusCode: 409,
      error: `${warehouse.name} is OFFLINE and cannot fulfill this order.`,
      state: worldState,
      order: null,
    };
  }

  if (!hasSufficientStock(warehouse, proposal.cargo)) {
    return {
      ok: false,
      statusCode: 409,
      error: `${warehouse.name} does not have sufficient unreserved stock for this payload.`,
      state: worldState,
      order: null,
    };
  }

  // Re-verify safe Dijkstra route against ALL active hazards (never allow unsafe override!)
  const verifiedRoute = findSafestShortestPath({
    startNodeId: warehouse.nodeId,
    endNodeId: camp.nodeId,
    nodes: worldState.roadNodes,
    segments: worldState.roadSegments,
    hazards: worldState.hazards,
    avgSpeedKmh: truck.speedKmh,
  });

  if (verifiedRoute.status === 'NO_SAFE_ROUTE') {
    return {
      ok: false,
      statusCode: 422,
      error: `Safety rejection: no hazard-free corridor exists from ${warehouse.name} to ${camp.name}.`,
      state: worldState,
      order: null,
    };
  }

  // Mandatory Independent Deterministic Safety Governor pre-execution gate
  const candidateProposal: DispatchProposal = {
    ...proposal,
    originWarehouseId: warehouse.id,
    originWarehouseName: warehouse.name,
    truckId: truck.id,
    truckCallsign: truck.callsign,
    detourWaypoints: verifiedRoute.waypoints,
    detourRoadIds: verifiedRoute.roadIds,
    routeStatus: 'SAFE_DETOUR',
  };

  const safetyEval = evaluateDispatchSafety({
    state: worldState,
    proposal: candidateProposal,
    operatorRole,
    organisationId,
  });

  if (safetyEval.verdict === 'BLOCKED') {
    return {
      ok: false,
      statusCode: 422,
      error: `Safety Governor BLOCKED execution: ${safetyEval.blockingReasons.join(' | ')}`,
      state: worldState,
      order: null,
    };
  }

  // Commit atomic inventory deduction, reservation, fleet reroute, KPIs, and audit log
  processedIdempotencyKeys.add(keyToCheck);

  warehouse.stock = deductWarehouseStock(warehouse.stock, proposal.cargo);
  warehouse.status = evaluateWarehouseStatus(warehouse.stock, warehouse.capacity, warehouse.status);
  warehouse.lastUpdated = nowIso;

  worldState.inventoryReservations = [
    {
      id: `RES-${orderId}`,
      idempotencyKey: keyToCheck,
      orderId,
      warehouseId: warehouse.id,
      organisationId,
      cargo: { ...proposal.cargo },
      status: 'COMMITTED' as const,
      createdAt: nowIso,
    },
    ...(worldState.inventoryReservations ?? []),
  ].slice(0, 60);

  camp.delivered = {
    medicalKits: camp.delivered.medicalKits + proposal.cargo.medicalKits,
    drinkingWaterL: camp.delivered.drinkingWaterL + proposal.cargo.drinkingWaterL,
    foodPacks: camp.delivered.foodPacks + proposal.cargo.foodPacks,
    powerGenerators: camp.delivered.powerGenerators + proposal.cargo.powerGenerators,
  };
  camp.unmetDemand = deductWarehouseStock(camp.unmetDemand, proposal.cargo);

  if (!truck.blockedRouteWaypoints && proposal.blockedWaypoints) {
    truck.blockedRouteWaypoints = proposal.blockedWaypoints;
  }
  truck.originWarehouseId = warehouse.id;
  truck.destinationCampId = camp.id;
  truck.routeWaypoints = verifiedRoute.waypoints;
  truck.routeRoadIds = verifiedRoute.roadIds;
  truck.currentCoords = verifiedRoute.waypoints[0];
  truck.cargo = { ...proposal.cargo };
  truck.etaMinutes = verifiedRoute.etaMinutes;
  truck.status = 'REROUTED';
  truck.progress = 0.04;
  truck.lastNote =
    decision === 'OVERRIDE'
      ? `Controlled override approved: ${warehouse.name} → ${camp.name}`
      : `Approved AI detour: ${warehouse.name} → ${camp.name}`;

  const handoverOtp = generateHandoverOtp(orderId);
  const initialCheckpoints: DeliveryCheckpoint[] = [
    {
      id: `CHK-${orderId}-1`,
      orderId,
      stage: 'APPROVED',
      timestamp: nowIso,
      locationLabel: `${warehouse.name} Dispatch Control`,
      coords: warehouse.coords,
      recordedBy: `Operator (${operatorRole})`,
      note: `Safety Governor verdict: ${safetyEval.verdict}`,
    },
    {
      id: `CHK-${orderId}-2`,
      orderId,
      stage: 'STOCK_RESERVED',
      timestamp: nowIso,
      locationLabel: `${warehouse.name} Loading Bay`,
      coords: warehouse.coords,
      recordedBy: truck.callsign,
      note: `Handover OTP ${handoverOtp} issued for receiving officer.`,
    },
  ];

  const order: ReliefOrder = {
    id: orderId,
    uuid: orderUuid,
    timestamp: proposal.createdAt || nowIso,
    approvedAt: nowIso,
    incidentType: proposal.incidentType,
    originWarehouseId: warehouse.id,
    originWarehouseName: warehouse.name,
    destinationCampId: camp.id,
    destinationCampName: camp.name,
    truckId: truck.id,
    truckCallsign: truck.callsign,
    cargo: { ...proposal.cargo },
    rerouteStatus: decision === 'OVERRIDE' ? 'OVERRIDDEN' : 'REROUTED',
    etaMinutes: verifiedRoute.etaMinutes,
    routeDistanceKm: verifiedRoute.distanceKm,
    distanceDeltaKm: proposal.distanceDeltaKm,
    corridorName: verifiedRoute.corridorName,
    justification: proposal.justification,
    explainable: proposal.explainable,
    approver: `Operator (${operatorRole})`,
    modelUsed: proposal.modelUsed,
    mode: proposal.mode,
    overrideNote:
      decision === 'OVERRIDE'
        ? (note || 'Controlled alternate hub/vehicle override verified safe.').trim()
        : undefined,
    organisationId,
    deliveryStage: 'IN_TRANSIT',
    handoverOtp,
    deliveryCheckpoints: initialCheckpoints,
    deliveryConfirmations: [],
    safetyEvaluation: safetyEval,
    evidenceIds: proposal.evidenceIds,
    coordinationDurationMs: proposal.coordinationDurationMs,
    replayId: proposal.replayId,
  };
  worldState.orders.unshift(order);

  const matchingReplay = (worldState.decisionReplays ?? []).find((r) => r.id === proposal.replayId);
  if (matchingReplay) {
    matchingReplay.finalDecision = decision === 'OVERRIDE' ? 'OVERRIDDEN' : 'APPROVED';
    matchingReplay.orderId = order.id;
    matchingReplay.resolvedAt = nowIso;
    matchingReplay.safetyEvaluation = safetyEval;
    if (decision === 'OVERRIDE') {
      matchingReplay.humanChanges.push(
        `Override warehouse=${warehouse.id}, truck=${truck.id}${note ? ` (${note})` : ''}`,
      );
    }
    matchingReplay.executionResult = `Dispatched ${truck.callsign} via ${verifiedRoute.corridorName}; OTP handover code ${handoverOtp} issued.`;
  }

  worldState.lastCoordinationTiming = {
    orderId: order.id,
    manualBaselineMins: 42,
    aiResponseSeconds: Math.max(0.4, Number(((proposal.coordinationDurationMs ?? 2400) / 1000).toFixed(2))),
    completedAt: nowIso,
  };

  worldState.kpis.suppliesDelivered += countTotalSupplyUnits(proposal.cargo);
  worldState.kpis.activeReroutes += 1;
  worldState.kpis.timeSavedMins += proposal.timeSavedMinutes;
  worldState.kpis.livesReached += proposal.livesImpacted;

  recordAudit(
    order.id,
    `Operator (${operatorRole})`,
    operatorRole,
    decision === 'OVERRIDE' ? 'CONTROLLED_OVERRIDE_EXECUTED' : 'ORDER_APPROVED_EXECUTED',
    `${truck.id} dispatched from ${warehouse.name} → ${camp.name} via ${verifiedRoute.corridorName} (${verifiedRoute.distanceKm} km, ETA ${verifiedRoute.etaMinutes}m, Safety=${safetyEval.verdict}).${order.overrideNote ? ` Note: ${order.overrideNote}` : ''}`,
  );

  worldState.agentFeed.unshift({
    id: `EVT-EXEC-${Date.now()}`,
    incidentId: proposal.incidentId,
    role: 'COORDINATOR',
    agentNumber: '04',
    agentName: 'Dispatch Coordinator Agent',
    status: 'COMPLETED',
    timestamp: nowIso,
    inputSummary: `Operator ${decision} (${operatorRole}) · Safety ${safetyEval.verdict}`,
    headline: `${order.id} ${decision === 'OVERRIDE' ? 'Override Executed' : 'Approved & Active'}`,
    decision: `${truck.id} executing safe path via ${verifiedRoute.corridorName}.`,
    summary: `Stock atomically deducted at ${warehouse.name}, Safety Governor passed (${safetyEval.verdict}), and handover OTP ${handoverOtp} issued.`,
    highlights: [
      `Order ${order.id} committed to audit log`,
      `ETA ${verifiedRoute.etaMinutes}m across ${verifiedRoute.distanceKm} km`,
    ],
    metrics: [
      { label: 'Order', value: order.id },
      { label: 'Safety', value: safetyEval.verdict },
      { label: 'ETA', value: `${verifiedRoute.etaMinutes}m` },
    ],
    modelUsed: proposal.modelUsed,
    mode: proposal.mode,
    relatedOrderId: order.id,
    evidenceIds: proposal.evidenceIds,
  });

  worldState.pendingProposal = null;
  worldState.activeIncidentTitle = null;
  recomputeThreatLevel();
  persistWorldState();

  return { ok: true, statusCode: 200, state: worldState, order };
}

export function markTruckDeliveredInStore(truckId: string): SimulationState {
  const truck = worldState.trucks.find((t) => t.id === truckId);
  if (!truck || truck.status === 'DELIVERED') return worldState;

  const nowIso = new Date().toISOString();
  truck.status = 'DELIVERED';
  truck.progress = 1;
  truck.etaMinutes = 0;
  if (truck.routeWaypoints.length > 0) {
    truck.currentCoords = truck.routeWaypoints[truck.routeWaypoints.length - 1];
  }
  truck.lastNote = 'Payload unloaded at relief camp staging bay.';

  const matchingOrder = worldState.orders.find(
    (o) =>
      o.truckId === truckId &&
      (o.rerouteStatus === 'REROUTED' ||
        o.rerouteStatus === 'APPROVED' ||
        o.rerouteStatus === 'OVERRIDDEN' ||
        o.rerouteStatus === 'IN_TRANSIT'),
  );
  if (matchingOrder) {
    matchingOrder.rerouteStatus = 'DELIVERED';
    matchingOrder.deliveryStage = 'DELIVERED';
    matchingOrder.etaMinutes = 0;
    matchingOrder.deliveredAt = nowIso;
    recordAudit(
      matchingOrder.id,
      'Fleet Telemetry',
      'ADMIN',
      'ORDER_DELIVERED',
      `${truck.callsign} (${truck.id}) delivered relief cargo to ${matchingOrder.destinationCampName}.`,
    );
  }

  recomputeThreatLevel();
  persistWorldState();
  return worldState;
}

/**
 * Last-Mile Delivery Proof: checkpoints, QR/OTP handover, partial deliveries,
 * and failed delivery reporting with automatic reassessment trigger.
 */
export function recordDeliveryProofInStore(params: {
  orderId: string;
  action: 'CHECKPOINT' | 'CONFIRM_FULL' | 'CONFIRM_PARTIAL' | 'REPORT_FAILURE';
  otpCode?: string;
  confirmationMethod?: 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED';
  deliveredCargo?: SupplyStock;
  failureReason?: DeliveryFailureReason;
  stage?: DeliveryStage;
  locationLabel?: string;
  coords?: LatLngTuple;
  actorRef: string;
  actorRole: OperatorRole;
  note?: string;
}): { ok: boolean; statusCode: number; error?: string; state: SimulationState; order?: ReliefOrder } {
  const order = worldState.orders.find((o) => o.id === params.orderId);
  if (!order) {
    return { ok: false, statusCode: 404, error: `Order ${params.orderId} not found.`, state: worldState };
  }

  const nowIso = new Date().toISOString();
  const expectedOtp = order.handoverOtp || generateHandoverOtp(order.id);
  order.handoverOtp = expectedOtp;
  order.deliveryCheckpoints = order.deliveryCheckpoints ?? [];
  order.deliveryConfirmations = order.deliveryConfirmations ?? [];

  if (params.action === 'CHECKPOINT') {
    const nextStage: DeliveryStage = params.stage ?? 'CHECKPOINT_REACHED';
    order.deliveryStage = nextStage;
    order.deliveryCheckpoints.push({
      id: `CHK-${Date.now().toString().slice(-6)}`,
      orderId: order.id,
      stage: nextStage,
      timestamp: nowIso,
      locationLabel: params.locationLabel || order.corridorName,
      coords: params.coords,
      recordedBy: params.actorRef,
      note: params.note,
    });
    recordAudit(order.id, params.actorRef, params.actorRole, 'DELIVERY_CHECKPOINT', `Stage=${nextStage} at ${params.locationLabel || order.corridorName}`);
    persistWorldState();
    return { ok: true, statusCode: 200, state: worldState, order };
  }

  if (params.action === 'CONFIRM_FULL' || params.action === 'CONFIRM_PARTIAL') {
    const method = params.confirmationMethod ?? 'OTP_CODE';
    if (method !== 'OPERATOR_VERIFIED' && params.otpCode?.trim() !== expectedOtp) {
      const failedConf: DeliveryConfirmation = {
        id: `CONF-${Date.now().toString().slice(-6)}`,
        orderId: order.id,
        timestamp: nowIso,
        deliveringVehicleId: order.truckId,
        stage: order.deliveryStage ?? 'IN_TRANSIT',
        confirmedCargo: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
        confirmationMethod: method,
        authorizedOperatorRef: params.actorRef,
        geolocationWithPermission: params.coords,
        verificationResult: 'FAILED_INVALID_OTP',
        note: 'Invalid handover OTP/QR verification code rejected.',
      };
      order.deliveryConfirmations.push(failedConf);
      recordAudit(order.id, params.actorRef, params.actorRole, 'HANDOVER_OTP_REJECTED', 'Mismatched handover OTP/QR token.');
      persistWorldState();
      return {
        ok: false,
        statusCode: 400,
        error: 'Invalid handover OTP / QR token. Delivery proof rejected.',
        state: worldState,
      };
    }

    const isPartial = params.action === 'CONFIRM_PARTIAL';
    const confirmedCargo: SupplyStock =
      isPartial && params.deliveredCargo
        ? {
            medicalKits: Math.min(order.cargo.medicalKits, Math.max(0, params.deliveredCargo.medicalKits)),
            drinkingWaterL: Math.min(order.cargo.drinkingWaterL, Math.max(0, params.deliveredCargo.drinkingWaterL)),
            foodPacks: Math.min(order.cargo.foodPacks, Math.max(0, params.deliveredCargo.foodPacks)),
            powerGenerators: Math.min(order.cargo.powerGenerators, Math.max(0, params.deliveredCargo.powerGenerators)),
          }
        : { ...order.cargo };

    const stage: DeliveryStage = isPartial ? 'PARTIALLY_DELIVERED' : 'DELIVERED';
    order.deliveryStage = stage;
    if (!isPartial) {
      order.rerouteStatus = 'DELIVERED';
      order.etaMinutes = 0;
      order.deliveredAt = nowIso;
      const trk = worldState.trucks.find((t) => t.id === order.truckId);
      if (trk) {
        trk.status = 'DELIVERED';
        trk.progress = 1;
        trk.etaMinutes = 0;
      }
    } else {
      // Restore undelivered remainder back to camp unmetDemand so FairShare/routing reflects exact shortfall
      const camp = worldState.camps.find((c) => c.id === order.destinationCampId);
      if (camp) {
        camp.unmetDemand.medicalKits += Math.max(0, order.cargo.medicalKits - confirmedCargo.medicalKits);
        camp.unmetDemand.drinkingWaterL += Math.max(0, order.cargo.drinkingWaterL - confirmedCargo.drinkingWaterL);
        camp.unmetDemand.foodPacks += Math.max(0, order.cargo.foodPacks - confirmedCargo.foodPacks);
        camp.unmetDemand.powerGenerators += Math.max(0, order.cargo.powerGenerators - confirmedCargo.powerGenerators);
      }
    }

    const conf: DeliveryConfirmation = {
      id: `CONF-${Date.now().toString().slice(-6)}`,
      orderId: order.id,
      timestamp: nowIso,
      deliveringVehicleId: order.truckId,
      stage,
      confirmedCargo,
      confirmationMethod: method,
      authorizedOperatorRef: params.actorRef,
      geolocationWithPermission: params.coords,
      verificationResult: isPartial ? 'PARTIAL_VERIFIED' : 'VERIFIED',
      reassessmentTriggered: isPartial,
      note: params.note || (isPartial ? 'Partial payload confirmed; shortfall returned to unmet camp demand.' : 'Full payload verified via handover proof.'),
    };
    order.deliveryConfirmations.push(conf);
    order.deliveryCheckpoints.push({
      id: `CHK-${Date.now().toString().slice(-6)}`,
      orderId: order.id,
      stage,
      timestamp: nowIso,
      locationLabel: order.destinationCampName,
      coords: params.coords,
      recordedBy: params.actorRef,
      note: conf.note,
    });

    recordAudit(
      order.id,
      params.actorRef,
      params.actorRole,
      isPartial ? 'PARTIAL_DELIVERY_VERIFIED' : 'DELIVERY_PROOF_VERIFIED',
      `Method=${method}; Stage=${stage}.${isPartial ? ' Remaining shortfall re-queued for dispatch.' : ''}`,
    );
    persistWorldState();
    return { ok: true, statusCode: 200, state: worldState, order };
  }

  // REPORT_FAILURE
  order.deliveryStage = 'DELIVERY_FAILED';
  const trk = worldState.trucks.find((t) => t.id === order.truckId);
  if (trk) {
    trk.status = 'BLOCKED';
    trk.lastNote = `Delivery failed (${params.failureReason ?? 'OTHER'}): reassessment triggered.`;
  }
  const camp = worldState.camps.find((c) => c.id === order.destinationCampId);
  if (camp) {
    camp.unmetDemand.medicalKits += order.cargo.medicalKits;
    camp.unmetDemand.drinkingWaterL += order.cargo.drinkingWaterL;
    camp.unmetDemand.foodPacks += order.cargo.foodPacks;
    camp.unmetDemand.powerGenerators += order.cargo.powerGenerators;
  }

  const failConf: DeliveryConfirmation = {
    id: `CONF-${Date.now().toString().slice(-6)}`,
    orderId: order.id,
    timestamp: nowIso,
    deliveringVehicleId: order.truckId,
    stage: 'DELIVERY_FAILED',
    confirmedCargo: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
    confirmationMethod: 'OPERATOR_VERIFIED',
    authorizedOperatorRef: params.actorRef,
    geolocationWithPermission: params.coords,
    verificationResult: 'DELIVERY_FAILED',
    failureReason: params.failureReason ?? 'ROAD_BLOCKED',
    reassessmentTriggered: true,
    note: params.note || 'Delivery failure recorded; unmet camp demand restored and reassessment queued.',
  };
  order.deliveryConfirmations.push(failConf);
  order.deliveryCheckpoints.push({
    id: `CHK-${Date.now().toString().slice(-6)}`,
    orderId: order.id,
    stage: 'DELIVERY_FAILED',
    timestamp: nowIso,
    locationLabel: params.locationLabel || order.corridorName,
    coords: params.coords,
    recordedBy: params.actorRef,
    note: `Failure reason: ${failConf.failureReason}`,
  });

  worldState.agentFeed.unshift({
    id: `EVT-FAIL-${Date.now()}`,
    incidentId: `FAIL-${order.id}`,
    role: 'COORDINATOR',
    agentNumber: '04',
    agentName: 'Dispatch Coordinator Agent',
    status: 'NEEDS_HUMAN_ACTION',
    timestamp: nowIso,
    inputSummary: `Delivery failure reported on ${order.id}`,
    headline: `Reassessment Triggered — ${order.id} Delivery Failed`,
    decision: `Reason: ${failConf.failureReason}. Camp demand restored; re-run 4-agent coordination for alternate dispatch.`,
    summary: `Vehicle ${order.truckCallsign} unable to complete handover at ${order.destinationCampName}.`,
    highlights: [`Failure code: ${failConf.failureReason}`, 'Unmet camp demand restored atomically'],
    metrics: [
      { label: 'Order', value: order.id },
      { label: 'Stage', value: 'FAILED' },
      { label: 'Action', value: 'Reassess' },
    ],
    modelUsed: 'deterministic',
    mode: 'DEMO_MODE',
    relatedOrderId: order.id,
  });

  recordAudit(
    order.id,
    params.actorRef,
    params.actorRole,
    'DELIVERY_FAILED_REASSESSMENT',
    `Reason=${failConf.failureReason}; unmet camp demand restored.`,
  );
  recomputeThreatLevel();
  persistWorldState();
  return { ok: true, statusCode: 200, state: worldState, order };
}

/**
 * Field Report Submission with duplicate proximity detection.
 * Always enters as UNVERIFIED and FIELD_REPORTED — never elevated to an authoritative warning.
 */
export function submitOperationalReportInStore(params: {
  idempotencyKey: string;
  category: FieldReportCategory;
  title: string;
  description: string;
  coords: LatLngTuple;
  locationAccuracyMeters: number;
  organisationId: string;
  reporterRef: string;
}): { ok: boolean; duplicate: boolean; report: OperationalReport; state: SimulationState } {
  const existingKey = (worldState.operationalReports ?? []).find(
    (r) => r.idempotencyKey === params.idempotencyKey,
  );
  if (existingKey) {
    return { ok: true, duplicate: true, report: existingKey, state: worldState };
  }

  const nowIso = new Date().toISOString();
  // Proximity duplicate detection within 0.8 km & same category within last 60 mins
  const nearbyDuplicate = (worldState.operationalReports ?? []).find(
    (r) =>
      r.category === params.category &&
      r.verificationStatus !== 'REJECTED' &&
      haversineDistanceKm(r.coords, params.coords) <= 0.8 &&
      Date.now() - Date.parse(r.observedAt) < 60 * 60_000,
  );

  const reportId = `RPT-${Date.now().toString().slice(-5)}`;
  const evId = `EV-FLD-${Date.now().toString().slice(-5)}`;

  const report: OperationalReport = {
    id: reportId,
    idempotencyKey: params.idempotencyKey,
    category: params.category,
    title: params.title.trim().slice(0, 120),
    description: params.description.trim().slice(0, 400),
    coords: params.coords,
    locationAccuracyMeters: Math.max(5, Math.min(5000, Math.round(params.locationAccuracyMeters))),
    organisationId: params.organisationId,
    reporterRef: params.reporterRef.trim().slice(0, 80),
    sourceType: 'FIELD_REPORTED',
    verificationStatus: 'UNVERIFIED',
    observedAt: nowIso,
    receivedAt: nowIso,
    duplicateOfReportId: nearbyDuplicate?.id,
    corroborationCount: 1,
    evidenceIds: [evId],
  };

  if (nearbyDuplicate) {
    nearbyDuplicate.corroborationCount += 1;
  }

  worldState.operationalReports = [report, ...(worldState.operationalReports ?? [])].slice(0, 60);

  appendEvidence({
    id: evId,
    title: `Field Report (${report.category}): ${report.title}`,
    summary: report.description,
    sourceId: 'SRC-FIELD-PWA',
    sourceOrganisation: report.organisationId,
    sourceType: 'FIELD_REPORTED',
    observedAt: nowIso,
    receivedAt: nowIso,
    lastVerifiedAt: null,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    freshnessPolicyMinutes: 15,
    verificationStatus: 'UNVERIFIED',
    dataQuality: report.locationAccuracyMeters <= 50 ? 'MEDIUM' : 'LOW',
    evidenceRefs: [report.id],
    geographicAccuracyMeters: report.locationAccuracyMeters,
    coords: report.coords,
    relatedEntityId: report.id,
    limitations: [
      'Unverified field submission — cannot be displayed as an authoritative government warning until corroborated or verified.',
    ],
  });

  recordAudit(
    report.id,
    report.reporterRef,
    'FIELD_OFFICER',
    'FIELD_REPORT_SUBMITTED',
    `${report.category}: ${report.title} (UNVERIFIED${nearbyDuplicate ? `, possible duplicate of ${nearbyDuplicate.id}` : ''})`,
  );
  persistWorldState();
  return { ok: true, duplicate: Boolean(nearbyDuplicate), report, state: worldState };
}

export function verifyOperationalReportInStore(params: {
  reportId: string;
  decision: 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  actorRef: string;
  actorRole: OperatorRole;
  note: string;
}): { ok: boolean; statusCode: number; error?: string; state: SimulationState } {
  const allowed =
    params.actorRole === 'PLATFORM_ADMIN' ||
    params.actorRole === 'ORGANISATION_ADMIN' ||
    params.actorRole === 'ADMIN' ||
    params.actorRole === 'DISPATCHER';
  if (!allowed) {
    return { ok: false, statusCode: 403, error: `${params.actorRole} cannot verify field reports.`, state: worldState };
  }

  const report = (worldState.operationalReports ?? []).find((r) => r.id === params.reportId);
  if (!report) {
    return { ok: false, statusCode: 404, error: `Report ${params.reportId} not found.`, state: worldState };
  }

  const nowIso = new Date().toISOString();
  report.verificationStatus = params.decision;
  if (params.decision === 'CORROBORATED' || params.decision === 'VERIFIED') {
    report.corroborationCount += 1;
  }

  // Propagate verification status to linked evidence record
  for (const evId of report.evidenceIds) {
    const ev = (worldState.evidenceRecords ?? []).find((e) => e.id === evId);
    if (ev) {
      ev.verificationStatus = params.decision;
      ev.lastVerifiedAt = nowIso;
      if (params.decision === 'VERIFIED') {
        ev.sourceType = 'OPERATOR_VERIFIED';
        ev.dataQuality = 'HIGH';
      }
    }
  }

  worldState.reportVerifications = [
    {
      id: `VER-${Date.now().toString().slice(-6)}`,
      reportId: report.id,
      actorRef: params.actorRef,
      actorRole: params.actorRole,
      decision: params.decision,
      note: params.note.trim() || `Marked ${params.decision} by ${params.actorRole}.`,
      timestamp: nowIso,
    },
    ...(worldState.reportVerifications ?? []),
  ].slice(0, 80);

  recordAudit(
    report.id,
    params.actorRef,
    params.actorRole,
    `REPORT_${params.decision}`,
    `${report.title} → ${params.decision}. ${params.note}`,
  );
  persistWorldState();
  return { ok: true, statusCode: 200, state: worldState };
}

/**
 * Offline PWA Queue Synchronization with client-generated UUID idempotency keys
 * and explicit conflict detection (NEVER blind last-write-wins for stock/orders).
 */
export function syncOfflineMutationsInStore(params: {
  mutations: QueuedMutation[];
  resolutionOverrides?: Record<string, 'KEEP_SERVER' | 'APPLY_CLIENT_DELTA' | 'DISCARD'>;
}): {
  results: {
    mutationId: string;
    idempotencyKey: string;
    outcome: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT' | 'REJECTED';
    conflict?: SyncConflict;
    message: string;
  }[];
  state: SimulationState;
} {
  const results: {
    mutationId: string;
    idempotencyKey: string;
    outcome: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT' | 'REJECTED';
    conflict?: SyncConflict;
    message: string;
  }[] = [];

  const nowIso = new Date().toISOString();

  for (const mut of params.mutations) {
    const resolution = params.resolutionOverrides?.[mut.id];

    if (resolution === 'KEEP_SERVER' || resolution === 'DISCARD') {
      processedIdempotencyKeys.add(mut.idempotencyKey);
      const evt: SyncEventRecord = {
        id: `SYN-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
        idempotencyKey: mut.idempotencyKey,
        mutationType: mut.type,
        outcome: 'APPLIED',
        timestamp: nowIso,
        details: `Conflict explicitly resolved with ${resolution}.`,
      };
      worldState.syncEvents = [evt, ...(worldState.syncEvents ?? [])].slice(0, 80);
      results.push({
        mutationId: mut.id,
        idempotencyKey: mut.idempotencyKey,
        outcome: 'APPLIED',
        message: `Resolved conflict via ${resolution}.`,
      });
      continue;
    }

    if (processedIdempotencyKeys.has(mut.idempotencyKey)) {
      const evt: SyncEventRecord = {
        id: `SYN-${Date.now().toString().slice(-6)}`,
        idempotencyKey: mut.idempotencyKey,
        mutationType: mut.type,
        outcome: 'DUPLICATE_IGNORED',
        timestamp: nowIso,
        details: `Idempotency key ${mut.idempotencyKey} already applied.`,
      };
      worldState.syncEvents = [evt, ...(worldState.syncEvents ?? [])].slice(0, 80);
      results.push({
        mutationId: mut.id,
        idempotencyKey: mut.idempotencyKey,
        outcome: 'DUPLICATE_IGNORED',
        message: 'Duplicate offline replay safely ignored via idempotency key.',
      });
      continue;
    }

    if (mut.type === 'WAREHOUSE_STOCK_UPDATE') {
      const whId = String(mut.payload.warehouseId ?? '');
      const supplyKey = mut.payload.supplyKey as SupplyKey;
      const delta = Number(mut.payload.delta ?? 0);
      const wh = worldState.warehouses.find((w) => w.id === whId);

      if (!wh || !['medicalKits', 'drinkingWaterL', 'foodPacks', 'powerGenerators'].includes(supplyKey)) {
        results.push({
          mutationId: mut.id,
          idempotencyKey: mut.idempotencyKey,
          outcome: 'REJECTED',
          message: 'Invalid warehouse or supply key in offline stock update.',
        });
        continue;
      }

      // Detect stale base version conflict unless user explicitly chose APPLY_CLIENT_DELTA
      const serverUpdatedMs = Date.parse(wh.lastUpdated);
      const baseVersionMs = mut.baseVersionTimestamp ? Date.parse(mut.baseVersionTimestamp) : Number.NaN;
      const hasVersionConflict =
        Number.isFinite(baseVersionMs) &&
        Number.isFinite(serverUpdatedMs) &&
        serverUpdatedMs > baseVersionMs &&
        resolution !== 'APPLY_CLIENT_DELTA';

      if (hasVersionConflict) {
        const conflict: SyncConflict = {
          conflictId: `CNF-${Date.now().toString().slice(-6)}`,
          mutationId: mut.id,
          entityType: 'WAREHOUSE',
          entityId: wh.id,
          reason: `${wh.name} was updated on the server (${wh.lastUpdated}) after this offline edit was queued (${mut.baseVersionTimestamp}). Explicit operator resolution required.`,
          serverSnapshot: {
            warehouseId: wh.id,
            stock: wh.stock[supplyKey],
            reserved: wh.reservedStock[supplyKey],
            lastUpdated: wh.lastUpdated,
          },
          clientSnapshot: {
            warehouseId: wh.id,
            supplyKey,
            delta,
            baseVersionTimestamp: mut.baseVersionTimestamp,
          },
          detectedAt: nowIso,
        };
        worldState.syncEvents = [
          {
            id: `SYN-${Date.now().toString().slice(-6)}`,
            idempotencyKey: mut.idempotencyKey,
            mutationType: mut.type,
            outcome: 'CONFLICT' as const,
            timestamp: nowIso,
            details: conflict.reason,
          },
          ...(worldState.syncEvents ?? []),
        ].slice(0, 80);
        results.push({
          mutationId: mut.id,
          idempotencyKey: mut.idempotencyKey,
          outcome: 'CONFLICT',
          conflict,
          message: conflict.reason,
        });
        continue;
      }

      const adj = adjustStockInStore(whId, supplyKey, delta, mut.actorRole);
      if (!adj.ok) {
        results.push({
          mutationId: mut.id,
          idempotencyKey: mut.idempotencyKey,
          outcome: 'REJECTED',
          message: adj.error ?? 'Stock adjustment rejected.',
        });
        continue;
      }
      processedIdempotencyKeys.add(mut.idempotencyKey);
      worldState.syncEvents = [
        {
          id: `SYN-${Date.now().toString().slice(-6)}`,
          idempotencyKey: mut.idempotencyKey,
          mutationType: mut.type,
          outcome: 'APPLIED' as const,
          timestamp: nowIso,
          details: `Applied offline stock delta ${delta} to ${wh.id}.${supplyKey}.`,
        },
        ...(worldState.syncEvents ?? []),
      ].slice(0, 80);
      results.push({
        mutationId: mut.id,
        idempotencyKey: mut.idempotencyKey,
        outcome: 'APPLIED',
        message: `Synced stock update to ${wh.name}.`,
      });
      continue;
    }

    if (mut.type === 'ROAD_DAMAGE_REPORT' || mut.type === 'SHELTER_POPULATION_UPDATE' || mut.type === 'EMERGENCY_SUPPLY_REQUEST') {
      const category: FieldReportCategory =
        mut.type === 'ROAD_DAMAGE_REPORT'
          ? ((mut.payload.category as FieldReportCategory) || 'DAMAGED_ROAD')
          : mut.type === 'SHELTER_POPULATION_UPDATE'
            ? 'SHELTER_OVERCROWDING'
            : 'SUPPLY_SHORTAGE';
      const coords: LatLngTuple = Array.isArray(mut.payload.coords) && mut.payload.coords.length === 2
        ? [Number(mut.payload.coords[0]), Number(mut.payload.coords[1])]
        : [16.512, 80.646];
      const submitted = submitOperationalReportInStore({
        idempotencyKey: mut.idempotencyKey,
        category,
        title: String(mut.payload.title || `${mut.type.replace(/_/g, ' ')} (Offline Sync)`),
        description: String(mut.payload.description || 'Submitted offline from Field PWA.'),
        coords,
        locationAccuracyMeters: Number(mut.payload.locationAccuracyMeters ?? 40),
        organisationId: mut.organisationId,
        reporterRef: String(mut.payload.reporterRef || `Field Officer (${mut.organisationId})`),
      });
      processedIdempotencyKeys.add(mut.idempotencyKey);
      worldState.syncEvents = [
        {
          id: `SYN-${Date.now().toString().slice(-6)}`,
          idempotencyKey: mut.idempotencyKey,
          mutationType: mut.type,
          outcome: 'APPLIED' as const,
          timestamp: nowIso,
          details: `Synced offline ${mut.type} as report ${submitted.report.id} (UNVERIFIED).`,
        },
        ...(worldState.syncEvents ?? []),
      ].slice(0, 80);
      results.push({
        mutationId: mut.id,
        idempotencyKey: mut.idempotencyKey,
        outcome: 'APPLIED',
        message: `Synced as report ${submitted.report.id}.`,
      });
      continue;
    }

    if (mut.type === 'DELIVERY_CHECKPOINT' || mut.type === 'DELIVERY_CONFIRMATION') {
      const proofRes = recordDeliveryProofInStore({
        orderId: String(mut.payload.orderId ?? ''),
        action: mut.type === 'DELIVERY_CHECKPOINT' ? 'CHECKPOINT' : ((mut.payload.action as 'CONFIRM_FULL' | 'CONFIRM_PARTIAL' | 'REPORT_FAILURE') || 'CONFIRM_FULL'),
        otpCode: typeof mut.payload.otpCode === 'string' ? mut.payload.otpCode : undefined,
        confirmationMethod: (mut.payload.confirmationMethod as 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED') || 'OTP_CODE',
        stage: (mut.payload.stage as DeliveryStage) || 'CHECKPOINT_REACHED',
        locationLabel: typeof mut.payload.locationLabel === 'string' ? mut.payload.locationLabel : undefined,
        actorRef: String(mut.payload.actorRef || 'Field Driver (Offline Sync)'),
        actorRole: mut.actorRole,
        note: typeof mut.payload.note === 'string' ? mut.payload.note : undefined,
      });
      if (!proofRes.ok) {
        results.push({
          mutationId: mut.id,
          idempotencyKey: mut.idempotencyKey,
          outcome: 'REJECTED',
          message: proofRes.error ?? 'Delivery sync rejected.',
        });
        continue;
      }
      processedIdempotencyKeys.add(mut.idempotencyKey);
      results.push({
        mutationId: mut.id,
        idempotencyKey: mut.idempotencyKey,
        outcome: 'APPLIED',
        message: 'Delivery proof synced.',
      });
    }
  }

  persistWorldState();
  return { results, state: worldState };
}

export function updateAllocationPolicyInStore(
  patch: Partial<AllocationPolicy>,
  operatorRole: OperatorRole,
): { ok: boolean; statusCode: number; error?: string; state: SimulationState } {
  const allowed =
    operatorRole === 'PLATFORM_ADMIN' ||
    operatorRole === 'ORGANISATION_ADMIN' ||
    operatorRole === 'ADMIN' ||
    operatorRole === 'DISPATCHER';
  if (!allowed) {
    return { ok: false, statusCode: 403, error: `${operatorRole} cannot modify FairShare policy.`, state: worldState };
  }
  const current = worldState.allocationPolicy ?? createInitialSimulationState().allocationPolicy!;
  worldState.allocationPolicy = {
    ...current,
    ...patch,
    weights: {
      ...current.weights,
      ...(patch.weights ?? {}),
    },
    updatedAt: new Date().toISOString(),
  };
  recordAudit(
    'SYSTEM',
    `Operator (${operatorRole})`,
    operatorRole,
    'FAIRSHARE_POLICY_UPDATED',
    `Reserve=${worldState.allocationPolicy.regionalReserveRatioPct}%, MaxCampCap=${worldState.allocationPolicy.maxSingleCampConcentrationPct}%, AntiStarvation=${worldState.allocationPolicy.antiStarvationWaitThresholdMins}m`,
  );
  persistWorldState();
  return { ok: true, statusCode: 200, state: worldState };
}

export function createResourceOfferInStore(params: {
  idempotencyKey: string;
  organisationId: string;
  warehouseId: string;
  cargo: SupplyStock;
  transportVehicleCapacity: number;
  note?: string;
  actorRole: OperatorRole;
}): { ok: boolean; statusCode: number; error?: string; offer?: ResourceOffer; state: SimulationState } {
  if (params.actorRole === 'VIEWER') {
    return { ok: false, statusCode: 403, error: 'Viewer role cannot publish partner stock offers.', state: worldState };
  }
  const existing = (worldState.resourceOffers ?? []).find((o) => o.idempotencyKey === params.idempotencyKey);
  if (existing) {
    return { ok: true, statusCode: 200, offer: existing, state: worldState };
  }
  const org = (worldState.organisations ?? []).find((o) => o.id === params.organisationId);
  const offer: ResourceOffer = {
    id: `OFF-${Date.now().toString().slice(-5)}`,
    idempotencyKey: params.idempotencyKey,
    organisationId: params.organisationId,
    organisationName: org?.name ?? params.organisationId,
    warehouseId: params.warehouseId,
    cargo: params.cargo,
    transportVehicleCapacity: Math.max(0, Math.min(20, params.transportVehicleCapacity)),
    status: 'AVAILABLE',
    createdAt: new Date().toISOString(),
    note: params.note?.trim().slice(0, 200),
  };
  worldState.resourceOffers = [offer, ...(worldState.resourceOffers ?? [])].slice(0, 40);
  recordAudit(offer.id, offer.organisationName, params.actorRole, 'RESOURCE_OFFER_PUBLISHED', `Offered ${countTotalSupplyUnits(offer.cargo)} composite units from ${offer.warehouseId}.`);
  persistWorldState();
  return { ok: true, statusCode: 201, offer, state: worldState };
}

export function pledgeResourceOfferInStore(params: {
  offerId: string;
  idempotencyKey: string;
  actorRole: OperatorRole;
  claimingOrgId: string;
}): { ok: boolean; statusCode: number; error?: string; state: SimulationState } {
  const allowed =
    params.actorRole === 'PLATFORM_ADMIN' ||
    params.actorRole === 'ORGANISATION_ADMIN' ||
    params.actorRole === 'ADMIN' ||
    params.actorRole === 'DISPATCHER';
  if (!allowed) {
    return { ok: false, statusCode: 403, error: `${params.actorRole} cannot claim partner pledges.`, state: worldState };
  }
  if (processedIdempotencyKeys.has(params.idempotencyKey)) {
    return { ok: false, statusCode: 409, error: 'Duplicate pledge claim rejected (idempotency guard).', state: worldState };
  }
  const offer = (worldState.resourceOffers ?? []).find((o) => o.id === params.offerId);
  if (!offer) {
    return { ok: false, statusCode: 404, error: 'Resource offer not found.', state: worldState };
  }
  if (offer.status !== 'AVAILABLE') {
    return { ok: false, statusCode: 409, error: `Offer ${offer.id} is already ${offer.status}.`, state: worldState };
  }

  processedIdempotencyKeys.add(params.idempotencyKey);
  offer.status = 'PLEDGED';

  const wh = worldState.warehouses.find((w) => w.id === offer.warehouseId);
  if (wh) {
    wh.stock.medicalKits = Math.min(wh.capacity.medicalKits, wh.stock.medicalKits + offer.cargo.medicalKits);
    wh.stock.drinkingWaterL = Math.min(wh.capacity.drinkingWaterL, wh.stock.drinkingWaterL + offer.cargo.drinkingWaterL);
    wh.stock.foodPacks = Math.min(wh.capacity.foodPacks, wh.stock.foodPacks + offer.cargo.foodPacks);
    wh.stock.powerGenerators = Math.min(wh.capacity.powerGenerators, wh.stock.powerGenerators + offer.cargo.powerGenerators);
    wh.status = evaluateWarehouseStatus(wh.stock, wh.capacity, wh.status);
    wh.lastUpdated = new Date().toISOString();
  }

  recordAudit(
    offer.id,
    `Operator (${params.claimingOrgId})`,
    params.actorRole,
    'RESOURCE_OFFER_PLEDGED',
    `Atomically pledged ${offer.organisationName} stock into ${offer.warehouseId}.`,
  );
  persistWorldState();
  return { ok: true, statusCode: 200, state: worldState };
}

export function ingestCapAlertInStore(alert: CapAlertParsed): SimulationState {
  const nowIso = new Date().toISOString();
  const exists = (worldState.capAlerts ?? []).some((a) => a.identifier === alert.identifier);
  if (!exists) {
    worldState.capAlerts = [alert, ...(worldState.capAlerts ?? [])].slice(0, 20);
  }
  appendEvidence({
    id: `EV-CAP-${Date.now().toString().slice(-5)}`,
    title: `CAP 1.2 Alert: ${alert.headline}`,
    summary: `${alert.event} (${alert.severity}/${alert.urgency}) · Status=${alert.status} · Signed=${alert.isSigned ? 'Yes' : 'No'}`,
    sourceId: 'SRC-CAP-TEST',
    sourceOrganisation: alert.sender,
    sourceType: alert.sourceClassification,
    observedAt: alert.effective,
    receivedAt: nowIso,
    lastVerifiedAt: alert.verificationStatus === 'VERIFIED' ? nowIso : null,
    expiresAt: alert.expires,
    freshnessPolicyMinutes: 30,
    verificationStatus: alert.verificationStatus,
    dataQuality: alert.isSigned ? 'HIGH' : 'MEDIUM',
    evidenceRefs: [alert.identifier],
    limitations: alert.isTestOrExercise || !alert.isSigned
      ? ['Unsigned or Test/Exercise CAP XML — explicitly blocked from display as an authoritative government warning.']
      : [],
  });
  recordAudit(
    alert.identifier,
    alert.sender,
    'DISPATCHER',
    'CAP_ALERT_INGESTED',
    `Ingested CAP 1.2 alert (${alert.status}, verification=${alert.verificationStatus}, signed=${alert.isSigned}).`,
  );
  persistWorldState();
  return worldState;
}

export function importGeoJsonHazardsInStore(
  importedPolygons: { name: string; polygon: LatLngTuple[]; severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE' }[],
  actorRole: OperatorRole,
): SimulationState {
  const nowIso = new Date().toISOString();
  for (const item of importedPolygons) {
    const centerLat = item.polygon.reduce((s, p) => s + p[0], 0) / item.polygon.length;
    const centerLng = item.polygon.reduce((s, p) => s + p[1], 0) / item.polygon.length;
    const hzId = `HAZ-GEO-${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 90 + 10)}`;
    worldState.hazards.push({
      id: hzId,
      name: `${item.name} (Imported GeoJSON)`,
      type: 'FLOOD',
      severity: item.severity,
      active: false, // Inactive until corroborated/activated by dispatcher
      polygon: item.polygon,
      center: [centerLat, centerLng],
      affectedRoadIds: [],
      affectedCorridor: 'Imported GeoJSON Advisory Area (Inactive until verified)',
      description: 'Imported via GeoJSON interoperability exchange.',
      source: 'SIMULATED',
      startedAt: nowIso,
      detectedAt: nowIso,
    });
  }
  recordAudit('SYSTEM', `Operator (${actorRole})`, actorRole, 'GEOJSON_IMPORTED', `Imported ${importedPolygons.length} hazard polygons as unverified advisories.`);
  persistWorldState();
  return worldState;
}

export function recordOperatorFeedbackInStore(params: {
  replayId: string;
  orderId?: string;
  category: OperatorFeedbackCategory;
  note: string;
  actorRole: OperatorRole;
  organisationId: string;
}): { ok: boolean; feedback: OperatorFeedbackRecord; state: SimulationState } {
  const feedback: OperatorFeedbackRecord = {
    id: `FBK-${Date.now().toString().slice(-6)}`,
    replayId: params.replayId,
    orderId: params.orderId,
    category: params.category,
    note: params.note.trim().slice(0, 400),
    actorRole: params.actorRole,
    organisationId: params.organisationId,
    createdAt: new Date().toISOString(),
    usedForAutoTraining: false,
  };
  worldState.operatorFeedback = [feedback, ...(worldState.operatorFeedback ?? [])].slice(0, 80);
  recordAudit(
    params.orderId || params.replayId,
    `Operator (${params.actorRole})`,
    params.actorRole,
    'OPERATOR_FEEDBACK_RECORDED',
    `${params.category}: ${feedback.note}`,
  );
  persistWorldState();
  return { ok: true, feedback, state: worldState };
}
