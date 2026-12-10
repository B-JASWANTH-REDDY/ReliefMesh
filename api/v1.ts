import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  DeliveryFailureReasonSchema,
  DeliveryStageSchema,
  FieldReportCategorySchema,
  LatLngSchema,
  OperatorRoleSchema,
  SupplyStockSchema,
} from '../src/types/domain.ts';
import { parseAndValidateCapXml } from '../src/services/capParser.ts';
import {
  exportStateToGeoJson,
  OPENAPI_V1_SPEC,
  validateGeoJsonImport,
} from '../src/services/interopExchange.ts';
import { evaluateFairShareAllocation } from '../src/services/fairShareEngine.ts';
import { runWhatIfScenario } from '../src/services/scenarioSimulationEngine.ts';
import { computeImpactIntelligence } from '../src/services/impactMetrics.ts';
import {
  buildDtnMuleBundlePacket,
  buildHl7FhirHospitalCapacityBundle,
  buildOasisEdxlDistributionEnvelopeXml,
  computeCampStockoutForecasts,
  computeColdChainTelemetry,
  fetchLiveAirspaceDeconfliction,
  fetchLiveElevationWindAndPlumeSafety,
  FRONTIER_CAPABILITY_LAYERS,
  generateTamperProofAidHandshake,
  verifyTamperProofAidHandshake,
} from '../src/services/frontierResilienceEngine.ts';
import {
  checkRateLimit,
  createResourceOfferInStore,
  getWorldState,
  importGeoJsonHazardsInStore,
  ingestCapAlertInStore,
  pledgeResourceOfferInStore,
  recordDeliveryProofInStore,
  recordOperatorFeedbackInStore,
  submitOperationalReportInStore,
  syncOfflineMutationsInStore,
  updateAllocationPolicyInStore,
  verifyOperationalReportInStore,
} from './_store.ts';

type ApiRequest = IncomingMessage & { body?: unknown; method?: string; url?: string };
type ApiResponse = ServerResponse;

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

const CapIngestSchema = z.object({
  xml: z.string().min(10).max(100_000),
  store: z.boolean().default(true),
});

const DeliveryActionSchema = z.object({
  orderId: z.string().min(2).max(40),
  action: z.enum(['CHECKPOINT', 'CONFIRM_FULL', 'CONFIRM_PARTIAL', 'REPORT_FAILURE']),
  otpCode: z.string().max(16).optional(),
  confirmationMethod: z.enum(['QR_SCAN', 'OTP_CODE', 'OPERATOR_VERIFIED']).optional(),
  deliveredCargo: SupplyStockSchema.optional(),
  failureReason: DeliveryFailureReasonSchema.optional(),
  stage: DeliveryStageSchema.optional(),
  locationLabel: z.string().max(120).optional(),
  coords: LatLngSchema.optional(),
  actorRef: z.string().min(1).max(80).default('Field Officer'),
  actorRole: OperatorRoleSchema.default('FIELD_OFFICER'),
  note: z.string().max(240).optional(),
});

const ReportActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('SUBMIT'),
    idempotencyKey: z.string().min(4).max(80),
    category: FieldReportCategorySchema,
    title: z.string().min(3).max(120),
    description: z.string().min(3).max(400),
    coords: LatLngSchema,
    locationAccuracyMeters: z.number().min(1).max(5000).default(35),
    organisationId: z.string().min(2).max(40).default('ORG-APSDMA'),
    reporterRef: z.string().min(2).max(80).default('Field Officer'),
  }),
  z.object({
    action: z.literal('VERIFY'),
    reportId: z.string().min(2).max(40),
    decision: z.enum(['CORROBORATED', 'VERIFIED', 'REJECTED']),
    actorRef: z.string().min(2).max(80).default('Duty Dispatcher'),
    actorRole: OperatorRoleSchema.default('DISPATCHER'),
    note: z.string().max(240).default(''),
  }),
]);

const FairSharePolicyUpdateSchema = z.object({
  operatorRole: OperatorRoleSchema.default('DISPATCHER'),
  regionalReserveRatioPct: z.number().min(0).max(50).optional(),
  maxSingleCampConcentrationPct: z.number().min(25).max(100).optional(),
  antiStarvationWaitThresholdMins: z.number().min(15).max(360).optional(),
  allowPartialAllocation: z.boolean().optional(),
  weights: z
    .object({
      unmetSeverity: z.number().min(0).max(1),
      waitTime: z.number().min(0).max(1),
      criticalShortage: z.number().min(0).max(1),
      population: z.number().min(0).max(1),
      vulnerability: z.number().min(0).max(1),
    })
    .optional(),
});

const NetworkActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('OFFER'),
    idempotencyKey: z.string().min(4).max(80),
    organisationId: z.string().min(2).max(40),
    warehouseId: z.string().min(2).max(40),
    cargo: SupplyStockSchema,
    transportVehicleCapacity: z.number().int().min(0).max(20).default(1),
    note: z.string().max(200).optional(),
    actorRole: OperatorRoleSchema.default('SUPPLIER'),
  }),
  z.object({
    action: z.literal('PLEDGE'),
    offerId: z.string().min(2).max(40),
    idempotencyKey: z.string().min(4).max(80),
    claimingOrgId: z.string().min(2).max(40).default('ORG-APSDMA'),
    actorRole: OperatorRoleSchema.default('DISPATCHER'),
  }),
]);

const ScenarioRequestSchema = z.object({
  scenarioId: z.enum([
    'FLOOD_NEW_DISTRICT',
    'MULTI_BRIDGE_FAILURE',
    'WAREHOUSE_FAILURE',
    'DUAL_CRITICAL_REQUESTS',
    'TRUCK_BREAKDOWN',
    'SUPPLIER_DELAY',
    'SHELTER_DEMAND_SURGE',
    'MULTI_ROAD_DISRUPTIONS',
  ]),
  seed: z.number().int().min(1).max(999999).default(2026),
  operatorRole: OperatorRoleSchema.default('DISPATCHER'),
});

const FeedbackSchema = z.object({
  replayId: z.string().min(2).max(60),
  orderId: z.string().max(40).optional(),
  category: z.enum([
    'HELPFUL_DECISION',
    'INCORRECT_EVIDENCE',
    'BAD_ALLOCATION',
    'UNSAFE_ROUTE_PROPOSAL',
    'MISSING_DATA',
    'INCORRECT_PREDICTION',
    'OTHER_ISSUE',
  ]),
  note: z.string().min(2).max(400),
  actorRole: OperatorRoleSchema.default('DISPATCHER'),
  organisationId: z.string().min(2).max(40).default('ORG-APSDMA'),
});

