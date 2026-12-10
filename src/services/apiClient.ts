import type { CoordinateStreamEvent } from '../../api/coordinate.ts';
import type {
  AllocationPolicy,
  CapValidationResult,
  DeliveryFailureReason,
  DeliveryStage,
  FairShareAnalysis,
  FieldReportCategory,
  IncidentType,
  LatLngTuple,
  ManualOrderInput,
  OperatorFeedbackCategory,
  OperatorRole,
  OrderDecisionRequest,
  QueuedMutation,
  ReliefOrder,
  ScenarioComparisonResult,
  SimulationState,
  SupplyKey,
  SupplyStock,
  SyncConflict,
  WeatherObservation,
  WhatIfScenarioId,
} from '../types/domain.ts';

const STATE_CACHE_KEY = 'reliefmesh_v2_state_cache';

export interface WorldStateResponse extends SimulationState {
  meta?: {
    hasGeminiKey: boolean;
    configuredModel: string;
    demoModeDefault: boolean;
  };
}

export function loadCachedWorldState(): WorldStateResponse | null {
  try {
    const raw = localStorage.getItem(STATE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WorldStateResponse;
  } catch {
    return null;
  }
}

export function saveCachedWorldState(state: SimulationState): void {
  try {
    localStorage.setItem(STATE_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore private-browsing quota issues
  }
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; errors?: string[] };
    if (data.error) return data.error;
    if (Array.isArray(data.errors) && data.errors.length > 0) return data.errors.join(' ');
    return fallback;
  } catch {
    return fallback;
  }
}

export async function fetchWorldState(): Promise<WorldStateResponse> {
  const res = await fetch('/api/state', { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Failed to load state (${res.status})`));
  }
  const data = (await res.json()) as WorldStateResponse;
  saveCachedWorldState(data);
  return data;
}

export async function fetchLiveWeather(): Promise<WeatherObservation> {
  try {
    const res = await fetch('/api/weather', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as WeatherObservation;
  } catch {
    return {
      available: false,
      location: 'Vijayawada · 16.51°N, 80.63°E',
      temperatureC: null,
      precipitationMm: null,
      windSpeedKmh: null,
      condition: 'WEATHER DATA UNAVAILABLE',
      source: 'UNAVAILABLE',
      fetchedAt: new Date().toISOString(),
    };
  }
}

export async function resetSimulationApi(): Promise<SimulationState> {
  const res = await fetch('/api/simulation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'RESET_SIMULATION' }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Reset failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState };
  saveCachedWorldState(data.state);
  return data.state;
}

export async function toggleWarehouseApi(
  warehouseId: string,
  operatorRole: OperatorRole,
  status?: 'ONLINE' | 'OFFLINE',
): Promise<SimulationState> {
  const res = await fetch('/api/state', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'TOGGLE_WAREHOUSE', warehouseId, status, operatorRole }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Warehouse update failed (${res.status})`));
  }
  const state = (await res.json()) as SimulationState;
  saveCachedWorldState(state);
  return state;
}

export async function adjustWarehouseStockApi(
  warehouseId: string,
  supplyKey: SupplyKey,
  delta: number,
  operatorRole: OperatorRole,
): Promise<SimulationState> {
  const res = await fetch('/api/state', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'ADJUST_STOCK', warehouseId, supplyKey, delta, operatorRole }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Stock adjustment failed (${res.status})`));
  }
  const state = (await res.json()) as SimulationState;
  saveCachedWorldState(state);
  return state;
}

export async function markTruckDeliveredApi(truckId: string): Promise<SimulationState> {
  const res = await fetch('/api/state', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'MARK_DELIVERED', truckId }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Delivery sync failed (${res.status})`));
  }
  const state = (await res.json()) as SimulationState;
  saveCachedWorldState(state);
  return state;
}

export async function resolveOrderDecisionApi(
  payload: OrderDecisionRequest & { organisationId?: string },
): Promise<{ state: SimulationState; order: ReliefOrder }> {
  const res = await fetch('/api/orders', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Order decision failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState; order: ReliefOrder };
  saveCachedWorldState(data.state);
  return data;
}

