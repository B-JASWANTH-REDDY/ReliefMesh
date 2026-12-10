import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Loader2, Navigation } from 'lucide-react';
import {
  formatCargoSummary,
  type AgentMessage,
  type AgentRole,
  type CoordinationTimingMetric,
  type ReliefCamp,
  type SafetyVerdict,
  type SupplyTruck,
  type ThreatLevel,
  type Warehouse,
} from '../types/domain.ts';
import type { OperationalMode } from '../types/live.ts';
import type { SelectedMapEntity } from './CommandMap.tsx';
import { AgentNetworkGraph } from './AgentNetworkGraph.tsx';
import { CardReliefPeak } from './TerrainVisuals.tsx';

interface BottomDockProps {
  activeRegionName?: string;
  operationalMode?: OperationalMode;
  messages: AgentMessage[];
  thinkingAgent: { role: AgentRole; agentNumber: string; agentName: string } | null;
  threatLevel: ThreatLevel;
  camps: ReliefCamp[];
  warehouses: Warehouse[];
  trucks: SupplyTruck[];
  selectedEntity: SelectedMapEntity;
  safetyVerdict?: SafetyVerdict;
  lastTiming?: CoordinationTimingMetric | null;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onInspectEvidence: (ids?: string[]) => void;
  externalLeftTab?: 'agents' | 'fleet';
  onLeftTabChange?: (tab: 'agents' | 'fleet') => void;
}

const ROLE_DOT: Record<AgentRole, string> = {
  HAZARD: 'bg-[#e8554e]',
  INVENTORY: 'bg-[#e6b835]',
  ROUTE: 'bg-[#0b2cf2]',
  COORDINATOR: 'bg-[#42b862]',
};

const THREAT_PERCENT: Record<ThreatLevel, number> = {
  NOMINAL: 14,
  ELEVATED: 44,
  SEVERE: 76,
  CRITICAL: 94,
};

type MobileTab = 'agents' | 'fleet' | 'camps' | 'hubs';

