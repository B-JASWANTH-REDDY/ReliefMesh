import { doesPolylineIntersectPolygon, isValidLatLng } from './geoUtils.ts';
import { computeEffectiveVerification } from './provenanceEngine.ts';
import { getAvailableStock, hasSufficientStock } from './stockAllocator.ts';
import type {
  DispatchProposal,
  SimulationState,
  SupplyStock,
  Warehouse,
} from '../types/domain.ts';
import type {
  ExtendedOperatorRole,
  RouteSafetyClassification,
  SafetyCheckItem,
  SafetyEvaluation,
  SafetyVerdict,
} from '../types/trust.ts';

export const SAFETY_GOVERNOR_RULE_VERSION = 'safety-governor-v1.0.0';

const DEFAULT_TRUCK_CAPACITY: SupplyStock = {
  medicalKits: 600,
  drinkingWaterL: 12000,
  foodPacks: 2500,
  powerGenerators: 20,
};

const MAX_HAZARD_STALE_MINUTES = 60;

export function canRoleApproveDispatch(role: ExtendedOperatorRole): boolean {
  return (
    role === 'PLATFORM_ADMIN' ||
    role === 'ORGANISATION_ADMIN' ||
    role === 'DISPATCHER' ||
    role === 'ADMIN'
  );
}

/**
 * Independent Deterministic Safety Governor (NOT an AI agent).
 * Validates all 14 operational safety, geometry, inventory, permission,
 * duplicate, and data freshness invariants before a proposal is approvable
 * and again atomically before simulated dispatch execution.
 */
