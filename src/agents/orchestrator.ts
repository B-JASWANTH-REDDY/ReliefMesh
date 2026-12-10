import { runHazardAgent } from './hazardAgent.ts';
import { runInventoryAgent } from './inventoryAgent.ts';
import { runRoutingAgent } from './routingAgent.ts';
import { runCoordinatorAgent } from './coordinatorAgent.ts';
import { evaluateDispatchSafety } from '../services/decisionSafetyGuard.ts';
import {
  buildAgentProvenanceFinding,
  collectEvidenceIdsForState,
} from '../services/provenanceEngine.ts';
import type {
  AgentMessage,
  DecisionReplayRecord,
  DispatchProposal,
  ExecutionMode,
  IncidentType,
  ManualOrderInput,
  OperatorRole,
  SafetyEvaluation,
  SimulationState,
  SupplyStock,
} from '../types/domain.ts';

export interface OrchestrationResult {
  incidentId: string;
  messages: AgentMessage[];
  proposal: DispatchProposal | null;
  safetyEvaluation: SafetyEvaluation | null;
  replay: DecisionReplayRecord;
  coordinationDurationMs: number;
  noSafeRoute: boolean;
}

/**
 * Deterministic 4-agent sequential orchestrator (source of truth for hazard checks,
 * stock allocation, Dijkstra routing, coordinator approval proposals, provenance
 * citations, and independent deterministic Safety Governor evaluation).
 *
 * Strictly preserves exactly 4 AI agents: Hazard, Inventory, Routing, Coordinator.
 */
