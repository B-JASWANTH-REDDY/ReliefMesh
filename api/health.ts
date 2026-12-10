import type { IncomingMessage, ServerResponse } from 'node:http';
import { checkRateLimit } from './_store.ts';

type ApiRequest = IncomingMessage & { method?: string };
type ApiResponse = ServerResponse;

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed.' }));
    return;
  }

  const limit = checkRateLimit(req, 'health', 120, 60_000);
  if (!limit.allowed) {
    res.statusCode = 429;
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Rate limit exceeded.' }));
    return;
  }

  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
  );
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      ok: true,
      service: 'reliefmesh-ai',
      version: '2.5.0',
      hasGeminiKey,
      model,
      subsystems: {
        disastersCache3MinTtl: true,
        sheltersOverpass24hGridCache: true,
        frontierEngine17Layers: true,
        capEdxlFhirStandards: true,
        osrmHazardAvoidanceRouting: true,
        webCryptoQrHandshake: true,
        dtnBundleProtocolV7: true,
      },
      timestamp: new Date().toISOString(),
    }),
  );
}
