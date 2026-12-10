import React, { useEffect } from 'react';
import { Clock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { computeEffectiveVerification } from '../services/provenanceEngine.ts';
import type { DataSourceRecord, EvidenceRecord, SafetyEvaluation } from '../types/domain.ts';

interface EvidenceDrawerProps {
  open: boolean;
  evidenceRecords: EvidenceRecord[];
  dataSources: DataSourceRecord[];
  highlightIds?: string[];
  safetyEvaluation?: SafetyEvaluation | null;
  onClose: () => void;
}

const VERIF_TEXT: Record<string, string> = {
  VERIFIED: 'text-emerald-700',
  CORROBORATED: 'text-[#0b2cf2]',
  UNVERIFIED: 'text-amber-700',
  STALE: 'text-orange-700',
  EXPIRED: 'text-[#d9443d]',
  REJECTED: 'text-[#d9443d]',
};

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  open,
  evidenceRecords,
  dataSources,
  highlightIds,
  safetyEvaluation,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const sorted = [...evidenceRecords].sort((a, b) => {
    const aHi = highlightIds?.includes(a.id) ? 1 : 0;
    const bHi = highlightIds?.includes(b.id) ? 1 : 0;
    if (aHi !== bHi) return bHi - aHi;
    return Date.parse(b.receivedAt) - Date.parse(a.receivedAt);
  });

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Data Provenance and Safety Evidence Inspector"
      className="fixed inset-0 z-50 rm-liquid-backdrop flex justify-end"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] h-full rm-liquid-surface sm:rounded-l-[24px] flex flex-col overflow-hidden"
      >
        {/* Unified Liquid Frosted Header */}
        <div className="px-5 py-4 rm-liquid-header flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] font-semibold text-[#0b2cf2] truncate">
              ReliefMesh Trust Engine
            </div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
              Evidence & Safety Provenance
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence drawer"
            className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-8 space-y-4">
          {/* Independent Deterministic Safety Governor Breakdown */}
          {safetyEvaluation && (
            <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#141619] min-w-0 truncate">
                  {safetyEvaluation.verdict === 'BLOCKED' ? (
                    <ShieldAlert className="w-4 h-4 text-[#e8554e] shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#2f8f53] shrink-0" />
                  )}
                  <span className="truncate">Safety Governor · {safetyEvaluation.ruleVersion}</span>
                </span>
                <span
                  className={`text-[10px] font-mono-num font-bold shrink-0 ${
                    safetyEvaluation.verdict === 'BLOCKED'
                      ? 'text-[#d9443d]'
                      : safetyEvaluation.verdict === 'PASS'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                  }`}
                >
                  {safetyEvaluation.verdict}
                </span>
              </div>
              <div className="text-[11px] font-mono-num text-[#5c636a]">
                Route Safety:{' '}
                <strong className="text-[#141619]">
                  {safetyEvaluation.routeSafetyClassification}
                </strong>
              </div>
              <div className="divide-y divide-black/[0.06] max-h-[220px] overflow-y-auto pr-1">
                {safetyEvaluation.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="py-2 first:pt-1 last:pb-0 flex items-start justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 break-words">
                      <div className="font-semibold text-[#141619]">{chk.label}</div>
                      <div className="text-[10.5px] text-[#555c62] leading-snug">{chk.detail}</div>
                    </div>
                    <span
                      className={`text-[9.5px] font-mono-num font-bold shrink-0 ${
                        chk.status === 'PASS'
                          ? 'text-emerald-700'
                          : chk.status === 'WARN'
                            ? 'text-amber-700'
                            : 'text-[#d9443d]'
                      }`}
                    >
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Linked Evidence Records */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10.5px] font-mono-num uppercase tracking-[0.05em] text-[#5c636a] font-semibold">
                Linked Evidence Records ({sorted.length})
              </span>
            </div>
            {sorted.length === 0 ? (
              <div className="p-5 rounded-[18px] rm-liquid-card text-center text-[12px] text-[#5c636a]">
                No evidence records captured for this view yet.
              </div>
            ) : (
              sorted.map((ev) => {
                const effStatus = computeEffectiveVerification(ev);
                const isHighlighted = highlightIds?.includes(ev.id);
                return (
                  <div
                    key={ev.id}
                    className={`p-4 rounded-[18px] space-y-2 transition-colors ${
                      isHighlighted
                        ? 'bg-[#0b2cf2]/[0.07] border border-[#0b2cf2]/35 shadow-sm'
                        : 'rm-liquid-card'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
                      <span className="font-bold text-[#0b2cf2] truncate">{ev.id}</span>
                      <span className="text-[#5c636a] shrink-0">
                        {ev.sourceType} ·{' '}
                        <strong className={VERIF_TEXT[effStatus] ?? 'text-[#141619]'}>
                          {effStatus}
                        </strong>
                      </span>
                    </div>
                    <div className="text-[13.5px] font-semibold text-[#141619] leading-snug break-words">
                      {ev.title}
                    </div>
                    <p className="text-[12px] text-[#4b5258] leading-relaxed break-words">
                      {ev.summary}
                    </p>
                    <div className="pt-2 border-t border-black/[0.06] flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono-num text-[#5c636a]">
                      <span className="break-words">{ev.sourceOrganisation}</span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {new Date(ev.observedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </span>
                      <span className="shrink-0">TTL {ev.freshnessPolicyMinutes}m</span>
                      <span className="shrink-0">{ev.dataQuality}</span>
                    </div>
                    {ev.limitations.length > 0 && (
                      <div className="pt-2 border-t border-amber-500/20 text-[11px] text-amber-950/90 leading-snug break-words">
                        {ev.limitations.join(' ')}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Registered Data Sources */}
          <div className="space-y-2">
            <div className="px-0.5 text-[10.5px] font-mono-num uppercase tracking-[0.05em] text-[#5c636a] font-semibold">
              Registered Data Sources ({dataSources.length})
            </div>
            <div className="rounded-[18px] rm-liquid-card divide-y divide-black/[0.06] overflow-hidden">
              {dataSources.map((src) => (
                <div key={src.id} className="p-3.5 text-[11.5px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#141619] min-w-0 truncate">{src.name}</strong>
                    <span
                      className={`font-mono-num text-[9.5px] font-semibold shrink-0 ${
                        src.isLiveFeed ? 'text-emerald-700' : 'text-[#5c636a]'
                      }`}
                    >
                      {src.isLiveFeed ? 'LIVE FEED' : src.sourceType}
                    </span>
                  </div>
                  <div className="text-[#5c636a] text-[11px] leading-snug break-words">
                    {src.notes}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
