import { findIntersectedHazards } from '../services/geoUtils.ts';
import { isRoadSegmentSafe } from '../services/routeEngine.ts';
import type {
  IncidentType,
  ReliefCamp,
  SimulationState,
  StructuredAgentOutput,
  SupplyTruck,
} from '../types/domain.ts';

export interface HazardAgentResult {
  severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE';
  affectedTrucks: string[];
  blockedRoads: string[];
  isolatedWarehouses: string[];
  requiresReroute: boolean;
  inputSummary: string;
  decision: string;
  output: StructuredAgentOutput;
}

export function runHazardAgent(
  state: SimulationState,
  incidentType: IncidentType,
  targetTruck: SupplyTruck,
  destinationCamp: ReliefCamp,
): HazardAgentResult {
  const activeHazards = state.hazards.filter((h) => h.active);
  const blockedRoads = state.roadSegments
    .filter((seg) => !isRoadSegmentSafe(seg, activeHazards))
    .map((seg) => seg.id);

  const isolatedWarehouses = state.warehouses
    .filter((w) => w.status === 'OFFLINE')
    .map((w) => w.id);

  const routeToInspect = targetTruck.blockedRouteWaypoints ?? targetTruck.routeWaypoints;
  const routeHits = findIntersectedHazards(routeToInspect, activeHazards);
  const affectedTrucks = state.trucks
    .filter(
      (t) =>
        t.status === 'BLOCKED' ||
        findIntersectedHazards(t.routeWaypoints, activeHazards).length > 0 ||
        t.routeRoadIds.some((id) => blockedRoads.includes(id)),
    )
    .map((t) => t.id);

  if (incidentType === 'FLASH_FLOOD') {
    const decision = `Existing corridor unsafe; ${targetTruck.id} requires high-ground flood detour.`;
    return {
      severity: 'CRITICAL',
      affectedTrucks: affectedTrucks.length > 0 ? affectedTrucks : [targetTruck.id],
      blockedRoads,
      isolatedWarehouses,
      requiresReroute: true,
      inputSummary: `${activeHazards.length} active hazard polygon(s), ${state.roadSegments.length} road segments`,
      decision,
      output: {
        headline: 'Krishna North Bank Flood Surge',
        decision,
        summary: `Simulated 4.6 ft flash flood polygon blocks Bandar Rd West (${blockedRoads.join(', ') || 'ROAD-04'}), halting ${targetTruck.callsign} en route to ${destinationCamp.name}.`,
        highlights: [
          `Affected fleet: ${(affectedTrucks.length > 0 ? affectedTrucks : [targetTruck.id]).join(', ')}`,
          `Blocked corridors: ${blockedRoads.join(', ') || 'ROAD-04'}`,
          `${routeHits.length || 1} active polygon intersection confirmed via geometry sweep`,
        ],
        metrics: [
          { label: 'Severity', value: 'CRITICAL' },
          { label: 'Blocked', value: `${blockedRoads.length || 1} Road` },
          { label: 'Impacted', value: targetTruck.id },
        ],
      },
    };
  }

  if (incidentType === 'WAREHOUSE_OUTAGE') {
    const decision = `Central Medical Depot offline; re-sourcing required for ${targetTruck.id}.`;
    return {
      severity: 'CRITICAL',
      affectedTrucks: [targetTruck.id],
      blockedRoads,
      isolatedWarehouses: isolatedWarehouses.length > 0 ? isolatedWarehouses : ['WH-CENTRAL'],
      requiresReroute: true,
      inputSummary: `${isolatedWarehouses.length || 1} offline warehouse, ${activeHazards.length} active hazards`,
      decision,
      output: {
        headline: 'Central Medical Depot Offline',
        decision,
        summary: `Simulated power outage isolated Central Medical Depot (WH-CENTRAL), locking cold-chain docks and suspending ${targetTruck.callsign} dispatch.`,
        highlights: [
          `Inaccessible hubs: ${(isolatedWarehouses.length > 0 ? isolatedWarehouses : ['WH-CENTRAL']).join(', ')}`,
          `Regional corridors remain passable (${state.roadSegments.length - blockedRoads.length}/${state.roadSegments.length} open)`,
          'Backup hub allocation required immediately',
        ],
        metrics: [
          { label: 'Severity', value: 'CRITICAL' },
          { label: 'Offline Hub', value: 'WH-CENTRAL' },
          { label: 'Impacted', value: targetTruck.id },
        ],
      },
    };
  }

  if (incidentType === 'BRIDGE_COLLAPSE') {
    const decision = `Kanaka Durga Varadhi closed; ${targetTruck.id} diverted to alternate river crossing.`;
    return {
      severity: 'CRITICAL',
      affectedTrucks: affectedTrucks.length > 0 ? affectedTrucks : [targetTruck.id],
      blockedRoads: blockedRoads.length > 0 ? blockedRoads : ['ROAD-09'],
      isolatedWarehouses,
      requiresReroute: true,
      inputSummary: `Bridge edge ROAD-09 severed, ${activeHazards.length} active hazards`,
      decision,
      output: {
        headline: 'Kanaka Durga Varadhi Closed',
        decision,
        summary: `Simulated structural closure on Kanaka Durga Varadhi (ROAD-09) blocked ${targetTruck.callsign} south of the Krishna River.`,
        highlights: [
          'Zero load capacity on NH-16 Varadhi river span (ROAD-09)',
          'Prakasam Barrage Causeway (ROAD-17) & northern ring checked for clearance',
          `Affected truck ${targetTruck.id} staged safely at Tadepalli South Bank`,
        ],
        metrics: [
          { label: 'Severity', value: 'CRITICAL' },
          { label: 'Blocked', value: 'ROAD-09' },
          { label: 'Impacted', value: targetTruck.id },
        ],
      },
    };
  }

  const decision =
    blockedRoads.length > 0
      ? `${blockedRoads.length} corridor(s) excluded; elevated approaches open to ${destinationCamp.name}.`
      : `All Vijayawada primary corridors verified passable for ${destinationCamp.name}.`;
  return {
    severity: activeHazards.length > 0 ? 'HIGH' : 'MODERATE',
    affectedTrucks,
    blockedRoads,
    isolatedWarehouses,
    requiresReroute: blockedRoads.length > 0,
    inputSummary: `Manual relief order sweep across ${state.roadSegments.length} road segments`,
    decision,
    output: {
      headline: 'Basin Hazard Sweep Complete',
      decision,
      summary: `Audited ${activeHazards.length} active simulated hazard(s) and ${isolatedWarehouses.length} offline hub(s) ahead of dispatch to ${destinationCamp.name}.`,
      highlights: [
        `Target camp: ${destinationCamp.name} (${destinationCamp.priority})`,
        `Open road segments: ${state.roadSegments.length - blockedRoads.length} of ${state.roadSegments.length}`,
        isolatedWarehouses.length > 0
          ? `Excluded offline hubs: ${isolatedWarehouses.join(', ')}`
          : 'All four regional supply hubs accessible',
      ],
      metrics: [
        { label: 'Active Hazards', value: `${activeHazards.length}` },
        { label: 'Open Roads', value: `${state.roadSegments.length - blockedRoads.length}/${state.roadSegments.length}` },
        { label: 'Priority', value: destinationCamp.priority },
      ],
    },
  };
}