export async function streamCoordinationApi(
  payload: {
    incidentType: IncidentType;
    liveAiEnabled: boolean;
    manualOrder?: ManualOrderInput;
    liveContext?: Record<string, unknown>;
  },
  onEvent: (event: CoordinateStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/coordinate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Coordination failed (${res.status})`));
  }

  if (!res.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      const lines = chunk
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('data:'));

      for (const line of lines) {
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const parsed = JSON.parse(jsonStr) as CoordinateStreamEvent;
          onEvent(parsed);
        } catch {
          // Ignore malformed SSE frame
        }
      }
    }
  }
}

// ============================================================================
// VERSIONED /api/v1/* TRUST, FAIRSHARE, DELIVERY PROOF, CAP, SYNC & NETWORK APIs
// ============================================================================

export async function ingestCapXmlApi(xml: string): Promise<{
  validation: CapValidationResult;
  state: SimulationState;
}> {
  const res = await fetch('/api/v1/cap/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xml, store: true }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `CAP validation failed (${res.status})`));
  }
  const data = (await res.json()) as { validation: CapValidationResult; state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function importGeoJsonApi(
  geojson: unknown,
  actorRole: OperatorRole,
): Promise<{ importedCount: number; state: SimulationState }> {
  const res = await fetch('/api/v1/geojson', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geojson, actorRole }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `GeoJSON import failed (${res.status})`));
  }
  const data = (await res.json()) as { importedCount: number; state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function recordDeliveryProofApi(payload: {
  orderId: string;
  action: 'CHECKPOINT' | 'CONFIRM_FULL' | 'CONFIRM_PARTIAL' | 'REPORT_FAILURE';
  otpCode?: string;
  confirmationMethod?: 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED';
  deliveredCargo?: SupplyStock;
  failureReason?: DeliveryFailureReason;
  stage?: DeliveryStage;
  locationLabel?: string;
  coords?: LatLngTuple;
  actorRef: string;
  actorRole: OperatorRole;
  note?: string;
}): Promise<{ order: ReliefOrder; state: SimulationState }> {
  const res = await fetch('/api/v1/delivery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Delivery proof rejected (${res.status})`));
  }
  const data = (await res.json()) as { order: ReliefOrder; state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function submitFieldReportApi(payload: {
  idempotencyKey: string;
  category: FieldReportCategory;
  title: string;
  description: string;
  coords: LatLngTuple;
  locationAccuracyMeters: number;
  organisationId: string;
  reporterRef: string;
}): Promise<{ duplicate: boolean; state: SimulationState }> {
  const res = await fetch('/api/v1/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'SUBMIT', ...payload }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Report submission failed (${res.status})`));
  }
  const data = (await res.json()) as { duplicate: boolean; state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function verifyFieldReportApi(payload: {
  reportId: string;
  decision: 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  actorRef: string;
  actorRole: OperatorRole;
  note: string;
}): Promise<{ state: SimulationState }> {
  const res = await fetch('/api/v1/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'VERIFY', ...payload }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Report verification failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function syncOfflineQueueApi(
  mutations: QueuedMutation[],
  resolutionOverrides?: Record<string, 'KEEP_SERVER' | 'APPLY_CLIENT_DELTA' | 'DISCARD'>,
): Promise<{
  results: {
    mutationId: string;
    idempotencyKey: string;
    outcome: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT' | 'REJECTED';
    conflict?: SyncConflict;
    message: string;
  }[];
  state: SimulationState;
}> {
  const res = await fetch('/api/v1/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mutations, resolutionOverrides }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Offline sync failed (${res.status})`));
  }
  const data = (await res.json()) as {
    results: {
      mutationId: string;
      idempotencyKey: string;
      outcome: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT' | 'REJECTED';
      conflict?: SyncConflict;
      message: string;
    }[];
    state: SimulationState;
  };
  saveCachedWorldState(data.state);
  return data;
}

export async function updateFairSharePolicyApi(
  patch: Partial<AllocationPolicy>,
  operatorRole: OperatorRole,
): Promise<{ state: SimulationState; analysis: FairShareAnalysis }> {
  const res = await fetch('/api/v1/fairshare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operatorRole, ...patch }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Policy update failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState; analysis: FairShareAnalysis };
  saveCachedWorldState(data.state);
  return data;
}

export async function publishResourceOfferApi(payload: {
  idempotencyKey: string;
  organisationId: string;
  warehouseId: string;
  cargo: SupplyStock;
  transportVehicleCapacity: number;
  note?: string;
  actorRole: OperatorRole;
}): Promise<{ state: SimulationState }> {
  const res = await fetch('/api/v1/network', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'OFFER', ...payload }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Offer publish failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function pledgeResourceOfferApi(payload: {
  offerId: string;
  idempotencyKey: string;
  claimingOrgId: string;
  actorRole: OperatorRole;
}): Promise<{ state: SimulationState }> {
  const res = await fetch('/api/v1/network', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'PLEDGE', ...payload }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Pledge claim failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}

export async function runWhatIfScenarioApi(payload: {
  scenarioId: WhatIfScenarioId;
  seed: number;
  operatorRole: OperatorRole;
}): Promise<{ comparison: ScenarioComparisonResult }> {
  const res = await fetch('/api/v1/scenario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Scenario simulation failed (${res.status})`));
  }
  return (await res.json()) as { comparison: ScenarioComparisonResult };
}

export async function submitOperatorFeedbackApi(payload: {
  replayId: string;
  orderId?: string;
  category: OperatorFeedbackCategory;
  note: string;
  actorRole: OperatorRole;
  organisationId: string;
}): Promise<{ state: SimulationState }> {
  const res = await fetch('/api/v1/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `Feedback submission failed (${res.status})`));
  }
  const data = (await res.json()) as { state: SimulationState };
  saveCachedWorldState(data.state);
  return data;
}
