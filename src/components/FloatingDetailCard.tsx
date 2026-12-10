import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Navigation,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { TranslationSet } from '../i18n/index.ts';
import { getAvailableStock } from '../services/stockAllocator.ts';
import {
  formatCargoSummary,
  type AgentRole,
  type DispatchProposal,
  type OperatorRole,
  type ReliefCamp,
  type SupplyTruck,
  type Warehouse,
} from '../types/domain.ts';
import type { OperationalMode } from '../types/live.ts';
import type { SelectedMapEntity } from './CommandMap.tsx';
import { HeroWireframePeak } from './TerrainVisuals.tsx';

interface FloatingDetailCardProps {
  visible: boolean;
  activeRegionName?: string;
  operationalMode?: OperationalMode;
  selectedEntity: SelectedMapEntity;
  pendingProposal: DispatchProposal | null;
  thinkingAgent: { role: AgentRole; agentNumber: string; agentName: string } | null;
  fallbackNotice: string | null;
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  operatorRole: OperatorRole;
  isResolvingProposal: boolean;
  proposalError: string | null;
  t: TranslationSet;
  onClose: () => void;
  onCycleEntity: (delta: -1 | 1) => void;
  onFocusOnMap: () => void;
  onResolveProposal: (params: {
    decision: 'APPROVE' | 'OVERRIDE' | 'CANCEL';
    overrideWarehouseId?: string;
    overrideTruckId?: string;
    note?: string;
  }) => void;
  onOpenInventoryOrder: () => void;
  onInspectEvidence: (ids?: string[]) => void;
}

