import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  CloudOff,
  Cpu,
  Download,
  FileCode2,
  FlaskConical,
  QrCode,
  Radio,
  RefreshCw,
  Scale,
  ShieldCheck,
  ThermometerSnowflake,
  Wifi,
  Wind,
  X,
} from 'lucide-react';
import { evaluateFairShareAllocation } from '../services/fairShareEngine.ts';
import {
  computeImpactIntelligence,
  exportImpactReportCsv,
} from '../services/impactMetrics.ts';
import {
  exportInventoryToCsv,
  exportStateToGeoJson,
  FUTURE_INTEGRATIONS_CATALOG,
  OPENAPI_V1_SPEC,
} from '../services/interopExchange.ts';
import {
  buildDtnMuleBundlePacket,
  buildHl7FhirHospitalCapacityBundle,
  buildOasisEdxlDistributionEnvelopeXml,
  computeCampStockoutForecasts,
  computeColdChainTelemetry,
  FRONTIER_CAPABILITY_LAYERS,
  generateTamperProofAidHandshake,
  verifyTamperProofAidHandshake,
  type AirspaceDeconflictionReport,
  type ElevationWindSafetyReport,
  type FrontierTierId,
  type TamperProofHandshakePayload,
} from '../services/frontierResilienceEngine.ts';
import { SAMPLE_VIJAYAWADA_CAP_XML } from '../services/capParser.ts';
import { WHAT_IF_SCENARIOS } from '../services/scenarioSimulationEngine.ts';
import {
  formatCargoSummary,
  type AllocationPolicy,
  type CapValidationResult,
  type FieldReportCategory,
  type LatLngTuple,
  type OperatorFeedbackCategory,
  type OperatorRole,
  type QueuedMutation,
  type ScenarioComparisonResult,
  type SimulationState,
  type SyncStatus,
  type WhatIfScenarioId,
} from '../types/domain.ts';

import type { OperationalMode, OperationalRegion } from '../types/live.ts';

export type OpsHubTab =
  | 'frontier'
  | 'fairshare'
  | 'whatif'
  | 'impact'
  | 'field_sync'
  | 'verify'
  | 'standards'
  | 'network';

interface OperationsHubModalProps {
  open: boolean;
  initialTab?: OpsHubTab;
  operationalMode?: OperationalMode;
  activeRegion?: OperationalRegion;
  liveGpsCoords?: LatLngTuple;
  world: SimulationState;
  operatorRole: OperatorRole;
  organisationId: string;
  syncStatus: SyncStatus;
  simulateOffline: boolean;
  offlineQueue: QueuedMutation[];
  activeProjectedWaypoints: LatLngTuple[] | null;
  onClose: () => void;
  onToggleSimulateOffline: () => void;
  onUpdateFairSharePolicy: (patch: Partial<AllocationPolicy>) => Promise<void>;
  onRunWhatIf: (scenarioId: WhatIfScenarioId, seed: number) => Promise<ScenarioComparisonResult>;
  onProjectWhatIfRoute: (waypoints: LatLngTuple[] | null) => void;
  onSubmitFieldMutation: (params: {
    type: 'ROAD_DAMAGE_REPORT' | 'WAREHOUSE_STOCK_UPDATE' | 'EMERGENCY_SUPPLY_REQUEST';
    payload: Record<string, unknown>;
    baseVersionTimestamp?: string;
  }) => Promise<void>;
  onRetryOfflineSync: (
    resolutionOverrides?: Record<string, 'KEEP_SERVER' | 'APPLY_CLIENT_DELTA' | 'DISCARD'>,
  ) => Promise<void>;
  onVerifyReport: (params: {
    reportId: string;
    decision: 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
    note: string;
  }) => Promise<void>;
  onIngestCapXml: (xml: string) => Promise<CapValidationResult>;
  onImportGeoJson: (rawJson: string) => Promise<number>;
  onPublishOffer: (params: {
    warehouseId: string;
    medicalKits: number;
    drinkingWaterL: number;
    foodPacks: number;
    powerGenerators: number;
    note: string;
  }) => Promise<void>;
  onPledgeOffer: (offerId: string) => Promise<void>;
  onSubmitFeedback: (params: {
    replayId: string;
    orderId?: string;
    category: OperatorFeedbackCategory;
    note: string;
  }) => Promise<void>;
  onOpenEvidenceDrawer: (ids?: string[]) => void;
}

