import type { IncomingMessage, ServerResponse } from 'node:http';
import { RouteProxyRequestSchema, type OsrmRouteResult } from '../src/types/live.ts';
import type { LatLngTuple } from '../src/types/domain.ts';
import {
  computePolylineLengthKm,
  haversineDistanceKm,
  polylineIntersectsPolygon,
} from '../src/services/geoUtils.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { body?: unknown; method?: string };
type ApiResponse = ServerResponse;

const FETCH_TIMEOUT_MS = 6_500;

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: ApiRequest): Promise<unknown> {
  if (req.body !== undefined) return req.body;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  return raw ? JSON.parse(raw) : {};
}

function buildCirclePolygon(center: LatLngTuple, radiusMeters: number): LatLngTuple[] {
  const latDeg = radiusMeters / 111_320;
  const lngDeg = radiusMeters / (111_320 * Math.max(0.2, Math.cos((center[0] * Math.PI) / 180)));
  const pts: LatLngTuple[] = [];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI * 2) / 8;
    pts.push([center[0] + Math.sin(angle) * latDeg, center[1] + Math.cos(angle) * lngDeg]);
  }
  return pts;
}

function routeHitsAnyHazard(
  waypoints: LatLngTuple[],
  hazardPolygons: LatLngTuple[][],
): boolean {
  return hazardPolygons.some((poly) => polylineIntersectsPolygon(waypoints, poly));
}

async function queryOsrm(points: LatLngTuple[]): Promise<
  { waypoints: LatLngTuple[]; distanceKm: number; etaMinutes: number; summary: string }[]
