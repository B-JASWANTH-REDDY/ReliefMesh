import {
  formatCargoSummary,
  type DispatchProposal,
  type ExecutionMode,
  type ExplainableDecision,
  type IncidentType,
  type ReliefCamp,
  type StructuredAgentOutput,
  type SupplyStock,
  type SupplyTruck,
  type Warehouse,
} from '../types/domain.ts';
import type { HazardAgentResult } from './hazardAgent.ts';
import type { InventoryAgentResult } from './inventoryAgent.ts';
import type { RoutingAgentResult } from './routingAgent.ts';

export interface CoordinatorAgentResult {
  inputSummary: string;
  decision: string;
  output: StructuredAgentOutput;
  proposal: DispatchProposal | null;
}

export function runCoordinatorAgent(params: {
  incidentId: string;
  incidentType: IncidentType;
  incidentTitle: string;
  truck: SupplyTruck;
  destinationCamp: ReliefCamp;
  hazardResult: HazardAgentResult;
  inventoryResult: InventoryAgentResult;
  routingResult: RoutingAgentResult;
  modelUsed: string;
  mode: ExecutionMode;
  overrideJustification?: string;
}): CoordinatorAgentResult {
  const {
    incidentId,
    incidentType,
    incidentTitle,
    truck,
    destinationCamp,
    hazardResult,
    inventoryResult,
    routingResult,
    modelUsed,
    mode,
    overrideJustification,
  } = params;

  const originWarehouse: Warehouse | null = inventoryResult.selectedWarehouse;
  const cargo: SupplyStock = inventoryResult.allocatedCargo;
  const isSafe =
    Boolean(originWarehouse) && routingResult.safeRoute.status === 'SAFE_ROUTE';

  if (!isSafe || !originWarehouse) {
    const decision = 'Dispatch held: manual human intervention required (no safe route or stock).';
    return {
      inputSummary: 'Consolidated findings from Hazard, Inventory, and Routing agents',
      decision,
      output: {
        headline: 'Human Intervention Required',
        decision,
        summary: !originWarehouse
          ? 'No online warehouse has available unreserved stock. Bring a regional hub online before dispatching.'
          : `All road corridors to ${destinationCamp.name} are currently blocked by active hazards. Vehicle ${truck.id} remains held in safe staging.`,
        highlights: [
          'Coordinator enforced mandatory safety & stock invariant',
          'No unsafe dispatch proposal created',
        ],
        metrics: [
          { label: 'Status', value: 'HOLD' },
          { label: 'Route', value: 'NO_SAFE_ROUTE' },
          { label: 'Approval', value: 'BLOCKED' },
        ],
        justification: decision,
      },
      proposal: null,
    };
  }

  const livesImpacted =
    incidentType === 'FLASH_FLOOD'
      ? 680
      : incidentType === 'WAREHOUSE_OUTAGE'
        ? 540
        : incidentType === 'BRIDGE_COLLAPSE'
          ? 590
          : Math.min(
              destinationCamp.population,
              Math.max(240, Math.round(destinationCamp.population * 0.48)),
            );

  const hazardAvoided =
    routingResult.safeRoute.avoidedHazardNames.length > 0
      ? routingResult.safeRoute.avoidedHazardNames.join(', ')
      : hazardResult.blockedRoads.length > 0
        ? `Closed segment(s): ${hazardResult.blockedRoads.join(', ')}`
        : 'Baseline Krishna low-water advisory zone';

  const cargoText = formatCargoSummary(cargo);

  const explainable: ExplainableDecision = {
    whyWarehouse: inventoryResult.allocation?.reason ?? `${originWarehouse.name} selected as highest-coverage online hub.`,
    whyTruck: `${truck.callsign} (${truck.id}, ${truck.registrationLabel}) assigned based on active corridor proximity and payload fit.`,
    whyRoute: `Dijkstra shortest safe path via ${routingResult.safeRoute.corridorName} (${routingResult.alternativeDistanceKm.toFixed(1)} km, ETA ${routingResult.safeRoute.etaMinutes}m).`,
    hazardAvoided,
    supplyFulfilled: `${cargoText} toward ${destinationCamp.priority}-priority camp (${destinationCamp.population.toLocaleString()} est. residents).`,
    tradeOffSelected:
      routingResult.distanceDeltaKm > 0
        ? `Accepted +${routingResult.distanceDeltaKm.toFixed(1)} km detour to guarantee 0% hazard exposure while saving ~${routingResult.timeSavedMinutes} mins.`
        : `Direct elevated corridor preserved fastest ETA (${routingResult.safeRoute.etaMinutes}m) and regional safety stock.`,
  };

  const defaultJustification = `Dispatching ${truck.id} from ${originWarehouse.name} via ${routingResult.safeRoute.corridorName} (+${routingResult.distanceDeltaKm.toFixed(1)} km) to avoid ${hazardAvoided} and deliver ${cargoText} to ${destinationCamp.name} in ${routingResult.safeRoute.etaMinutes} mins.`;

  const justification = overrideJustification?.trim() || defaultJustification;
  const decision = `Created PENDING_APPROVAL proposal for ${truck.id} (${originWarehouse.id} → ${destinationCamp.id}).`;

  const proposal: DispatchProposal = {
    id: `PROP-${Date.now().toString().slice(-6)}`,
    idempotencyKey: `IDEM-${incidentId}-${truck.id}-${originWarehouse.id}`,
    incidentId,
    incidentType,
    incidentTitle,
    truckId: truck.id,
    truckCallsign: truck.callsign,
    originWarehouseId: originWarehouse.id,
    originWarehouseName: originWarehouse.name,
    destinationCampId: destinationCamp.id,
    destinationCampName: destinationCamp.name,
    cargo,
    originalDistanceKm: routingResult.originalDistanceKm,
    alternativeDistanceKm: routingResult.alternativeDistanceKm,
    detourWaypoints: routingResult.safeRoute.waypoints,
    detourRoadIds: routingResult.safeRoute.roadIds,
    blockedWaypoints: truck.blockedRouteWaypoints,
    distanceDeltaKm: routingResult.distanceDeltaKm,
    updatedEtaMinutes: routingResult.safeRoute.etaMinutes,
    timeSavedMinutes: routingResult.timeSavedMinutes,
    livesImpacted,
    routeStatus: 'SAFE_DETOUR',
    justification,
    explainable,
    createdAt: new Date().toISOString(),
    status: 'PENDING_APPROVAL',
    modelUsed,
    mode,
  };

  return {
    inputSummary: `Hazard (${hazardResult.severity}) · Inventory (${originWarehouse.id}) · Route (${routingResult.alternativeDistanceKm} km)`,
    decision,
    output: {
      headline: 'Pending Human Approval',
      decision,
      summary: justification,
      highlights: [
        `Origin: ${originWarehouse.name} → ${destinationCamp.name}`,
        `Avoided: ${hazardAvoided}`,
        'Awaiting authorized operator approval before executing simulated dispatch',
      ],
      metrics: [
        { label: 'ETA', value: `${routingResult.safeRoute.etaMinutes}m` },
        { label: 'Est. Reached', value: livesImpacted.toLocaleString() },
        { label: 'Gate', value: 'APPROVAL' },
      ],
      justification,
    },
    proposal,
  };
}