export function executeDeterministicOrchestration(params: {
  state: SimulationState;
  incidentType: IncidentType;
  incidentTitle: string;
  manualOrder?: ManualOrderInput;
  modelUsed: string;
  mode: ExecutionMode;
  overrideJustification?: string;
  operatorRole?: OperatorRole;
  organisationId?: string;
}): OrchestrationResult {
  const startMs = Date.now();
  const {
    state,
    incidentType,
    incidentTitle,
    manualOrder,
    modelUsed,
    mode,
    overrideJustification,
    operatorRole = 'DISPATCHER',
    organisationId = 'ORG-APSDMA',
  } = params;

  const incidentId = `INC-${Date.now().toString().slice(-5)}`;
  const replayId = `RPL-${Date.now().toString().slice(-6)}`;
  const nowIso = new Date().toISOString();

  const targetTruck =
    incidentType === 'FLASH_FLOOD'
      ? state.trucks.find((t) => t.id === 'TRK-01') ?? state.trucks[0]
      : incidentType === 'WAREHOUSE_OUTAGE'
        ? state.trucks.find((t) => t.id === 'TRK-02') ?? state.trucks[1]
        : incidentType === 'BRIDGE_COLLAPSE'
          ? state.trucks.find((t) => t.id === 'TRK-03') ?? state.trucks[2]
          : state.trucks.find((t) => t.id === 'TRK-04') ??
            state.trucks.find((t) => t.status !== 'BLOCKED') ??
            state.trucks[0];

  const destinationCamp =
    incidentType === 'MANUAL_DISPATCH' && manualOrder
      ? state.camps.find((c) => c.id === manualOrder.campId) ?? state.camps[0]
      : state.camps.find((c) => c.id === targetTruck.destinationCampId) ?? state.camps[0];

  const requiredCargo: SupplyStock =
    incidentType === 'MANUAL_DISPATCH' && manualOrder
      ? {
          medicalKits: manualOrder.medicalKits,
          drinkingWaterL: manualOrder.drinkingWaterL,
          foodPacks: manualOrder.foodPacks,
          powerGenerators: manualOrder.powerGenerators,
        }
      : { ...targetTruck.cargo };

  // Collect provenance evidence references from the Trust Engine
  const {
    hazardEvidenceIds: hazardEvIds,
    inventoryEvidenceIds: inventoryEvIds,
    routingEvidenceIds: routeEvIds,
    coordinatorEvidenceIds: allEvIds,
  } = collectEvidenceIdsForState(state);

  // 01. Hazard Monitor Agent
  const hazardResult = runHazardAgent(state, incidentType, targetTruck, destinationCamp);

  // 02. Inventory & Supplier Agent
  const inventoryResult = runInventoryAgent(
    state,
    incidentType,
    requiredCargo,
    destinationCamp,
    hazardResult.isolatedWarehouses,
  );

  // 03. Route Optimization Agent (Dijkstra safe path)
  const routingResult = runRoutingAgent(
    state,
    inventoryResult.selectedWarehouse,
    destinationCamp,
    targetTruck.speedKmh,
  );

  // 04. Dispatch Coordinator Agent
  const coordinatorResult = runCoordinatorAgent({
    incidentId,
    incidentType,
    incidentTitle,
    truck: targetTruck,
    destinationCamp,
    hazardResult,
    inventoryResult,
    routingResult,
    modelUsed,
    mode,
    overrideJustification,
  });

  // Independent Deterministic Safety Governor (supporting infrastructure — NOT a 5th AI agent)
  let safetyEvaluation: SafetyEvaluation | null = null;
  let enrichedProposal: DispatchProposal | null = coordinatorResult.proposal;
  const elapsedMs = Math.max(120, Date.now() - startMs);

  if (enrichedProposal) {
    safetyEvaluation = evaluateDispatchSafety({
      state,
      proposal: enrichedProposal,
      operatorRole,
      organisationId,
    });
    enrichedProposal = {
      ...enrichedProposal,
      safetyEvaluation,
      evidenceIds: allEvIds,
      coordinationDurationMs: elapsedMs,
      replayId,
    };
  }

  const evidenceRecords = state.evidenceRecords ?? [];

  const hazardProv = buildAgentProvenanceFinding({
    finding: hazardResult.output.summary,
    decision: hazardResult.decision,
    evidenceIds: hazardEvIds,
    evidenceRecords,
    defaultSource: 'SIMULATED',
    nowIso,
    extraLimitations: [
      'Hazard polygons originate from simulated exercise telemetry unless a verified external CAP feed is attached.',
    ],
  });

  const inventoryProv = buildAgentProvenanceFinding({
    finding: inventoryResult.output.summary,
    decision: inventoryResult.decision,
    evidenceIds: inventoryEvIds,
    evidenceRecords,
    defaultSource: 'SIMULATED',
    nowIso,
    extraLimitations: [
      'Warehouse availability reflects latest hub inventory submissions; physical dock count may shift during peak loading.',
    ],
  });

  const routeProv = buildAgentProvenanceFinding({
    finding: routingResult.output.summary,
    decision: routingResult.decision,
    evidenceIds: routeEvIds,
    evidenceRecords,
    defaultSource: 'DERIVED',
    nowIso,
    extraLimitations: [
      'Route is geometrically clear against known hazards; field driver visual confirmation required for unlisted micro-obstructions.',
    ],
  });

  const coordLimitations: string[] = [];
  if (safetyEvaluation && safetyEvaluation.warnings.length > 0) {
    coordLimitations.push(...safetyEvaluation.warnings);
  }
  if (safetyEvaluation && safetyEvaluation.blockingReasons.length > 0) {
    coordLimitations.push(...safetyEvaluation.blockingReasons);
  }
  if (coordLimitations.length === 0) {
    coordLimitations.push('Human dispatcher approval required before committing inventory and fleet dispatch.');
  }

  const coordinatorProv = buildAgentProvenanceFinding({
    finding: coordinatorResult.output.summary,
    decision: coordinatorResult.decision,
    evidenceIds: allEvIds,
    evidenceRecords,
    defaultSource: 'DERIVED',
    nowIso,
    extraLimitations: coordLimitations,
  });

  const messages: AgentMessage[] = [
    {
      id: `EVT-${incidentId}-01`,
      incidentId,
      role: 'HAZARD',
      agentNumber: '01',
      agentName: 'Hazard Monitor Agent',
      status: 'COMPLETED',
      timestamp: nowIso,
      inputSummary: hazardResult.inputSummary,
      headline: hazardResult.output.headline,
      decision: hazardResult.decision,
      summary: hazardResult.output.summary,
      highlights: hazardResult.output.highlights,
      metrics: hazardResult.output.metrics,
      modelUsed,
      mode,
      evidenceIds: hazardEvIds,
      provenance: hazardProv,
    },
    {
      id: `EVT-${incidentId}-02`,
      incidentId,
      role: 'INVENTORY',
      agentNumber: '02',
      agentName: 'Inventory & Supplier Agent',
      status: inventoryResult.selectedWarehouse ? 'COMPLETED' : 'NEEDS_HUMAN_ACTION',
      timestamp: nowIso,
      inputSummary: inventoryResult.inputSummary,
      headline: inventoryResult.output.headline,
      decision: inventoryResult.decision,
      summary: inventoryResult.output.summary,
      highlights: inventoryResult.output.highlights,
      metrics: inventoryResult.output.metrics,
      modelUsed,
      mode,
      evidenceIds: inventoryEvIds,
      provenance: inventoryProv,
    },
    {
      id: `EVT-${incidentId}-03`,
      incidentId,
      role: 'ROUTE',
      agentNumber: '03',
      agentName: 'Route Optimization Agent',
      status:
        routingResult.safeRoute.status === 'SAFE_ROUTE'
          ? 'COMPLETED'
          : 'NEEDS_HUMAN_ACTION',
      timestamp: nowIso,
      inputSummary: routingResult.inputSummary,
      headline: routingResult.output.headline,
      decision: routingResult.decision,
      summary: routingResult.output.summary,
      highlights: routingResult.output.highlights,
      metrics: routingResult.output.metrics,
      modelUsed,
      mode,
      evidenceIds: routeEvIds,
      provenance: routeProv,
    },
    {
      id: `EVT-${incidentId}-04`,
      incidentId,
      role: 'COORDINATOR',
      agentNumber: '04',
      agentName: 'Dispatch Coordinator Agent',
      status: 'NEEDS_HUMAN_ACTION',
      timestamp: nowIso,
      inputSummary: coordinatorResult.inputSummary,
      headline: coordinatorResult.output.headline,
      decision: coordinatorResult.decision,
      summary: coordinatorResult.output.summary,
      highlights: coordinatorResult.output.highlights,
      metrics: safetyEvaluation
        ? [
            ...coordinatorResult.output.metrics.slice(0, 2),
            { label: 'Safety', value: safetyEvaluation.verdict },
          ]
        : coordinatorResult.output.metrics,
      modelUsed,
      mode,
      evidenceIds: allEvIds,
      provenance: coordinatorProv,
    },
  ];

  const replay: DecisionReplayRecord = {
    id: replayId,
    incidentId,
    proposalId: enrichedProposal?.id ?? null,
    triggerEvent: incidentTitle,
    inputSnapshotRef: `SNAP-${incidentId}`,
    evidenceIds: allEvIds,
    agentVersions: {
      HAZARD: 'hazard-agent@2.1.0',
      INVENTORY: 'inventory-agent@2.1.0',
      ROUTE: 'routing-agent@2.1.0',
      COORDINATOR: 'coordinator-agent@2.1.0',
    },
    promptConfigVersion: 'prompt-v2.1',
    deterministicRuleVersion: safetyEvaluation?.ruleVersion ?? 'safety-governor-v1.0.0',
    aiProviderModel: mode === 'LIVE_AI' ? modelUsed : 'deterministic',
    executionMode: mode,
    coordinationDurationMs: elapsedMs,
    agentOutputs: messages.map((m) => ({
      role: m.role,
      headline: m.headline,
      decision: m.decision,
      evidenceIds: m.evidenceIds ?? [],
      limitations: m.provenance?.limitations ?? [],
    })),
    safetyEvaluation,
    humanChanges: [],
    finalDecision: 'PENDING',
    executionResult: enrichedProposal
      ? `Proposal ${enrichedProposal.id} generated (${safetyEvaluation?.verdict ?? 'UNSCORED'}); awaiting human approval.`
      : 'No safe dispatch proposal possible; escalated to human command.',
    createdAt: nowIso,
  };

  return {
    incidentId,
    messages,
    proposal: enrichedProposal,
    safetyEvaluation,
    replay,
    coordinationDurationMs: elapsedMs,
    noSafeRoute: routingResult.safeRoute.status === 'NO_SAFE_ROUTE',
  };
}
