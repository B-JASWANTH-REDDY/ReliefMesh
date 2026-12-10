import { z } from 'zod';
import type {
  AgentProvenanceFinding,
  AllocationPolicy,
  CapAlertParsed,
  CoordinationTimingMetric,
  DataSourceRecord,
  DecisionReplayRecord,
  DeliveryCheckpoint,
  DeliveryConfirmation,
  DeliveryStage,
  EvidenceRecord,
  InventoryReservation,
  OperationalReport,
  OperatorFeedbackRecord,
  OrganisationRecord,
  ReportVerification,
  ResourceOffer,
  SafetyEvaluation,
  SourceClassification,
  SyncEventRecord,
  VerificationStatus,
} from './trust.ts';

export * from './trust.ts';

export type LatLngTuple = [number, number];

export const LatLngSchema = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);

export const SupplyKeySchema = z.enum([
  'medicalKits',
  'drinkingWaterL',
  'foodPacks',
  'powerGenerators',
]);
export type SupplyKey = z.infer<typeof SupplyKeySchema>;

export const SupplyStockSchema = z.object({
  medicalKits: z.number().int().min(0),
  drinkingWaterL: z.number().int().min(0),
  foodPacks: z.number().int().min(0),
  powerGenerators: z.number().int().min(0),
});
export type SupplyStock = z.infer<typeof SupplyStockSchema>;

export const WarehouseStatusSchema = z.enum(['ONLINE', 'OFFLINE', 'LOW_STOCK']);
export type WarehouseStatus = z.infer<typeof WarehouseStatusSchema>;

export interface Warehouse {
  id: string;
  uuid: string;
  name: string;
  region: string;
  nodeId: string;
  coords: LatLngTuple;
  status: WarehouseStatus;
  capacity: SupplyStock;
  stock: SupplyStock;
  reservedStock: SupplyStock;
  lastUpdated: string;
  organisationId?: string;
  simulated: boolean;
  sourceType?: SourceClassification;
  verificationStatus?: VerificationStatus;
  observedAt?: string;
}

export const CampPrioritySchema = z.enum(['CRITICAL', 'HIGH', 'MODERATE']);
export type CampPriority = z.infer<typeof CampPrioritySchema>;

export interface ReliefCamp {
  id: string;
  name: string;
  sector: string;
  nodeId: string;
  coords: LatLngTuple;
  population: number;
  priority: CampPriority;
  required: SupplyStock;
  delivered: SupplyStock;
  unmetDemand: SupplyStock;
  simulated: boolean;
  sourceType?: SourceClassification;
  verificationStatus?: VerificationStatus;
  observedAt?: string;
}

export const TruckStatusSchema = z.enum(['EN_ROUTE', 'BLOCKED', 'REROUTED', 'DELIVERED']);
export type TruckStatus = z.infer<typeof TruckStatusSchema>;

export interface SupplyTruck {
  id: string;
  registrationLabel: string;
  callsign: string;
  originWarehouseId: string;
  destinationCampId: string;
  currentNodeId: string;
  currentCoords: LatLngTuple;
  cargo: SupplyStock;
  routeWaypoints: LatLngTuple[];
  routeRoadIds: string[];
  blockedRouteWaypoints?: LatLngTuple[];
  etaMinutes: number;
  speedKmh: number;
  status: TruckStatus;
  progress: number;
  lastNote?: string;
  simulated: boolean;
}

export interface RoadNode {
  id: string;
  name: string;
  coords: LatLngTuple;
}

export interface RoadSegment {
  id: string;
  name: string;
  from: string;
  to: string;
  distanceKm: number;
  waypoints: LatLngTuple[];
  isBridge?: boolean;
  blocked: boolean;
}

export const HazardSeveritySchema = z.enum(['CRITICAL', 'SEVERE', 'HIGH', 'MODERATE']);
export type HazardSeverity = z.infer<typeof HazardSeveritySchema>;