const SyncRequestSchema = z.object({
  mutations: z.array(z.any()).max(50),
  resolutionOverrides: z.record(z.string(), z.enum(['KEEP_SERVER', 'APPLY_CLIENT_DELTA', 'DISCARD'])).optional(),
});

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const limit = checkRateLimit(req, 'v1', 80, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded.' });
    return;
  }

  const rawUrl = req.url || '';
  const pathname = rawUrl.split('?')[0].replace(/^\/api\/v1\/?/, '');
  const method = req.method || 'GET';

  // GET /api/v1/openapi
  if (pathname === 'openapi' && method === 'GET') {
    sendJson(res, 200, OPENAPI_V1_SPEC);
    return;
  }

  // GET /api/v1/geojson
  if (pathname === 'geojson' && method === 'GET') {
    sendJson(res, 200, exportStateToGeoJson(getWorldState()));
    return;
  }

  // GET /api/v1/fairshare
  if (pathname === 'fairshare' && method === 'GET') {
    const state = getWorldState();
    sendJson(res, 200, {
      analysis: evaluateFairShareAllocation(state, state.allocationPolicy),
      policy: state.allocationPolicy,
    });
    return;
  }

  // GET /api/v1/impact
  if (pathname === 'impact' && method === 'GET') {
    sendJson(res, 200, computeImpactIntelligence(getWorldState()));
    return;
  }

  // GET /api/v1/frontier/telemetry
  if (pathname === 'frontier/telemetry' && method === 'GET') {
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const state = getWorldState();
    const defaultCenter = state.camps[0]?.coords ?? [17.385, 78.4867];
    const latRaw = Number(parsedUrl.searchParams.get('lat'));
    const lngRaw = Number(parsedUrl.searchParams.get('lng'));
    const lat = Number.isFinite(latRaw) && latRaw >= -90 && latRaw <= 90 ? latRaw : defaultCenter[0];
    const lng = Number.isFinite(lngRaw) && lngRaw >= -180 && lngRaw <= 180 ? lngRaw : defaultCenter[1];
    const regionName = (parsedUrl.searchParams.get('region') || 'Active Operations Theater').slice(0, 80);

    const [elevationWindSafety, airspaceDeconfliction] = await Promise.all([
      fetchLiveElevationWindAndPlumeSafety(lat, lng),
      fetchLiveAirspaceDeconfliction(lat, lng),
    ]);

    sendJson(res, 200, {
      layers: FRONTIER_CAPABILITY_LAYERS,
      elevationWindSafety,
      airspaceDeconfliction,
      campStockoutForecasts: computeCampStockoutForecasts(state),
      coldChainTelemetry: computeColdChainTelemetry(state),
      dtnMuleBundle: buildDtnMuleBundlePacket(state, regionName),
      generatedAt: new Date().toISOString(),
    });
    return;
  }

  // GET /api/v1/frontier/fhir-bundle
  if (pathname === 'frontier/fhir-bundle' && method === 'GET') {
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const regionName = (parsedUrl.searchParams.get('region') || 'Active Operations Theater').slice(0, 80);
    sendJson(res, 200, buildHl7FhirHospitalCapacityBundle(getWorldState(), regionName));
    return;
  }

  // GET /api/v1/frontier/edxl-envelope
  if (pathname === 'frontier/edxl-envelope' && method === 'GET') {
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const regionName = (parsedUrl.searchParams.get('region') || 'Active Operations Theater').slice(0, 80);
    const format = (parsedUrl.searchParams.get('format') || 'xml').toLowerCase();
    const xml = buildOasisEdxlDistributionEnvelopeXml(getWorldState(), regionName);
    if (format === 'json') {
      sendJson(res, 200, {
        standard: 'OASIS EDXL-DE 2.0 + CAP 1.2',
        regionName,
        xml,
      });
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.end(xml);
    return;
  }

  if (method !== 'POST') {
    sendJson(res, 405, { error: `Unsupported method ${method} for /api/v1/${pathname}` });
    return;
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  // POST /api/v1/cap/ingest
  if (pathname === 'cap/ingest') {
    const parsed = CapIngestSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid CAP ingestion payload.', details: parsed.error.flatten() });
      return;
    }
    const validation = parseAndValidateCapXml(parsed.data.xml);
    if (!validation.valid || !validation.alert) {
      sendJson(res, 422, { valid: false, errors: validation.errors, warnings: validation.warnings });
      return;
    }
    const state = parsed.data.store ? ingestCapAlertInStore(validation.alert) : getWorldState();
    sendJson(res, 200, { validation, state });
    return;
  }

  // POST /api/v1/geojson
  if (pathname === 'geojson') {
    const bodyObj = (rawBody ?? {}) as Record<string, unknown>;
    const actorRole = OperatorRoleSchema.safeParse(bodyObj.actorRole).success
      ? OperatorRoleSchema.parse(bodyObj.actorRole)
      : 'DISPATCHER';
    const check = validateGeoJsonImport(bodyObj.geojson ?? rawBody);
    if (!check.valid) {
      sendJson(res, 422, { valid: false, errors: check.errors });
      return;
    }
    const state = importGeoJsonHazardsInStore(check.importedHazardPolygons, actorRole);
    sendJson(res, 200, {
      valid: true,
      importedCount: check.importedHazardPolygons.length,
      state,
    });
    return;
  }

  // POST /api/v1/delivery
  if (pathname === 'delivery') {
    const parsed = DeliveryActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid delivery proof payload.', details: parsed.error.flatten() });
      return;
    }
    const result = recordDeliveryProofInStore(parsed.data);
    if (!result.ok) {
      sendJson(res, result.statusCode, { error: result.error, state: result.state });
      return;
    }
    sendJson(res, 200, { order: result.order, state: result.state });
    return;
  }

  // POST /api/v1/reports
  if (pathname === 'reports') {
    const parsed = ReportActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid operational report payload.', details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.action === 'SUBMIT') {
      const resSubmit = submitOperationalReportInStore(parsed.data);
      sendJson(res, 201, resSubmit);
      return;
    }
    const resVerify = verifyOperationalReportInStore(parsed.data);
    if (!resVerify.ok) {
      sendJson(res, resVerify.statusCode, { error: resVerify.error });
      return;
    }
    sendJson(res, 200, { state: resVerify.state });
    return;
  }

  // POST /api/v1/sync
  if (pathname === 'sync') {
    const parsed = SyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid offline sync batch payload.' });
      return;
    }
    const synced = syncOfflineMutationsInStore(parsed.data);
    sendJson(res, 200, synced);
    return;
  }

  // POST /api/v1/fairshare
  if (pathname === 'fairshare') {
    const parsed = FairSharePolicyUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid FairShare policy payload.', details: parsed.error.flatten() });
      return;
    }
    const { operatorRole, ...patch } = parsed.data;
    const updated = updateAllocationPolicyInStore(patch, operatorRole);
    if (!updated.ok) {
      sendJson(res, updated.statusCode, { error: updated.error });
      return;
    }
    sendJson(res, 200, {
      state: updated.state,
      analysis: evaluateFairShareAllocation(updated.state, updated.state.allocationPolicy),
    });
    return;
  }

  // POST /api/v1/network
  if (pathname === 'network') {
    const parsed = NetworkActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid multi-organisation network payload.', details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.action === 'OFFER') {
      const offered = createResourceOfferInStore(parsed.data);
      if (!offered.ok) {
        sendJson(res, offered.statusCode, { error: offered.error });
        return;
      }
      sendJson(res, offered.statusCode, { offer: offered.offer, state: offered.state });
      return;
    }
    const pledged = pledgeResourceOfferInStore(parsed.data);
    if (!pledged.ok) {
      sendJson(res, pledged.statusCode, { error: pledged.error });
      return;
    }
    sendJson(res, 200, { state: pledged.state });
    return;
  }

  // POST /api/v1/scenario
  if (pathname === 'scenario') {
    const parsed = ScenarioRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid counterfactual scenario payload.' });
      return;
    }
    const comparison = runWhatIfScenario({
      liveState: getWorldState(),
      scenarioId: parsed.data.scenarioId,
      seed: parsed.data.seed,
    });
    sendJson(res, 200, { comparison });
    return;
  }

  // POST /api/v1/feedback
  if (pathname === 'feedback') {
    const parsed = FeedbackSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid operator feedback payload.' });
      return;
    }
    const saved = recordOperatorFeedbackInStore(parsed.data);
    sendJson(res, 201, saved);
    return;
  }

  // POST /api/v1/frontier/verify-handshake
  if (pathname === 'frontier/verify-handshake') {
    const HandshakeSchema = z.object({
      mode: z.enum(['GENERATE', 'VERIFY']).default('GENERATE'),
      orderId: z.string().min(2).max(60),
      campId: z.string().min(2).max(60),
      campName: z.string().min(2).max(120),
      cargoSummary: z.string().min(2).max(200),
      issuedAt: z.string().optional(),
      nonceHex: z.string().optional(),
      sha256DigestHex: z.string().optional(),
      handshakeId: z.string().optional(),
    });
    const parsed = HandshakeSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Invalid WebCrypto QR handshake payload.', details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.mode === 'VERIFY' && parsed.data.sha256DigestHex && parsed.data.issuedAt && parsed.data.nonceHex) {
      const check = await verifyTamperProofAidHandshake({
        handshakeId: parsed.data.handshakeId ?? 'HSHK-CHECK',
        orderId: parsed.data.orderId,
        campId: parsed.data.campId,
        campName: parsed.data.campName,
        cargoSummary: parsed.data.cargoSummary,
        issuedAt: parsed.data.issuedAt,
        nonceHex: parsed.data.nonceHex,
        sha256DigestHex: parsed.data.sha256DigestHex,
      });
      sendJson(res, 200, check);
      return;
    }
    const generated = await generateTamperProofAidHandshake(parsed.data);
    sendJson(res, 200, generated);
    return;
  }

  // POST /api/v1/frontier/dtn-bundle
  if (pathname === 'frontier/dtn-bundle') {
    const bodyObj = (rawBody ?? {}) as Record<string, unknown>;
    const regionName = String(bodyObj.regionName ?? 'Active Operations Theater').slice(0, 80);
    const bundle = buildDtnMuleBundlePacket(getWorldState(), regionName);
    sendJson(res, 200, { bundle });
    return;
  }

  sendJson(res, 404, { error: `Unknown /api/v1 endpoint: ${pathname}` });
}