export const BottomDock: React.FC<BottomDockProps> = React.memo(
  ({
    activeRegionName = 'Active Region',
    operationalMode = 'REAL_CONNECTED',
    messages,
    thinkingAgent,
    threatLevel,
    camps,
    warehouses,
    trucks,
    selectedEntity,
    safetyVerdict,
    lastTiming,
    onSelectEntity,
    onInspectEvidence,
    externalLeftTab,
    onLeftTabChange,
  }) => {
    const [internalLeftTab, setInternalLeftTab] = useState<'agents' | 'fleet'>('agents');
    const leftTab = externalLeftTab ?? internalLeftTab;
    const setLeftTab = (next: 'agents' | 'fleet') => {
      setInternalLeftTab(next);
      onLeftTabChange?.(next);
    };
    const [rightDeck, setRightDeck] = useState<'camps' | 'warehouses'>('camps');
    const [deckOffset, setDeckOffset] = useState(0);

    // Responsive mobile drawer state (< md)
    const [mobileExpanded, setMobileExpanded] = useState(false);
    const [mobileTab, setMobileTab] = useState<MobileTab>('agents');

    const completedRoles = React.useMemo(() => {
      const latestIncident = messages[0]?.incidentId;
      const set = new Set<AgentRole>();
      for (const m of messages) {
        if (!latestIncident || m.incidentId === latestIncident) {
          set.add(m.role);
        }
      }
      return set;
    }, [messages]);

    const visibleRightCards = React.useMemo(() => {
      if (rightDeck === 'camps') {
        if (camps.length === 0) return [];
        const count = Math.min(3, camps.length);
        const rotatedCamps = Array.from(
          { length: count },
          (_, i) => camps[(deckOffset + i) % camps.length],
        ).filter(Boolean);

        return rotatedCamps.map((camp, idx) => {
          const isOsmCamp =
            camp.population === 0 &&
            camp.required.medicalKits === 0 &&
            camp.required.drinkingWaterL === 0;
          return {
            kind: 'CAMP' as const,
            id: camp.id,
            subtitle: camp.sector,
            title: camp.name
              .replace(' Evacuation Camp', ' Camp')
              .replace(' Community Relief Camp', ' Camp'),
            metric: isOsmCamp ? 'OSM' : camp.population.toLocaleString(),
            unit: isOsmCamp ? 'site' : 'ppl',
            statusLabel: camp.priority,
            statusDot:
              camp.priority === 'CRITICAL'
                ? 'bg-[#e8554e]'
                : camp.priority === 'HIGH'
                  ? 'bg-[#e6c645]'
                  : 'bg-[#69c964]',
            secondaryStat: isOsmCamp
              ? camp.verificationStatus === 'VERIFIED'
                ? 'Verified site'
                : 'Live OSM site'
              : `${camp.unmetDemand.medicalKits} kits need`,
            variant: (idx === 0 ? 'emerald' : idx === 1 ? 'snow' : 'granite') as
              | 'emerald'
              | 'snow'
              | 'granite',
          };
        });
      }

      if (warehouses.length === 0) return [];
      const count = Math.min(3, warehouses.length);
      const rotatedWarehouses = Array.from(
        { length: count },
        (_, i) => warehouses[(deckOffset + i) % warehouses.length],
      ).filter(Boolean);

      return rotatedWarehouses.map((wh, idx) => {
        const isOsmHub =
          wh.stock.medicalKits === 0 &&
          wh.stock.drinkingWaterL === 0 &&
          wh.sourceType !== 'OPERATOR_VERIFIED';
        const pct = Math.round((wh.stock.medicalKits / Math.max(1, wh.capacity.medicalKits)) * 100);
        return {
          kind: 'WAREHOUSE' as const,
          id: wh.id,
          subtitle: wh.region,
          title: wh.name,
          metric: isOsmHub ? 'OSM' : `${pct}`,
          unit: isOsmHub ? 'hub' : '%',
          statusLabel: wh.status.replace('_', ' '),
          statusDot:
            wh.status === 'OFFLINE'
              ? 'bg-[#e8554e]'
              : wh.status === 'LOW_STOCK'
                ? 'bg-[#e6c645]'
                : 'bg-[#69c964]',
          secondaryStat: isOsmHub
            ? 'Live OSM hub'
            : `${wh.stock.drinkingWaterL.toLocaleString()}L water`,
          variant: (idx === 0 ? 'emerald' : idx === 1 ? 'snow' : 'granite') as
            | 'emerald'
            | 'snow'
            | 'granite',
        };
      });
    }, [rightDeck, camps, warehouses, deckOffset]);

    const handleCycleDesktopDeck = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (rightDeck === 'camps') {
        setRightDeck('warehouses');
        setDeckOffset(0);
      } else if (deckOffset === 0) {
        setDeckOffset(1);
      } else {
        setDeckOffset(0);
        setRightDeck('camps');
      }
    };

    const handleCycleTabletCard = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (rightDeck === 'camps') {
        if (deckOffset + 1 < camps.length) {
          setDeckOffset((prev) => prev + 1);
        } else {
          setRightDeck('warehouses');
          setDeckOffset(0);
        }
      } else if (deckOffset + 1 < warehouses.length) {
        setDeckOffset((prev) => prev + 1);
      } else {
        setRightDeck('camps');
        setDeckOffset(0);
      }
    };

    const handleSelectMobileTab = (tab: MobileTab) => {
      if (mobileTab === tab && mobileExpanded) {
        setMobileExpanded(false);
        return;
      }
      setMobileTab(tab);
      setMobileExpanded(true);
    };

    const handleMobileSelectEntity = (entity: SelectedMapEntity) => {
      onSelectEntity(entity);
      setMobileExpanded(false);
    };

    return (
      <>
        {/* MOBILE COLLAPSIBLE BOTTOM DRAWER (< md) */}
        <section
          aria-label="Mobile Coordination Drawer"
          className="md:hidden fixed left-2.5 right-2.5 bottom-2.5 z-22 pointer-events-auto flex flex-col"
        >
          <div className="rounded-[20px] rm-glass-card overflow-hidden shadow-[0_12px_32px_rgba(0,0,0,0.16)]">
            {/* Compact Always-Visible Handle & 4-Tab Bar */}
            <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-white/75 border-b border-black/6">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'agents', label: 'Agents' },
                    { id: 'fleet', label: `Fleet (${trucks.length})` },
                    { id: 'camps', label: `Camps (${camps.length})` },
                    { id: 'hubs', label: `Hubs (${warehouses.length})` },
                  ] as const
                ).map((tab) => {
                  const active = mobileExpanded && mobileTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectMobileTab(tab.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#141618] text-white shadow-sm'
                          : 'bg-black/6 text-[#141619] hover:bg-black/12'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {thinkingAgent && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b2cf2] text-white text-[9.5px] font-mono-num">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {thinkingAgent.agentNumber}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setMobileExpanded((p) => !p)}
                  aria-label={mobileExpanded ? 'Collapse bottom drawer' : 'Expand bottom drawer'}
                  className="w-7 h-7 rounded-full bg-[#141618] text-white flex items-center justify-center cursor-pointer"
                >
                  {mobileExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Expandable Scrollable Mobile Content */}
            {mobileExpanded && (
              <div className="h-[44vh] max-h-[340px] flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2" aria-live="polite">
                  {mobileTab === 'agents' && (
                    <>
                      {thinkingAgent && (
                        <div className="p-2.5 rounded-[12px] bg-[#0b2cf2]/10 border border-[#0b2cf2]/25 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-mono-num font-semibold text-[#0b2cf2]">
                              {thinkingAgent.agentNumber} · {thinkingAgent.agentName}
                            </div>
                            <div className="text-[11px] text-[#141619]">
                              Evaluating live corridors & stock...
                            </div>
                          </div>
                          <Loader2 className="w-4 h-4 animate-spin text-[#0b2cf2] shrink-0" />
                        </div>
                      )}
                      {messages.slice(0, 8).map((msg) => (
                        <div
                          key={msg.id}
                          className="p-2.5 rounded-[12px] bg-white/80 border border-black/6"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-num font-semibold text-[#141619]">
                              <span className={`w-2 h-2 rounded-full ${ROLE_DOT[msg.role]}`} />
                              {msg.agentNumber} · {msg.agentName.replace(' Agent', '')}
                            </span>
                            <span className="text-[9.5px] font-mono-num text-[#6c7278]">
                              {msg.status === 'NEEDS_HUMAN_ACTION' ? 'ACTION' : msg.status}
                            </span>
                          </div>
                          <div className="mt-1 text-[11.5px] font-semibold text-[#141619] leading-snug">
                            {msg.headline}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#4b5258] leading-snug">
                            {msg.decision}
                          </div>
                        </div>
                      ))}
                    </>
                  )}

                  {mobileTab === 'fleet' &&
                    trucks.map((tr) => {
                      const isSel = selectedEntity.kind === 'TRUCK' && selectedEntity.id === tr.id;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => handleMobileSelectEntity({ kind: 'TRUCK', id: tr.id })}
                          className={`w-full text-left p-2.5 rounded-[12px] border transition-all cursor-pointer ${
                            isSel
                              ? 'bg-[#141618] text-white border-[#141618]'
                              : 'bg-white/80 text-[#141619] border-black/6'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold">{tr.callsign}</span>
                            <span
                              className={`text-[10px] font-mono-num ${
                                isSel
                                  ? 'text-[#dbe846]'
                                  : tr.status === 'BLOCKED'
                                    ? 'text-[#e8554e]'
                                    : tr.status === 'REROUTED'
                                      ? 'text-[#0b2cf2]'
                                      : 'text-[#2f8f53]'
                              }`}
                            >
                              {tr.status} · {tr.etaMinutes}m
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-[10.5px] font-mono-num truncate ${
                              isSel ? 'text-white/75' : 'text-[#6c7278]'
                            }`}
                          >
                            {formatCargoSummary(tr.cargo)}
                          </div>
                        </button>
                      );
                    })}

                  {mobileTab === 'camps' &&
                    (camps.length === 0 ? (
                      <div className="p-3 rounded-[12px] bg-white/75 text-[11px] text-[#6c7278]">
                        Scanning OpenStreetMap for real relief shelters in {activeRegionName}...
                      </div>
                    ) : (
                      camps.map((camp) => {
                        const isSel = selectedEntity.kind === 'CAMP' && selectedEntity.id === camp.id;
                        const isOsmCamp =
                          camp.population === 0 && camp.required.medicalKits === 0;
                        return (
                          <button
                            key={camp.id}
                            type="button"
                            onClick={() => handleMobileSelectEntity({ kind: 'CAMP', id: camp.id })}
                            className={`w-full text-left p-2.5 rounded-[12px] border transition-all cursor-pointer ${
                              isSel
                                ? 'bg-[#0b2cf2] text-white border-[#0b2cf2]'
                                : 'bg-white/80 text-[#141619] border-black/6'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold truncate">{camp.name}</span>
                              <span
                                className={`text-[10px] font-mono-num shrink-0 ${
                                  isSel
                                    ? 'text-[#dbe846]'
                                    : camp.priority === 'CRITICAL'
                                      ? 'text-[#e8554e]'
                                      : 'text-[#6c7278]'
                                }`}
                              >
                                {camp.priority}
                              </span>
                            </div>
                            <div
                              className={`mt-0.5 text-[10.5px] font-mono-num truncate ${
                                isSel ? 'text-white/80' : 'text-[#6c7278]'
                              }`}
                            >
                              {isOsmCamp
                                ? camp.sector
                                : `${camp.population.toLocaleString()} sheltered · ${camp.unmetDemand.medicalKits} med kits unmet`}
                            </div>
                          </button>
                        );
                      })
                    ))}

                  {mobileTab === 'hubs' &&
                    (warehouses.length === 0 ? (
                      <div className="p-3 rounded-[12px] bg-white/75 text-[11px] text-[#6c7278]">
                        Scanning OpenStreetMap for emergency hubs in {activeRegionName}...
                      </div>
                    ) : (
                      warehouses.map((wh) => {
                        const isSel =
                          selectedEntity.kind === 'WAREHOUSE' && selectedEntity.id === wh.id;
                        const isOsmHub =
                          wh.stock.medicalKits === 0 &&
                          wh.stock.drinkingWaterL === 0 &&
                          wh.sourceType !== 'OPERATOR_VERIFIED';
                        const pct = Math.round(
                          (wh.stock.medicalKits / Math.max(1, wh.capacity.medicalKits)) * 100,
                        );
                        return (
                          <button
                            key={wh.id}
                            type="button"
                            onClick={() => handleMobileSelectEntity({ kind: 'WAREHOUSE', id: wh.id })}
                            className={`w-full text-left p-2.5 rounded-[12px] border transition-all cursor-pointer ${
                              isSel
                                ? 'bg-[#141618] text-white border-[#141618]'
                                : 'bg-white/80 text-[#141619] border-black/6'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold truncate">{wh.name}</span>
                              <span
                                className={`text-[10px] font-mono-num shrink-0 ${
                                  isSel
                                    ? 'text-[#dbe846]'
                                    : wh.status === 'OFFLINE'
                                      ? 'text-[#e8554e]'
                                      : 'text-[#2f8f53]'
                                }`}
                              >
                                {isOsmHub ? 'OSM HUB' : `${wh.status.replace('_', ' ')} · ${pct}%`}
                              </span>
                            </div>
                            <div
                              className={`mt-0.5 text-[10.5px] font-mono-num truncate ${
                                isSel ? 'text-white/80' : 'text-[#6c7278]'
                              }`}
                            >
                              {isOsmHub
                                ? wh.region
                                : `${wh.stock.medicalKits} kits · ${wh.stock.drinkingWaterL.toLocaleString()}L water`}
                            </div>
                          </button>
                        );
                      })
                    ))}
                </div>

                {/* Threat Spectrum Bar */}
                <div className="px-3 py-2 bg-[#222a22]/85 text-white shrink-0">
                  <div className="flex items-center justify-between text-[9px] font-medium text-white/90 mb-1">
                    <span>Nominal</span>
                    <span>Elevated</span>
                    <span>Threat: {threatLevel}</span>
                  </div>
                  <div className="relative w-full h-[4px] rounded-full rm-spectrum-track">
                    <span
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-[#141619] shadow transition-all duration-500"
                      style={{ left: `${THREAT_PERCENT[threatLevel]}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* TABLET (2-col) & DESKTOP (4-col) FLUSH ALIGNED BOTTOM DOCK (md+) */}
        <section
          aria-label="Live Coordination and Regional Supply Dock"
          className="hidden md:grid fixed left-0 right-0 bottom-0 px-3 sm:px-4 md:grid-cols-2 lg:grid-cols-[1.08fr_1fr_1fr_0.96fr] gap-3 items-end z-22 pointer-events-none"
        >
          {/* COLUMN 1: Flush Frosted Card (Live 4-Agent Stream / Fleet) aligned to var(--dock-card-h) */}
          <article
            data-guide-id="bottom-dock-agents-tab"
            className="pointer-events-auto relative rounded-t-[20px] rm-glass-card border-b-0 h-[var(--dock-card-h)] flex flex-col overflow-hidden"
          >
            {/* Compact Header with Inline Agents/Fleet Toggle & Evidence Badge */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-black/6 shrink-0">
              <div className="min-w-0">
                <div className="text-[9px] font-medium text-[#6c7278] truncate">
                  {lastTiming
                    ? `Manual ~${lastTiming.manualBaselineMins}m vs AI ${lastTiming.aiResponseSeconds.toFixed(1)}s`
                    : `${activeRegionName} · ${operationalMode === 'DEMONSTRATION' ? 'Sim Pipeline' : 'Live 4-Agent Pipeline'}`}
                </div>
                <h2 className="text-[13.5px] font-semibold text-[#141619] tracking-[-0.015em] truncate">
                  {leftTab === 'agents' ? 'Multi-Agent Coordination' : 'Active Delivery Fleet'}
                </h2>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <div className="inline-flex items-center p-0.5 rounded-full bg-black/[0.07]">
                  <button
                    type="button"
                    onClick={() => setLeftTab('agents')}
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      leftTab === 'agents'
                        ? 'bg-[#141618] text-white shadow-xs'
                        : 'text-[#141619] hover:bg-black/8'
                    }`}
                  >
                    Agents (4)
                  </button>
                  <button
                    type="button"
                    data-guide-id="bottom-dock-fleet-tab"
                    onClick={() => setLeftTab('fleet')}
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      leftTab === 'fleet'
                        ? 'bg-[#141618] text-white shadow-xs'
                        : 'text-[#141619] hover:bg-black/8'
                    }`}
                  >
                    Fleet ({trucks.length})
                  </button>
                </div>

                {thinkingAgent ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b2cf2] text-white text-[9.5px] font-mono-num shrink-0">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {thinkingAgent.agentNumber}/04
                  </span>
                ) : (
                  <button
                    type="button"
                    data-guide-id="evidence-drawer-button"
                    onClick={() => onInspectEvidence()}
                    className="text-[9.5px] font-mono-num px-2 py-0.5 rounded-full bg-[#0b2cf2]/12 text-[#0b2cf2] font-semibold hover:bg-[#0b2cf2]/20 cursor-pointer shrink-0"
                  >
                    Evidence
                  </button>
                )}
              </div>
            </div>

            {/* Grand Prize Differentiator: Live Animated 4-Agent Network Graph */}
            {leftTab === 'agents' && (
              <AgentNetworkGraph
                thinkingRole={thinkingAgent?.role ?? null}
                completedRoles={completedRoles}
                safetyVerdict={safetyVerdict}
                hasConflictLoop={safetyVerdict === 'BLOCKED' || threatLevel === 'CRITICAL'}
              />
            )}

            {/* Scrollable Body */}
            <div
              className="flex-1 overflow-y-auto px-3 py-1.5 space-y-1.5 pb-[44px]"
              aria-live="polite"
            >
              {leftTab === 'agents' ? (
                <>
                  {thinkingAgent && (
                    <div className="p-2 rounded-[10px] bg-[#0b2cf2]/10 border border-[#0b2cf2]/25 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[9.5px] font-mono-num font-semibold text-[#0b2cf2]">
                          {thinkingAgent.agentNumber} · {thinkingAgent.agentName}
                        </div>
                        <div className="text-[10.5px] text-[#141619]">
                          Evaluating live corridors & stock...
                        </div>
                      </div>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0b2cf2] shrink-0" />
                    </div>
                  )}

                  {messages.slice(0, 8).map((msg) => (
                    <div
                      key={msg.id}
                      className="p-2 rounded-[10px] bg-white/65 border border-white/80 hover:bg-white/90 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[9.5px] font-mono-num font-semibold text-[#141619]">
                          <span className={`w-1.5 h-1.5 rounded-full ${ROLE_DOT[msg.role]}`} />
                          {msg.agentNumber} · {msg.agentName.replace(' Agent', '')}
                        </span>
                        <span className="text-[9px] font-mono-num text-[#6c7278]">
                          {msg.status === 'NEEDS_HUMAN_ACTION' ? 'ACTION' : msg.status}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold text-[#141619] leading-snug">
                        {msg.headline}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[#4b5258] leading-snug">
                        {msg.decision}
                      </div>
                      {msg.evidenceIds && msg.evidenceIds.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {msg.evidenceIds.slice(0, 3).map((evId) => (
                            <button
                              key={evId}
                              type="button"
                              onClick={() => onInspectEvidence([evId])}
                              className="px-1.5 py-0.5 rounded bg-[#0b2cf2]/10 hover:bg-[#0b2cf2]/20 text-[#0b2cf2] font-mono-num text-[8.5px] font-semibold cursor-pointer"
                            >
                              {evId}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </>
              ) : trucks.length === 0 ? (
                <div className="p-2.5 rounded-[10px] bg-white/70 border border-white/80 text-[10.5px] text-[#6c7278]">
                  No registered vehicles in {activeRegionName} yet. Add a fleet unit via Add Hub / Camp or send a live Driver SOS.
                </div>
              ) : (
                trucks.map((tr) => {
                  const isSel = selectedEntity.kind === 'TRUCK' && selectedEntity.id === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onSelectEntity({ kind: 'TRUCK', id: tr.id })}
                      className={`w-full text-left p-2 rounded-[10px] border transition-all cursor-pointer ${
                        isSel
                          ? 'bg-[#141618] text-white border-[#141618]'
                          : 'bg-white/70 text-[#141619] border-white/80 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold">{tr.callsign}</span>
                        <span
                          className={`text-[9.5px] font-mono-num ${
                            isSel
                              ? 'text-[#dbe846]'
                              : tr.status === 'BLOCKED'
                                ? 'text-[#e8554e]'
                                : tr.status === 'REROUTED'
                                  ? 'text-[#0b2cf2]'
                                  : 'text-[#2f8f53]'
                          }`}
                        >
                          {tr.status} · {tr.etaMinutes}m
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 text-[10px] font-mono-num truncate ${
                          isSel ? 'text-white/75' : 'text-[#6c7278]'
                        }`}
                      >
                        {formatCargoSummary(tr.cargo)}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Bottom Frosted Severity Spectrum Dock */}
            <div className="absolute left-3 right-3 bottom-2 px-2.5 py-1.5 rounded-[11px] bg-[#222a22]/78 backdrop-blur-md border border-white/25 z-10">
              <div className="flex items-center justify-between text-[9px] font-medium text-white/95 mb-1">
                <span>Nominal</span>
                <span>Elevated</span>
                <span>Critical ({threatLevel})</span>
              </div>
              <div className="relative w-full h-[3.5px] rounded-full rm-spectrum-track">
                <span
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-[#141619] shadow transition-all duration-500"
                  style={{ left: `${THREAT_PERCENT[threatLevel]}%` }}
                />
              </div>
            </div>
          </article>

          {/* COLUMNS 2, 3, 4: Standard Frosted Relief Camp / Warehouse Cards */}
          {visibleRightCards.map((card, idx) => {
            const isSelected = selectedEntity.kind === card.kind && selectedEntity.id === card.id;
            return (
              <article
                key={`${card.kind}-${card.id}`}
                data-guide-id={idx === 0 ? 'bottom-dock-camps' : undefined}
                onClick={() => onSelectEntity({ kind: card.kind, id: card.id })}
                className={`${
                  idx === 0 ? 'flex' : 'hidden lg:flex'
                } pointer-events-auto relative rounded-t-[20px] rm-glass-card border-b-0 px-3.5 xl:px-4 pt-3 pb-3 h-[var(--dock-card-h)] flex-col justify-between overflow-hidden cursor-pointer transition-all hover:-translate-y-1 ${
                  isSelected ? 'ring-2 ring-[#0b2cf2]/55 bg-white/95' : ''
                }`}
              >
                {/* Top Row */}
                <div className="flex items-start justify-between gap-2 relative z-[4]">
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-medium text-[#6d7379] truncate">
                      {card.subtitle}
                    </div>
                    <h3 className="text-[14px] font-semibold text-[#1b1e21] tracking-[-0.015em] truncate">
                      {card.title}
                    </h3>
                  </div>
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isSelected ? 'bg-[#0b2cf2] text-white' : 'bg-[#aaafb3]/45 text-white'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                  </span>
                </div>

                {/* Centered Big Light Metric */}
                <div className="flex flex-col items-center relative z-[4] my-auto">
                  <div className="text-[24px] font-light text-[#141619] leading-none inline-flex items-start font-mono-num">
                    {card.metric}
                    <span className="text-[9.5px] font-semibold text-[#5c636a] mt-0.5 ml-1">
                      {card.unit}
                    </span>
                  </div>
                </div>

                {/* Status Pill & Secondary Stat (cleanly anchored at bottom with high contrast) */}
                <div className="flex items-center justify-between gap-2 relative z-[5] pt-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#141619]/80 backdrop-blur-xs text-[10px] font-medium text-white shrink-0">
                    <span className={`w-1.5 h-1.5 rounded-full ${card.statusDot}`} />
                    {card.statusLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/80 backdrop-blur-xs text-[10px] font-semibold text-[#141619] truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2f8f53] shrink-0" />
                    <span className="truncate">{card.secondaryStat}</span>
                  </span>
                </div>

                {/* Subtle Topographic Peak Silhouette */}
                <CardReliefPeak variant={card.variant} />

                {/* Tablet Single-Card Next Cycle Button (md only, on idx === 0) */}
                {idx === 0 && (
                  <button
                    type="button"
                    onClick={handleCycleTabletCard}
                    title="Cycle through relief camps and regional warehouses"
                    aria-label="Next camp or warehouse"
                    className="lg:hidden absolute right-3.5 top-1/2 -translate-y-1/2 w-[34px] h-[34px] rounded-full border border-white/50 bg-[#969ca1]/75 backdrop-blur-md text-white flex items-center justify-center z-10 hover:bg-[#141618] hover:scale-105 transition-all cursor-pointer shadow-md"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Desktop Column 4 Deck Switch Button (lg+) */}
                {idx === visibleRightCards.length - 1 && (
                  <button
                    type="button"
                    onClick={handleCycleDesktopDeck}
                    title={
                      rightDeck === 'camps'
                        ? 'Switch bottom deck to Regional Hubs'
                        : 'Switch bottom deck to Relief Camps'
                    }
                    aria-label="Cycle between relief camps and regional hubs"
                    className="hidden lg:flex absolute right-3.5 top-1/2 -translate-y-1/2 w-[34px] h-[34px] rounded-full border border-white/50 bg-[#969ca1]/75 backdrop-blur-md text-white items-center justify-center z-10 hover:bg-[#141618] hover:scale-105 transition-all cursor-pointer shadow-md"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </article>
            );
          })}
        </section>
      </>
    );
  },
);

BottomDock.displayName = 'BottomDock';
