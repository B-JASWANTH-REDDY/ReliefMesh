import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Navigation,
  Radio,
  ShieldAlert,
  X,
} from 'lucide-react';
import { sanitizeExternalUrl } from '../lib/security.ts';
import type {
  FieldIncidentRecord,
  FirebaseUserProfile,
  IncidentStatusLive,
  LiveDisasterAlert,
  OperationalRegion,
} from '../types/live.ts';

interface IncidentSosDrawerProps {
  open: boolean;
  activeRegion: OperationalRegion;
  incidents: FieldIncidentRecord[];
  regionalAlerts: LiveDisasterAlert[];
  globalAlerts: LiveDisasterAlert[];
  alertsProvider: string;
  userProfile: FirebaseUserProfile | null;
  onClose: () => void;
  onFocusCoords: (coords: [number, number]) => void;
  onUpdateIncidentStatus: (params: {
    incidentId: string;
    status: IncidentStatusLive;
    verification?: 'UNVERIFIED' | 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  }) => Promise<void>;
  onRunAgentRerouteForIncident: (incident: FieldIncidentRecord) => void;
}

export const IncidentSosDrawer: React.FC<IncidentSosDrawerProps> = ({
  open,
  activeRegion,
  incidents,
  regionalAlerts,
  globalAlerts,
  alertsProvider,
  userProfile,
  onClose,
  onFocusCoords,
  onUpdateIncidentStatus,
  onRunAgentRerouteForIncident,
}) => {
  const [tab, setTab] = useState<'sos' | 'gdacs'>('sos');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleAction = async (
    incidentId: string,
    status: IncidentStatusLive,
    verification?: 'VERIFIED' | 'CORROBORATED',
  ) => {
    setBusyId(incidentId);
    try {
      await onUpdateIncidentStatus({ incidentId, status, verification });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end rm-liquid-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live Field SOS & Global Alerts Drawer"
      onClick={onClose}
    >
      <div
        data-guide-id="incident-sos-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[450px] h-full rm-liquid-surface sm:rounded-l-[24px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 rm-liquid-header flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#e8554e] font-semibold truncate">
              Live Incident Feed · {activeRegion.name}
            </div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
              Driver SOS & Global Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Incidents Drawer"
            className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Frosted Tab Bar */}
        <div className="px-5 py-2.5 border-b border-black/[0.07] bg-white/35 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('sos')}
            className={`flex-1 py-1.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-all ${
              tab === 'sos'
                ? 'bg-[#0b2cf2] text-white shadow-sm'
                : 'bg-white/60 border border-white/80 text-[#141619] hover:bg-white/90'
            }`}
          >
            Field Driver SOS ({incidents.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('gdacs')}
            className={`flex-1 py-1.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-all ${
              tab === 'gdacs'
                ? 'bg-[#0b2cf2] text-white shadow-sm'
                : 'bg-white/60 border border-white/80 text-[#141619] hover:bg-white/90'
            }`}
          >
            Global Alerts ({regionalAlerts.length} local)
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-8 space-y-3">
          {tab === 'sos' ? (
            incidents.length === 0 ? (
              <div className="p-6 rounded-[18px] rm-liquid-card text-center space-y-2">
                <Radio className="w-7 h-7 text-[#5c636a] mx-auto" />
                <div className="text-[13.5px] font-semibold text-[#141619]">
                  No Live Field SOS in {activeRegion.name}
                </div>
                <p className="text-[12px] text-[#5c636a] leading-relaxed">
                  Open <strong>Driver View</strong> on this or another signed-in device and tap{' '}
                  <strong>Transmit Live SOS</strong> to test real-time Firestore synchronization.
                </p>
              </div>
            ) : (
            incidents.map((inc) => (
              <div
                key={inc.id}
                className="p-4 rounded-[18px] rm-liquid-card space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num">
                  <span className="inline-flex items-center gap-1.5 font-bold uppercase text-[#d9443d] truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#e8554e] shrink-0" />
                    <span className="truncate">{inc.incidentType.replace(/_/g, ' ')}</span>
                  </span>
                  <span className="text-[#5c636a] shrink-0">
                    <strong className="text-[#141619]">{inc.status}</strong> · {inc.verification}
                    {inc.isPending ? ' · PENDING' : ''}
                  </span>
                </div>

                <div className="text-[13px] font-semibold text-[#141619] leading-snug break-words">
                  {inc.note}
                </div>

                <div className="text-[10.5px] font-mono-num text-[#5c636a] flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate">
                    {inc.driverName || 'Field Driver'} · {inc.locationSource.replace(/_/g, ' ')}
                    {inc.accuracyMeters ? ` · ±${inc.accuracyMeters}m` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onFocusCoords([inc.latitude, inc.longitude])}
                    className="text-[#0b2cf2] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer font-semibold"
                  >
                    <Navigation className="w-3 h-3" />
                    {inc.latitude.toFixed(4)}, {inc.longitude.toFixed(4)}
                  </button>
                </div>

                <div className="pt-2.5 border-t border-black/[0.07] flex flex-wrap gap-2">
                  {userProfile && inc.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => void handleAction(inc.id, 'ACKNOWLEDGED', 'CORROBORATED')}
                      className="min-h-[36px] px-3.5 rounded-full bg-[#141619] hover:bg-black text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {busyId === inc.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      <span>Acknowledge</span>
                    </button>
                  )}

                  {userProfile && inc.status !== 'RESOLVED' && inc.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => void handleAction(inc.id, 'RESOLVED', 'VERIFIED')}
                      className="min-h-[36px] px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Resolve
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onRunAgentRerouteForIncident(inc);
                      onClose();
                    }}
                    className="min-h-[36px] px-3.5 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <ShieldAlert className="w-3 h-3 text-[#dbe846]" />
                    <span>4-Agent Reroute</span>
                  </button>
                </div>
              </div>
            ))
            )
          ) : (
            <>
              <div className="p-3.5 rounded-[16px] rm-liquid-card text-[11px] text-[#4b5258] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <Globe className="w-3.5 h-3.5 text-[#0b2cf2] shrink-0" />
                  <span className="truncate">Provider: {alertsProvider}</span>
                </span>
                <span className="font-mono-num text-[10px] shrink-0">800 km radius</span>
              </div>

              {regionalAlerts.length === 0 && (
                <div className="p-3.5 rounded-[16px] bg-emerald-500/10 border border-emerald-500/25 text-emerald-950 text-[11.5px] leading-snug">
                  No active disaster warnings within 800 km of <strong>{activeRegion.name}</strong>. Showing latest verified global events below for situational awareness.
                </div>
              )}

              {(regionalAlerts.length > 0 ? regionalAlerts : globalAlerts).map((alert) => (
                <div
                  key={alert.id}
                  className="p-4 rounded-[18px] rm-liquid-card space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono-num font-bold uppercase text-[#e8554e] min-w-0 truncate">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {alert.eventType} · {alert.severity}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono-num text-[#5c636a] shrink-0">
                      {alert.distanceFromRegionKm !== null
                        ? `${alert.distanceFromRegionKm.toLocaleString()} km away`
                        : alert.country}
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold text-[#141619] leading-snug break-words">
                    {alert.title}
                  </div>
                  <div className="text-[11.5px] text-[#5c636a] leading-snug break-words">
                    {alert.description}
                  </div>
                  <div className="pt-1.5 border-t border-black/[0.06] flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
                    <span className="text-[#5c636a] truncate">
                      {alert.isExpired ? 'EXPIRED' : 'ACTIVE'} · {alert.country}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {alert.coords && (
                        <button
                          type="button"
                          onClick={() => onFocusCoords(alert.coords!)}
                          className="text-[#0b2cf2] hover:underline cursor-pointer"
                        >
                          Show on Map
                        </button>
                      )}
                      {(() => {
                        const safeHref = sanitizeExternalUrl(alert.sourceUrl);
                        if (!safeHref) return null;
                        return (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#141619] hover:underline"
                          >
                            <span>Source</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
