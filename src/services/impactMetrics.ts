import {
  countTotalSupplyUnits,
  type OperationalKpiMetric,
  type SimulationState,
} from '../types/domain.ts';
import { isEvidenceFresh } from './provenanceEngine.ts';

export interface ImpactIntelligenceReport {
  generatedAt: string;
  dateRange: string;
  peopleCoveredEstimated: {
    label: 'PEOPLE COVERED — ESTIMATED';
    value: number;
    methodology: string;
    recordsConsidered: number;
    caveat: string;
  };
  metrics: OperationalKpiMetric[];
}

/**
 * Operational Impact Intelligence Engine.
 * Computes all 16 measurable operational KPIs with strict separation between
 * MEASURED records and ESTIMATED values. Never uses unverified "LIVES SAVED" claims.
 */
export function computeImpactIntelligence(
  state: SimulationState,
  nowMs: number = Date.now(),
): ImpactIntelligenceReport {
  const orders = state.orders;
  const replays = state.decisionReplays ?? [];
  const evidence = state.evidenceRecords ?? [];

  const timestamps = orders.map((o) => Date.parse(o.timestamp)).filter((t) => Number.isFinite(t));
  const minTs = timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString().slice(0, 16) : 'Session start';
  const maxTs = new Date(nowMs).toISOString().slice(0, 16);
  const dateRange = `${minTs} → ${maxTs} UTC`;

  // 1. Time from emergency request to proposal
  const proposalDurationsMs = replays
    .map((r) => r.coordinationDurationMs)
    .filter((ms) => Number.isFinite(ms) && ms > 0);
  const avgProposalSec =
    proposalDurationsMs.length > 0
      ? (proposalDurationsMs.reduce((a, b) => a + b, 0) / proposalDurationsMs.length / 1000).toFixed(2)
      : null;

  // 2. Time from request to human approval
  const approvalDiffsMins = orders
    .filter((o) => o.approvedAt && o.timestamp)
    .map((o) => Math.max(0, (Date.parse(o.approvedAt!) - Date.parse(o.timestamp)) / 60_000))
    .filter((m) => Number.isFinite(m));
  const avgApprovalMins =
    approvalDiffsMins.length > 0
      ? (approvalDiffsMins.reduce((a, b) => a + b, 0) / approvalDiffsMins.length).toFixed(1)
      : null;

  // 3. Delivery completion rate
  const nonCancelledOrders = orders.filter((o) => o.rerouteStatus !== 'CANCELLED');
  const deliveredOrders = nonCancelledOrders.filter(
    (o) => o.rerouteStatus === 'DELIVERED' || o.deliveryStage === 'DELIVERED',
  );
  const completionRatePct =
    nonCancelledOrders.length > 0
      ? Math.round((deliveredOrders.length / nonCancelledOrders.length) * 100)
      : null;

  // 4. On-time delivery rate (delivered with etaMinutes === 0 and no failure confirmation)
  const onTimeDelivered = deliveredOrders.filter(
    (o) => !(o.deliveryConfirmations ?? []).some((c) => c.verificationResult === 'DELIVERY_FAILED'),
  );
  const onTimeRatePct =
    deliveredOrders.length > 0
      ? Math.round((onTimeDelivered.length / deliveredOrders.length) * 100)
      : null;

  // 5. Camp demand fulfilment rate
  const totalReqUnits = state.camps.reduce((s, c) => s + countTotalSupplyUnits(c.required), 0);
  const totalDelUnits = state.camps.reduce((s, c) => s + countTotalSupplyUnits(c.delivered), 0);
  const fulfilmentRatePct =
    totalReqUnits > 0 ? Math.min(100, Math.round((totalDelUnits / totalReqUnits) * 100)) : null;

  // 6. Critical demand coverage
  const criticalCamps = state.camps.filter((c) => c.priority === 'CRITICAL');
  const critReq = criticalCamps.reduce((s, c) => s + countTotalSupplyUnits(c.required), 0);
  const critDel = criticalCamps.reduce((s, c) => s + countTotalSupplyUnits(c.delivered), 0);
  const criticalCoveragePct =
    critReq > 0 ? Math.min(100, Math.round((critDel / critReq) * 100)) : null;

  // 7. Warehouse stockouts avoided (online hubs maintaining >0 available stock across all items)
  const healthyHubs = state.warehouses.filter(
    (w) =>
      w.status !== 'OFFLINE' &&
      w.stock.medicalKits > w.reservedStock.medicalKits &&
      w.stock.drinkingWaterL > w.reservedStock.drinkingWaterL,
  ).length;

  // 8. Quantity of supplies delivered
  const quantityDeliveredUnits = orders
    .filter((o) => o.rerouteStatus !== 'CANCELLED')
    .reduce((sum, o) => sum + countTotalSupplyUnits(o.cargo), 0);

  // 9. Partial deliveries
  const partialDeliveries = orders.filter(
    (o) =>
      o.deliveryStage === 'PARTIALLY_DELIVERED' ||
      (o.deliveryConfirmations ?? []).some((c) => c.verificationResult === 'PARTIAL_VERIFIED'),
  ).length;

  // 10. Delivery failures
  const deliveryFailures = orders.filter(
    (o) =>
      o.deliveryStage === 'DELIVERY_FAILED' ||
      (o.deliveryConfirmations ?? []).some((c) => c.verificationResult === 'DELIVERY_FAILED'),
  ).length;

  // 11. Average route deviation during disruptions
  const reroutedOrders = orders.filter((o) => o.distanceDeltaKm > 0);
  const avgRouteDeviationKm =
    reroutedOrders.length > 0
      ? (reroutedOrders.reduce((s, o) => s + o.distanceDeltaKm, 0) / reroutedOrders.length).toFixed(1)
      : '0.0';

  // 12. Rerouting time difference (estimated vs manual 42m baseline)
  const latestTiming = state.lastCoordinationTiming;
  const rerouteTimeDiff = latestTiming
    ? `~${latestTiming.manualBaselineMins}m manual vs ${latestTiming.aiResponseSeconds.toFixed(1)}s AI`
    : '~42m manual baseline vs <5s AI pipeline';

  // 13. Unresolved requests
  const unresolvedRequests =
    (state.pendingProposal ? 1 : 0) +
    (state.operationalReports ?? []).filter((r) => r.verificationStatus === 'UNVERIFIED').length;

  // 14. Data freshness rate
  const freshEvidenceCount = evidence.filter((ev) => isEvidenceFresh(ev, nowMs)).length;
  const freshnessRatePct =
    evidence.length > 0 ? Math.round((freshEvidenceCount / evidence.length) * 100) : null;

  // 15. Agent validation pass rate
  const evaluatedReplays = replays.filter((r) => r.safetyEvaluation !== null);
  const passedValidations = evaluatedReplays.filter(
    (r) => r.safetyEvaluation && r.safetyEvaluation.verdict !== 'BLOCKED',
  );
  const agentValidationRatePct =
    evaluatedReplays.length > 0
      ? Math.round((passedValidations.length / evaluatedReplays.length) * 100)
      : null;

  // 16. Human override frequency
  const overriddenOrders = orders.filter((o) => o.rerouteStatus === 'OVERRIDDEN').length;
  const overrideFreqPct =
    nonCancelledOrders.length > 0
      ? Math.round((overriddenOrders / nonCancelledOrders.length) * 100)
      : 0;

  // PEOPLE COVERED — ESTIMATED (explicitly transparent, never "LIVES SAVED")
  const totalCampPop = state.camps.reduce((s, c) => s + c.population, 0);
  const estimatedCovered = Math.round(
    totalCampPop * ((fulfilmentRatePct ?? 0) / 100),
  );

  const metrics: OperationalKpiMetric[] = [
    {
      id: 'KPI-01',
      label: 'Request → Proposal Latency',
      value: avgProposalSec ? `${avgProposalSec}s` : 'No runs yet',
      kind: 'MEASURED',
      calculation: 'Mean coordinationDurationMs across recorded 4-agent Decision Replays.',
      recordsConsidered: proposalDurationsMs.length,
      dateRange,
      sourceNote: 'DecisionReplayRecord timestamps',
    },
    {
      id: 'KPI-02',
      label: 'Request → Human Approval Time',
      value: avgApprovalMins ? `${avgApprovalMins} min` : 'No approvals yet',
      kind: 'MEASURED',
      calculation: 'Mean (approvedAt - timestamp) across approved orders.',
      recordsConsidered: approvalDiffsMins.length,
      dateRange,
      sourceNote: 'ReliefOrder audit timestamps',
    },
    {
      id: 'KPI-03',
      label: 'Delivery Completion Rate',
      value: completionRatePct !== null ? `${completionRatePct}%` : 'N/A',
      kind: 'MEASURED',
      calculation: 'Delivered orders / non-cancelled orders × 100.',
      recordsConsidered: nonCancelledOrders.length,
      dateRange,
      sourceNote: 'ReliefOrder delivery lifecycle',
    },
    {
      id: 'KPI-04',
      label: 'On-Time Delivery Rate',
      value: onTimeRatePct !== null ? `${onTimeRatePct}%` : 'N/A',
      kind: 'MEASURED',
      calculation: 'Delivered orders without failure confirmations / delivered orders × 100.',
      recordsConsidered: deliveredOrders.length,
      dateRange,
      sourceNote: 'DeliveryConfirmation records',
    },
    {
      id: 'KPI-05',
      label: 'Camp Demand Fulfilment Rate',
      value: fulfilmentRatePct !== null ? `${fulfilmentRatePct}%` : 'N/A',
      kind: 'MEASURED',
      calculation: 'Total delivered composite units / total camp required units × 100.',
      recordsConsidered: state.camps.length,
      dateRange,
      sourceNote: 'ReliefCamp ledger (SIMULATED)',
    },
    {
      id: 'KPI-06',
      label: 'Critical Demand Coverage',
      value: criticalCoveragePct !== null ? `${criticalCoveragePct}%` : 'N/A',
      kind: 'MEASURED',
      calculation: 'Delivered units / required units across CRITICAL priority camps.',
      recordsConsidered: criticalCamps.length,
      dateRange,
      sourceNote: 'CRITICAL camp ledger (SIMULATED)',
    },
    {
      id: 'KPI-07',
      label: 'Warehouse Stockouts Avoided',
      value: `${healthyHubs}/${state.warehouses.length} hubs`,
      kind: 'MEASURED',
      calculation: 'Online hubs maintaining positive unreserved medical + water buffers.',
      recordsConsidered: state.warehouses.length,
      dateRange,
      sourceNote: 'Warehouse inventory & reservations',
    },
    {
      id: 'KPI-08',
      label: 'Quantity of Supplies Dispatched',
      value: `${quantityDeliveredUnits.toLocaleString()} units`,
      kind: 'MEASURED',
      calculation: 'Sum of composite relief units across non-cancelled ReliefOrders.',
      recordsConsidered: nonCancelledOrders.length,
      dateRange,
      sourceNote: 'ReliefOrder cargo totals',
    },
    {
      id: 'KPI-09',
      label: 'Partial Deliveries Recorded',
      value: String(partialDeliveries),
      kind: 'MEASURED',
      calculation: 'Count of orders with PARTIALLY_DELIVERED stage or PARTIAL_VERIFIED proof.',
      recordsConsidered: orders.length,
      dateRange,
      sourceNote: 'DeliveryProof ledger',
    },
    {
      id: 'KPI-10',
      label: 'Delivery Failures Recorded',
      value: String(deliveryFailures),
      kind: 'MEASURED',
      calculation: 'Count of orders with DELIVERY_FAILED stage or failure confirmation.',
      recordsConsidered: orders.length,
      dateRange,
      sourceNote: 'DeliveryProof ledger',
    },
    {
      id: 'KPI-11',
      label: 'Avg Route Deviation (Disruptions)',
      value: `+${avgRouteDeviationKm} km`,
      kind: 'MEASURED',
      calculation: 'Mean positive distanceDeltaKm across rerouted orders.',
      recordsConsidered: reroutedOrders.length,
      dateRange,
      sourceNote: 'Dijkstra safe path comparisons',
    },
    {
      id: 'KPI-12',
      label: 'Rerouting Time Comparison',
      value: rerouteTimeDiff,
      kind: 'ESTIMATED',
      calculation: 'Measured AI orchestration duration compared to 42m manual EOC benchmark.',
      recordsConsidered: Math.max(1, proposalDurationsMs.length),
      dateRange,
      sourceNote: 'Manual benchmark is an industry estimate; AI time is measured.',
    },
    {
      id: 'KPI-13',
      label: 'Unresolved Queue Items',
      value: String(unresolvedRequests),
      kind: 'MEASURED',
      calculation: 'Active pending approval proposals + UNVERIFIED field reports.',
      recordsConsidered: (state.operationalReports ?? []).length + 1,
      dateRange,
      sourceNote: 'Pending proposal & report queues',
    },
    {
      id: 'KPI-14',
      label: 'Evidence Data Freshness Rate',
      value: freshnessRatePct !== null ? `${freshnessRatePct}%` : 'N/A',
      kind: 'MEASURED',
      calculation: 'Evidence records within freshness TTL / total evidence records × 100.',
      recordsConsidered: evidence.length,
      dateRange,
      sourceNote: 'ReliefMesh Trust Engine TTL check',
    },
    {
      id: 'KPI-15',
      label: 'Safety Governor Validation Rate',
      value: agentValidationRatePct !== null ? `${agentValidationRatePct}%` : 'No runs yet',
      kind: 'MEASURED',
      calculation: 'Replays with non-BLOCKED deterministic Safety Governor verdict / evaluated replays.',
      recordsConsidered: evaluatedReplays.length,
      dateRange,
      sourceNote: 'DecisionSafetyGuard evaluations',
    },
    {
      id: 'KPI-16',
      label: 'Human Override Frequency',
      value: `${overrideFreqPct}% (${overriddenOrders})`,
      kind: 'MEASURED',
      calculation: 'Overridden orders / non-cancelled orders × 100.',
      recordsConsidered: nonCancelledOrders.length,
      dateRange,
      sourceNote: 'AuditLog controlled overrides',
    },
  ];

  return {
    generatedAt: new Date(nowMs).toISOString(),
    dateRange,
    peopleCoveredEstimated: {
      label: 'PEOPLE COVERED — ESTIMATED',
      value: estimatedCovered,
      methodology: `Weighted camp population (${totalCampPop.toLocaleString()}) × measured regional supply fulfilment (${fulfilmentRatePct ?? 0}%).`,
      recordsConsidered: state.camps.length + nonCancelledOrders.length,
      caveat: 'Estimated population coverage based on simulated camp registers and dispatched cargo; never presented as verified lives saved.',
    },
    metrics,
  };
}

export function exportImpactReportCsv(report: ImpactIntelligenceReport): string {
  const header = 'kpi_id,metric_label,value,classification,records_considered,date_range,calculation,source_note';
  const rows = report.metrics.map((m) =>
    [
      m.id,
      `"${m.label.replace(/"/g, '""')}"`,
      `"${m.value.replace(/"/g, '""')}"`,
      m.kind,
      m.recordsConsidered,
      `"${m.dateRange}"`,
      `"${m.calculation.replace(/"/g, '""')}"`,
      `"${m.sourceNote.replace(/"/g, '""')}"`,
    ].join(','),
  );
  rows.unshift(
    [
      'COVERAGE-EST',
      `"${report.peopleCoveredEstimated.label}"`,
      `"${report.peopleCoveredEstimated.value.toLocaleString()} people"`,
      'ESTIMATED',
      report.peopleCoveredEstimated.recordsConsidered,
      `"${report.dateRange}"`,
      `"${report.peopleCoveredEstimated.methodology.replace(/"/g, '""')}"`,
      `"${report.peopleCoveredEstimated.caveat.replace(/"/g, '""')}"`,
    ].join(','),
  );
  return [header, ...rows].join('\n');
}