export const IncidentTypeSchema = z.enum([
  'FLASH_FLOOD',
  'WAREHOUSE_OUTAGE',
  'BRIDGE_COLLAPSE',
  'MANUAL_DISPATCH',
]);
export type IncidentType = z.infer<typeof IncidentTypeSchema>;

export interface HazardZone {
  id: string;
  name: string;
  type: 'FLOOD' | 'BRIDGE_COLLAPSE' | 'OUTAGE';
  severity: HazardSeverity;
  active: boolean;
  polygon: LatLngTuple[];
  center: LatLngTuple;
  affectedRoadIds: string[];
  affectedCorridor: string;
  description: string;
  waterDepthFt?: number;
  source: 'SIMULATED' | 'OPEN_METEO' | 'FIELD_REPORTED';
  startedAt: string;
  detectedAt: string;
}

export const AgentRoleSchema = z.enum(['HAZARD', 'INVENTORY', 'ROUTE', 'COORDINATOR']);
export type AgentRole = z.infer<typeof AgentRoleSchema>;

export const AgentStepStatusSchema = z.enum([
  'WAITING',
  'ANALYSING',
  'COMPLETED',
  'NEEDS_HUMAN_ACTION',
]);
export type AgentStepStatus = z.infer<typeof AgentStepStatusSchema>;

export const ExecutionModeSchema = z.enum(['LIVE_AI', 'DEMO_MODE', 'FALLBACK_DEMO']);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const OperatorRoleSchema = z.enum([
  'PLATFORM_ADMIN',
  'ORGANISATION_ADMIN',
  'EMERGENCY_COORDINATOR',
  'DISPATCHER',
  'FIELD_OFFICER',
  'DRIVER',
  'SUPPLIER',
  'VIEWER',
  'ADMIN',
]);
export type OperatorRole = z.infer<typeof OperatorRoleSchema>;

export const StructuredAgentResponseSchema = z.object({
  headline: z.string().min(2).max(120),
  summary: z.string().min(5).max(400),
  decision: z.string().min(4).max(220).optional(),
  highlights: z.array(z.string().min(2).max(180)).min(1).max(4),
  metrics: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        value: z.string().min(1).max(60),
      }),
    )
    .min(1)
    .max(4),
  justification: z.string().min(5).max(360).optional(),
});
export type StructuredAgentOutput = z.infer<typeof StructuredAgentResponseSchema>;

export interface AgentMessage {
  id: string;
  incidentId: string;
  role: AgentRole;
  agentNumber: string;
  agentName: string;
  status: AgentStepStatus;
  timestamp: string;
  inputSummary: string;
  headline: string;
  decision: string;
  summary: string;
  highlights: string[];
  metrics: { label: string; value: string }[];
  modelUsed: string;
  mode: ExecutionMode;
  relatedOrderId?: string;
  evidenceIds?: string[];
  provenance?: AgentProvenanceFinding;
}

export interface ExplainableDecision {
  whyWarehouse: string;
  whyTruck: string;
  whyRoute: string;
  hazardAvoided: string;
  supplyFulfilled: string;
  tradeOffSelected: string;
}

export interface DispatchProposal {
  id: string;
  idempotencyKey: string;
  incidentId: string;
  incidentType: IncidentType;
  incidentTitle: string;
  truckId: string;
  truckCallsign: string;
  originWarehouseId: string;
  originWarehouseName: string;
  destinationCampId: string;
  destinationCampName: string;
  cargo: SupplyStock;
  originalDistanceKm: number;
  alternativeDistanceKm: number;
  detourWaypoints: LatLngTuple[];
  detourRoadIds: string[];
  blockedWaypoints?: LatLngTuple[];
  distanceDeltaKm: number;
  updatedEtaMinutes: number;
  timeSavedMinutes: number;
  livesImpacted: number;
  routeStatus: 'SAFE_DETOUR' | 'NO_SAFE_ROUTE';
  justification: string;
  explainable: ExplainableDecision;
  createdAt: string;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'OVERRIDDEN' | 'CANCELLED';
  modelUsed: string;
  mode: ExecutionMode;
  safetyEvaluation?: SafetyEvaluation;
  evidenceIds?: string[];
  coordinationDurationMs?: number;
  replayId?: string;
}

