import { findIntersectedHazards } from './geoUtils.ts';
import type {
  HazardZone,
  LatLngTuple,
  RoadNode,
  RoadSegment,
} from '../types/domain.ts';

export interface SafeRouteResult {
  status: 'SAFE_ROUTE' | 'NO_SAFE_ROUTE';
  nodeIds: string[];
  roadIds: string[];
  waypoints: LatLngTuple[];
  distanceKm: number;
  etaMinutes: number;
  corridorName: string;
  avoidedHazardNames: string[];
}

/**
 * Checks if a road segment is safe: not explicitly blocked AND does not intersect any ACTIVE hazard polygon.
 */
export function isRoadSegmentSafe(
  segment: RoadSegment,
  activeHazards: HazardZone[],
): boolean {
  if (segment.blocked) return false;
  for (const hz of activeHazards) {
    if (!hz.active) continue;
    if (hz.affectedRoadIds.includes(segment.id)) return false;
  }
  const intersecting = findIntersectedHazards(
    segment.waypoints,
    activeHazards.filter((h) => h.active),
  );
  return intersecting.length === 0;
}

/**
 * Deterministic Dijkstra shortest-path solver over the regional road graph.
 * Mandatory safety rule: no returned route may intersect an active hazard polygon
 * or traverse a blocked road segment.
 */
export function findSafestShortestPath(params: {
  startNodeId: string;
  endNodeId: string;
  nodes: RoadNode[];
  segments: RoadSegment[];
  hazards: HazardZone[];
  avgSpeedKmh?: number;
  ignoreHazards?: boolean;
}): SafeRouteResult {
  const {
    startNodeId,
    endNodeId,
    nodes,
    segments,
    hazards,
    avgSpeedKmh = 36,
    ignoreHazards = false,
  } = params;

  const activeHazards = hazards.filter((h) => h.active);

  if (startNodeId === endNodeId) {
    const node = nodes.find((n) => n.id === startNodeId);
    return {
      status: 'SAFE_ROUTE',
      nodeIds: [startNodeId],
      roadIds: [],
      waypoints: node ? [node.coords] : [],
      distanceKm: 0,
      etaMinutes: 2,
      corridorName: node?.name ?? startNodeId,
      avoidedHazardNames: activeHazards.map((h) => h.name),
    };
  }

  // Build adjacency list of strictly eligible road edges
  const adjacency = new Map<string, { nextNode: string; segment: RoadSegment }[]>();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }

  for (const seg of segments) {
    if (!ignoreHazards && !isRoadSegmentSafe(seg, activeHazards)) {
      continue;
    }
    adjacency.get(seg.from)?.push({ nextNode: seg.to, segment: seg });
    adjacency.get(seg.to)?.push({ nextNode: seg.from, segment: seg });
  }

  // Dijkstra's algorithm
  const dist = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevSeg = new Map<string, RoadSegment>();
  const visited = new Set<string>();

  for (const node of nodes) {
    dist.set(node.id, Number.POSITIVE_INFINITY);
  }
  dist.set(startNodeId, 0);

  while (visited.size < nodes.length) {
    let current: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < bestDist) {
        bestDist = d;
        current = id;
      }
    }

    if (!current || bestDist === Number.POSITIVE_INFINITY) break;
    if (current === endNodeId) break;
    visited.add(current);

    for (const edge of adjacency.get(current) ?? []) {
      if (visited.has(edge.nextNode)) continue;
      const candidateDist = bestDist + edge.segment.distanceKm;
      if (candidateDist < (dist.get(edge.nextNode) ?? Number.POSITIVE_INFINITY)) {
        dist.set(edge.nextNode, candidateDist);
        prevNode.set(edge.nextNode, current);
        prevSeg.set(edge.nextNode, edge.segment);
      }
    }
  }

  const finalDistance = dist.get(endNodeId) ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(finalDistance)) {
    return {
      status: 'NO_SAFE_ROUTE',
      nodeIds: [],
      roadIds: [],
      waypoints: [],
      distanceKm: 0,
      etaMinutes: 0,
      corridorName: 'No passable safe corridor available',
      avoidedHazardNames: activeHazards.map((h) => h.name),
    };
  }

  // Reconstruct ordered nodes, segments, and polyline waypoints
  const nodeIds: string[] = [];
  const usedSegments: RoadSegment[] = [];
  let cursor: string | undefined = endNodeId;
  while (cursor) {
    nodeIds.unshift(cursor);
    const seg = prevSeg.get(cursor);
    if (seg) usedSegments.unshift(seg);
    cursor = prevNode.get(cursor);
  }

  const waypoints: LatLngTuple[] = [];
  for (let i = 0; i < usedSegments.length; i++) {
    const seg = usedSegments[i];
    const forward = seg.from === nodeIds[i];
    const pts = forward ? seg.waypoints : [...seg.waypoints].reverse();
    for (let j = 0; j < pts.length; j++) {
      if (waypoints.length > 0 && j === 0) continue; // avoid duplicate vertex
      waypoints.push(pts[j]);
    }
  }

  // Final defense-in-depth geometry verification
  if (!ignoreHazards && findIntersectedHazards(waypoints, activeHazards).length > 0) {
    return {
      status: 'NO_SAFE_ROUTE',
      nodeIds: [],
      roadIds: [],
      waypoints: [],
      distanceKm: 0,
      etaMinutes: 0,
      corridorName: 'Route rejected by hazard polygon verification',
      avoidedHazardNames: activeHazards.map((h) => h.name),
    };
  }

  const roundedDist = Math.round(finalDistance * 10) / 10;
  const etaMinutes = Math.max(6, Math.round((roundedDist / Math.max(15, avgSpeedKmh)) * 60));
  const corridorNames = usedSegments.map((s) => s.name.split(' (')[0]);
  const corridorName =
    corridorNames.length <= 3
      ? corridorNames.join(' → ')
      : `${corridorNames[0]} → ${corridorNames[Math.floor(corridorNames.length / 2)]} → ${corridorNames[corridorNames.length - 1]}`;

  return {
    status: 'SAFE_ROUTE',
    nodeIds,
    roadIds: usedSegments.map((s) => s.id),
    waypoints,
    distanceKm: roundedDist,
    etaMinutes,
    corridorName,
    avoidedHazardNames: activeHazards.map((h) => h.name),
  };
}