export const FloatingDetailCard: React.FC<FloatingDetailCardProps> = React.memo(
  ({
    visible,
    activeRegionName = 'Active Region',
    operationalMode = 'REAL_CONNECTED',
    selectedEntity,
    pendingProposal,
    thinkingAgent,
    fallbackNotice,
    warehouses,
    camps,
    trucks,
    operatorRole,
    isResolvingProposal,
    proposalError,
    t,
    onClose,
    onCycleEntity,
    onFocusOnMap,
    onResolveProposal,
    onOpenInventoryOrder,
    onInspectEvidence,
  }) => {
    const [expanded, setExpanded] = useState(false);
    const [showOverride, setShowOverride] = useState(false);
    const [overrideWarehouseId, setOverrideWarehouseId] = useState<string>('');
    const [overrideTruckId, setOverrideTruckId] = useState<string>('');
    const [overrideNote, setOverrideNote] = useState('');

    // Keep override selectors synced when a new proposal arrives
    React.useEffect(() => {
      if (pendingProposal) {
        setOverrideWarehouseId(pendingProposal.originWarehouseId);
        setOverrideTruckId(pendingProposal.truckId);
        setOverrideNote('');
        setShowOverride(false);
      }
    }, [pendingProposal?.id]);

    if (!visible && !pendingProposal && !thinkingAgent) return null;

    const canApproveRole =
      operatorRole === 'PLATFORM_ADMIN' ||
      operatorRole === 'ORGANISATION_ADMIN' ||
      operatorRole === 'ADMIN' ||
      operatorRole === 'DISPATCHER';
    const isViewer = !canApproveRole;
    const safetyEval = pendingProposal?.safetyEvaluation;
    const isSafetyBlocked = safetyEval?.verdict === 'BLOCKED';
    const onlineWarehouses = warehouses.filter((w) => w.status !== 'OFFLINE');

    // Determine card content: Proposal / Thinking takes priority over inspected entity
    let subtitle = '';
    let title = '';
    let bigMetric = '';
    let bigUnit = '';
    let statusDot = 'bg-[#69c964]';
    let statusLabel = '';
    let rightStat = '';
    let blueCategory = '';
    let row1Label = '';
    let row1Value = '';
    let row2Label = '';
    let row2Value = '';
    let seed = 9;
    let accentColor = '#e4f74c';

    if (thinkingAgent) {
      subtitle = `Pipeline Step ${thinkingAgent.agentNumber} of 04`;
      title = thinkingAgent.agentName;
      bigMetric = thinkingAgent.agentNumber;
      bigUnit = '/04';
      statusDot = 'bg-[#dbe846] animate-pulse';
      statusLabel = 'Analysing';
      rightStat = 'Live SSE Stream';
      blueCategory = '4-Agent Coordination';
      row1Label = 'Stage';
      row1Value = thinkingAgent.role;
      row2Label = 'Graph';
      row2Value = '22 Corridors';
      seed = 19;
    } else if (pendingProposal) {
      subtitle = `${pendingProposal.originWarehouseName} →`;
      title = pendingProposal.destinationCampName;
      bigMetric = `${pendingProposal.updatedEtaMinutes}`;
      bigUnit = 'min';
      statusDot =
        pendingProposal.routeStatus === 'NO_SAFE_ROUTE' ? 'bg-[#e8554e]' : 'bg-[#dbe846]';
      statusLabel =
        pendingProposal.routeStatus === 'NO_SAFE_ROUTE' ? 'Blocked' : 'Approval Req';
      rightStat = `${pendingProposal.livesImpacted.toLocaleString()} reached`;
      blueCategory = `${pendingProposal.truckCallsign} · ${pendingProposal.mode.replace('_', ' ')}`;
      row1Label = 'Safe Route';
      row1Value = `${pendingProposal.alternativeDistanceKm.toFixed(1)} km`;
      row2Label = 'Time Saved';
      row2Value = `${pendingProposal.timeSavedMinutes} min`;
      seed = 29;
      accentColor = pendingProposal.routeStatus === 'NO_SAFE_ROUTE' ? '#ff7070' : '#e4f74c';
    } else if (selectedEntity.kind === 'CAMP') {
      const camp = camps.find((c) => c.id === selectedEntity.id) ?? camps[0];
      if (!camp) return null;
      const isOsmCamp =
        camp.population === 0 &&
        camp.required.medicalKits === 0 &&
        camp.required.drinkingWaterL === 0;
      const totalReq =
        camp.required.medicalKits + camp.required.foodPacks + camp.required.powerGenerators;
      const totalDel =
        camp.delivered.medicalKits + camp.delivered.foodPacks + camp.delivered.powerGenerators;
      const pct = Math.min(100, Math.round((totalDel / Math.max(1, totalReq)) * 100));
      subtitle = camp.sector;
      title = camp.name;
      bigMetric = isOsmCamp ? 'OSM' : `${pct}`;
      bigUnit = isOsmCamp ? 'site' : '%';
      statusDot =
        camp.priority === 'CRITICAL'
          ? 'bg-[#e8554e]'
          : camp.priority === 'HIGH'
            ? 'bg-[#e6c645]'
            : 'bg-[#69c964]';
      statusLabel = camp.priority;
      rightStat = isOsmCamp
        ? camp.verificationStatus === 'VERIFIED'
          ? 'Verified site'
          : 'Live OSM'
        : `${camp.population.toLocaleString()} sheltered`;
      blueCategory = isOsmCamp ? 'OpenStreetMap Relief Site' : 'Relief Shelter Telemetry';
      row1Label = isOsmCamp ? 'Coordinates' : 'Unmet Med';
      row1Value = isOsmCamp
        ? `${camp.coords[0].toFixed(4)}, ${camp.coords[1].toFixed(4)}`
        : `${camp.unmetDemand.medicalKits} kits`;
      row2Label = isOsmCamp ? 'Verification' : 'Unmet Water';
      row2Value = isOsmCamp
        ? camp.verificationStatus ?? 'UNVERIFIED'
        : `${camp.unmetDemand.drinkingWaterL.toLocaleString()} L`;
      seed = 11 + camps.indexOf(camp) * 7;
    } else if (selectedEntity.kind === 'WAREHOUSE') {
      const wh = warehouses.find((w) => w.id === selectedEntity.id) ?? warehouses[0];
      if (!wh) return null;
      const isOsmHub =
        wh.stock.medicalKits === 0 &&
        wh.stock.drinkingWaterL === 0 &&
        wh.sourceType !== 'OPERATOR_VERIFIED';
      const avail = getAvailableStock(wh);
      const medPct = Math.round((wh.stock.medicalKits / Math.max(1, wh.capacity.medicalKits)) * 100);
      subtitle = wh.region;
      title = wh.name;
      bigMetric = isOsmHub ? 'OSM' : `${medPct}`;
      bigUnit = isOsmHub ? 'hub' : '%';
      statusDot =
        wh.status === 'OFFLINE'
          ? 'bg-[#e8554e]'
          : wh.status === 'LOW_STOCK'
            ? 'bg-[#e6c645]'
            : 'bg-[#69c964]';
      statusLabel = wh.status.replace('_', ' ');
      rightStat = isOsmHub ? 'OpenStreetMap' : `${avail.medicalKits} free kits`;
      blueCategory = isOsmHub ? 'Discovered Emergency Hub' : `Regional Hub · ${wh.id}`;
      row1Label = isOsmHub ? 'Coordinates' : 'Water Stock';
      row1Value = isOsmHub
        ? `${wh.coords[0].toFixed(4)}, ${wh.coords[1].toFixed(4)}`
        : `${wh.stock.drinkingWaterL.toLocaleString()} L`;
      row2Label = isOsmHub ? 'Verification' : 'Food / Gen';
      row2Value = isOsmHub
        ? wh.verificationStatus ?? 'UNVERIFIED'
        : `${wh.stock.foodPacks} / ${wh.stock.powerGenerators}`;
      seed = 33 + warehouses.indexOf(wh) * 5;
    } else {
      const tr = trucks.find((x) => x.id === selectedEntity.id) ?? trucks[0];
      if (!tr) return null;
      const dest = camps.find((c) => c.id === tr.destinationCampId);
      subtitle = `${tr.registrationLabel} · ${tr.id}`;
      title = tr.callsign;
      bigMetric = tr.status === 'DELIVERED' ? '0' : `${tr.etaMinutes}`;
      bigUnit = 'min';
      statusDot =
        tr.status === 'BLOCKED'
          ? 'bg-[#e8554e]'
          : tr.status === 'REROUTED'
            ? 'bg-[#dbe846]'
            : 'bg-[#69c964]';
      statusLabel = tr.status.replace('_', ' ');
      rightStat = `${tr.speedKmh} km/h`;
      blueCategory = `Dest: ${dest?.name.split(' ')[0] ?? tr.destinationCampId}`;
      row1Label = 'Cargo';
      row1Value = formatCargoSummary(tr.cargo).split(' · ').slice(0, 2).join(' · ');
      row2Label = 'Progress';
      row2Value = `${Math.round(tr.progress * 100)}%`;
      seed = 41 + trucks.indexOf(tr) * 6;
    }

    const canDismiss = !pendingProposal && !thinkingAgent;

    return (
      <div
        onClick={canDismiss ? onClose : undefined}
        className="fixed inset-0 z-40 bg-[#141619]/28 backdrop-blur-[2px] flex items-center justify-center p-3 lg:contents"
      >
        <aside
          onClick={(e) => e.stopPropagation()}
          className="relative w-[min(92vw,314px)] lg:fixed lg:right-4 xl:right-[4%] lg:top-[108px] lg:w-[292px] lg:z-25 pointer-events-auto"
          aria-label="Active Dispatch and Telemetry Card"
        >
          {/* Floating White Close Circle */}
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close detail card"
              className="absolute -top-4 left-1/2 -translate-x-1/2 w-[34px] h-[34px] rounded-full bg-white shadow-[0_6px_18px_rgba(0,0,0,0.14)] flex items-center justify-center z-20 hover:scale-105 transition-transform cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-[#1c1f22]" />
            </button>
          )}

          {/* UPPER GLASSMORPHIC CARD */}
          <div className="relative h-[196px] sm:h-[212px] lg:h-[clamp(160px,21vh,214px)] rounded-[18px] rm-hero-upper overflow-hidden pt-[15px] lg:pt-[16px] px-4 flex flex-col">
          <div className="flex items-start justify-between gap-2 relative z-[5]">
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-white/80 truncate">{subtitle}</div>
              <h2 className="text-[15.5px] font-semibold text-white tracking-[-0.01em] leading-snug truncate">
                {title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onFocusOnMap}
              title="Center on OpenStreetMap"
              className="w-[31px] h-[31px] rounded-full bg-[#3c4636]/45 backdrop-blur-md flex items-center justify-center shrink-0 hover:scale-105 transition-transform cursor-pointer"
            >
              {pendingProposal ? (
                <Heart className="w-3.5 h-3.5 fill-[#dbe846] stroke-[#dbe846]" />
              ) : (
                <Navigation className="w-3.5 h-3.5 text-[#dbe846]" />
              )}
            </button>
          </div>

          {/* Center Large Light Metric + Vertical Peak Line */}
          <div className="mt-1 flex flex-col items-center relative z-[5]">
            <div className="text-[31px] font-light text-white leading-none inline-flex items-start font-mono-num">
              {thinkingAgent ? (
                <Loader2 className="w-7 h-7 animate-spin text-[#dbe846]" />
              ) : (
                <>
                  {bigMetric}
                  <span className="text-[10px] font-medium opacity-80 mt-1 ml-0.5">{bigUnit}</span>
                </>
              )}
            </div>
            <div className="w-[1px] h-[18px] bg-gradient-to-b from-white/75 to-white/20 mt-1" />
          </div>

          {/* Status & Secondary Stat Row */}
          <div className="-mt-2 flex items-center justify-between relative z-[6]">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#4d584d]/45 backdrop-blur-md text-[10px] font-medium text-white">
              <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
              <span>{statusLabel}</span>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-white/95">
              <span className="w-1.5 h-1.5 rounded-full bg-[#dbe846]" />
              <span>{rightStat}</span>
            </div>
          </div>

          {/* Procedural Split Granite + Neon-Green Topographic Wireframe Peak */}
          <HeroWireframePeak seed={seed} accentColor={accentColor} />

          {/* Prev / Next Carousel Arrows */}
          {!pendingProposal && !thinkingAgent && (
            <>
              <button
                type="button"
                onClick={() => onCycleEntity(-1)}
                aria-label="Previous item"
                className="absolute left-2.5 bottom-4 w-[24px] h-[24px] rounded-full bg-[#36403a]/50 border border-white/25 text-white flex items-center justify-center z-[7] hover:bg-[#141618]/75 cursor-pointer"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onCycleEntity(1)}
                aria-label="Next item"
                className="absolute right-2.5 bottom-4 w-[24px] h-[24px] rounded-full bg-[#36403a]/50 border border-white/25 text-white flex items-center justify-center z-[7] hover:bg-[#141618]/75 cursor-pointer"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </>
          )}
        </div>

        {/* ROYAL COBALT BLUE CONNECTOR BUTTON */}
        <div className="relative h-[6px] z-[15]">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label="Toggle explainable details"
            title="Expand details"
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[40px] h-[40px] rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] border-[4.5px] border-[#e9ebed] text-white flex items-center justify-center shadow-[0_6px_16px_rgba(11,44,242,0.34)] transition-transform hover:scale-105 cursor-pointer"
          >
            <ArrowDown
              className={`w-3.5 h-3.5 transition-transform duration-300 ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

          {/* LOWER ROYAL COBALT BLUE CARD */}
          <div className="relative rounded-[16px] rm-hero-blue text-white px-[16px] sm:px-[18px] pt-[15px] pb-[14px] max-h-[calc(90dvh-230px)] lg:max-h-[calc(100dvh-var(--dock-card-h)-342px)] min-h-[118px] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium text-white/92 mb-3">
            <span className="truncate">{blueCategory}</span>
            {fallbackNotice && (
              <span className="text-[9px] font-mono-num px-1.5 py-0.5 rounded-full bg-white/18 shrink-0">
                Fallback
              </span>
            )}
          </div>

          {/* Core Two-Row Telemetry Metrics with Dotted Vertical Scale */}
          <div className="relative flex flex-col gap-2 pr-3 rm-dotted-scale">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11.5px] text-white/85">
                <span className="inline-flex items-end gap-[2px] w-4 h-2.5">
                  <i className="block w-[2.5px] h-[9px] rounded bg-white" />
                  <i className="block w-[2.5px] h-[6px] rounded bg-white/75" />
                </span>
                <span>{row1Label}</span>
              </div>
              <span className="text-[12.5px] font-semibold font-mono-num truncate max-w-[140px]">
                {row1Value}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11.5px] text-white/85">
                <span className="inline-flex items-end gap-[2px] w-4 h-2.5">
                  <i className="block w-[2.5px] h-[9px] rounded bg-white" />
                  <i className="block w-[2.5px] h-[9px] rounded bg-white" />
                  <i className="block w-[2.5px] h-[9px] rounded bg-white" />
                  <i className="block w-[2.5px] h-[5px] rounded bg-white/55" />
                </span>
                <span>{row2Label}</span>
              </div>
              <span className="text-[12.5px] font-semibold font-mono-num">{row2Value}</span>
            </div>
          </div>

          {/* Proposal Justification & Human-in-the-Loop Action Controls */}
          {pendingProposal && (
            <div className="mt-3 pt-2.5 border-t border-white/20 space-y-2.5">
              {/* Independent Deterministic Safety Governor Verdict Banner */}
              {safetyEval && (
                <div
                  className={`rounded-[10px] px-2.5 py-1.5 text-[10px] font-mono-num flex items-center justify-between gap-2 ${
                    safetyEval.verdict === 'BLOCKED'
                      ? 'bg-red-500/45 text-white'
                      : safetyEval.verdict === 'PASS'
                        ? 'bg-emerald-500/30 text-white'
                        : 'bg-amber-400/25 text-[#fef3c7]'
                  }`}
                >
                  <span className="truncate">
                    GUARD: <strong>{safetyEval.verdict.replace(/_/g, ' ')}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectEvidence(pendingProposal.evidenceIds)}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    Evidence
                  </button>
                </div>
              )}

              {safetyEval && safetyEval.blockingReasons.length > 0 && (
                <div className="text-[10px] bg-red-500/40 rounded-[9px] px-2.5 py-1.5 text-white space-y-0.5">
                  {safetyEval.blockingReasons.map((reason, idx) => (
                    <div key={idx}>• {reason}</div>
                  ))}
                </div>
              )}

              <p className="text-[11px] leading-[1.45] text-white/92">
                {pendingProposal.justification}
              </p>

              {/* Expandable 6-Point Explainable Decision */}
              {expanded && (
                <dl className="space-y-1.5 text-[10.5px] bg-black/18 rounded-[10px] p-2.5">
                  <div>
                    <dt className="text-white/60 uppercase font-mono-num text-[9px]">
                      {t.whyWarehouse}
                    </dt>
                    <dd className="text-white/95">{pendingProposal.explainable.whyWarehouse}</dd>
                  </div>
                  <div>
                    <dt className="text-white/60 uppercase font-mono-num text-[9px]">
                      {t.whyRoute}
                    </dt>
                    <dd className="text-white/95">{pendingProposal.explainable.whyRoute}</dd>
                  </div>
                  <div>
                    <dt className="text-white/60 uppercase font-mono-num text-[9px]">
                      {t.hazardAvoided}
                    </dt>
                    <dd className="text-white/95">{pendingProposal.explainable.hazardAvoided}</dd>
                  </div>
                  <div>
                    <dt className="text-white/60 uppercase font-mono-num text-[9px]">
                      {t.tradeOffSelected}
                    </dt>
                    <dd className="text-white/95">{pendingProposal.explainable.tradeOffSelected}</dd>
                  </div>
                </dl>
              )}

              {isViewer && (
                <div className="text-[10.5px] bg-white/15 rounded-[9px] px-2.5 py-1.5 text-[#dbe846]">
                  {t.viewerReadOnlyNotice}
                </div>
              )}

              {pendingProposal.routeStatus === 'NO_SAFE_ROUTE' && (
                <div className="text-[10.5px] bg-red-500/35 rounded-[9px] px-2.5 py-1.5 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>No safe corridor found. Use Override or Cancel.</span>
                </div>
              )}

              {proposalError && (
                <div className="text-[10.5px] bg-red-500/35 rounded-[9px] px-2.5 py-1.5">
                  {proposalError}
                </div>
              )}

              {/* Controlled Safe Override Inline Form */}
              {showOverride && (
                <div className="p-2.5 rounded-[11px] bg-black/22 space-y-2 text-[11px]">
                  <select
                    value={overrideWarehouseId}
                    onChange={(e) => setOverrideWarehouseId(e.target.value)}
                    aria-label="Override Origin Warehouse"
                    className="w-full h-8 px-2 rounded-[8px] bg-white text-[#141619] text-[11px] font-medium focus:outline-none"
                  >
                    {onlineWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.status})
                      </option>
                    ))}
                  </select>
                  <select
                    value={overrideTruckId}
                    onChange={(e) => setOverrideTruckId(e.target.value)}
                    aria-label="Override Assigned Truck"
                    className="w-full h-8 px-2 rounded-[8px] bg-white text-[#141619] text-[11px] font-medium focus:outline-none"
                  >
                    {trucks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.id} · {tr.callsign}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Override reason (logged)"
                    value={overrideNote}
                    onChange={(e) => setOverrideNote(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[8px] bg-white/95 text-[#141619] placeholder-[#6c7278] text-[11px] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isResolvingProposal || isViewer}
                    onClick={() =>
                      onResolveProposal({
                        decision: 'OVERRIDE',
                        overrideWarehouseId,
                        overrideTruckId,
                        note: overrideNote.trim() || 'Dispatcher controlled safe override.',
                      })
                    }
                    className="w-full h-8 rounded-full bg-[#dbe846] text-[#141619] font-semibold text-[11px] cursor-pointer disabled:opacity-40"
                  >
                    {t.confirmOverride}
                  </button>
                </div>
              )}

              {/* Action Buttons Row */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={
                    isResolvingProposal ||
                    isViewer ||
                    isSafetyBlocked ||
                    pendingProposal.routeStatus === 'NO_SAFE_ROUTE'
                  }
                  onClick={() => onResolveProposal({ decision: 'APPROVE' })}
                  className="flex-1 h-8 px-3 rounded-full bg-white text-[#0b2cf2] font-semibold text-[11.5px] inline-flex items-center justify-center gap-1.5 hover:bg-[#f0f3ff] cursor-pointer disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSafetyBlocked ? 'Blocked' : 'Approve'}</span>
                </button>

                <button
                  type="button"
                  disabled={isResolvingProposal || isViewer}
                  onClick={() => setShowOverride((prev) => !prev)}
                  title={t.override}
                  className="h-8 px-2.5 rounded-full bg-white/18 hover:bg-white/28 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Override</span>
                </button>

                <button
                  type="button"
                  disabled={isResolvingProposal || isViewer}
                  onClick={() => onResolveProposal({ decision: 'CANCEL' })}
                  title={t.cancel}
                  aria-label="Cancel proposal"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-red-500/60 text-white flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Non-Proposal Expanded Details */}
          {!pendingProposal && !thinkingAgent && expanded && (
            <div className="mt-3 pt-2.5 border-t border-white/20 space-y-2 text-[11px]">
              <div className="flex justify-between text-white/88">
                <span>Region</span>
                <strong className="font-mono-num">{activeRegionName} · OSM</strong>
              </div>
              <div className="flex justify-between text-white/88">
                <span>Data Mode</span>
                <strong className="font-mono-num">
                  {operationalMode === 'DEMONSTRATION' ? 'Simulated' : 'Live Real Data'}
                </strong>
              </div>
              <button
                type="button"
                onClick={onOpenInventoryOrder}
                className="w-full h-8 rounded-full bg-white text-[#0b2cf2] font-semibold text-[11.5px] hover:bg-[#f0f3ff] cursor-pointer transition-colors"
              >
                Dispatch Emergency Order →
              </button>
            </div>
          )}
          </div>
        </aside>
      </div>
    );
  },
);

FloatingDetailCard.displayName = 'FloatingDetailCard';
