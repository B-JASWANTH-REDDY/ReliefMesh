import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  ManualOrderInputSchema,
  OrderDecisionSchema,
} from '../src/types/domain.ts';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';
import {
  appendAgentMessageInStore,
  checkRateLimit,
  getWorldState,
  resolveProposalInStore,
  setPendingProposalInStore,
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
  const limit = checkRateLimit(req, 'orders', 60, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  if (req.method === 'GET') {
    const state = getWorldState();
    sendJson(res, 200, { orders: state.orders, auditLogs: state.auditLogs });
    return;
  }

  if (req.method !== 'POST' && req.method !== 'PATCH') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Malformed JSON body.' });
    return;
  }

  if (req.method === 'PATCH') {
    const parsed = OrderDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, {
        error: 'Invalid order decision payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const result = resolveProposalInStore(parsed.data);
    if (!result.ok) {
      sendJson(res, result.statusCode, { error: result.error });
      return;
    }

    sendJson(res, 200, { state: result.state, order: result.order });
    return;
  }

  if (req.method === 'POST') {
    const parsed = ManualOrderInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, {
        error: 'Order validation failed.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const state = getWorldState();
    const camp = state.camps.find((c) => c.id === parsed.data.campId);
    if (!camp) {
      sendJson(res, 404, { error: 'Destination relief camp not found.' });
      return;
    }

    const run = executeDeterministicOrchestration({
      state,
      incidentType: 'MANUAL_DISPATCH',
      incidentTitle: `Emergency Order → ${camp.name}`,
      manualOrder: parsed.data,
      modelUsed: 'deterministic',
      mode: 'DEMO_MODE',
    });

    run.messages.forEach((m) => appendAgentMessageInStore(m));
    setPendingProposalInStore(run.proposal);
    sendJson(res, 201, { proposal: run.proposal, messages: run.messages, state: getWorldState() });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
