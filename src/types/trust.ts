import { z } from 'zod';
import type { LatLngTuple, SupplyStock } from './domain.ts';

// ============================================================================
// 1. DATA TRUST & PROVENANCE ENGINE TYPES
// ============================================================================

export const SourceClassificationSchema = z.enum([
  'OFFICIAL_SOURCE',
  'PARTNER_REPORTED',
  'FIELD_REPORTED',
  'SENSOR_REPORTED',
  'OPERATOR_VERIFIED',
  'DERIVED',
  'SIMULATED',
  'UNKNOWN',
]);
export type SourceClassification = z.infer<typeof SourceClassificationSchema>;

export const VerificationStatusSchema = z.enum([
  'UNVERIFIED',
  'CORROBORATED',
  'VERIFIED',
  'STALE',
  'REJECTED',
  'EXPIRED',
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const DataQualitySchema = z.enum(['HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT']);
export type DataQuality = z.infer<typeof DataQualitySchema>;

export interface DataSourceRecord {
  id: string;
  name: string;
  organisation: string;
  sourceType: SourceClassification;
  freshnessPolicyMinutes: number;
  isLiveFeed: boolean;
  notes: string;
}

export interface EvidenceRecord {
  id: string;
  title: string;
  summary: string;
  sourceId: string;
  sourceOrganisation: string;
  sourceType: SourceClassification;
  observedAt: string;
  receivedAt: string;
  lastVerifiedAt: string | null;
  expiresAt: string;
  freshnessPolicyMinutes: number;
  verificationStatus: VerificationStatus;
  dataQuality: DataQuality;
  evidenceRefs: string[];
  geographicAccuracyMeters?: number;
  coords?: LatLngTuple;
  relatedEntityId?: string;
  limitations: string[];
}

export interface AgentProvenanceFinding {
  finding: string;
  source: SourceClassification;
  observedAt: string;
  verification: VerificationStatus;
  evidenceIds: string[];
  decision: string;
  limitations: string[];
}

// ============================================================================
// 2. INDEPENDENT SAFETY GOVERNOR TYPES
// ============================================================================

export type SafetyVerdict =
  | 'PASS'
  | 'PASS_WITH_WARNINGS'
  | 'REQUIRES_FIELD_CONFIRMATION'
  | 'BLOCKED';

export type RouteSafetyClassification =
  | 'GEOMETRICALLY_CLEAR'
  | 'AUTHORITATIVELY_VALIDATED'
  | 'AWAITING_FIELD_CONFIRMATION'
  | 'NO_SAFE_ROUTE';

export interface SafetyCheckItem {
  id: string;
  category:
    | 'ROUTE_GEOMETRY'
    | 'HAZARD_POLYGONS'
    | 'ROAD_CLOSURES'
    | 'ROUTE_EVIDENCE'
    | 'WAREHOUSE_ACCESS'
    | 'STOCK_AVAILABILITY'
    | 'RESERVATIONS'
    | 'VEHICLE_AVAILABILITY'
    | 'VEHICLE_CAPACITY'
    | 'CAMP_REQUIREMENTS'
    | 'DUPLICATE_ORDERS'
    | 'PERMISSIONS'
    | 'DATA_FRESHNESS'
    | 'SIMULATION_BOUNDARY';
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
  evidenceIds: string[];
}

export interface SafetyEvaluation {
  id: string;
  proposalId: string;
  verdict: SafetyVerdict;
  routeSafetyClassification: RouteSafetyClassification;
  allowApproval: boolean;
  allowOrdinaryOverride: boolean;
  checks: SafetyCheckItem[];
  blockingReasons: string[];
  warnings: string[];
  ruleVersion: string;
  evaluatedAt: string;
}

// ============================================================================
// 3. FAIRSHARE RESOURCE ALLOCATION ENGINE TYPES
// ============================================================================

export interface AllocationPolicy {
  id: string;
  name: string;
  organisationName: string;
  criticalMinimumCoveragePct: number; // e.g. 60%
  regionalReserveRatioPct: number; // e.g. 15%
  maxSingleCampConcentrationPct: number; // e.g. 55%
  antiStarvationWaitThresholdMins: number; // e.g. 90 min
  allowPartialAllocation: boolean;
  weights: {
    unmetSeverity: number;
    waitTime: number;
    criticalShortage: number;
    population: number;
    vulnerability: number;
  };
  updatedAt: string;
}

export interface CampFairnessScore {
  campId: string;
  campName: string;
  sector: string;
  priority: 'CRITICAL' | 'HIGH' | 'MODERATE';
  population: number;
  fulfilmentPct: number;
  criticalUnmetUnits: number;
  waitingTimeMins: number;
  antiStarvationBoost: number;
  repeatedShortage: boolean;
  roadAccessible: boolean;
  compositeScore: number;
  recommendedSharePct: number;
  recommendedAllocation: SupplyStock;
  partialSupplyRecommended: boolean;
  rationale: string;
}

export interface FairShareAnalysis {
  policyId: string;
  policyName: string;
  evaluatedAt: string;
  camps: CampFairnessScore[];
  regionalReserveStock: SupplyStock;
  totalAvailableStock: SupplyStock;
  regionCoveragePct: number;
  starvationAlertCampIds: string[];
  methodologyNote: string;
}

// ============================================================================
// 4. OFFLINE-FIRST FIELD PWA & SYNC TYPES
// ============================================================================

export type OfflineMutationType =
  | 'EMERGENCY_SUPPLY_REQUEST'
  | 'ROAD_DAMAGE_REPORT'
  | 'WAREHOUSE_STOCK_UPDATE'
  | 'SHELTER_POPULATION_UPDATE'
  | 'DELIVERY_CHECKPOINT'
  | 'DELIVERY_CONFIRMATION';

export type SyncStatus = 'ONLINE' | 'OFFLINE' | 'SYNCING';

export interface QueuedMutation {
  id: string;
  idempotencyKey: string;
  type: OfflineMutationType;
  organisationId: string;
  actorRole: ExtendedOperatorRole;
  createdAt: string;
  baseVersionTimestamp?: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'CONFLICT' | 'FAILED';
  retryCount: number;
  lastError?: string;
  conflictDetail?: SyncConflict;
}

export interface SyncConflict {
  conflictId: string;
  mutationId: string;
  entityType: 'WAREHOUSE' | 'ORDER' | 'CAMP' | 'REPORT';
  entityId: string;
  reason: string;
  serverSnapshot: Record<string, unknown>;
  clientSnapshot: Record<string, unknown>;
  detectedAt: string;
  resolution?: 'KEEP_SERVER' | 'APPLY_CLIENT_DELTA' | 'DISCARD';
}

export interface SyncEventRecord {
  id: string;
  idempotencyKey: string;
  mutationType: OfflineMutationType;
  outcome: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT' | 'REJECTED';
  timestamp: string;
  details: string;
}

// ============================================================================
// 5. LAST-MILE DELIVERY PROOF TYPES
// ============================================================================

export const DeliveryStageSchema = z.enum([
  'ORDER_CREATED',
  'APPROVED',
  'STOCK_RESERVED',
  'PICKED_UP',
  'IN_TRANSIT',
  'CHECKPOINT_REACHED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'DELIVERY_FAILED',
  'RETURNED',
]);
export type DeliveryStage = z.infer<typeof DeliveryStageSchema>;

export const DeliveryFailureReasonSchema = z.enum([
  'ROAD_BLOCKED',
  'CAMP_INACCESSIBLE',
  'VEHICLE_FAILURE',
  'STOCK_SHORTAGE',
  'RECIPIENT_UNAVAILABLE',
  'SECURITY_CONCERN',
  'OTHER',
]);
export type DeliveryFailureReason = z.infer<typeof DeliveryFailureReasonSchema>;

export interface DeliveryCheckpoint {
  id: string;
  orderId: string;
  stage: DeliveryStage;
  timestamp: string;
  locationLabel: string;
  coords?: LatLngTuple;
  recordedBy: string;
  note?: string;
}

export interface DeliveryConfirmation {
  id: string;
  orderId: string;
  timestamp: string;
  deliveringVehicleId: string;
  stage: DeliveryStage;
  confirmedCargo: SupplyStock;
  confirmationMethod: 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED';
  authorizedOperatorRef: string;
  geolocationWithPermission?: LatLngTuple;
  verificationResult: 'VERIFIED' | 'PARTIAL_VERIFIED' | 'FAILED_INVALID_OTP' | 'DELIVERY_FAILED';
  failureReason?: DeliveryFailureReason;
  reassessmentTriggered?: boolean;
  note?: string;
}

// ============================================================================
// 6. COUNTERFACTUAL WHAT-IF SIMULATOR TYPES
// ============================================================================

export type WhatIfScenarioId =
  | 'FLOOD_NEW_DISTRICT'
  | 'MULTI_BRIDGE_FAILURE'
  | 'WAREHOUSE_FAILURE'
  | 'DUAL_CRITICAL_REQUESTS'
  | 'TRUCK_BREAKDOWN'
  | 'SUPPLIER_DELAY'
  | 'SHELTER_DEMAND_SURGE'
  | 'MULTI_ROAD_DISRUPTIONS';

export interface ScenarioPlanOption {
  label: 'CURRENT PLAN' | 'ALTERNATIVE PLAN A' | 'ALTERNATIVE PLAN B';
  originWarehouseId: string;
  originWarehouseName: string;
  destinationCampId: string;
  destinationCampName: string;
  vehicleId: string;
  vehicleCallsign: string;
  cargo: SupplyStock;
  corridorName: string;
  routeWaypoints: LatLngTuple[];
  distanceKm: number;
  etaMinutes: number;
  remainingOriginMedicalKits: number;
  campDemandCoveragePct: number;
  geographicRiskExposure: 'LOW' | 'MODERATE' | 'HIGH' | 'BLOCKED';
  assumptions: string[];
  dataFreshnessStatus: 'FRESH' | 'PARTIALLY_STALE' | 'STALE';
  safetyVerdict: SafetyVerdict;
  recommended: boolean;
}

export interface ScenarioTimelinePoint {
  minuteOffset: number;
  label: string;
  impact: string;
  threatLevel: 'NOMINAL' | 'ELEVATED' | 'SEVERE' | 'CRITICAL';
}

export interface ScenarioComparisonResult {
  runId: string;
  scenarioId: WhatIfScenarioId;
  scenarioTitle: string;
  seed: number;
  executedAt: string;
  mutatedLiveState: false;
  plans: ScenarioPlanOption[];
  recommendationRationale: string;
  timeline: ScenarioTimelinePoint[];
}

// ============================================================================
// 7. MULTI-ORGANISATION RELIEF NETWORK TYPES
// ============================================================================

export type OrganisationType =
  | 'GOVERNMENT_EMERGENCY_DEPT'
  | 'NGO'
  | 'WAREHOUSE'
  | 'HOSPITAL'
  | 'SUPPLIER'
  | 'RELIEF_CAMP'
  | 'LOGISTICS_OPERATOR';

export const ExtendedOperatorRoleSchema = z.enum([
  'PLATFORM_ADMIN',
  'ORGANISATION_ADMIN',
  'EMERGENCY_COORDINATOR',
  'DISPATCHER',
  'FIELD_OFFICER',
  'DRIVER',
  'SUPPLIER',
  'VIEWER',
  'ADMIN', // Backward-compatible alias for ORGANISATION_ADMIN
]);
export type ExtendedOperatorRole = z.infer<typeof ExtendedOperatorRoleSchema>;

export interface OrganisationRecord {
  id: string;
  name: string;
  shortCode: string;
  type: OrganisationType;
  region: string;
  verifiedPartner: boolean;
  canShareGeoData: boolean;
  ownedWarehouseIds: string[];
}

export interface ResourceOffer {
  id: string;
  idempotencyKey: string;
  organisationId: string;
  organisationName: string;
  warehouseId: string;
  cargo: SupplyStock;
  transportVehicleCapacity: number;
  status: 'AVAILABLE' | 'PLEDGED' | 'DISPATCHED';
  createdAt: string;
  note?: string;
}

export interface InventoryReservation {
  id: string;
  idempotencyKey: string;
  orderId: string;
  warehouseId: string;
  organisationId: string;
  cargo: SupplyStock;
  status: 'RESERVED' | 'COMMITTED' | 'RELEASED';
  createdAt: string;
}

// ============================================================================
// 8. INTEROPERABILITY (CAP XML, GEOJSON, MAP LAYERS) TYPES
// ============================================================================

export interface CapAlertParsed {
  identifier: string;
  sender: string;
  sent: string;
  status: string;
  msgType: string;
  scope: string;
  event: string;
  severity: string;
  urgency: string;
  certainty: string;
  effective: string;
  expires: string;
  headline: string;
  description: string;
  areaDesc: string;
  polygon: LatLngTuple[];
  isSigned: boolean;
  isTestOrExercise: boolean;
  isExpired: boolean;
  sourceClassification: SourceClassification;
  verificationStatus: VerificationStatus;
}

export interface CapValidationResult {
  valid: boolean;
  alert?: CapAlertParsed;
  errors: string[];
  warnings: string[];
  authoritativeWarningAllowed: boolean;
}

export type MapLayerId =
  | 'OPERATIONAL_ASSETS'
  | 'ACTIVE_HAZARDS'
  | 'AFFECTED_POPULATION'
  | 'UNMET_DEMAND'
  | 'WAREHOUSE_CAPACITY'
  | 'ROAD_ACCESSIBILITY'
  | 'PARTNER_ORGANISATIONS'
  | 'DELIVERY_COVERAGE'
  | 'DATA_RELIABILITY'
  | 'OFFLINE_FIELD_REPORTS';

export interface MapLayerDefinition {
  id: MapLayerId;
  label: string;
  sourceName: string;
  sourceType: SourceClassification;
  freshnessLabel: string;
  defaultEnabled: boolean;
}

// ============================================================================
// 9. FIELD REPORT VERIFICATION, REPLAY, IMPACT & FEEDBACK TYPES
// ============================================================================

export const FieldReportCategorySchema = z.enum([
  'DAMAGED_ROAD',
  'RISING_WATER',
  'BLOCKED_BRIDGE',
  'WAREHOUSE_OUTAGE',
  'SUPPLY_SHORTAGE',
  'SHELTER_OVERCROWDING',
  'VEHICLE_BREAKDOWN',
]);
export type FieldReportCategory = z.infer<typeof FieldReportCategorySchema>;

export interface OperationalReport {
  id: string;
  idempotencyKey: string;
  category: FieldReportCategory;
  title: string;
  description: string;
  coords: LatLngTuple;
  locationAccuracyMeters: number;
  organisationId: string;
  reporterRef: string;
  sourceType: SourceClassification;
  verificationStatus: VerificationStatus;
  observedAt: string;
  receivedAt: string;
  duplicateOfReportId?: string;
  corroborationCount: number;
  evidenceIds: string[];
  restrictedAttachmentRef?: string;
}

export interface ReportVerification {
  id: string;
  reportId: string;
  actorRef: string;
  actorRole: ExtendedOperatorRole;
  decision: 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  note: string;
  timestamp: string;
}

export type OperatorFeedbackCategory =
  | 'HELPFUL_DECISION'
  | 'INCORRECT_EVIDENCE'
  | 'BAD_ALLOCATION'
  | 'UNSAFE_ROUTE_PROPOSAL'
  | 'MISSING_DATA'
  | 'INCORRECT_PREDICTION'
  | 'OTHER_ISSUE';

export interface OperatorFeedbackRecord {
  id: string;
  replayId: string;
  orderId?: string;
  category: OperatorFeedbackCategory;
  note: string;
  actorRole: ExtendedOperatorRole;
  organisationId: string;
  createdAt: string;
  usedForAutoTraining: false;
}

export interface DecisionReplayRecord {
  id: string;
  incidentId: string;
  proposalId: string | null;
  orderId?: string;
  triggerEvent: string;
  inputSnapshotRef: string;
  evidenceIds: string[];
  agentVersions: Record<'HAZARD' | 'INVENTORY' | 'ROUTE' | 'COORDINATOR', string>;
  promptConfigVersion: string;
  deterministicRuleVersion: string;
  aiProviderModel: string;
  executionMode: 'LIVE_AI' | 'DEMO_MODE' | 'FALLBACK_DEMO';
  coordinationDurationMs: number;
  agentOutputs: {
    role: 'HAZARD' | 'INVENTORY' | 'ROUTE' | 'COORDINATOR';
    headline: string;
    decision: string;
    evidenceIds: string[];
    limitations: string[];
  }[];
  safetyEvaluation: SafetyEvaluation | null;
  humanChanges: string[];
  finalDecision: 'PENDING' | 'APPROVED' | 'OVERRIDDEN' | 'CANCELLED';
  executionResult: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface OperationalKpiMetric {
  id: string;
  label: string;
  value: string;
  kind: 'MEASURED' | 'ESTIMATED';
  calculation: string;
  recordsConsidered: number;
  dateRange: string;
  sourceNote: string;
}

export interface CoordinationTimingMetric {
  orderId?: string;
  manualBaselineMins: number;
  aiResponseSeconds: number;
  completedAt: string;
}
