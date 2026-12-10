import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { CrowdsourcedReliefCamp } from '../src/types/live.ts';
import { haversineDistanceKm } from '../src/services/geoUtils.ts';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { body?: unknown; method?: string; url?: string };
type ApiResponse = ServerResponse;

const CAMPS_STATE_FILE = path.resolve(process.cwd(), '.reliefmesh-volunteer-camps.json');

const CreateCampPayloadSchema = z.object({
  action: z.literal('CREATE').optional(),
  name: z.string().trim().min(3).max(120),
  country: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(120),
  coordinates: z.tuple([
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
  ]),
  capacityStatus: z.enum(['open', 'full', 'urgent_needs']),
  supplies: z.object({
    water: z.boolean(),
    food: z.boolean(),
    medical: z.boolean(),
    power: z.boolean(),
  }),
  reportedBy: z.string().trim().min(2).max(80).default('Field Responder'),
  contactOrNote: z.string().trim().max(280).optional(),
});

const UpvoteCampPayloadSchema = z.object({
  action: z.literal('UPVOTE'),
  campId: z.string().trim().min(3).max(80),
});

function loadVolunteerCampsFromDisk(): CrowdsourcedReliefCamp[] {
  try {
    if (fs.existsSync(CAMPS_STATE_FILE)) {
      const raw = fs.readFileSync(CAMPS_STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as CrowdsourcedReliefCamp[];
      }
    }
  } catch {
    // ignore corrupt disk file
  }
  return [];
}

let volunteerCampsStore: CrowdsourcedReliefCamp[] = loadVolunteerCampsFromDisk();

function persistVolunteerCampsToDisk(): void {
  try {
    fs.writeFileSync(CAMPS_STATE_FILE, JSON.stringify(volunteerCampsStore, null, 2), 'utf-8');
  } catch {
    // Read-only serverless filesystem fallback: keep in-memory store
  }
}

export function resetVolunteerCampsForTest(): void {
  volunteerCampsStore = [];
  persistVolunteerCampsToDisk();
}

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

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'GET') {
    const limit = checkRateLimit(req, 'camps_get', 120, 60_000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      sendJson(res, 429, { error: 'Rate limit exceeded.' });
      return;
    }

    const reqUrl = new URL(req.url ?? '/api/camps', 'http://localhost');
    const latParam = reqUrl.searchParams.get('lat');
    const lngParam = reqUrl.searchParams.get('lng');
    const radiusKmParam = Number(reqUrl.searchParams.get('radiusKm') ?? '0');

    let filtered = [...volunteerCampsStore];
    if (latParam !== null && lngParam !== null) {
      const lat = Number(latParam);
      const lng = Number(lngParam);
      if (Number.isFinite(lat) && Number.isFinite(lng) && radiusKmParam > 0) {
        filtered = filtered.filter(
          (c) => haversineDistanceKm([lat, lng], c.coordinates) <= radiusKmParam,
        );
      }
    }

    sendJson(res, 200, {
      camps: filtered,
      total: filtered.length,
      fetchedAt: new Date().toISOString(),
    });
    return;
  }

  if (req.method === 'POST') {
    const limit = checkRateLimit(req, 'camps_post', 40, 60_000);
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

    // Check if UPVOTE action
    const upvoteParsed = UpvoteCampPayloadSchema.safeParse(rawBody);
    if (upvoteParsed.success) {
      const target = volunteerCampsStore.find((c) => c.id === upvoteParsed.data.campId);
      if (!target) {
        sendJson(res, 404, { error: `Volunteer relief camp ${upvoteParsed.data.campId} not found.` });
        return;
      }
      target.upvotes += 1;
      target.verifiedByCommunity = target.upvotes >= 3;
      persistVolunteerCampsToDisk();

      sendJson(res, 200, {
        ok: true,
        camp: target,
        camps: volunteerCampsStore,
      });
      return;
    }

    // Otherwise validate CREATE camp payload
    const createParsed = CreateCampPayloadSchema.safeParse(rawBody);
    if (!createParsed.success) {
      sendJson(res, 400, {
        error: 'Invalid volunteer relief camp payload.',
        details: createParsed.error.flatten().fieldErrors,
      });
      return;
    }

    const payload = createParsed.data;
    const nowIso = new Date().toISOString();
    const newCamp: CrowdsourcedReliefCamp = {
      id: `VCAMP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
      name: payload.name,
      country: payload.country,
      region: payload.region,
      coordinates: [
        Number(payload.coordinates[0].toFixed(5)),
        Number(payload.coordinates[1].toFixed(5)),
      ],
      capacityStatus: payload.capacityStatus,
      supplies: {
        water: payload.supplies.water,
        food: payload.supplies.food,
        medical: payload.supplies.medical,
        power: payload.supplies.power,
      },
      reportedBy: payload.reportedBy,
      contactOrNote: payload.contactOrNote?.trim() || undefined,
      timestamp: nowIso,
      upvotes: 1,
      verifiedByCommunity: false,
    };

    volunteerCampsStore = [newCamp, ...volunteerCampsStore].slice(0, 300);
    persistVolunteerCampsToDisk();

    sendJson(res, 201, {
      ok: true,
      camp: newCamp,
      camps: volunteerCampsStore,
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