export const OrderStatusSchema = z.enum([
  'PENDING_APPROVAL',
  'APPROVED',
  'IN_TRANSIT',
  'REROUTED',
  'DELIVERED',
  'OVERRIDDEN',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  orderId: string;
  actor: string;
  actorRole: OperatorRole;
  action: string;
  details: string;
}

export interface ReliefOrder {
  id: string;
  uuid: string;
  timestamp: string;
  approvedAt?: string;
  deliveredAt?: string;
  incidentType: IncidentType;
  originWarehouseId: string;
  originWarehouseName: string;
  destinationCampId: string;
  destinationCampName: string;
  truckId: string;
  truckCallsign: string;
  cargo: SupplyStock;
  rerouteStatus: OrderStatus;
  etaMinutes: number;
  routeDistanceKm: number;
  distanceDeltaKm: number;
  corridorName: string;
  justification: string;
  explainable?: ExplainableDecision;
  approver?: string;
  modelUsed: string;
  mode: ExecutionMode;
  overrideNote?: string;
  organisationId?: string;
  deliveryStage?: DeliveryStage;
  handoverOtp?: string;
  deliveryCheckpoints?: DeliveryCheckpoint[];
  deliveryConfirmations?: DeliveryConfirmation[];
  safetyEvaluation?: SafetyEvaluation;
  evidenceIds?: string[];
  coordinationDurationMs?: number;
  replayId?: string;
}

export type ThreatLevel = 'NOMINAL' | 'ELEVATED' | 'SEVERE' | 'CRITICAL';

export interface CommandKPIs {
  suppliesDelivered: number;
  activeReroutes: number;
  timeSavedMins: number;
  livesReached: number;
  threatLevel: ThreatLevel;
}

export interface WeatherObservation {
  available: boolean;
  location: string;
  temperatureC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  condition: string;
  source: 'OPEN_METEO' | 'UNAVAILABLE';
  fetchedAt: string;
}

export type LanguageCode = 'en' | 'hi' | 'te';

export interface AppSettings {
  liveAiEnabled: boolean;
  language: LanguageCode;
  lowBandwidth: boolean;
  highContrast: boolean;
  operatorRole: OperatorRole;
  organisationId?: string;
  voiceReadbackMuted?: boolean;
}

export interface SimulationState {
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  roadNodes: RoadNode[];
  roadSegments: RoadSegment[];
  hazards: HazardZone[];
  orders: ReliefOrder[];
  auditLogs: AuditLogEntry[];
  kpis: CommandKPIs;
  agentFeed: AgentMessage[];
  pendingProposal: DispatchProposal | null;
  activeIncidentTitle: string | null;
  lastSyncedAt: string;
  persistenceMode: 'SERVER_LOCAL' | 'SUPABASE' | 'BROWSER_DEMO';
  dataSources?: DataSourceRecord[];
  evidenceRecords?: EvidenceRecord[];
  operationalReports?: OperationalReport[];
  reportVerifications?: ReportVerification[];
  allocationPolicy?: AllocationPolicy;
  organisations?: OrganisationRecord[];
  resourceOffers?: ResourceOffer[];
  inventoryReservations?: InventoryReservation[];
  syncEvents?: SyncEventRecord[];
  decisionReplays?: DecisionReplayRecord[];
  operatorFeedback?: OperatorFeedbackRecord[];
  capAlerts?: CapAlertParsed[];
  lastCoordinationTiming?: CoordinationTimingMetric | null;
}

// Strict Zod API Request Validation Schemas
export const ManualOrderInputSchema = z.object({
  campId: z.string().min(1).max(40),
  priority: CampPrioritySchema.default('HIGH'),
  medicalKits: z.number().int().min(0).max(5000).default(0),
  drinkingWaterL: z.number().int().min(0).max(25000).default(0),
  foodPacks: z.number().int().min(0).max(5000).default(0),
  powerGenerators: z.number().int().min(0).max(100).default(0),
  notes: z.string().max(240).optional(),
}).refine(
  (d) => d.medicalKits + d.drinkingWaterL + d.foodPacks + d.powerGenerators > 0,
  { message: 'At least one relief supply quantity must be greater than zero.' },
);
export type ManualOrderInput = z.infer<typeof ManualOrderInputSchema>;

export const CoordinateRequestSchema = z.object({
  incidentType: IncidentTypeSchema,
  liveAiEnabled: z.boolean().default(false),
  manualOrder: ManualOrderInputSchema.optional(),
});
export type CoordinateRequest = z.infer<typeof CoordinateRequestSchema>;

export const SimulationActionSchema = z.object({
  event: z.enum(['FLASH_FLOOD', 'WAREHOUSE_OUTAGE', 'BRIDGE_COLLAPSE', 'RESET_SIMULATION']),
  warehouseId: z.string().max(40).optional(),
});
export type SimulationAction = z.infer<typeof SimulationActionSchema>;

export const StateMutationSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('RESET') }),
  z.object({
    action: z.literal('TOGGLE_WAREHOUSE'),
    warehouseId: z.string().min(1).max(40),
    status: z.enum(['ONLINE', 'OFFLINE']).optional(),
    operatorRole: OperatorRoleSchema.default('DISPATCHER'),
  }),
  z.object({
    action: z.literal('ADJUST_STOCK'),
    warehouseId: z.string().min(1).max(40),
    supplyKey: SupplyKeySchema,
    delta: z.number().int().min(-5000).max(25000),
    operatorRole: OperatorRoleSchema.default('DISPATCHER'),
  }),
  z.object({
    action: z.literal('MARK_DELIVERED'),
    truckId: z.string().min(1).max(40),
  }),
]);
export type StateMutation = z.infer<typeof StateMutationSchema>;

