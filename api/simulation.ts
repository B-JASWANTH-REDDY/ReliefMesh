import type { IncomingMessage, ServerResponse } from 'node:http';
import { SimulationActionSchema } from '../src/types/domain.ts';
import {
  applyDisasterEventInStore,
  checkRateLimit,
  getWorldState,
  resetWorldState,
} from './_store.ts';

type ApiRequest = IncomingMessage & { body?: unknown; method?: string };
type ApiResponse = ServerResponse;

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
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'simulation', 30, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Simulation rate limit exceeded.' });
    return;
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Malformed JSON body.' });
    return;
  }

  const parsed = SimulationActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendJson(res, 400, {
      error: 'Invalid simulation event.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (parsed.data.event === 'RESET_SIMULATION') {
    sendJson(res, 200, { state: resetWorldState() });
    return;
  }

  const applied = applyDisasterEventInStore(parsed.data.event, parsed.data.warehouseId);
  sendJson(res, 200, { ...applied, state: getWorldState() });
}