> {
  const coordStr = points.map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=true&steps=false`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ReliefMeshAI/2.0 (Emergency Coordination Platform)',
      },
    });
    if (!response.ok) throw new Error(`OSRM HTTP ${response.status}`);
    const data = (await response.json()) as {
      code?: string;
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
        legs?: { summary?: string }[];
      }[];
    };
    if (data.code !== 'Ok' || !Array.isArray(data.routes)) return [];

    return data.routes
      .map((r) => {
        const coords = r.geometry?.coordinates ?? [];
        const waypoints: LatLngTuple[] = coords
          .filter((c) => Array.isArray(c) && c.length >= 2)
          .map(([lng, lat]) => [Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
        const summary =
          r.legs?.map((l) => l.summary).filter(Boolean).join(' → ') || 'Regional Road Corridor';
        return {
          waypoints,
          distanceKm: Math.round(((r.distance ?? 0) / 1000) * 10) / 10,
          etaMinutes: Math.max(2, Math.round((r.duration ?? 0) / 60)),
          summary,
        };
      })
      .filter((r) => r.waypoints.length >= 2);
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'route', 60, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Malformed JSON body.' });
    return;
  }

  const parsed = RouteProxyRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendJson(res, 400, {
      error: 'Invalid routing request payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { origin, destination, hazards } = parsed.data;
  const hazardPolygons: LatLngTuple[][] = hazards.map((h) =>
    h.polygon && h.polygon.length >= 3
      ? h.polygon
      : buildCirclePolygon(h.center, h.radiusMeters ?? 900),
  );

  const nowIso = new Date().toISOString();

  try {
    const directCandidates = await queryOsrm([origin, destination]);
    const safeDirect = directCandidates.find((c) => !routeHitsAnyHazard(c.waypoints, hazardPolygons));
    if (safeDirect) {
      const result: OsrmRouteResult = {
        status: 'OSRM_LIVE',
        provider: 'OSRM_PUBLIC',
        waypoints: safeDirect.waypoints,
        distanceKm: safeDirect.distanceKm,
        etaMinutes: safeDirect.etaMinutes,
        roadSummary: safeDirect.summary,
        avoidedHazardsCount: hazardPolygons.length,
        detourApplied: directCandidates.indexOf(safeDirect) > 0,
        fetchedAt: nowIso,
      };
      sendJson(res, 200, result);
      return;
    }

    // Direct OSRM routes intersect a hazard -> compute real road detour via perpendicular bypass waypoints
    if (hazards.length > 0) {
      const primaryHazard = hazards[0];
      const dLat = destination[0] - origin[0];
      const dLng = destination[1] - origin[1];
      const len = Math.max(0.001, Math.hypot(dLat, dLng));
      const perpLat = -dLng / len;
      const perpLng = dLat / len;
      const offsetDeg = Math.max(0.022, ((primaryHazard.radiusMeters ?? 1000) * 2.4) / 111_320);

      const flankA: LatLngTuple = [
        primaryHazard.center[0] + perpLat * offsetDeg,
        primaryHazard.center[1] + perpLng * offsetDeg,
      ];
      const flankB: LatLngTuple = [
        primaryHazard.center[0] - perpLat * offsetDeg,
        primaryHazard.center[1] - perpLng * offsetDeg,
      ];

      const [routesA, routesB] = await Promise.all([
        queryOsrm([origin, flankA, destination]).catch(() => []),
        queryOsrm([origin, flankB, destination]).catch(() => []),
      ]);

      const safeDetours = [...routesA, ...routesB]
        .filter((c) => !routeHitsAnyHazard(c.waypoints, hazardPolygons))
        .sort((a, b) => a.etaMinutes - b.etaMinutes);

      if (safeDetours.length > 0) {
        const best = safeDetours[0];
        const result: OsrmRouteResult = {
          status: 'OSRM_LIVE',
          provider: 'OSRM_PUBLIC',
          waypoints: best.waypoints,
          distanceKm: best.distanceKm,
          etaMinutes: best.etaMinutes,
          roadSummary: `${best.summary} (OSRM Hazard Detour)`,
          avoidedHazardsCount: hazardPolygons.length,
          detourApplied: true,
          fetchedAt: nowIso,
        };
        sendJson(res, 200, result);
        return;
      }
    }

    // If OSRM responded but no safe road path avoided all hazards
    if (directCandidates.length > 0 && hazardPolygons.length > 0) {
      const result: OsrmRouteResult = {
        status: 'NO_SAFE_ROUTE',
        provider: 'OSRM_PUBLIC',
        waypoints: [],
        distanceKm: 0,
        etaMinutes: 0,
        roadSummary: 'All OSRM corridors intersect active hazards',
        avoidedHazardsCount: 0,
        detourApplied: false,
        fetchedAt: nowIso,
        notice: 'No hazard-free driving corridor could be verified via OSRM. Field confirmation required.',
      };
      sendJson(res, 200, result);
      return;
    }
  } catch {
    // OSRM unreachable — return explicit geometric fallback (never disguised as OSRM_LIVE)
  }

  // Deterministic geometric bypass fallback ONLY when OSRM is unreachable
  const mid: LatLngTuple = [(origin[0] + destination[0]) / 2, (origin[1] + destination[1]) / 2];
  let fallbackWaypoints: LatLngTuple[] = [origin, destination];

  if (hazardPolygons.length > 0 && routeHitsAnyHazard(fallbackWaypoints, hazardPolygons)) {
    const dLat = destination[0] - origin[0];
    const dLng = destination[1] - origin[1];
    const len = Math.max(0.001, Math.hypot(dLat, dLng));
    const offset = 0.025;
    const candA: LatLngTuple[] = [origin, [mid[0] - (dLng / len) * offset, mid[1] + (dLat / len) * offset], destination];
    const candB: LatLngTuple[] = [origin, [mid[0] + (dLng / len) * offset, mid[1] - (dLat / len) * offset], destination];
    if (!routeHitsAnyHazard(candA, hazardPolygons)) {
      fallbackWaypoints = candA;
    } else if (!routeHitsAnyHazard(candB, hazardPolygons)) {
      fallbackWaypoints = candB;
    }
  }

  const distKm = Math.max(0.5, computePolylineLengthKm(fallbackWaypoints) || haversineDistanceKm(origin, destination));
  const fallbackResult: OsrmRouteResult = {
    status: 'GEOMETRIC_FALLBACK',
    provider: 'GEOMETRIC_FALLBACK',
    waypoints: fallbackWaypoints,
    distanceKm: Math.round(distKm * 10) / 10,
    etaMinutes: Math.max(4, Math.round((distKm / 34) * 60)),
    roadSummary: 'Geometric Corridor Estimate (OSRM Unreachable)',
    avoidedHazardsCount: hazardPolygons.length,
    detourApplied: fallbackWaypoints.length > 2,
    fetchedAt: nowIso,
    notice: 'OSRM routing service was unreachable; displaying labeled geometric estimate instead of live road geometry.',
  };
  sendJson(res, 200, fallbackResult);
}
