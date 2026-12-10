import type { IncomingMessage, ServerResponse } from 'node:http';
import { StateMutationSchema } from '../src/types/domain.ts';
import {
  adjustStockInStore,
  checkRateLimit,
  getWorldState,
  markTruckDeliveredInStore,
  resetWorldState,
  toggleWarehouseInStore,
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
  const limit = checkRateLimit(req, 'state', 90, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  if (req.method === 'GET') {
    const state = getWorldState();
    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
    );
    const configuredModel = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
    sendJson(res, 200, {
      ...state,
      meta: {
        hasGeminiKey,
        configuredModel,
        demoModeDefault: process.env.DEMO_MODE === 'true',
      },
    });
    return;
  }

  if (req.method === 'POST' || req.method === 'PATCH') {
    let rawBody: unknown;
    try {
      rawBody = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: 'Malformed JSON body.' });
      return;
    }

    const parsed = StateMutationSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, {
        error: 'Validation failed.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const m = parsed.data;
    if (m.action === 'RESET') {
      sendJson(res, 200, resetWorldState());
      return;
    }
    if (m.action === 'TOGGLE_WAREHOUSE') {
      const result = toggleWarehouseInStore(m.warehouseId, m.operatorRole, m.status);
      if (!result.ok) {
        sendJson(res, result.error?.includes('Viewer') ? 403 : 400, { error: result.error });
        return;
      }
      sendJson(res, 200, result.state);
      return;
    }
    if (m.action === 'ADJUST_STOCK') {
      const result = adjustStockInStore(m.warehouseId, m.supplyKey, m.delta, m.operatorRole);
      if (!result.ok) {
        sendJson(res, result.error?.includes('Viewer') ? 403 : 409, { error: result.error });
        return;
      }
      sendJson(res, 200, result.state);
      return;
    }
    if (m.action === 'MARK_DELIVERED') {
      sendJson(res, 200, markTruckDeliveredInStore(m.truckId));
      return;
    }
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