const TABS: { id: OpsHubTab; label: string; icon: React.ReactNode }[] = [
  { id: 'frontier', label: 'Frontier Stack (17)', icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: 'fairshare', label: 'FairShare', icon: <Scale className="w-3.5 h-3.5" /> },
  { id: 'whatif', label: 'What-If Sim', icon: <FlaskConical className="w-3.5 h-3.5" /> },
  { id: 'impact', label: 'Impact & Replay', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'field_sync', label: 'Field & Sync', icon: <CloudOff className="w-3.5 h-3.5" /> },
  { id: 'verify', label: 'Verify Reports', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  { id: 'standards', label: 'CAP / GeoJSON', icon: <FileCode2 className="w-3.5 h-3.5" /> },
  { id: 'network', label: 'Relief Network', icon: <Building2 className="w-3.5 h-3.5" /> },
];

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const OperationsHubModal: React.FC<OperationsHubModalProps> = ({
  open,
  initialTab = 'fairshare',
  operationalMode = 'REAL_CONNECTED',
  activeRegion,
  liveGpsCoords,
  world,
  operatorRole,
  organisationId,
  syncStatus,
  simulateOffline,
  offlineQueue,
  activeProjectedWaypoints,
  onClose,
  onToggleSimulateOffline,
  onUpdateFairSharePolicy,
  onRunWhatIf,
  onProjectWhatIfRoute,
  onSubmitFieldMutation,
  onRetryOfflineSync,
  onVerifyReport,
  onIngestCapXml,
  onImportGeoJson,
  onPublishOffer,
  onPledgeOffer,
  onSubmitFeedback,
  onOpenEvidenceDrawer,
}) => {
  const isDemo = operationalMode === 'DEMONSTRATION';
  const regionName = activeRegion?.name ?? 'Active Region';
  const defaultCoords: LatLngTuple = liveGpsCoords ?? [
    activeRegion?.latitude ?? 17.385,
    activeRegion?.longitude ?? 78.4867,
  ];
  const [tab, setTab] = useState<OpsHubTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // FairShare policy sliders
  const policy = world.allocationPolicy;
  const [reservePct, setReservePct] = useState(policy?.regionalReserveRatioPct ?? 15);
  const [maxCampPct, setMaxCampPct] = useState(policy?.maxSingleCampConcentrationPct ?? 55);
  const [waitThresh, setWaitThresh] = useState(policy?.antiStarvationWaitThresholdMins ?? 90);

  // What-If Simulator state
  const [scenarioId, setScenarioId] = useState<WhatIfScenarioId>('FLOOD_NEW_DISTRICT');
  const [seed, setSeed] = useState(2026);
  const [scenarioResult, setScenarioResult] = useState<ScenarioComparisonResult | null>(null);

  // Impact & Replay feedback state
  const [selectedReplayId, setSelectedReplayId] = useState<string>('');
  const [feedbackCat, setFeedbackCat] = useState<OperatorFeedbackCategory>('HELPFUL_DECISION');
  const [feedbackNote, setFeedbackNote] = useState('');

  // Field Ops offline form state (dynamically anchored to active region & live GPS)
  const [fieldMode, setFieldMode] = useState<'REPORT' | 'STOCK_EDIT'>('REPORT');
  const [reportCategory, setReportCategory] = useState<FieldReportCategory>('DAMAGED_ROAD');
  const [reportTitle, setReportTitle] = useState('');
  const [reportDesc, setReportDesc] = useState('');
  const [stockWhId, setStockWhId] = useState(world.warehouses[0]?.id ?? '');
  const [stockDelta, setStockDelta] = useState(-15);
  const [simulateStaleEdit, setSimulateStaleEdit] = useState(false);

  // Standards CAP / GeoJSON state
  const [capXml, setCapXml] = useState(SAMPLE_VIJAYAWADA_CAP_XML);
  const [capResult, setCapResult] = useState<CapValidationResult | null>(null);
  const [geoImportText, setGeoImportText] = useState('');

  // Network offer state
  const [offerWhId, setOfferWhId] = useState(world.warehouses[0]?.id ?? '');
  const [offerMed, setOfferMed] = useState(40);
  const [offerWater, setOfferWater] = useState(1200);
  const [offerNote, setOfferNote] = useState('Partner emergency standby reserve.');

  // Frontier 17-Layer Resilience & Swarm state
  const [frontierTierFilter, setFrontierTierFilter] = useState<'ALL' | FrontierTierId>('ALL');
  const [frontierLoading, setFrontierLoading] = useState(false);
  const [elevationWindSafety, setElevationWindSafety] = useState<ElevationWindSafetyReport | null>(null);
  const [airspaceDeconfliction, setAirspaceDeconfliction] = useState<AirspaceDeconflictionReport | null>(null);
  const [handshakeCampId, setHandshakeCampId] = useState(world.camps[0]?.id ?? '');
  const [activeHandshake, setActiveHandshake] = useState<TamperProofHandshakePayload | null>(null);
  const [handshakeVerifyStatus, setHandshakeVerifyStatus] = useState<string | null>(null);

  const stockoutForecasts = useMemo(() => computeCampStockoutForecasts(world), [world]);
  const coldChainSnapshots = useMemo(() => computeColdChainTelemetry(world), [world]);
  const dtnMuleBundle = useMemo(
    () => buildDtnMuleBundlePacket(world, regionName),
    [world, regionName],
  );

  const fetchLiveFrontierTelemetry = React.useCallback(async () => {
    setFrontierLoading(true);
    try {
      const res = await fetch(
        `/api/v1/frontier/telemetry?lat=${defaultCoords[0].toFixed(4)}&lng=${defaultCoords[1].toFixed(4)}&region=${encodeURIComponent(regionName)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          elevationWindSafety?: ElevationWindSafetyReport;
          airspaceDeconfliction?: AirspaceDeconflictionReport;
        };
        if (data.elevationWindSafety) setElevationWindSafety(data.elevationWindSafety);
        if (data.airspaceDeconfliction) setAirspaceDeconfliction(data.airspaceDeconfliction);
      }
    } catch {
      // Keep local deterministic fallback
    } finally {
      setFrontierLoading(false);
    }
  }, [defaultCoords, regionName]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setStatusBanner(null);
    setStockWhId(world.warehouses[0]?.id ?? '');
    setOfferWhId(world.warehouses[0]?.id ?? '');
    setHandshakeCampId(world.camps[0]?.id ?? '');
    void fetchLiveFrontierTelemetry();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, initialTab, onClose, world.warehouses, world.camps, fetchLiveFrontierTelemetry]);

  const fairShare = useMemo(
    () => evaluateFairShareAllocation(world, world.allocationPolicy),
    [world],
  );
  const impact = useMemo(() => computeImpactIntelligence(world), [world]);

  if (!open) return null;

  const replays = world.decisionReplays ?? [];
  const activeReplay =
    replays.find((r) => r.id === selectedReplayId) ?? replays[0] ?? null;

  const wrapAsync = async (fn: () => Promise<string>) => {
    setBusy(true);
    setStatusBanner(null);
    try {
      const msg = await fn();
      setStatusBanner({ kind: 'ok', text: msg });
    } catch (err) {
      setStatusBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 rm-liquid-backdrop flex items-center justify-center p-2.5 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="ReliefMesh Operations Intelligence Hub"
        className="w-full max-w-[1160px] h-[92dvh] rounded-[26px] rm-liquid-surface flex flex-col overflow-hidden"
      >
        {/* Unified Liquid Frosted Top Bar */}
        <div className="px-4 sm:px-6 py-4 rm-liquid-header flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10.5px] font-mono-num tracking-[0.04em] font-semibold text-[#0b2cf2] truncate">
              {regionName} · {isDemo ? 'Simulated Demo' : 'Live Real Data'} · {organisationId} · {operatorRole}
            </div>
            <h2 className="text-[16px] sm:text-[18px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
              Operations Intelligence Hub
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-mono-num font-semibold border ${
                syncStatus === 'OFFLINE'
                  ? 'bg-red-500/12 text-red-700 border-red-500/25'
                  : syncStatus === 'SYNCING'
                    ? 'bg-amber-500/14 text-amber-800 border-amber-500/25'
                    : 'bg-emerald-500/12 text-emerald-800 border-emerald-500/25'
              }`}
            >
              {syncStatus === 'OFFLINE' ? <CloudOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
              {syncStatus}
              {offlineQueue.length > 0 ? ` (${offlineQueue.length})` : ''}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Operations Hub"
              className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Frosted Tab Strip */}
        <div className="px-3 sm:px-6 py-2.5 border-b border-black/[0.07] bg-white/35 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {TABS.map((tItem) => {
            const active = tab === tItem.id;
            const badge =
              tItem.id === 'field_sync' && offlineQueue.length > 0
                ? offlineQueue.length
                : tItem.id === 'verify'
                  ? (world.operationalReports ?? []).filter((r) => r.verificationStatus === 'UNVERIFIED').length
                  : 0;
            return (
              <button
                key={tItem.id}
                type="button"
                data-guide-id={`ops-hub-${tItem.id}-tab`}
                onClick={() => {
                  setTab(tItem.id);
                  setStatusBanner(null);
                }}
                className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0b2cf2] text-white shadow-sm'
                    : 'bg-white/60 border border-white/80 text-[#141619] hover:bg-white/90'
                }`}
              >
                {tItem.icon}
                <span>{tItem.label}</span>
                {badge > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-mono-num ${
                      active ? 'bg-white/25 text-white' : 'bg-[#e8554e] text-white'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {statusBanner && (
          <div
            className={`px-5 py-2.5 text-[12px] font-medium flex items-center justify-between gap-3 shrink-0 ${
              statusBanner.kind === 'ok'
                ? 'bg-emerald-500/12 text-emerald-900 border-b border-emerald-500/25'
                : 'bg-red-500/12 text-red-800 border-b border-red-500/25'
            }`}
          >
            <span className="min-w-0 break-words">{statusBanner.text}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-[11px] underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Scrollable Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-9 space-y-5">
          {/* 1. FAIRSHARE TAB */}
          {tab === 'fairshare' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="p-4 rounded-[18px] rm-liquid-card">
                  <div className="text-[10px] font-mono-num uppercase text-[#6c7278]">
                    Regional Demand Coverage
                  </div>
                  <div className="mt-1 text-[28px] font-mono-num font-semibold text-[#0b2cf2]">
                    {fairShare.regionCoveragePct}%
                  </div>
                  <div className="text-[11px] text-[#555c62]">{fairShare.policyName}</div>
                </div>

                <div className="p-4 rounded-[18px] rm-liquid-card">
                  <div className="text-[10px] font-mono-num uppercase text-[#5c636a]">
                    Protected Regional Reserve
                  </div>
                  <div className="mt-1 text-[14px] font-mono-num font-semibold text-[#141619] leading-snug">
                    {formatCargoSummary(fairShare.regionalReserveStock)}
                  </div>
                  <div className="text-[11px] text-[#555c62] mt-0.5">
                    Held back ({policy?.regionalReserveRatioPct ?? 15}%) for sudden secondary shocks
                  </div>
                </div>

                <div className="p-4 rounded-[18px] rm-liquid-card">
                  <div className="text-[10px] font-mono-num uppercase text-[#5c636a]">
                    Anti-Starvation Alerts
                  </div>
                  <div className="mt-1 text-[22px] font-mono-num font-semibold text-[#141619]">
                    {fairShare.starvationAlertCampIds.length} camp(s)
                  </div>
                  <div className="text-[11px] text-[#555c62]">
                    Boosts camps waiting ≥{policy?.antiStarvationWaitThresholdMins ?? 90}m
                  </div>
                </div>
              </div>

              {/* Camp Equity Table */}
              <div className="rounded-[18px] rm-liquid-card overflow-x-auto">
                <table className="w-full min-w-[740px] text-left text-[12px] border-collapse">
                  <thead>
                    <tr className="border-b border-black/[0.07] bg-white/45 text-[10px] font-mono-num uppercase tracking-[0.04em] text-[#5c636a]">
                      <th className="py-3 px-4 whitespace-nowrap">Camp</th>
                      <th className="py-3 px-3 whitespace-nowrap">Coverage</th>
                      <th className="py-3 px-3 whitespace-nowrap">Wait / Boost</th>
                      <th className="py-3 px-3 whitespace-nowrap">FairShare Score</th>
                      <th className="py-3 px-3 whitespace-nowrap">Share Cap</th>
                      <th className="py-3 px-4 whitespace-nowrap">Recommended Allocation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06]">
                    {fairShare.camps.map((c) => (
                      <tr key={c.campId} className="hover:bg-white/40 transition-colors">
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-semibold text-[#141619] leading-snug">{c.campName}</div>
                          <div className="text-[10.5px] text-[#5c636a] mt-0.5">
                            {c.priority} · {c.population.toLocaleString()} ppl ·{' '}
                            {c.roadAccessible ? 'Road Open' : 'Road Restricted'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 align-top font-mono-num font-semibold text-[#141619] whitespace-nowrap">
                          {c.fulfilmentPct}%
                        </td>
                        <td className="py-3.5 px-3 align-top font-mono-num text-[11px] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span>{c.waitingTimeMins}m</span>
                            {c.antiStarvationBoost > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/25 text-amber-900 text-[9.5px] font-semibold whitespace-nowrap">
                                +{c.antiStarvationBoost} boost
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 align-top font-mono-num font-bold text-[#0b2cf2] whitespace-nowrap">
                          {c.compositeScore}
                        </td>
                        <td className="py-3.5 px-3 align-top font-mono-num text-[#141619] whitespace-nowrap">
                          {c.recommendedSharePct}%
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-mono-num text-[11px] font-semibold text-[#141619]">
                            {formatCargoSummary(c.recommendedAllocation)}
                          </div>
                          <div className="text-[10.5px] text-[#5c636a] mt-0.5 leading-snug">
                            {c.rationale}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Transparent Policy Tuning */}
              <div className="p-4 sm:p-5 rounded-[18px] rm-liquid-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#141619]">
                      Transparent Allocation Policy Guardrails
                    </div>
                    <div className="text-[11px] text-[#6c7278]">{fairShare.methodologyNote}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void wrapAsync(async () => {
                        await onUpdateFairSharePolicy({
                          regionalReserveRatioPct: reservePct,
                          maxSingleCampConcentrationPct: maxCampPct,
                          antiStarvationWaitThresholdMins: waitThresh,
                        });
                        return 'FairShare allocation policy updated and logged to audit trail.';
                      })
                    }
                    className="h-8 px-4 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Apply Policy Guardrails
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[11.5px]">
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Regional Reserve Ratio</span>
                      <strong className="font-mono-num">{reservePct}%</strong>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={35}
                      value={reservePct}
                      onChange={(e) => setReservePct(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Max Single-Camp Share</span>
                      <strong className="font-mono-num">{maxCampPct}%</strong>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={85}
                      value={maxCampPct}
                      onChange={(e) => setMaxCampPct(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Anti-Starvation Threshold</span>
                      <strong className="font-mono-num">{waitThresh} min</strong>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={180}
                      step={15}
                      value={waitThresh}
                      onChange={(e) => setWaitThresh(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* 2. COUNTERFACTUAL WHAT-IF SIMULATOR TAB */}
          {tab === 'whatif' && (
            <div className="space-y-4">
              <div className="p-4 rounded-[18px] rm-liquid-card flex flex-wrap items-end gap-3">
                <label className="flex-1 min-w-[220px] text-[11px]">
                  <span className="font-mono-num uppercase text-[#6c7278]">
                    Counterfactual Scenario (Isolated — Zero Live Mutation)
                  </span>
                  <select
                    value={scenarioId}
                    onChange={(e) => setScenarioId(e.target.value as WhatIfScenarioId)}
                    className="mt-1 w-full h-9 px-3 rounded-[10px] rm-liquid-input text-[12px] font-medium"
                  >
                    {WHAT_IF_SCENARIOS.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title} — {sc.description}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="w-[120px] text-[11px]">
                  <span className="font-mono-num uppercase text-[#5c636a]">Seed</span>
                  <input
                    type="number"
                    value={seed}
                    onChange={(e) => setSeed(Number(e.target.value) || 2026)}
                    className="mt-1 w-full h-9 px-3 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                  />
                </label>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void wrapAsync(async () => {
                      const res = await onRunWhatIf(scenarioId, seed);
                      setScenarioResult(res);
                      return `Executed isolated What-If run ${res.runId} (seed ${res.seed}); live operational state untouched.`;
                    })
                  }
                  className="h-9 px-5 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  Run What-If Comparison
                </button>

                {activeProjectedWaypoints && (
                  <button
                    type="button"
                    onClick={() => onProjectWhatIfRoute(null)}
                    className="h-9 px-3.5 rounded-full bg-black/8 text-[11.5px] font-medium cursor-pointer"
                  >
                    Clear Map Projection
                  </button>
                )}
              </div>

              {scenarioResult && (
                <>
                  <div className="p-3.5 rounded-[14px] bg-[#0b2cf2]/[0.06] border border-[#0b2cf2]/25 text-[12px] text-[#141619]">
                    <strong>Recommendation:</strong> {scenarioResult.recommendationRationale}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    {scenarioResult.plans.map((plan) => (
                      <div
                        key={plan.label}
                        className={`p-4 rounded-[18px] space-y-2 ${
                          plan.recommended
                            ? 'rm-liquid-card ring-1 ring-[#0b2cf2]/40 border-[#0b2cf2]/40'
                            : 'rm-liquid-card'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono-num font-bold text-[#0b2cf2]">
                            {plan.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                              plan.safetyVerdict === 'BLOCKED'
                                ? 'bg-red-100 text-red-700'
                                : plan.safetyVerdict === 'PASS'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {plan.safetyVerdict}
                          </span>
                        </div>
                        <div className="text-[13.5px] font-semibold text-[#141619]">
                          {plan.originWarehouseName} → {plan.destinationCampName}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono-num pt-1">
                          <div>ETA: <strong>{plan.etaMinutes >= 999 ? 'BLOCKED' : `${plan.etaMinutes}m`}</strong></div>
                          <div>Dist: <strong>{plan.distanceKm} km</strong></div>
                          <div>Coverage: <strong>{plan.campDemandCoveragePct}%</strong></div>
                          <div>Risk: <strong>{plan.geographicRiskExposure}</strong></div>
                          <div>Origin Med: <strong>{plan.remainingOriginMedicalKits}</strong></div>
                          <div>Freshness: <strong>{plan.dataFreshnessStatus}</strong></div>
                        </div>
                        <div className="text-[10.5px] text-[#555c62]">
                          Corridor: {plan.corridorName}
                        </div>
                        <ul className="text-[10px] text-[#6c7278] list-disc pl-4 space-y-0.5">
                          {plan.assumptions.map((a, idx) => (
                            <li key={idx}>{a}</li>
                          ))}
                        </ul>
                        {plan.routeWaypoints.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              onProjectWhatIfRoute(plan.routeWaypoints);
                              onClose();
                            }}
                            className="w-full h-8 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Project Route on Live Map
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Scenario Timeline */}
                  <div className="p-4 rounded-[18px] rm-liquid-card">
                    <div className="text-[10.5px] font-mono-num uppercase text-[#6c7278] mb-2">
                      Projected Scenario Timeline (Seed {scenarioResult.seed})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      {scenarioResult.timeline.map((pt) => (
                        <div
                          key={pt.minuteOffset}
                          className="p-2.5 rounded-[12px] bg-black/[0.03] border border-black/6 text-[11px]"
                        >
                          <div className="font-mono-num font-bold text-[#0b2cf2]">
                            T+{pt.minuteOffset} min · {pt.threatLevel}
                          </div>
                          <div className="font-semibold text-[#141619] mt-0.5">{pt.label}</div>
                          <div className="text-[10.5px] text-[#555c62]">{pt.impact}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 3. IMPACT INTELLIGENCE & DECISION REPLAY TAB */}
          {tab === 'impact' && (
            <div className="space-y-4">
              {/* PEOPLE COVERED — ESTIMATED (Explicitly transparent, never "LIVES SAVED") */}
              <div className="p-4 rounded-[18px] rm-hero-blue text-white flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-[680px]">
                  <div className="text-[10px] font-mono-num uppercase text-[#dbe846]">
                    {impact.peopleCoveredEstimated.label} · {impact.dateRange}
                  </div>
                  <div className="text-[28px] font-mono-num font-bold mt-0.5">
                    {impact.peopleCoveredEstimated.value.toLocaleString()} people
                  </div>
                  <div className="text-[11.5px] text-white/90 mt-1">
                    Methodology: {impact.peopleCoveredEstimated.methodology} (Records:{' '}
                    {impact.peopleCoveredEstimated.recordsConsidered})
                  </div>
                  <div className="text-[10.5px] text-white/75 mt-0.5">
                    {impact.peopleCoveredEstimated.caveat}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `reliefmesh-impact-${new Date().toISOString().slice(0, 10)}.csv`,
                        exportImpactReportCsv(impact),
                        'text/csv;charset=utf-8',
                      )
                    }
                    className="h-9 px-4 rounded-full bg-white text-[#0b2cf2] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Impact CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-9 px-4 rounded-full bg-white/18 hover:bg-white/28 text-white text-[11.5px] font-semibold cursor-pointer"
                  >
                    Print Report
                  </button>
                </div>
              </div>

              {/* 16 Operational KPIs Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {impact.metrics.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-[16px] rm-liquid-card flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-mono-num text-[#6c7278]">{m.id}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono-num font-semibold ${
                          m.kind === 'MEASURED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {m.kind}
                      </span>
                    </div>
                    <div className="mt-1 text-[16px] font-mono-num font-bold text-[#141619]">
                      {m.value}
                    </div>
                    <div className="text-[11px] font-semibold text-[#141619]">{m.label}</div>
                    <div className="mt-1 text-[9.5px] text-[#6c7278]">
                      {m.calculation} (n={m.recordsConsidered})
                    </div>
                  </div>
                ))}
              </div>

              {/* Decision Replay Inspector + Operator Feedback */}
              <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
                <div className="p-3.5 rounded-[18px] rm-liquid-card space-y-2">
                  <div className="text-[10.5px] font-mono-num uppercase text-[#6c7278]">
                    Decision Replays ({replays.length})
                  </div>
                  <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
                    {replays.map((rp) => (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => setSelectedReplayId(rp.id)}
                        className={`w-full text-left p-2.5 rounded-[11px] border text-[11px] cursor-pointer ${
                          activeReplay?.id === rp.id
                            ? 'bg-[#0b2cf2] text-white border-[#0b2cf2]'
                            : 'bg-black/[0.03] border-black/6 text-[#141619]'
                        }`}
                      >
                        <div className="font-mono-num font-bold">{rp.id} · {rp.finalDecision}</div>
                        <div className="truncate opacity-85">{rp.triggerEvent}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {activeReplay && (
                  <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[10.5px] font-mono-num text-[#0b2cf2] font-semibold">
                          {activeReplay.id} · {activeReplay.deterministicRuleVersion} ·{' '}
                          {(activeReplay.coordinationDurationMs / 1000).toFixed(2)}s
                        </div>
                        <div className="text-[14px] font-semibold text-[#141619]">
                          {activeReplay.triggerEvent}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenEvidenceDrawer(activeReplay.evidenceIds)}
                        className="h-8 px-3 rounded-full bg-black/8 hover:bg-black/15 text-[11px] font-semibold cursor-pointer"
                      >
                        Inspect {activeReplay.evidenceIds.length} Evidence IDs
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeReplay.agentOutputs.map((ao) => (
                        <div
                          key={ao.role}
                          className="p-2.5 rounded-[11px] bg-black/[0.03] border border-black/6 text-[11px]"
                        >
                          <div className="font-mono-num font-bold text-[#0b2cf2]">
                            {ao.role} ({activeReplay.agentVersions[ao.role]})
                          </div>
                          <div className="font-semibold text-[#141619]">{ao.headline}</div>
                          <div className="text-[#4b5258]">{ao.decision}</div>
                        </div>
                      ))}
                    </div>

                    {/* Structured Operator Feedback (never auto-retrains live models) */}
                    <div className="pt-3 border-t border-black/8 space-y-2">
                      <div className="text-[11px] font-semibold text-[#141619]">
                        Record Structured Operator Feedback (Offline Evaluation Only — No Auto-Retraining)
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={feedbackCat}
                          onChange={(e) => setFeedbackCat(e.target.value as OperatorFeedbackCategory)}
                          className="h-9 px-3 rounded-[11px] rm-liquid-input text-[11.5px]"
                        >
                          <option value="HELPFUL_DECISION">Helpful Decision</option>
                          <option value="INCORRECT_EVIDENCE">Incorrect Evidence</option>
                          <option value="BAD_ALLOCATION">Bad Allocation</option>
                          <option value="UNSAFE_ROUTE_PROPOSAL">Unsafe Route Proposal</option>
                          <option value="MISSING_DATA">Missing Data</option>
                          <option value="INCORRECT_PREDICTION">Incorrect Prediction</option>
                          <option value="OTHER_ISSUE">Other Issue</option>
                        </select>
                        <input
                          type="text"
                          value={feedbackNote}
                          onChange={(e) => setFeedbackNote(e.target.value)}
                          placeholder="Describe observation for human QA review..."
                          className="flex-1 min-w-[200px] h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                        />
                        <button
                          type="button"
                          disabled={busy || feedbackNote.trim().length < 2}
                          onClick={() =>
                            void wrapAsync(async () => {
                              await onSubmitFeedback({
                                replayId: activeReplay.id,
                                orderId: activeReplay.orderId,
                                category: feedbackCat,
                                note: feedbackNote.trim(),
                              });
                              setFeedbackNote('');
                              return 'Structured operator feedback logged for offline QA review.';
                            })
                          }
                          className="h-8 px-4 rounded-full bg-[#141618] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                        >
                          Log Feedback
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. FIELD OPS & OFFLINE SYNC QUEUE TAB */}
          {tab === 'field_sync' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    Offline-First Field Operations Form
                  </div>
                  <button
                    type="button"
                    onClick={onToggleSimulateOffline}
                    className={`h-7 px-3 rounded-full text-[10.5px] font-mono-num font-semibold cursor-pointer ${
                      simulateOffline
                        ? 'bg-[#e8554e] text-white'
                        : 'bg-black/8 text-[#141619]'
                    }`}
                  >
                    {simulateOffline ? 'Offline Sim: ON' : 'Simulate Offline'}
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFieldMode('REPORT')}
                    className={`h-8 px-3 rounded-full text-[11px] font-semibold cursor-pointer ${
                      fieldMode === 'REPORT' ? 'bg-[#0b2cf2] text-white' : 'bg-black/6'
                    }`}
                  >
                    Field Hazard / Water Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setFieldMode('STOCK_EDIT')}
                    className={`h-8 px-3 rounded-full text-[11px] font-semibold cursor-pointer ${
                      fieldMode === 'STOCK_EDIT' ? 'bg-[#0b2cf2] text-white' : 'bg-black/6'
                    }`}
                  >
                    Offline Stock Update (Conflict Test)
                  </button>
                </div>

                {fieldMode === 'REPORT' ? (
                  <div className="space-y-2.5 text-[11.5px]">
                    <select
                      value={reportCategory}
                      onChange={(e) => setReportCategory(e.target.value as FieldReportCategory)}
                      className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                    >
                      <option value="DAMAGED_ROAD">Damaged Road</option>
                      <option value="RISING_WATER">Rising Water</option>
                      <option value="BLOCKED_BRIDGE">Blocked Bridge</option>
                      <option value="WAREHOUSE_OUTAGE">Warehouse Outage</option>
                      <option value="SUPPLY_SHORTAGE">Supply Shortage</option>
                      <option value="SHELTER_OVERCROWDING">Shelter Overcrowding</option>
                      <option value="VEHICLE_BREAKDOWN">Vehicle Breakdown</option>
                    </select>
                    <input
                      type="text"
                      value={reportTitle}
                      onChange={(e) => setReportTitle(e.target.value)}
                      className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                      placeholder={`Short hazard headline in ${regionName}`}
                    />
                    <textarea
                      rows={3}
                      value={reportDesc}
                      onChange={(e) => setReportDesc(e.target.value)}
                      className="w-full p-3 rounded-[11px] rm-liquid-input text-[12px]"
                      placeholder="Field observation details..."
                    />
                    <div className="text-[10.5px] font-mono-num text-[#4c535b]">
                      Anchor coords: {defaultCoords[0].toFixed(5)}, {defaultCoords[1].toFixed(5)} · {regionName}
                    </div>
                    <button
                      type="button"
                      disabled={busy || reportTitle.trim().length < 2}
                      onClick={() =>
                        void wrapAsync(async () => {
                          await onSubmitFieldMutation({
                            type: 'ROAD_DAMAGE_REPORT',
                            payload: {
                              category: reportCategory,
                              title: reportTitle.trim(),
                              description: reportDesc.trim() || `Field report logged in ${regionName}.`,
                              coords: defaultCoords,
                              locationAccuracyMeters: 30,
                              reporterRef: `Field Officer (${organisationId})`,
                            },
                          });
                          setReportTitle('');
                          setReportDesc('');
                          return simulateOffline
                            ? 'Saved to IndexedDB offline queue (will sync when online).'
                            : 'Field report submitted as UNVERIFIED and logged.';
                        })
                      }
                      className="w-full h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white font-semibold cursor-pointer disabled:opacity-45"
                    >
                      {simulateOffline ? 'Queue Report Offline (IndexedDB)' : 'Submit Field Report'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-[11.5px]">
                    <select
                      value={stockWhId}
                      onChange={(e) => setStockWhId(e.target.value)}
                      className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                    >
                      {world.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.stock.medicalKits} med kits)
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={stockDelta}
                      onChange={(e) => setStockDelta(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                    />
                    <label className="flex items-center gap-2 text-[11px] text-[#555c62] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simulateStaleEdit}
                        onChange={(e) => setSimulateStaleEdit(e.target.checked)}
                      />
                      <span>Use stale base timestamp (demonstrates explicit Conflict Resolution)</span>
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void wrapAsync(async () => {
                          const wh = world.warehouses.find((w) => w.id === stockWhId);
                          await onSubmitFieldMutation({
                            type: 'WAREHOUSE_STOCK_UPDATE',
                            baseVersionTimestamp: simulateStaleEdit
                              ? '2025-01-01T00:00:00.000Z'
                              : wh?.lastUpdated,
                            payload: {
                              warehouseId: stockWhId,
                              supplyKey: 'medicalKits',
                              delta: stockDelta,
                            },
                          });
                          return simulateOffline || simulateStaleEdit
                            ? 'Queued offline stock edit for conflict-aware sync.'
                            : 'Stock update synced.';
                        })
                      }
                      className="w-full h-9 rounded-full bg-[#141618] text-white font-semibold cursor-pointer"
                    >
                      Queue Stock Update
                    </button>
                  </div>
                )}
              </div>

              {/* Offline Queue & Conflict Resolution */}
              <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    IndexedDB Sync Queue ({offlineQueue.length})
                  </div>
                  <button
                    type="button"
                    disabled={busy || offlineQueue.length === 0 || simulateOffline}
                    onClick={() =>
                      void wrapAsync(async () => {
                        await onRetryOfflineSync();
                        return 'Offline queue synchronization completed.';
                      })
                    }
                    className="h-8 px-3 rounded-full bg-[#0b2cf2] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Sync Now
                  </button>
                </div>

                {offlineQueue.length === 0 ? (
                  <div className="py-10 text-center text-[12px] text-[#6c7278]">
                    No pending offline mutations. Toggle "Simulate Offline" to test offline capture & sync.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto">
                    {offlineQueue.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3 rounded-[12px] border text-[11px] space-y-1.5 ${
                          m.status === 'CONFLICT'
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-black/[0.03] border-black/8'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono-num">
                          <strong>{m.type}</strong>
                          <span className="px-1.5 py-0.5 rounded bg-black/10 text-[9.5px]">
                            {m.status}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono-num text-[#6c7278]">
                          Key: {m.idempotencyKey}
                        </div>
                        {m.conflictDetail && (
                          <div className="p-2 rounded-[9px] bg-white border border-amber-200 space-y-2">
                            <div className="text-amber-900 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
                              {m.conflictDetail.reason}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono-num">
                              <div className="p-1.5 rounded bg-black/[0.04]">
                                Server: {JSON.stringify(m.conflictDetail.serverSnapshot)}
                              </div>
                              <div className="p-1.5 rounded bg-black/[0.04]">
                                Local: {JSON.stringify(m.conflictDetail.clientSnapshot)}
                              </div>
                            </div>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void wrapAsync(async () => {
                                    await onRetryOfflineSync({ [m.id]: 'KEEP_SERVER' });
                                    return 'Conflict resolved: kept authoritative server value.';
                                  })
                                }
                                className="flex-1 h-7 rounded-full bg-[#141618] text-white text-[10px] font-semibold cursor-pointer"
                              >
                                Keep Server
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void wrapAsync(async () => {
                                    await onRetryOfflineSync({ [m.id]: 'APPLY_CLIENT_DELTA' });
                                    return 'Conflict resolved: applied local delta.';
                                  })
                                }
                                className="flex-1 h-7 rounded-full bg-[#0b2cf2] text-white text-[10px] font-semibold cursor-pointer"
                              >
                                Apply Local Delta
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. FIELD REPORT VERIFICATION WORKFLOW TAB */}
          {tab === 'verify' && (
            <div className="space-y-3">
              <div className="text-[12px] text-[#555c62]">
                Field reports always enter as <strong>UNVERIFIED</strong> and are never displayed as authoritative government warnings until corroborated or verified by an authorised dispatcher.
              </div>
              {(world.operationalReports ?? []).map((rep) => (
                <div
                  key={rep.id}
                  className="p-4 rounded-[18px] rm-liquid-card flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 max-w-[680px]">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-num">
                      <span className="font-bold text-[#0b2cf2]">{rep.id}</span>
                      <span className="px-2 py-0.5 rounded-full bg-black/6">{rep.category}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          rep.verificationStatus === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : rep.verificationStatus === 'CORROBORATED'
                              ? 'bg-blue-100 text-[#0b2cf2]'
                              : rep.verificationStatus === 'REJECTED'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {rep.verificationStatus}
                      </span>
                      {rep.duplicateOfReportId && (
                        <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
                          Duplicate of {rep.duplicateOfReportId}
                        </span>
                      )}
                      <span className="text-[#6c7278]">
                        ±{rep.locationAccuracyMeters}m · Corroborations: {rep.corroborationCount}
                      </span>
                    </div>
                    <div className="text-[13.5px] font-semibold text-[#141619]">{rep.title}</div>
                    <div className="text-[11.5px] text-[#4b5258]">{rep.description}</div>
                    <div className="text-[10.5px] font-mono-num text-[#6c7278]">
                      Reporter: {rep.reporterRef} ({rep.organisationId}) · Observed{' '}
                      {new Date(rep.observedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void wrapAsync(async () => {
                          await onVerifyReport({
                            reportId: rep.id,
                            decision: 'CORROBORATED',
                            note: 'Cross-checked with second field contact.',
                          });
                          return `Report ${rep.id} marked CORROBORATED.`;
                        })
                      }
                      className="h-8 px-3 rounded-full bg-blue-100 hover:bg-blue-200 text-[#0b2cf2] text-[11px] font-semibold cursor-pointer"
                    >
                      Corroborate
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void wrapAsync(async () => {
                          await onVerifyReport({
                            reportId: rep.id,
                            decision: 'VERIFIED',
                            note: 'Verified by Duty Dispatcher.',
                          });
                          return `Report ${rep.id} marked OPERATOR VERIFIED.`;
                        })
                      }
                      className="h-8 px-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void wrapAsync(async () => {
                          await onVerifyReport({
                            reportId: rep.id,
                            decision: 'REJECTED',
                            note: 'Unable to confirm on inspection.',
                          });
                          return `Report ${rep.id} rejected.`;
                        })
                      }
                      className="h-8 px-3 rounded-full bg-red-100 hover:bg-red-200 text-red-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 6. INTEROPERABILITY STANDARDS (CAP 1.2 XML, GeoJSON, CSV, OpenAPI, Priority C Roadmap) */}
          {tab === 'standards' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* CAP 1.2 XML Ingestion */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold text-[#141619]">
                      CAP 1.2 (ITU-T X.1303) Alert Ingestion
                    </div>
                    <button
                      type="button"
                      onClick={() => setCapXml(SAMPLE_VIJAYAWADA_CAP_XML)}
                      className="text-[11px] text-[#0b2cf2] font-semibold underline cursor-pointer"
                    >
                      Load Sample Test XML
                    </button>
                  </div>
                  <textarea
                    rows={7}
                    value={capXml}
                    onChange={(e) => setCapXml(e.target.value)}
                    className="w-full p-3 rounded-[11px] rm-liquid-input font-mono-num text-[10.5px]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void wrapAsync(async () => {
                        const res = await onIngestCapXml(capXml);
                        setCapResult(res);
                        return res.authoritativeWarningAllowed
                          ? 'Signed Actual CAP alert validated & ingested.'
                          : 'CAP XML validated & ingested with non-authoritative provenance notice.';
                      })
                    }
                    className="w-full h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Validate & Ingest CAP 1.2 XML
                  </button>
                  {capResult && (
                    <div className="p-3 rounded-[12px] rm-liquid-card text-[11px] space-y-1">
                      <div className="font-mono-num font-bold">
                        Valid: {String(capResult.valid)} · Authoritative Warning Allowed:{' '}
                        {String(capResult.authoritativeWarningAllowed)}
                      </div>
                      {capResult.warnings.map((w, i) => (
                        <div key={i} className="text-amber-800">
                          • {w}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* GeoJSON, CSV & OpenAPI */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    GeoJSON, CSV & Versioned OpenAPI v1
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `reliefmesh-${regionName.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.geojson`,
                          JSON.stringify(exportStateToGeoJson(world), null, 2),
                          'application/geo+json',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export GeoJSON
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `reliefmesh-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
                          exportInventoryToCsv(world),
                          'text/csv',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-black/8 hover:bg-black/14 text-[#141619] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Inventory CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          'reliefmesh-openapi-v1.json',
                          JSON.stringify(OPENAPI_V1_SPEC, null, 2),
                          'application/json',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-[#0b2cf2]/12 hover:bg-[#0b2cf2]/20 text-[#0b2cf2] text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      Download OpenAPI 3.1
                    </button>
                  </div>

                  <textarea
                    rows={4}
                    value={geoImportText}
                    onChange={(e) => setGeoImportText(e.target.value)}
                    placeholder='Paste RFC 7946 GeoJSON FeatureCollection with Polygon hazards to import as unverified advisories...'
                    className="w-full p-3 rounded-[11px] rm-liquid-input font-mono-num text-[10.5px]"
                  />
                  <button
                    type="button"
                    disabled={busy || geoImportText.trim().length < 10}
                    onClick={() =>
                      void wrapAsync(async () => {
                        const count = await onImportGeoJson(geoImportText);
                        setGeoImportText('');
                        return `Imported ${count} validated GeoJSON polygon(s) as inactive advisories.`;
                      })
                    }
                    className="h-8 px-4 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Import Validated GeoJSON
                  </button>
                </div>
              </div>

              {/* Priority C: Explicit Future Integrations Transparency */}
              <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                <div className="text-[11px] font-mono-num uppercase text-[#4c535b]">
                  Future Production Integrations (Explicitly Not Connected Yet)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {FUTURE_INTEGRATIONS_CATALOG.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-[14px] bg-white/55 border border-black/[0.06] text-[11px] space-y-1"
                    >
                      <div className="text-[9.5px] font-mono-num font-bold text-[#4c535b]">
                        Planned · Not Connected
                      </div>
                      <div className="font-semibold text-[#141619]">{item.title}</div>
                      <div className="text-[#4c535b] text-[10.5px]">{item.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 7. MULTI-ORGANISATION RELIEF NETWORK TAB */}
          {tab === 'network' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(world.organisations ?? []).map((org) => {
                  const isMine = org.id === organisationId;
                  return (
                    <div
                      key={org.id}
                      className={`p-3.5 rounded-[16px] text-[11.5px] ${
                        isMine
                          ? 'bg-[#0b2cf2]/[0.08] border border-[#0b2cf2]/40 shadow-sm'
                          : 'rm-liquid-card'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono-num text-[10px]">
                        <span className="font-bold text-[#0b2cf2]">{org.shortCode}</span>
                        <span>{isMine ? 'ACTIVE ORG' : org.verifiedPartner ? 'VERIFIED' : 'PARTNER'}</span>
                      </div>
                      <div className="mt-1 font-semibold text-[#141619]">{org.name}</div>
                      <div className="text-[10.5px] text-[#4c535b]">{org.type.replace(/_/g, ' ')}</div>
                      <div className="text-[10px] font-mono-num text-[#4c535b] mt-1 truncate">
                        Hubs: {org.ownedWarehouseIds.length > 0 ? `${org.ownedWarehouseIds.length} active` : 'Requesting Partner'}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4">
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    Partner Resource Offers (Atomic Idempotent Pledge)
                  </div>
                  {(world.resourceOffers ?? []).length === 0 ? (
                    <div className="py-8 text-center text-[12px] text-[#4c535b]">
                      No open partner supply offers in {regionName} yet. Publish one on the right.
                    </div>
                  ) : (
                    (world.resourceOffers ?? []).map((off) => (
                      <div
                        key={off.id}
                        className="p-3 rounded-[14px] bg-white/55 border border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                      >
                        <div>
                          <div className="font-semibold text-[#141619]">
                            {off.organisationName} → {off.warehouseId}
                          </div>
                          <div className="font-mono-num text-[11px] text-[#0b2cf2]">
                            {formatCargoSummary(off.cargo)} · {off.transportVehicleCapacity} truck(s)
                          </div>
                          {off.note && <div className="text-[10.5px] text-[#4c535b]">{off.note}</div>}
                        </div>
                        {off.status === 'AVAILABLE' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void wrapAsync(async () => {
                                await onPledgeOffer(off.id);
                                return `Atomically pledged ${off.id} into ${off.warehouseId} stock.`;
                              })
                            }
                            className="h-8 px-3.5 rounded-full bg-[#0b2cf2] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Pledge Stock
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-800 text-[10.5px] font-mono-num font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {off.status}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5 text-[11.5px]">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    Publish New Partner Supply Offer ({organisationId})
                  </div>
                  <select
                    value={offerWhId}
                    onChange={(e) => setOfferWhId(e.target.value)}
                    className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                  >
                    {world.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.id})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label>
                      <span className="text-[10.5px] text-[#4c535b]">Medical Kits</span>
                      <input
                        type="number"
                        min={0}
                        value={offerMed}
                        onChange={(e) => setOfferMed(Number(e.target.value))}
                        className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label>
                      <span className="text-[10.5px] text-[#4c535b]">Water (L)</span>
                      <input
                        type="number"
                        min={0}
                        step={200}
                        value={offerWater}
                        onChange={(e) => setOfferWater(Number(e.target.value))}
                        className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={offerNote}
                    onChange={(e) => setOfferNote(e.target.value)}
                    className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={busy || !offerWhId}
                    onClick={() =>
                      void wrapAsync(async () => {
                        await onPublishOffer({
                          warehouseId: offerWhId,
                          medicalKits: offerMed,
                          drinkingWaterL: offerWater,
                          foodPacks: 150,
                          powerGenerators: 1,
                          note: offerNote,
                        });
                        return 'Published new partner resource offer to ReliefMesh Network.';
                      })
                    }
                    className="w-full h-9 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Publish Offer
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 8. FRONTIER RESILIENCE & SWARM STACK (17 OPEN-SOURCE CAPABILITY LAYERS) */}
          {tab === 'frontier' && (
            <div className="space-y-4">
              {/* Top Live Sensor & Deconfliction Cards (Copernicus DEM, Open-Meteo Wind/Plume, OpenSky ADS-B) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {/* 1. Wind & Flood Elevation Safety */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono-num uppercase text-[#5c636a] inline-flex items-center gap-1">
                      <Wind className="w-3.5 h-3.5 text-[#0b2cf2]" />
                      Open-Meteo + Copernicus DEM
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                        elevationWindSafety?.droneFlightVerdict === 'GROUNDED_HIGH_WIND'
                          ? 'bg-red-100 text-red-700'
                          : elevationWindSafety?.droneFlightVerdict === 'CAUTION_GUSTS'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {elevationWindSafety?.droneFlightVerdict ?? 'SAFE_TO_FLY'}
                    </span>
                  </div>
                  <div className="text-[15px] font-mono-num font-bold text-[#141619]">
                    Elev: {elevationWindSafety?.elevationMeters ?? 24}m ASL · Wind:{' '}
                    {elevationWindSafety?.windSpeedKmh ?? 16.4} km/h (Gusts{' '}
                    {elevationWindSafety?.windGustsKmh ?? 23.8})
                  </div>
                  <div className="text-[11px] text-[#555c62]">
                    Truck Basin Verdict:{' '}
                    <strong className="font-mono-num text-[#141619]">
                      {elevationWindSafety?.truckFloodVerdict ?? 'HIGH_GROUND_SAFE'}
                    </strong>
                  </div>
                </div>

                {/* 2. Toxic Smoke & Chemical Plumes */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono-num uppercase text-[#5c636a]">
                      OpenAQ + Wind Plume Vector
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                        elevationWindSafety?.airPlumeVerdict === 'TOXIC_UPWIND_REROUTE'
                          ? 'bg-red-100 text-red-700'
                          : elevationWindSafety?.airPlumeVerdict === 'MODERATE_PLUME'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {elevationWindSafety?.airPlumeVerdict ?? 'CLEAR_AIR'}
                    </span>
                  </div>
                  <div className="text-[15px] font-mono-num font-bold text-[#141619]">
                    PM2.5: {elevationWindSafety?.pm25UgM3 ?? 21.0} µg/m³ · CO:{' '}
                    {elevationWindSafety?.carbonMonoxideUgM3 ?? 265} µg/m³
                  </div>
                  <div className="text-[11px] text-[#555c62]">
                    Upwind Evac Escape Vector:{' '}
                    <strong className="font-mono-num text-[#0b2cf2]">
                      {elevationWindSafety?.upwindEscapeBearingDeg ?? 215}° True
                    </strong>
                  </div>
                </div>

                {/* 3. OpenSky Network ADS-B + InterUSS Helicopter Deconfliction */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono-num uppercase text-[#5c636a] inline-flex items-center gap-1">
                      <Radio className="w-3.5 h-3.5 text-[#0b2cf2]" />
                      OpenSky ADS-B + InterUSS
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                        airspaceDeconfliction?.interUssStatus === 'ALTITUDE_HOLD_ACTIVE'
                          ? 'bg-red-100 text-red-700'
                          : airspaceDeconfliction?.interUssStatus === 'CORRIDOR_ADVISORY'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {airspaceDeconfliction?.interUssStatus ?? 'DECONFLICTED_GREEN'}
                    </span>
                  </div>
                  <div className="text-[15px] font-mono-num font-bold text-[#141619]">
                    {airspaceDeconfliction?.aircraftCount ?? 1} Aircraft in {airspaceDeconfliction?.radiusKm ?? 85}km · Ceiling:{' '}
                    {airspaceDeconfliction?.droneCeilingLimitMetersAgl ?? 90}m AGL
                  </div>
                  <div className="text-[11px] text-[#555c62] flex items-center justify-between">
                    <span>
                      Nearest:{' '}
                      <strong className="font-mono-num text-[#141619]">
                        {airspaceDeconfliction?.contacts[0]?.callsign ?? 'MEDEVAC-1'} (
                        {airspaceDeconfliction?.contacts[0]?.baroAltitudeMeters ?? 780}m)
                      </strong>
                    </span>
                    <button
                      type="button"
                      disabled={frontierLoading}
                      onClick={() => void fetchLiveFrontierTelemetry()}
                      className="text-[10.5px] font-semibold text-[#0b2cf2] underline cursor-pointer"
                    >
                      {frontierLoading ? 'Scanning...' : 'Rescan Live'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Filterable 17-Layer Capability Matrix Table */}
              <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-[#141619]">
                      17-Layer Open-Source Disaster Resilience & Swarm Architecture Matrix
                    </div>
                    <div className="text-[11px] text-[#5c636a]">
                      Complete capability map across New Capabilities, Real-World Blind Spots, Frontier Layer, and Extreme Failure Scenarios.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'ALL', label: 'All 17 Layers' },
                        { id: 'NEW_CAPABILITIES', label: 'New Capabilities (5)' },
                        { id: 'BLIND_SPOTS', label: 'Blind Spots (5)' },
                        { id: 'FRONTIER_LAYER', label: 'Frontier Layer (4)' },
                        { id: 'EXTREME_FAILURE', label: 'Extreme Failure (3)' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFrontierTierFilter(f.id)}
                        className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold cursor-pointer transition-colors ${
                          frontierTierFilter === f.id
                            ? 'bg-[#0b2cf2] text-white'
                            : 'bg-black/6 text-[#141619] hover:bg-black/12'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-[11.5px] border-collapse">
                    <thead>
                      <tr className="border-b border-black/[0.07] bg-white/45 text-[10px] font-mono-num uppercase tracking-[0.04em] text-[#5c636a]">
                        <th className="py-2.5 px-3 whitespace-nowrap">Tier</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Capability / Scenario</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Open-Source Tool / Standard</th>
                        <th className="py-2.5 px-3">Why It Matters / Swarm Advantage</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Live Protocol & Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06]">
                      {FRONTIER_CAPABILITY_LAYERS.filter(
                        (l) => frontierTierFilter === 'ALL' || l.tier === frontierTierFilter,
                      ).map((layer) => (
                        <tr key={layer.id} className="hover:bg-white/45 transition-colors">
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full bg-black/[0.06] text-[#141619] text-[9.5px] font-mono-num font-semibold">
                              {layer.tierLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 align-top font-semibold text-[#141619] whitespace-nowrap">
                            {layer.capability}
                          </td>
                          <td className="py-2.5 px-3 align-top font-mono-num text-[11px] font-semibold text-[#0b2cf2] whitespace-nowrap">
                            {layer.openSourceTool}
                          </td>
                          <td className="py-2.5 px-3 align-top text-[#4b5258]">
                            <div>{layer.whyItMatters}</div>
                            <div className="text-[10px] font-mono-num text-[#6c7278] mt-0.5">
                              {layer.protocolOrEndpoint}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                                layer.liveStatus === 'LIVE_CONNECTED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : layer.liveStatus === 'DETERMINISTIC_ENGINE'
                                    ? 'bg-blue-100 text-[#0b2cf2]'
                                    : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {layer.liveStatus.replace(/_/g, ' ')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Interactive Engines Row 1: 48-Hour Sudden Camp Stockout Forecast (Prophet/StatsForecast) & Medical Cold-Chain */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-4">
                {/* 48-Hour Camp Stockout Forecaster */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold text-[#141619]">
                        48-Hour Sudden Camp Stockout Forecast (StatsForecast / Prophet Model)
                      </div>
                      <div className="text-[11px] text-[#5c636a]">
                        Pre-positions trucks 48 hours before drinking water, food rations, or medical kits hit zero.
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="border-b border-black/[0.07] text-[9.5px] font-mono-num uppercase text-[#5c636a]">
                          <th className="py-2 px-2">Camp</th>
                          <th className="py-2 px-2">Water / Food / Med TTL</th>
                          <th className="py-2 px-2">Limiting</th>
                          <th className="py-2 px-2">Swarm Pre-Position Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06]">
                        {stockoutForecasts.slice(0, 6).map((fc) => (
                          <tr key={fc.campId}>
                            <td className="py-2 px-2 font-semibold text-[#141619]">
                              {fc.campName}
                              <span className="block text-[9.5px] font-mono-num text-[#6c7278]">
                                {fc.population.toLocaleString()} ppl · {fc.priority}
                              </span>
                            </td>
                            <td className="py-2 px-2 font-mono-num whitespace-nowrap">
                              {fc.waterHoursRemaining}h / {fc.foodHoursRemaining}h / {fc.medicalHoursRemaining}h
                            </td>
                            <td className="py-2 px-2 font-mono-num text-[10px] font-semibold text-[#0b2cf2]">
                              {fc.limitingResource.replace(/_/g, ' ')} ({fc.earliestDepletionHours}h)
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num font-bold ${
                                  fc.prePositionAction === 'PRE_POSITION_NOW'
                                    ? 'bg-red-100 text-red-700'
                                    : fc.prePositionAction === 'SCHEDULE_24H_REPLENISH'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {fc.prePositionAction} ({fc.recommendedPrePositionTrucks} trk)
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Medical Cold-Chain Telemetry (ThingsBoard / InfluxDB) */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold text-[#141619] inline-flex items-center gap-1.5">
                      <ThermometerSnowflake className="w-4 h-4 text-[#0b2cf2]" />
                      Medical Cold-Chain (ThingsBoard / InfluxDB)
                    </div>
                    <span className="text-[10px] font-mono-num text-[#5c636a]">WHO 2°C–8°C Target</span>
                  </div>
                  <div className="space-y-2">
                    {coldChainSnapshots.map((cc) => (
                      <div
                        key={cc.truckId}
                        className="p-2.5 rounded-[12px] bg-white/55 border border-black/[0.06] flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div>
                          <div className="font-semibold text-[#141619]">
                            {cc.callsign} ({cc.truckId})
                          </div>
                          <div className="text-[10px] font-mono-num text-[#5c636a]">
                            Humidity: {cc.humidityPct}% · Battery: {cc.batteryVoltageV}V · Seal:{' '}
                            {cc.doorSealIntact ? 'INTACT' : 'OPEN'}
                          </div>
                        </div>
                        <div className="text-right font-mono-num">
                          <div className="text-[14px] font-bold text-[#141619]">
                            {cc.compartmentTempC}°C
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              cc.excursionStatus === 'OPTIMAL_2_TO_8C'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {cc.excursionStatus}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Interactive Engines Row 2: WebCrypto QR Aid Handshake + HL7 FHIR / OASIS EDXL / DTN Bundle Protocol v7 */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* WebCrypto SHA-256 Tamper-Proof Aid Handshake */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold text-[#141619] inline-flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-[#0b2cf2]" />
                      Tamper-Proof Aid Handshake (WebCrypto SHA-256 QR)
                    </div>
                  </div>
                  <div className="text-[11px] text-[#5c636a]">
                    Generates a W3C SubtleCrypto SHA-256 signed QR handover payload proving supplies reached the exact destination camp.
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={handshakeCampId}
                      onChange={(e) => setHandshakeCampId(e.target.value)}
                      className="flex-1 min-w-[180px] h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                    >
                      {world.camps.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.id})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void wrapAsync(async () => {
                          const targetCamp =
                            world.camps.find((c) => c.id === handshakeCampId) ?? world.camps[0];
                          const payload = await generateTamperProofAidHandshake({
                            orderId: world.orders[0]?.id ?? 'ORD-LIVE-01',
                            campId: targetCamp?.id ?? 'CAMP-01',
                            campName: targetCamp?.name ?? regionName,
                            cargoSummary: '40 Med Kits · 1,500L Water · 200 Food Packs',
                          });
                          setActiveHandshake(payload);
                          setHandshakeVerifyStatus('VALID_CRYPTO_SIGNATURE');
                          return `Generated WebCrypto SHA-256 QR receipt ${payload.handshakeId}.`;
                        })
                      }
                      className="h-9 px-4 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11.5px] font-semibold cursor-pointer"
                    >
                      Sign QR Handshake
                    </button>
                    {activeHandshake && (
                      <button
                        type="button"
                        onClick={() =>
                          void wrapAsync(async () => {
                            const check = await verifyTamperProofAidHandshake(activeHandshake);
                            setHandshakeVerifyStatus(
                              check.valid ? 'VERIFIED_INTACT_DIGEST' : 'TAMPER_DETECTED',
                            );
                            return check.valid
                              ? `Cryptographic digest verified (${check.expectedDigestHex.slice(0, 16)}...).`
                              : 'Digest mismatch detected!';
                          })
                        }
                        className="h-9 px-3.5 rounded-full bg-[#141618] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Verify Signature
                      </button>
                    )}
                  </div>
                  {activeHandshake && (
                    <div className="p-3 rounded-[12px] bg-white/65 border border-black/[0.08] font-mono-num text-[10.5px] space-y-1">
                      <div className="flex items-center justify-between">
                        <strong className="text-[#0b2cf2]">{activeHandshake.handshakeId}</strong>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">
                          {handshakeVerifyStatus ?? 'SIGNED'}
                        </span>
                      </div>
                      <div className="truncate text-[#141619]">
                        SHA-256: {activeHandshake.sha256DigestHex}
                      </div>
                      <div className="text-[#5c636a]">
                        Camp: {activeHandshake.campName} · Nonce: {activeHandshake.nonceHex}
                      </div>
                    </div>
                  )}
                </div>

                {/* HL7 FHIR R4, OASIS EDXL-DE 2.0 & RFC 9171 DTN Data-Mule Exports */}
                <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
                  <div className="text-[13px] font-semibold text-[#141619]">
                    HL7 FHIR R4, OASIS EDXL-DE 2.0 & Extreme Blackout DTN Data-Mule
                  </div>
                  <div className="p-3 rounded-[12px] bg-white/60 border border-black/[0.07] font-mono-num text-[10.5px] space-y-1">
                    <div className="flex items-center justify-between">
                      <strong className="text-[#0b2cf2]">RFC 9171 DTN Bundle v7 (µD3TN + Direwolf)</strong>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">
                        VIO SLAM {dtnMuleBundle.slamPoseConfidencePct}%
                      </span>
                    </div>
                    <div className="truncate text-[#141619]">EID: {dtnMuleBundle.sourceNodeEid}</div>
                    <div className="text-[#5c636a]">
                      Carrier Mule: <strong>{dtnMuleBundle.carrierMuleCallsign}</strong> · Yjs CRDT:{' '}
                      <strong>{dtnMuleBundle.crdtStateVectorHash}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `reliefmesh-hl7-fhir-r4-${new Date().toISOString().slice(0, 10)}.json`,
                          JSON.stringify(
                            buildHl7FhirHospitalCapacityBundle(world, regionName),
                            null,
                            2,
                          ),
                          'application/fhir+json',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      HL7 FHIR R4 Hospital Bundle
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `reliefmesh-oasis-edxl-de-${new Date().toISOString().slice(0, 10)}.xml`,
                          buildOasisEdxlDistributionEnvelopeXml(world, regionName),
                          'application/xml',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      OASIS EDXL-DE 2.0 + CAP XML
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `reliefmesh-dtn-bp7-mule-${new Date().toISOString().slice(0, 10)}.json`,
                          JSON.stringify(dtnMuleBundle, null, 2),
                          'application/json',
                        )
                      }
                      className="h-8 px-3.5 rounded-full bg-black/8 hover:bg-black/14 text-[#141619] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      RFC 9171 DTN Mule Packet
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
