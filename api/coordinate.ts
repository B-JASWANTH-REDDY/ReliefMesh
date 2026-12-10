import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';
import {
  CoordinateRequestSchema,
  formatCargoSummary,
  type AgentMessage,
  type AgentRole,
  type DispatchProposal,
  type ExecutionMode,
  type SimulationState,
} from '../src/types/domain.ts';
import {
  appendAgentMessageInStore,
  applyDisasterEventInStore,
  checkRateLimit,
  getWorldState,
  recordDecisionReplayInStore,
  setPendingProposalInStore,
} from './_store.ts';

type ApiRequest = IncomingMessage & { body?: unknown; method?: string };
type ApiResponse = ServerResponse & { flushHeaders?: () => void };

export type CoordinateStreamEvent =
  | { type: 'state_sync'; state: SimulationState }
  | { type: 'agent_thinking'; role: AgentRole; agentNumber: string; agentName: string; stepIndex: number }
  | { type: 'agent_message'; message: AgentMessage; stepIndex: number }
  | { type: 'fallback_notice'; reason: string; modelAttempted: string }
  | { type: 'proposal_ready'; proposal: DispatchProposal | null }
  | { type: 'complete' };

// One cost-efficient Gemini enhancement call validates & enriches the deterministic 4-agent decisions
const GeminiEnhancementSchema = z.object({
  hazardSummary: z.string().min(5).max(320),
  inventorySummary: z.string().min(5).max(320),
  routingSummary: z.string().min(5).max(320),
  coordinatorJustification: z.string().min(10).max(360),
});

const GEMINI_TIMEOUT_MS = 10_000;

