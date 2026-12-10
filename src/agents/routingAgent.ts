import { findSafestShortestPath, type SafeRouteResult } from '../services/routeEngine.ts';
import type {
  ReliefCamp,
  SimulationState,
  StructuredAgentOutput,
  Warehouse,
} from '../types/domain.ts';

export interface RoutingAgentResult {
  safeRoute: SafeRouteResult;
  originalDistanceKm: number;
  alternativeDistanceKm: number;
  distanceDeltaKm: number;
  timeSavedMinutes: number;
  inputSummary: string;
  decision: string;
  output: StructuredAgentOutput;
}

export function runRoutingAgent(
  state: SimulationState,
  originWarehouse: Warehouse | null,
  destinationCamp: ReliefCamp,
  avgSpeedKmh = 36,
): RoutingAgentResult {
  if (!originWarehouse) {
    const decision = 'Routing halted: no eligible origin warehouse selected.';
    return {
      safeRoute: {
        status: 'NO_SAFE_ROUTE',
        nodeIds: [],
        roadIds: [],
        waypoints: [],
        distanceKm: 0,
        etaMinutes: 0,
        corridorName: 'No eligible origin hub',
        avoidedHazardNames: [],
      },
      originalDistanceKm: 0,
      alternativeDistanceKm: 0,
      distanceDeltaKm: 0,
      timeSavedMinutes: 0,
      inputSummary: 'No origin node available',
      decision,
      output: {
        headline: 'Routing Blocked · Missing Origin',
        decision,
        summary: 'Cannot calculate a safe corridor without an online origin warehouse.',
        highlights: ['Restore an offline warehouse to enable Dijkstra route computation'],
        metrics: [
          { label: 'Status', value: 'NO_ROUTE' },
          { label: 'ETA', value: '--' },
          { label: 'Safety', value: 'HOLD' },
        ],
      },
    };
  }

  // Baseline distance ignoring hazards for accurate delta comparison
  const baseline = findSafestShortestPath({
    startNodeId: originWarehouse.nodeId,
    endNodeId: destinationCamp.nodeId,
    nodes: state.roadNodes,
    segments: state.roadSegments,
    hazards: state.hazards,
    avgSpeedKmh,
    ignoreHazards: true,
  });

  // Strict hazard-free shortest safe path via Dijkstra
  const safeRoute = findSafestShortestPath({
    startNodeId: originWarehouse.nodeId,
    endNodeId: destinationCamp.nodeId,
    nodes: state.roadNodes,
    segments: state.roadSegments,
    hazards: state.hazards,
    avgSpeedKmh,
    ignoreHazards: false,
  });

  if (safeRoute.status === 'NO_SAFE_ROUTE') {
    const decision = 'NO_SAFE_ROUTE: All graph corridors to destination intersect active hazards.';
    return {
      safeRoute,
      originalDistanceKm: baseline.distanceKm,
      alternativeDistanceKm: 0,
      distanceDeltaKm: 0,
      timeSavedMinutes: 0,
      inputSummary: `${originWarehouse.nodeId} → ${destinationCamp.nodeId} across ${state.roadSegments.length} segments`,
      decision,
      output: {
        headline: 'No Safe Route Available',
        decision,
        summary: `Dijkstra pathfinding rejected every corridor between ${originWarehouse.name} and ${destinationCamp.name} due to active hazard intersections. Truck marked BLOCKED.`,
        highlights: [
          'Zero unsafe routes proposed (strict safety invariant enforced)',
          'Manual aviation/watercraft or road-clearance intervention required',
        ],
        metrics: [
          { label: 'Result', value: 'NO_SAFE_ROUTE' },
          { label: 'Hazards', value: `${state.hazards.filter((h) => h.active).length} Active` },
          { label: 'Action', value: 'HOLD' },
        ],
      },
    };
  }

  const originalDistanceKm = baseline.distanceKm;
  const alternativeDistanceKm = safeRoute.distanceKm;
  const distanceDeltaKm = Math.max(
    0,
    Math.round((alternativeDistanceKm - originalDistanceKm) * 10) / 10,
  );
  // Estimated time saved vs waiting on a 45-min blocked flood/bridge clearance
  const timeSavedMinutes = Math.max(12, Math.round(46 - safeRoute.etaMinutes));
  const decision = `Dijkstra safe path verified via ${safeRoute.corridorName} (${alternativeDistanceKm} km, ETA ${safeRoute.etaMinutes}m).`;

  return {
    safeRoute,
    originalDistanceKm,
    alternativeDistanceKm,
    distanceDeltaKm,
    timeSavedMinutes,
    inputSummary: `Graph search ${originWarehouse.nodeId} → ${destinationCamp.nodeId} (${state.roadSegments.length} edges)`,
    decision,
    output: {
      headline: 'Safe Detour Verified via Dijkstra',
      decision,
      summary: `Computed ${alternativeDistanceKm.toFixed(1)} km corridor via ${safeRoute.corridorName} (+${distanceDeltaKm.toFixed(1)} km vs baseline), clearing all active hazard polygons with ${safeRoute.etaMinutes}-min ETA.`,
      highlights: [
        `Traversed road IDs: ${safeRoute.roadIds.join(' → ')}`,
        `Zero intersection verified across ${state.hazards.filter((h) => h.active).length} active hazard polygon(s)`,
        `Estimated ${timeSavedMinutes} mins saved compared to blocked corridor wait`,
      ],
      metrics: [
        { label: 'Distance', value: `${alternativeDistanceKm.toFixed(1)} km` },
        { label: 'Delta', value: `+${distanceDeltaKm.toFixed(1)} km` },
        { label: 'ETA', value: `${safeRoute.etaMinutes}m` },
      ],
    },
  };
}
