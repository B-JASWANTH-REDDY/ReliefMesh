import type { HazardZone, LatLngTuple } from '../types/domain.ts';

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers between two lat/lng coordinates.
 */
export function haversineDistanceKm(a: LatLngTuple, b: LatLngTuple): number {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Total route polyline length in kilometers.
 */
export function computePolylineLengthKm(points: LatLngTuple[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += haversineDistanceKm(points[i], points[i + 1]);
  }
  return Math.round(total * 10) / 10;
}

/**
 * Ray-casting point-in-polygon check for hazard containment.
 */
export function isPointInPolygon(point: LatLngTuple, polygon: LatLngTuple[]): boolean {
  if (polygon.length < 3) return false;
  const [px, py] = point;
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];

    const intersects =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }

  return inside;
}

function orientation(p: LatLngTuple, q: LatLngTuple, r: LatLngTuple): number {
  const val = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(p: LatLngTuple, q: LatLngTuple, r: LatLngTuple): boolean {
  return (
    q[0] <= Math.max(p[0], r[0]) + 1e-12 &&
    q[0] >= Math.min(p[0], r[0]) - 1e-12 &&
    q[1] <= Math.max(p[1], r[1]) + 1e-12 &&
    q[1] >= Math.min(p[1], r[1]) - 1e-12
  );
}

/**
 * Checks whether 2D segments AB and CD intersect.
 */
export function segmentsIntersect(
  a: LatLngTuple,
  b: LatLngTuple,
  c: LatLngTuple,
  d: LatLngTuple,
): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, c, b)) return true;
  if (o2 === 0 && onSegment(a, d, b)) return true;
  if (o3 === 0 && onSegment(c, a, d)) return true;
  if (o4 === 0 && onSegment(c, b, d)) return true;
  return false;
}

/**
 * Determines whether a polyline passes through or crosses a single hazard polygon.
 */
export function polylineIntersectsPolygon(
  route: LatLngTuple[],
  polygon: LatLngTuple[],
): boolean {
  if (route.length === 0 || polygon.length < 3) return false;

  for (const pt of route) {
    if (isPointInPolygon(pt, polygon)) return true;
  }

  for (let i = 0; i < route.length - 1; i++) {
    const segA = route[i];
    const segB = route[i + 1];
    // Midpoint check catches segments fully contained in concave corners
    const mid: LatLngTuple = [(segA[0] + segB[0]) / 2, (segA[1] + segB[1]) / 2];
    if (isPointInPolygon(mid, polygon)) return true;

    for (let j = 0; j < polygon.length; j++) {
      const edgeA = polygon[j];
      const edgeB = polygon[(j + 1) % polygon.length];
      if (segmentsIntersect(segA, segB, edgeA, edgeB)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Validates that a [lat, lng] pair contains finite WGS-84 coordinates.
 */
export function isValidLatLng(point: unknown): point is LatLngTuple {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    typeof point[0] === 'number' &&
    typeof point[1] === 'number' &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -90 &&
    point[0] <= 90 &&
    point[1] >= -180 &&
    point[1] <= 180
  );
}

export const doesPolylineIntersectPolygon = polylineIntersectsPolygon;

/**
 * Returns all hazard zones intersected by the given delivery route.
 */
export function findIntersectedHazards(
  route: LatLngTuple[],
  hazards: HazardZone[],
): HazardZone[] {
  return hazards.filter((hz) => polylineIntersectsPolygon(route, hz.polygon));
}

/**
 * Linearly interpolates a coordinate at normalized progress t in [0, 1] along a polyline.
 */
export function interpolateAlongPolyline(
  points: LatLngTuple[],
  t: number,
  fallback: LatLngTuple = [45.536, -122.648],
): LatLngTuple {
  if (points.length === 0) return fallback;
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];

  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    lengths.push(len);
    total += len;
  }

  if (total === 0) return points[0];

  let target = t * total;
  for (let i = 0; i < lengths.length; i++) {
    if (target <= lengths[i] || i === lengths.length - 1) {
      const ratio = lengths[i] === 0 ? 0 : Math.min(1, Math.max(0, target / lengths[i]));
      return [
        points[i][0] + (points[i + 1][0] - points[i][0]) * ratio,
        points[i][1] + (points[i + 1][1] - points[i][1]) * ratio,
      ];
    }
    target -= lengths[i];
  }

  return points[points.length - 1];
}

export function bearingToCompassDirection(
  bearingDegrees: number,
): 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' {
  const normalized = ((bearingDegrees % 360) + 360) % 360;
  const dirs: ('N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW')[] = [
    'N',
    'NE',
    'E',
    'SE',
    'S',
    'SW',
    'W',
    'NW',
  ];
  const idx = Math.round(normalized / 45) % 8;
  return dirs[idx];
}

export function computeInitialBearingDegrees(from: LatLngTuple, to: LatLngTuple): number {
  const lat1 = (from[0] * Math.PI) / 180;
  const lat2 = (to[0] * Math.PI) / 180;
  const dLng = ((to[1] - from[1]) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.round((brng + 360) % 360);
}

export function buildGeometricFallbackSteps(waypoints: LatLngTuple[]) {
  if (waypoints.length < 2) return [];
  const steps: {
    stepNumber: number;
    instruction: string;
    roadName: string;
    maneuverType: string;
    maneuverModifier?: string;
    distanceKm: number;
    cumulativeDistanceKm: number;
    durationMinutes: number;
    coords: LatLngTuple;
    bearingDegrees: number;
    compassDirection: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
  }[] = [];
  let cumulativeKm = 0;

  for (let i = 0; i < waypoints.length; i += 1) {
    const current = waypoints[i];
    const next = waypoints[Math.min(waypoints.length - 1, i + 1)];
    const legKm =
      i < waypoints.length - 1
        ? Math.round(haversineDistanceKm(current, next) * 100) / 100
        : 0;
    cumulativeKm = Math.round((cumulativeKm + legKm) * 100) / 100;
    const bearing = i < waypoints.length - 1 ? computeInitialBearingDegrees(current, next) : 0;
    const compass = bearingToCompassDirection(bearing);
    const isFirst = i === 0;
    const isLast = i === waypoints.length - 1;

    steps.push({
      stepNumber: i + 1,
      instruction: isFirst
        ? `Depart origin staging point heading ${compass}`
        : isLast
          ? 'Arrive at destination safe relief camp'
          : `Pass hazard-avoidance waypoint #${i} heading ${compass}`,
      roadName: isFirst
        ? 'Origin Staging Point'
        : isLast
          ? 'Safe Relief Camp Staging Bay'
          : `Geometric Bypass Corridor WP-${i}`,
      maneuverType: isFirst ? 'depart' : isLast ? 'arrive' : 'waypoint',
      distanceKm: legKm,
      cumulativeDistanceKm: cumulativeKm,
      durationMinutes: Math.max(1, Math.round((legKm / 34) * 60 * 10) / 10),
      coords: [Number(current[0].toFixed(6)), Number(current[1].toFixed(6))],
      bearingDegrees: bearing,
      compassDirection: compass,
    });
  }

  return steps;
}