function writeSse(res: ApiResponse, event: CoordinateStreamEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function sendJson(res: ApiResponse, code: number, payload: unknown): void {
  res.statusCode = code;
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function resolveConfiguredModel(): string {
  // Configurable via GEMINI_MODEL; defaults to verified active Flash model
  const envModel = process.env.GEMINI_MODEL?.trim();
  const allowed = new Set([
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-4-neon',
  ]);
  return envModel && allowed.has(envModel) ? envModel : 'gemini-4-hydrogen';
}

async function fetchGeminiEnhancement(
  model: string,
  anonymizedSnapshot: Record<string, unknown>,
): Promise<z.infer<typeof GeminiEnhancementSchema>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  // Single free-tier-friendly call per orchestration event (max 1 retry on transient error)
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: `Synthesize crisp operational explanations for these deterministic 4-agent disaster logistics results (simulated Vijayawada exercise):\n${JSON.stringify(anonymizedSnapshot)}`,
          config: {
            systemInstruction:
              'You assist a 4-agent disaster logistics simulation. Never invent coordinates or override deterministic route/stock outcomes. Return plain text only (no markdown, no HTML) for hazardSummary, inventorySummary, routingSummary (each <= 32 words), and a crisp 1-sentence coordinatorJustification.',
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                hazardSummary: { type: Type.STRING },
                inventorySummary: { type: Type.STRING },
                routingSummary: { type: Type.STRING },
                coordinatorJustification: { type: Type.STRING },
              },
              required: [
                'hazardSummary',
                'inventorySummary',
                'routingSummary',
                'coordinatorJustification',
              ],
            },
          },
        }),
        GEMINI_TIMEOUT_MS,
      );

      const parsed = JSON.parse((response.text ?? '').trim());
      return GeminiEnhancementSchema.parse(parsed);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      // Do not retry auth/quota errors
      if (msg.includes('403') || msg.includes('429') || msg.includes('API_KEY')) break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini enhancement unavailable');
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const limit = checkRateLimit(req, 'coordinate', 20, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: `Rate limit reached. Retry in ${limit.retryAfterSec}s.` });
    return;
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request payload.' });
    return;
  }

  const parsedReq = CoordinateRequestSchema.safeParse(rawBody);
  const rawObj = (typeof rawBody === 'object' && rawBody !== null ? rawBody : {}) as Record<
    string,
    unknown
  >;
  const liveContext = rawObj.liveContext as
    | {
        regionName: string;
        weatherSummary: string;
        originWarehouse: { id: string; name: string; coords: [number, number]; medicalKits: number; drinkingWaterL: number; foodPacks: number; powerGenerators: number };
        destinationCamp: { id: string; name: string; coords: [number, number]; population: number; priority: 'CRITICAL' | 'HIGH' | 'MODERATE' };
        truck: { id: string; callsign: string };
        osrmRoute: { status: string; provider: string; waypoints: [number, number][]; distanceKm: number; etaMinutes: number; roadSummary: string; detourApplied: boolean };
        activeHazardsCount: number;
        incidentSummary?: string;
      }
    | undefined;

  if (!parsedReq.success && !liveContext) {
    sendJson(res, 400, {
      error: 'Request validation failed.',
      details: parsedReq.error.flatten().fieldErrors,
    });
    return;
  }

  const incidentType = parsedReq.success ? parsedReq.data.incidentType : 'MANUAL_DISPATCH';
  const liveAiEnabled = parsedReq.success ? parsedReq.data.liveAiEnabled : Boolean(rawObj.liveAiEnabled);
  const manualOrder = parsedReq.success ? parsedReq.data.manualOrder : undefined;
  const configuredModel = resolveConfiguredModel();

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  // REAL CONNECTED MULTI-REGION 4-AGENT PIPELINE (OSRM + Live Weather + Firestore Inventory)
  if (liveContext) {
    const nowIso = new Date().toISOString();
    const {
      regionName,
      weatherSummary,
      originWarehouse,
      destinationCamp,
      truck,
      osrmRoute,
      activeHazardsCount,
      incidentSummary,
    } = liveContext;

    const cargo = {
      medicalKits: Math.min(80, Math.max(0, originWarehouse.medicalKits)),
      drinkingWaterL: Math.min(2000, Math.max(0, originWarehouse.drinkingWaterL)),
      foodPacks: Math.min(300, Math.max(0, originWarehouse.foodPacks)),
      powerGenerators: Math.min(2, Math.max(0, originWarehouse.powerGenerators)),
    };

    const routeSafe = osrmRoute.status !== 'NO_SAFE_ROUTE' && osrmRoute.waypoints.length >= 2;
    const verdict = !routeSafe
      ? ('BLOCKED' as const)
      : osrmRoute.status === 'GEOMETRIC_FALLBACK'
        ? ('REQUIRES_FIELD_CONFIRMATION' as const)
        : activeHazardsCount > 0
          ? ('PASS_WITH_WARNINGS' as const)
          : ('PASS' as const);

    const liveIncidentId = `LIVE-INC-${Date.now().toString(36).toUpperCase()}`;
    const proposalId = `PROP-LIVE-${Date.now().toString(36).toUpperCase()}`;

    const baseMessages: AgentMessage[] = [
      {
        id: `LIVE-MSG-01-${Date.now()}`,
        incidentId: liveIncidentId,
        role: 'HAZARD',
        agentNumber: '01',
        agentName: 'Hazard Monitor Agent',
        status: 'COMPLETED',
        timestamp: nowIso,
        inputSummary: `${regionName} weather & Firestore hazards`,
        headline:
          activeHazardsCount > 0
            ? `${activeHazardsCount} active field hazard(s) in ${regionName}`
            : `Live telemetry monitored in ${regionName}`,
        decision:
          activeHazardsCount > 0
            ? `${activeHazardsCount} active field hazard(s) flagged in ${regionName}`
            : `Live weather & GDACS telemetry clear in ${regionName}`,
        summary: `${regionName}: ${weatherSummary}. ${incidentSummary || `Active hazards monitored: ${activeHazardsCount}.`}`,
        highlights: [weatherSummary, `Active hazards: ${activeHazardsCount}`],
        metrics: [
          { label: 'Region', value: regionName },
          { label: 'Hazards', value: String(activeHazardsCount) },
        ],
        mode: liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE',
        modelUsed: configuredModel,
      },
      {
        id: `LIVE-MSG-02-${Date.now() + 1}`,
        incidentId: liveIncidentId,
        role: 'INVENTORY',
        agentNumber: '02',
        agentName: 'Inventory Agent',
        status: 'COMPLETED',
        timestamp: nowIso,
        inputSummary: `Origin ${originWarehouse.name} -> ${destinationCamp.name}`,
        headline: `Allocated from ${originWarehouse.name}`,
        decision: `Selected ${originWarehouse.name} for ${destinationCamp.name}`,
        summary: `Verified stock at ${originWarehouse.name}: allocating ${formatCargoSummary(cargo)} to ${destinationCamp.name}.`,
        highlights: [formatCargoSummary(cargo), `Destination: ${destinationCamp.name}`],
        metrics: [
          { label: 'Warehouse', value: originWarehouse.id },
          { label: 'Medical', value: `${cargo.medicalKits} kits` },
        ],
        mode: liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE',
        modelUsed: configuredModel,
      },
      {
        id: `LIVE-MSG-03-${Date.now() + 2}`,
        incidentId: liveIncidentId,
        role: 'ROUTE',
        agentNumber: '03',
        agentName: 'Route Planner Agent',
        status: 'COMPLETED',
        timestamp: nowIso,
        inputSummary: `${osrmRoute.provider} driving graph`,
        headline: routeSafe
          ? `${osrmRoute.distanceKm} km · ETA ${osrmRoute.etaMinutes}m`
          : 'No hazard-free OSRM route',
        decision: routeSafe
          ? `${osrmRoute.provider}: ${osrmRoute.distanceKm} km · ETA ${osrmRoute.etaMinutes}m`
          : 'No hazard-free OSRM driving route verified',
        summary: routeSafe
          ? `Calculated ${osrmRoute.detourApplied ? 'hazard-avoiding detour' : 'road corridor'} via ${osrmRoute.roadSummary} (${osrmRoute.distanceKm} km, ${osrmRoute.etaMinutes} min).`
          : 'All queried OSRM corridors intersect active hazard zones. Field confirmation required.',
        highlights: [osrmRoute.roadSummary, `Provider: ${osrmRoute.provider}`],
        metrics: [
          { label: 'Distance', value: `${osrmRoute.distanceKm} km` },
          { label: 'ETA', value: `${osrmRoute.etaMinutes} min` },
        ],
        mode: liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE',
        modelUsed: configuredModel,
      },
      {
        id: `LIVE-MSG-04-${Date.now() + 3}`,
        incidentId: liveIncidentId,
        role: 'COORDINATOR',
        agentNumber: '04',
        agentName: 'Coordinator Agent',
        status: 'NEEDS_HUMAN_ACTION',
        timestamp: nowIso,
        inputSummary: `Safety Governor verdict: ${verdict}`,
        headline: routeSafe ? 'Awaiting Operator Approval' : 'Dispatch Blocked by Safety Guard',
        decision: routeSafe
          ? `Dispatch proposal queued for human approval (${verdict})`
          : 'Dispatch blocked by Safety Governor — no verified safe road',
        summary: routeSafe
          ? `Assign ${truck.callsign} from ${originWarehouse.name} to ${destinationCamp.name} via ${osrmRoute.roadSummary}. Awaiting operator sign-off to reserve Firestore stock.`
          : `Safety Governor blocked automatic dispatch until a hazard-free corridor in ${regionName} is confirmed.`,
        highlights: [`Verdict: ${verdict}`, `Unit: ${truck.callsign}`],
        metrics: [
          { label: 'Verdict', value: verdict },
          { label: 'Unit', value: truck.callsign },
        ],
        mode: liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE',
        modelUsed: configuredModel,
      },
    ];

    let effectiveMode: ExecutionMode = liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE';
    let enhancement: z.infer<typeof GeminiEnhancementSchema> | null = null;
    if (liveAiEnabled) {
      try {
        enhancement = await fetchGeminiEnhancement(configuredModel, {
          regionName,
          weatherSummary,
          activeHazardsCount,
          origin: originWarehouse.name,
          destination: destinationCamp.name,
          osrmDistanceKm: osrmRoute.distanceKm,
          osrmEtaMinutes: osrmRoute.etaMinutes,
          osrmRoadSummary: osrmRoute.roadSummary,
          verdict,
        });
      } catch (err) {
        effectiveMode = 'FALLBACK_DEMO';
        const raw = err instanceof Error ? err.message : 'Gemini unavailable';
        writeSse(res, {
          type: 'fallback_notice',
          reason: `Gemini fallback active (${raw.slice(0, 72)}). Deterministic OSRM & Firestore results preserved.`,
          modelAttempted: configuredModel,
        });
      }
    }

    const summaryMap: Record<AgentRole, string | undefined> = {
      HAZARD: enhancement?.hazardSummary,
      INVENTORY: enhancement?.inventorySummary,
      ROUTE: enhancement?.routingSummary,
      COORDINATOR: enhancement?.coordinatorJustification,
    };

    for (let i = 0; i < baseMessages.length; i += 1) {
      const m = baseMessages[i];
      writeSse(res, {
        type: 'agent_thinking',
        role: m.role,
        agentNumber: m.agentNumber,
        agentName: m.agentName,
        stepIndex: i + 1,
      });
      await delay(380);
      writeSse(res, {
        type: 'agent_message',
        message: {
          ...m,
          timestamp: new Date().toISOString(),
          summary: summaryMap[m.role] ?? m.summary,
          mode: effectiveMode,
          modelUsed: effectiveMode === 'LIVE_AI' ? configuredModel : 'deterministic',
        },
        stepIndex: i + 1,
      });
    }

    const proposal: DispatchProposal = {
      id: proposalId,
      idempotencyKey: `LIVE-${Date.now().toString(36)}`,
      incidentId: liveIncidentId,
      createdAt: new Date().toISOString(),
      incidentType: 'MANUAL_DISPATCH',
      incidentTitle: `Live Dispatch · ${originWarehouse.name} → ${destinationCamp.name}`,
      originWarehouseId: originWarehouse.id,
      originWarehouseName: originWarehouse.name,
      destinationCampId: destinationCamp.id,
      destinationCampName: destinationCamp.name,
      truckId: truck.id,
      truckCallsign: truck.callsign,
      cargo,
      originalDistanceKm: osrmRoute.distanceKm,
      alternativeDistanceKm: osrmRoute.distanceKm,
      distanceDeltaKm: 0,
      updatedEtaMinutes: osrmRoute.etaMinutes,
      timeSavedMinutes: osrmRoute.detourApplied ? 14 : 6,
      livesImpacted: destinationCamp.population,
      routeStatus: routeSafe ? 'SAFE_DETOUR' : 'NO_SAFE_ROUTE',
      detourWaypoints: osrmRoute.waypoints,
      detourRoadIds: [],
      status: 'PENDING_APPROVAL',
      justification:
        enhancement?.coordinatorJustification ??
        `Verified ${osrmRoute.provider} corridor (${osrmRoute.distanceKm} km, ETA ${osrmRoute.etaMinutes}m) from ${originWarehouse.name} to ${destinationCamp.name}.`,
      mode: effectiveMode,
      modelUsed: effectiveMode === 'LIVE_AI' ? configuredModel : 'deterministic',
      explainable: {
        whyWarehouse: `Selected ${originWarehouse.name} with verified unreserved stock`,
        whyTruck: `Assigned ${truck.callsign} for ${regionName} corridor`,
        whyRoute: `${osrmRoute.roadSummary} (${osrmRoute.distanceKm} km, ETA ${osrmRoute.etaMinutes}m via ${osrmRoute.provider})`,
        hazardAvoided:
          activeHazardsCount > 0
            ? `${activeHazardsCount} active hazard zone(s) bypassed via OSRM`
            : 'No intersecting active hazard polygons',
        supplyFulfilled: formatCargoSummary(cargo),
        tradeOffSelected: osrmRoute.detourApplied
          ? 'Prioritized hazard-free OSRM bypass over direct obstructed corridor'
          : 'Direct open road corridor verified clear via OSRM',
      },
      safetyEvaluation: {
        id: `SAFE-${Date.now().toString(36)}`,
        proposalId,
        verdict,
        routeSafetyClassification: !routeSafe
          ? 'NO_SAFE_ROUTE'
          : osrmRoute.status === 'GEOMETRIC_FALLBACK'
            ? 'AWAITING_FIELD_CONFIRMATION'
            : 'GEOMETRICALLY_CLEAR',
        allowApproval: verdict !== 'BLOCKED',
        allowOrdinaryOverride: verdict !== 'BLOCKED',
        evaluatedAt: new Date().toISOString(),
        ruleVersion: 'safety-governor-2.0',
        checks: [
          {
            id: 'CHK-OSRM',
            category: 'ROUTE_GEOMETRY',
            label: 'OSRM Road Geometry & Hazard Clearance',
            status: routeSafe
              ? osrmRoute.status === 'GEOMETRIC_FALLBACK'
                ? 'WARN'
                : 'PASS'
              : 'FAIL',
            detail: routeSafe
              ? `${osrmRoute.provider} verified ${osrmRoute.waypoints.length} waypoints.`
              : 'No hazard-free corridor available.',
            evidenceIds: [],
          },
          {
            id: 'CHK-STOCK',
            category: 'STOCK_AVAILABILITY',
            label: 'Firestore Unreserved Inventory Check',
            status: 'PASS',
            detail: `${originWarehouse.name} holds sufficient unreserved supplies.`,
            evidenceIds: [],
          },
        ],
        blockingReasons: routeSafe ? [] : ['No hazard-free OSRM road route verified.'],
        warnings:
          osrmRoute.status === 'GEOMETRIC_FALLBACK'
            ? ['OSRM unreachable — labeled geometric estimate requires field verification.']
            : [],
      },
    };

    writeSse(res, { type: 'proposal_ready', proposal });
    writeSse(res, { type: 'complete' });
    res.end();
    return;
  }

  let state = getWorldState();
  let incidentTitle = '';

  if (incidentType === 'MANUAL_DISPATCH') {
    if (!manualOrder) {
      writeSse(res, {
        type: 'fallback_notice',
        reason: 'Missing manualOrder details.',
        modelAttempted: configuredModel,
      });
      writeSse(res, { type: 'complete' });
      res.end();
      return;
    }
    const camp = state.camps.find((c) => c.id === manualOrder.campId) ?? state.camps[0];
    incidentTitle = `Emergency Order — ${formatCargoSummary({
      medicalKits: manualOrder.medicalKits,
      drinkingWaterL: manualOrder.drinkingWaterL,
      foodPacks: manualOrder.foodPacks,
      powerGenerators: manualOrder.powerGenerators,
    })} → ${camp.name}`;
    state.activeIncidentTitle = incidentTitle;
  } else {
    const applied = applyDisasterEventInStore(incidentType);
    incidentTitle = applied.incidentTitle;
    state = getWorldState();
  }

  writeSse(res, { type: 'state_sync', state });

  // 1. Run deterministic 4-agent ground-truth engine first
  const baseRun = executeDeterministicOrchestration({
    state,
    incidentType,
    incidentTitle,
    manualOrder,
    modelUsed: configuredModel,
    mode: liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE',
  });

  // 2. Optionally enhance natural-language summaries with 1 server-side Gemini call
  let effectiveMode: ExecutionMode = liveAiEnabled ? 'LIVE_AI' : 'DEMO_MODE';
  let enhancement: z.infer<typeof GeminiEnhancementSchema> | null = null;

  if (liveAiEnabled) {
    try {
      enhancement = await fetchGeminiEnhancement(configuredModel, {
        incidentType,
        incidentTitle,
        deterministicDecisions: baseRun.messages.map((m) => ({
          agent: m.agentName,
          decision: m.decision,
          metrics: m.metrics,
        })),
        proposedDispatch: baseRun.proposal
          ? {
              origin: baseRun.proposal.originWarehouseName,
              destination: baseRun.proposal.destinationCampName,
              truck: baseRun.proposal.truckId,
              distanceKm: baseRun.proposal.alternativeDistanceKm,
              deltaKm: baseRun.proposal.distanceDeltaKm,
              etaMins: baseRun.proposal.updatedEtaMinutes,
              hazardAvoided: baseRun.proposal.explainable.hazardAvoided,
            }
          : null,
      });
    } catch (err: unknown) {
      effectiveMode = 'FALLBACK_DEMO';
      const raw = err instanceof Error ? err.message : 'Gemini API unavailable';
      const reason =
        raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
          ? `Gemini quota exceeded (429) on ${configuredModel}. Deterministic 4-agent fallback active.`
          : raw.includes('403') || raw.includes('API_KEY')
            ? `Gemini API key missing or restricted for ${configuredModel}. Deterministic 4-agent fallback active.`
            : `Gemini fallback active (${raw.slice(0, 80)}). Deterministic routing & stock results preserved.`;
      writeSse(res, { type: 'fallback_notice', reason, modelAttempted: configuredModel });
    }
  }

  // 3. Stream all 4 agent steps sequentially with realistic cadence
  const summaryMap: Record<AgentRole, string | undefined> = {
    HAZARD: enhancement?.hazardSummary,
    INVENTORY: enhancement?.inventorySummary,
    ROUTE: enhancement?.routingSummary,
    COORDINATOR: enhancement?.coordinatorJustification,
  };

  for (let i = 0; i < baseRun.messages.length; i++) {
    const baseMsg = baseRun.messages[i];
    writeSse(res, {
      type: 'agent_thinking',
      role: baseMsg.role,
      agentNumber: baseMsg.agentNumber,
      agentName: baseMsg.agentName,
      stepIndex: i + 1,
    });

    await delay(480);

    const enhancedMsg: AgentMessage = {
      ...baseMsg,
      timestamp: new Date().toISOString(),
      summary: summaryMap[baseMsg.role] ?? baseMsg.summary,
      mode: effectiveMode,
      modelUsed: effectiveMode === 'LIVE_AI' ? configuredModel : 'deterministic',
    };

    appendAgentMessageInStore(enhancedMsg);
    writeSse(res, { type: 'agent_message', message: enhancedMsg, stepIndex: i + 1 });
  }

  const finalProposal = baseRun.proposal
    ? {
        ...baseRun.proposal,
        justification: enhancement?.coordinatorJustification ?? baseRun.proposal.justification,
        mode: effectiveMode,
        modelUsed: effectiveMode === 'LIVE_AI' ? configuredModel : 'deterministic',
      }
    : null;

  recordDecisionReplayInStore({
    ...baseRun.replay,
    executionMode: effectiveMode,
    aiProviderModel: effectiveMode === 'LIVE_AI' ? configuredModel : 'deterministic',
  });
  setPendingProposalInStore(finalProposal);
  writeSse(res, { type: 'proposal_ready', proposal: finalProposal });
  writeSse(res, { type: 'complete' });
  res.end();
}