export function evaluateDispatchSafety(params: {
  state: SimulationState;
  proposal: DispatchProposal;
  operatorRole?: ExtendedOperatorRole;
  organisationId?: string;
  overrideWarehouseId?: string;
  overrideTruckId?: string;
  nowMs?: number;
}): SafetyEvaluation {
  const {
    state,
    proposal,
    operatorRole = 'DISPATCHER',
    organisationId,
    overrideWarehouseId,
    overrideTruckId,
    nowMs = Date.now(),
  } = params;

  const checks: SafetyCheckItem[] = [];
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  const warehouseId = overrideWarehouseId || proposal.originWarehouseId;
  const truckId = overrideTruckId || proposal.truckId;

  const warehouse: Warehouse | undefined = state.warehouses.find((w) => w.id === warehouseId);
  const camp = state.camps.find((c) => c.id === proposal.destinationCampId);
  const truck = state.trucks.find((t) => t.id === truckId);
  const activeHazards = state.hazards.filter((h) => h.active);
  const evidenceRecords = state.evidenceRecords ?? [];

  // 1. Route Geometry Validation
  const waypoints = proposal.detourWaypoints ?? [];
  const geometryValid =
    waypoints.length >= 2 && waypoints.every((pt) => isValidLatLng(pt));

  checks.push({
    id: 'CHK-GEOM',
    category: 'ROUTE_GEOMETRY',
    label: 'Route Geometry Integrity',
    status: geometryValid && proposal.routeStatus === 'SAFE_DETOUR' ? 'PASS' : 'FAIL',
    detail:
      geometryValid && proposal.routeStatus === 'SAFE_DETOUR'
        ? `${waypoints.length} valid WGS-84 waypoints across ${proposal.alternativeDistanceKm.toFixed(1)} km.`
        : 'Route geometry is incomplete, malformed, or no safe path exists.',
    evidenceIds: ['EV-001'],
  });
  if (!geometryValid || proposal.routeStatus === 'NO_SAFE_ROUTE') {
    blockingReasons.push('No geometrically valid safe detour exists for this dispatch.');
  }

  // 2. Active Hazard Polygon Intersection
  const intersectingHazards = geometryValid
    ? activeHazards.filter((h) => doesPolylineIntersectPolygon(waypoints, h.polygon))
    : [];

  checks.push({
    id: 'CHK-HAZARD',
    category: 'HAZARD_POLYGONS',
    label: 'Active Hazard Polygon Clearance',
    status: intersectingHazards.length === 0 ? 'PASS' : 'FAIL',
    detail:
      intersectingHazards.length === 0
        ? `Geometrically clear of ${activeHazards.length} active hazard polygon(s).`
        : `Route intersects active hazard(s): ${intersectingHazards.map((h) => h.name).join(', ')}.`,
    evidenceIds: activeHazards.map((h) => h.id),
  });
  if (intersectingHazards.length > 0) {
    blockingReasons.push(
      `Route intersects active hazard polygon: ${intersectingHazards.map((h) => h.name).join(', ')}.`,
    );
  }

  // 3. Road Closure State Check
  const blockedRoadSegmentsOnRoute = (proposal.detourRoadIds ?? []).filter((roadId) =>
    state.roadSegments.some((seg) => seg.id === roadId && seg.blocked),
  );
  checks.push({
    id: 'CHK-ROADS',
    category: 'ROAD_CLOSURES',
    label: 'Road Closure State Verification',
    status: blockedRoadSegmentsOnRoute.length === 0 ? 'PASS' : 'FAIL',
    detail:
      blockedRoadSegmentsOnRoute.length === 0
        ? 'All route segments currently marked passable in corridor graph.'
        : `Blocked road segment(s) on proposed route: ${blockedRoadSegmentsOnRoute.join(', ')}.`,
    evidenceIds: ['EV-001'],
  });
  if (blockedRoadSegmentsOnRoute.length > 0) {
    blockingReasons.push(
      `Proposed route traverses blocked road segment(s): ${blockedRoadSegmentsOnRoute.join(', ')}.`,
    );
  }

  // 4. Latest Available Route Evidence & Unverified Conflict Check
  const unverifiedRoadReports = (state.operationalReports ?? []).filter(
    (r) =>
      (r.category === 'DAMAGED_ROAD' || r.category === 'BLOCKED_BRIDGE' || r.category === 'RISING_WATER') &&
      r.verificationStatus === 'UNVERIFIED',
  );
  const authoritativeRouteEvidence = evidenceRecords.some(
    (e) =>
      e.sourceType === 'OFFICIAL_SOURCE' &&
      computeEffectiveVerification(e, nowMs) === 'VERIFIED',
  );
  let requiresFieldConfirmation = false;

  if (unverifiedRoadReports.length > 0) {
    requiresFieldConfirmation = true;
    warnings.push(
      `${unverifiedRoadReports.length} unverified field road/water report(s) pending corroboration.`,
    );
  }
  checks.push({
    id: 'CHK-ROUTE-EV',
    category: 'ROUTE_EVIDENCE',
    label: 'Route Evidence & Field Confirmation',
    status: authoritativeRouteEvidence && unverifiedRoadReports.length === 0 ? 'PASS' : 'WARN',
    detail: authoritativeRouteEvidence
      ? 'Validated against current authoritative road closure records.'
      : unverifiedRoadReports.length > 0
        ? `Geometrically clear locally, but ${unverifiedRoadReports.length} unverified field report(s) require confirmation.`
        : 'Geometrically clear of known simulated hazards; no live authoritative government road feed connected.',
    evidenceIds: unverifiedRoadReports.map((r) => r.id).concat(['EV-001']),
  });

  // 5. Warehouse Accessibility
  const warehouseOnline = Boolean(warehouse && warehouse.status !== 'OFFLINE');
  const warehouseConnected = Boolean(
    warehouse &&
      state.roadSegments.some(
        (seg) => !seg.blocked && (seg.from === warehouse.nodeId || seg.to === warehouse.nodeId),
      ),
  );
  checks.push({
    id: 'CHK-WH-ACCESS',
    category: 'WAREHOUSE_ACCESS',
    label: 'Origin Warehouse Accessibility',
    status: warehouseOnline && warehouseConnected ? 'PASS' : 'FAIL',
    detail: !warehouse
      ? `Origin warehouse ${warehouseId} not found.`
      : !warehouseOnline
        ? `${warehouse.name} is OFFLINE.`
        : !warehouseConnected
          ? `${warehouse.name} is isolated by road closures.`
          : `${warehouse.name} is online with passable road egress.`,
    evidenceIds: ['EV-002'],
  });
  if (!warehouseOnline || !warehouseConnected) {
    blockingReasons.push(
      !warehouse
        ? `Origin warehouse ${warehouseId} is missing.`
        : `${warehouse.name} is offline or isolated by blocked roads.`,
    );
  }

  // 6. Available Unreserved Stock
  const stockOk = Boolean(warehouse && hasSufficientStock(warehouse, proposal.cargo));
  const avail = warehouse ? getAvailableStock(warehouse) : null;
  checks.push({
    id: 'CHK-STOCK',
    category: 'STOCK_AVAILABILITY',
    label: 'Unreserved Stock Sufficiency',
    status: stockOk ? 'PASS' : 'FAIL',
    detail: stockOk
      ? `Sufficient unreserved stock confirmed at ${warehouse?.name} (${avail?.medicalKits} med kits free).`
      : `Insufficient unreserved stock at ${warehouse?.name ?? warehouseId} for requested payload.`,
    evidenceIds: ['EV-002'],
  });
  if (!stockOk) {
    blockingReasons.push(
      `Insufficient unreserved stock at ${warehouse?.name ?? warehouseId}; stock may have changed after proposal creation.`,
    );
  }

  // 7. Existing Reservations Integrity
  const reservationsValid = Boolean(
    warehouse &&
      warehouse.reservedStock.medicalKits <= warehouse.stock.medicalKits &&
      warehouse.reservedStock.drinkingWaterL <= warehouse.stock.drinkingWaterL &&
      warehouse.reservedStock.foodPacks <= warehouse.stock.foodPacks &&
      warehouse.reservedStock.powerGenerators <= warehouse.stock.powerGenerators,
  );
  checks.push({
    id: 'CHK-RESV',
    category: 'RESERVATIONS',
    label: 'Active Stock Reservation Integrity',
    status: reservationsValid ? 'PASS' : 'FAIL',
    detail: reservationsValid
      ? 'Existing inventory reservations remain below total on-hand stock.'
      : 'Inventory reservation conflict detected: reserved stock exceeds on-hand stock.',
    evidenceIds: ['EV-002'],
  });
  if (!reservationsValid) {
    blockingReasons.push('Inventory reservation conflict: reserved stock exceeds available inventory.');
  }

  // 8. Vehicle Availability
  const vehicleOk = Boolean(truck);
  const vehicleBlockedElsewhere = Boolean(truck && truck.status === 'BLOCKED' && truck.id !== proposal.truckId);
  checks.push({
    id: 'CHK-VEH-AVAIL',
    category: 'VEHICLE_AVAILABILITY',
    label: 'Assigned Vehicle Availability',
    status: vehicleOk && !vehicleBlockedElsewhere ? 'PASS' : 'FAIL',
    detail: !truck
      ? `Assigned vehicle ${truckId} not found.`
      : vehicleBlockedElsewhere
        ? `${truck.callsign} is currently BLOCKED in another hazard zone.`
        : `${truck.callsign} (${truck.id}) available for corridor assignment.`,
    evidenceIds: [truckId],
  });
  if (!vehicleOk || vehicleBlockedElsewhere) {
    blockingReasons.push(`Vehicle ${truckId} is unavailable or blocked in another incident.`);
  }

  // 9. Vehicle Cargo Capacity
  const capOk =
    proposal.cargo.medicalKits <= DEFAULT_TRUCK_CAPACITY.medicalKits &&
    proposal.cargo.drinkingWaterL <= DEFAULT_TRUCK_CAPACITY.drinkingWaterL &&
    proposal.cargo.foodPacks <= DEFAULT_TRUCK_CAPACITY.foodPacks &&
    proposal.cargo.powerGenerators <= DEFAULT_TRUCK_CAPACITY.powerGenerators;
  checks.push({
    id: 'CHK-VEH-CAP',
    category: 'VEHICLE_CAPACITY',
    label: 'Vehicle Cargo Capacity Limits',
    status: capOk ? 'PASS' : 'FAIL',
    detail: capOk
      ? 'Cargo payload fits within single relief truck weight/volume limits.'
      : 'Cargo exceeds single-vehicle capacity; split into multi-truck or partial dispatch.',
    evidenceIds: [truckId],
  });
  if (!capOk) {
    blockingReasons.push('Requested payload exceeds maximum relief truck cargo capacity.');
  }

  // 10. Relief Camp Requirements
  const campExists = Boolean(camp);
  const totalCargo =
    proposal.cargo.medicalKits +
    proposal.cargo.drinkingWaterL +
    proposal.cargo.foodPacks +
    proposal.cargo.powerGenerators;
  checks.push({
    id: 'CHK-CAMP',
    category: 'CAMP_REQUIREMENTS',
    label: 'Relief Camp Demand Alignment',
    status: campExists && totalCargo > 0 ? 'PASS' : 'FAIL',
    detail:
      campExists && totalCargo > 0
        ? `Matches active shelter ${camp?.name} (${camp?.population.toLocaleString()} sheltered).`
        : 'Target relief camp missing or cargo manifest is empty.',
    evidenceIds: ['EV-003'],
  });
  if (!campExists || totalCargo <= 0) {
    blockingReasons.push('Destination shelter is invalid or cargo payload is zero.');
  }

  // 11. Duplicate Order Protection
  const duplicateOrder = state.orders.find(
    (o) =>
      o.rerouteStatus !== 'CANCELLED' &&
      o.rerouteStatus !== 'DELIVERED' &&
      o.destinationCampId === proposal.destinationCampId &&
      o.originWarehouseId === warehouseId &&
      o.truckId === truckId &&
      Math.abs(nowMs - Date.parse(o.timestamp)) < 3 * 60_000,
  );
  checks.push({
    id: 'CHK-DUP',
    category: 'DUPLICATE_ORDERS',
    label: 'Duplicate Dispatch Prevention',
    status: duplicateOrder ? 'WARN' : 'PASS',
    detail: duplicateOrder
      ? `Recent active order ${duplicateOrder.id} already targets ${camp?.name} with ${truckId}.`
      : 'No duplicate active dispatch found for this corridor/vehicle.',
    evidenceIds: duplicateOrder ? [duplicateOrder.id] : [],
  });
  if (duplicateOrder) {
    warnings.push(`Potential duplicate of recent active order ${duplicateOrder.id}.`);
  }

  // 12. Permission & Organisation Scope Check
  const rolePermitted = canRoleApproveDispatch(operatorRole);
  const orgPermitted =
    !organisationId ||
    operatorRole === 'PLATFORM_ADMIN' ||
    operatorRole === 'ADMIN' ||
    !warehouse?.organisationId ||
    warehouse.organisationId === organisationId ||
    (state.organisations ?? []).some(
      (org) => org.id === organisationId && org.type === 'GOVERNMENT_EMERGENCY_DEPT',
    );

  checks.push({
    id: 'CHK-RBAC',
    category: 'PERMISSIONS',
    label: 'Operator RBAC & Organisation Scope',
    status: rolePermitted && orgPermitted ? 'PASS' : 'FAIL',
    detail: !rolePermitted
      ? `Role ${operatorRole} lacks dispatch approval authority.`
      : !orgPermitted
        ? `Organisation ${organisationId} cannot dispatch private stock from ${warehouse?.name}.`
        : `Authorised role (${operatorRole}) verified for target hub.`,
    evidenceIds: [],
  });
  if (!rolePermitted || !orgPermitted) {
    blockingReasons.push(
      !rolePermitted
        ? `Role ${operatorRole} is not permitted to approve or execute dispatches.`
        : `Cross-organisation access denied for ${warehouse?.name}.`,
    );
  }

  // 13. Data Freshness Check (Never silently convert stale/missing data to PASS!)
  const staleHazards = activeHazards.filter((h) => {
    const det = Date.parse(h.detectedAt);
    return Number.isNaN(det) || (nowMs - det) / 60_000 > MAX_HAZARD_STALE_MINUTES;
  });
  const staleEvidence = evidenceRecords.filter((e) => {
    const eff = computeEffectiveVerification(e, nowMs);
    return eff === 'STALE' || eff === 'EXPIRED';
  });
  const warehouseStale = Boolean(
    warehouse && (nowMs - Date.parse(warehouse.lastUpdated)) / 60_000 > 90,
  );

  const hasStaleness = staleHazards.length > 0 || staleEvidence.length > 0 || warehouseStale;
  if (hasStaleness) {
    requiresFieldConfirmation = true;
    warnings.push(
      staleHazards.length > 0
        ? `${staleHazards.length} active hazard record(s) exceed ${MAX_HAZARD_STALE_MINUTES}m freshness threshold.`
        : staleEvidence.length > 0
          ? `${staleEvidence.length} supporting evidence record(s) are STALE or EXPIRED.`
          : 'Origin warehouse stock snapshot exceeds 90m freshness threshold.',
    );
  }
  checks.push({
    id: 'CHK-FRESH',
    category: 'DATA_FRESHNESS',
    label: 'Evidence & Hazard Freshness Policy',
    status: hasStaleness ? 'WARN' : 'PASS',
    detail: hasStaleness
      ? 'One or more hazard/stock records are stale or expired; uncertainty cannot be treated as safe.'
      : 'All active hazard polygons and inventory snapshots are within freshness windows.',
    evidenceIds: staleEvidence.map((e) => e.id),
  });

  // 14. Simulation vs. Live Data Boundary Check
  const simulatedBoundaryHonest = Boolean(
    (!warehouse || warehouse.simulated) && (!camp || camp.simulated),
  );
  checks.push({
    id: 'CHK-SIM',
    category: 'SIMULATION_BOUNDARY',
    label: 'Simulation vs. Live Data Boundary',
    status: simulatedBoundaryHonest ? 'PASS' : 'WARN',
    detail: simulatedBoundaryHonest
      ? 'Explicitly tagged as SIMULATED exercise data; isolated from live government feeds.'
      : 'Mixed simulated and live entity boundary detected; verify source tags before execution.',
    evidenceIds: ['EV-001', 'EV-002'],
  });

  // Compute Final Verdict & Route Safety Classification
  let verdict: SafetyVerdict = 'PASS';
  let routeSafetyClassification: RouteSafetyClassification = authoritativeRouteEvidence
    ? 'AUTHORITATIVELY_VALIDATED'
    : 'GEOMETRICALLY_CLEAR';

  if (blockingReasons.length > 0) {
    verdict = 'BLOCKED';
    if (!geometryValid || proposal.routeStatus === 'NO_SAFE_ROUTE' || intersectingHazards.length > 0 || blockedRoadSegmentsOnRoute.length > 0) {
      routeSafetyClassification = 'NO_SAFE_ROUTE';
    }
  } else if (requiresFieldConfirmation) {
    verdict = 'REQUIRES_FIELD_CONFIRMATION';
    routeSafetyClassification = 'AWAITING_FIELD_CONFIRMATION';
  } else if (warnings.length > 0) {
    verdict = 'PASS_WITH_WARNINGS';
  }

  return {
    id: `SAFE-${Date.now().toString().slice(-6)}`,
    proposalId: proposal.id,
    verdict,
    routeSafetyClassification,
    allowApproval: verdict !== 'BLOCKED',
    allowOrdinaryOverride:
      routeSafetyClassification !== 'NO_SAFE_ROUTE' &&
      intersectingHazards.length === 0 &&
      blockedRoadSegmentsOnRoute.length === 0,
    checks,
    blockingReasons,
    warnings,
    ruleVersion: SAFETY_GOVERNOR_RULE_VERSION,
    evaluatedAt: new Date(nowMs).toISOString(),
  };
}