export const OrderDecisionSchema = z.object({
  proposalId: z.string().min(1).max(60),
  idempotencyKey: z.string().min(4).max(80).optional(),
  decision: z.enum(['APPROVE', 'OVERRIDE', 'CANCEL']),
  operatorRole: OperatorRoleSchema.default('DISPATCHER'),
  organisationId: z.string().min(2).max(40).optional(),
  overrideWarehouseId: z.string().min(1).max(40).optional(),
  overrideTruckId: z.string().min(1).max(40).optional(),
  note: z.string().max(240).optional(),
});
export type OrderDecisionRequest = z.infer<typeof OrderDecisionSchema>;

export const SUPPLY_META: Record<SupplyKey, { label: string; unit: string; short: string }> = {
  medicalKits: { label: 'Medical Kits', unit: 'kits', short: 'Medical' },
  drinkingWaterL: { label: 'Drinking Water (L)', unit: 'L', short: 'Water' },
  foodPacks: { label: 'Food Packs', unit: 'packs', short: 'Food' },
  powerGenerators: { label: 'Power Generators', unit: 'units', short: 'Generators' },
};

export function formatCargoSummary(cargo: SupplyStock): string {
  const parts: string[] = [];
  if (cargo.medicalKits > 0) parts.push(`${cargo.medicalKits.toLocaleString()} Med`);
  if (cargo.drinkingWaterL > 0) parts.push(`${cargo.drinkingWaterL.toLocaleString()}L Water`);
  if (cargo.foodPacks > 0) parts.push(`${cargo.foodPacks.toLocaleString()} Food`);
  if (cargo.powerGenerators > 0) parts.push(`${cargo.powerGenerators.toLocaleString()} Gen`);
  return parts.length > 0 ? parts.join(' · ') : 'Emergency Reserve';
}

export function countTotalSupplyUnits(cargo: SupplyStock): number {
  return (
    cargo.medicalKits +
    Math.round(cargo.drinkingWaterL / 20) +
    cargo.foodPacks +
    cargo.powerGenerators * 15
  );
}
