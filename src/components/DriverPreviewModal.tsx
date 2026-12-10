import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  CloudOff,
  Crosshair,
  Loader2,
  LogIn,
  MapPin,
  Navigation,
  Package,
  Radio,
  Satellite,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import type { UseLiveGpsResult } from '../hooks/useLiveGps.ts';
import {
  formatCargoSummary,
  type AgentRole,
  type DispatchProposal,
  type ReliefCamp,
  type SupplyTruck,
} from '../types/domain.ts';
import type {
  FirebaseUserProfile,
  IncidentTypeLive,
  OperationalMode,
  OperationalRegion,
} from '../types/live.ts';

export interface LiveDriverSosSubmission {
  incidentType: IncidentTypeLive;
  severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE';
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  locationSource: 'DEVICE_GPS' | 'MANUAL_PIN' | 'REGION_CENTER_FALLBACK';
  vehicleId?: string;
  note: string;
}

interface DriverPreviewModalProps {
  open: boolean;
  operationalMode: OperationalMode;
  activeRegion: OperationalRegion;
  liveGps: UseLiveGpsResult;
  browserOnline: boolean;
  userProfile: FirebaseUserProfile | null;
  signingIn: boolean;
  trucks: SupplyTruck[];
  camps: ReliefCamp[];
  pendingProposal: DispatchProposal | null;
  thinkingAgent: { role: AgentRole; agentNumber: string; agentName: string } | null;
  isBusy: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onFocusGpsOnMap?: (coords: [number, number]) => void;
  onReportRoadBlockedSos: (truck: SupplyTruck) => void;
  onSubmitLiveDriverSos: (payload: LiveDriverSosSubmission) => Promise<{
    delivered: boolean;
    queuedOffline: boolean;
    incidentId: string;
  }>;
  onSendLiveVehicleGps?: (params: {
    truckId: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
  }) => Promise<void>;
  onOpenEvacuationWaypoints?: () => void;
}

const INCIDENT_TYPES: { value: IncidentTypeLive; label: string }[] = [
  { value: 'ROAD_BLOCKED', label: 'Road Blocked' },
  { value: 'SOS', label: 'Emergency SOS' },
  { value: 'WATER_RISING', label: 'Flood / Water Rising' },
  { value: 'MEDICAL_EMERGENCY', label: 'Medical Emergency' },
  { value: 'VEHICLE_BREAKDOWN', label: 'Vehicle Breakdown' },
];

export const DriverPreviewModal: React.FC<DriverPreviewModalProps> = React.memo(
  ({
    open,
    operationalMode,
    activeRegion,
    liveGps,
    browserOnline,
    userProfile,
    signingIn,
    trucks,
    camps,
    pendingProposal,
    thinkingAgent,
    isBusy,
    onClose,
    onSignIn,
    onFocusGpsOnMap,
    onReportRoadBlockedSos,
    onSubmitLiveDriverSos,
    onSendLiveVehicleGps,
    onOpenEvacuationWaypoints,
  }) => {
    const isDemo = operationalMode === 'DEMONSTRATION';

    const [selectedTruckId, setSelectedTruckId] = useState<string>('');
    const [incidentType, setIncidentType] = useState<IncidentTypeLive>('ROAD_BLOCKED');
    const [note, setNote] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [receipt, setReceipt] = useState<{
      mode: 'SERVER' | 'OFFLINE_QUEUED' | 'DEMO';
      timestamp: string;
      detail: string;
    } | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    // Single Escape listener
    useEffect(() => {
      if (!open) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    useEffect(() => {
      if (!open) return;
      const priorityTruck =
        trucks.find((tr) => tr.status === 'BLOCKED') ??
        trucks.find((tr) => tr.status === 'REROUTED') ??
        trucks[0];
      setSelectedTruckId(priorityTruck?.id ?? '');
      setSubmitError(null);
    }, [open, trucks]);

    const activeTruck = useMemo(
      () => trucks.find((tr) => tr.id === selectedTruckId) ?? trucks[0] ?? null,
      [trucks, selectedTruckId],
    );

    const destCamp = useMemo(
      () =>
        activeTruck
          ? camps.find((c) => c.id === activeTruck.destinationCampId) ?? camps[0] ?? null
          : camps[0] ?? null,
      [camps, activeTruck],
    );

    // When live GPS tracking is ON and a signed-in vehicle is selected, stream GPS fixes to Firestore
    useEffect(() => {
      if (
        !open ||
        isDemo ||
        !liveGps.tracking ||
        liveGps.fix.source !== 'DEVICE_GPS' ||
        !activeTruck ||
        !userProfile ||
        !onSendLiveVehicleGps
      ) {
        return;
      }
      void onSendLiveVehicleGps({
        truckId: activeTruck.id,
        latitude: liveGps.fix.latitude,
        longitude: liveGps.fix.longitude,
        accuracyMeters: liveGps.fix.accuracyMeters,
      }).catch(() => {
        // Non-blocking background GPS stream
      });
    }, [
      open,
      isDemo,
      liveGps.tracking,
      liveGps.fix.latitude,
      liveGps.fix.longitude,
      liveGps.fix.accuracyMeters,
      liveGps.fix.source,
      liveGps.fix.updatedAt,
      activeTruck,
      userProfile,
      onSendLiveVehicleGps,
    ]);

    if (!open) return null;

    const handleAcquireGps = async () => {
      setSubmitError(null);
      const res = await liveGps.acquireFix({ resolveRegion: false });
      if (res?.fix) {
        onFocusGpsOnMap?.([res.fix.latitude, res.fix.longitude]);
      }
    };

    const handleToggleLiveTrack = () => {
      if (liveGps.tracking) {
        liveGps.stopTracking();
      } else {
        liveGps.startTracking();
      }
    };

    const handleSendSos = async () => {
      setSubmitError(null);
      const timeStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });

      if (isDemo && activeTruck) {
        setReceipt({
          mode: 'DEMO',
          timestamp: timeStr,
          detail: `Simulated SOS triggered 4-agent corridor reroute for ${activeTruck.callsign}.`,
        });
        onReportRoadBlockedSos(activeTruck);
        return;
      }

      if (!userProfile) {
        setSubmitError('Sign in with Google above to transmit authenticated real-time SOS alerts.');
        return;
      }

      setSubmitting(true);
      try {
        const result = await onSubmitLiveDriverSos({
          incidentType,
          severity: incidentType === 'VEHICLE_BREAKDOWN' ? 'HIGH' : 'CRITICAL',
          latitude: liveGps.fix.latitude,
          longitude: liveGps.fix.longitude,
          accuracyMeters: liveGps.fix.accuracyMeters,
          locationSource: liveGps.fix.source,
          vehicleId: activeTruck?.id,
          note:
            note.trim() ||
            `${incidentType.replace(/_/g, ' ')} reported near ${liveGps.fix.placeName || activeRegion.name} (${liveGps.fix.latitude.toFixed(4)}, ${liveGps.fix.longitude.toFixed(4)})`,
        });

        setReceipt({
          mode: result.queuedOffline ? 'OFFLINE_QUEUED' : 'SERVER',
          timestamp: timeStr,
          detail: result.queuedOffline
            ? `Queued locally as ${result.incidentId} (PENDING SYNC). Will transmit automatically when connectivity returns.`
            : `Synced live to Firestore (${result.incidentId}). Command Center devices in ${activeRegion.name} updated in real time.`,
        });
        setNote('');
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Failed to transmit live SOS.');
      } finally {
        setSubmitting(false);
      }
    };

    const handlePingVehicleGps = async () => {
      if (!activeTruck || !onSendLiveVehicleGps || !userProfile) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        await onSendLiveVehicleGps({
          truckId: activeTruck.id,
          latitude: liveGps.fix.latitude,
          longitude: liveGps.fix.longitude,
          accuracyMeters: liveGps.fix.accuracyMeters,
        });
        onFocusGpsOnMap?.([liveGps.fix.latitude, liveGps.fix.longitude]);
        setReceipt({
          mode: 'SERVER',
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          }),
          detail: `Streamed live GPS (${liveGps.fix.latitude.toFixed(4)}, ${liveGps.fix.longitude.toFixed(4)}) for ${activeTruck.callsign} to Firestore.`,
        });
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Vehicle GPS check-in failed.');
      } finally {
        setSubmitting(false);
      }
    };

    const isProposalForTruck = activeTruck && pendingProposal?.truckId === activeTruck.id;
    const updatedClock = new Date(liveGps.fix.updatedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 rm-liquid-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Field Driver Console and Live SOS"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-[440px] max-h-[92dvh] rounded-[28px] rm-liquid-surface overflow-hidden flex flex-col"
        >
          {/* Unified Liquid Frosted Header */}
          <div className="px-5 py-4 rm-liquid-header shrink-0 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-num uppercase tracking-[0.06em] font-semibold text-[#5c636a]">
                  <Radio
                    className={`w-3 h-3 shrink-0 ${
                      isDemo
                        ? 'text-amber-600'
                        : browserOnline
                          ? 'text-[#2f8f53]'
                          : 'text-[#e8554e]'
                    }`}
                  />
                  <span className="truncate">
                    {isDemo
                      ? 'Field Cab · Simulated Demo'
                      : browserOnline
                        ? `Live Firestore · ${activeRegion.name}`
                        : 'Offline · Queued Sync'}
                  </span>
                </div>
                <h2 className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
                  Field Driver Console
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Field Driver Console"
                className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {trucks.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {trucks.map((tr) => {
                  const sel = tr.id === activeTruck?.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => setSelectedTruckId(tr.id)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-mono-num font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        sel
                          ? 'bg-[#0b2cf2] text-white shadow-sm'
                          : 'bg-white/65 hover:bg-white text-[#141619] border border-black/[0.08]'
                      }`}
                    >
                      {tr.callsign} · {tr.status}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[11.5px] text-[#5c636a] leading-snug">
                Direct field beacon active for {activeRegion.name} — SOS & GPS sync straight to Command Center.
              </div>
            )}
          </div>

          {/* Scrollable Liquid Frosted Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
            {/* Auth Gate in Real Connected Mode */}
            {!isDemo && !userProfile && (
              <div className="p-4 rounded-[18px] rm-liquid-card border-amber-500/30 bg-amber-500/[0.07] text-amber-950 space-y-2.5">
                <div className="text-[12.5px] font-semibold">
                  Sign in required for Live Multi-Device SOS
                </div>
                <p className="text-[11.5px] text-amber-900/90 leading-relaxed">
                  Authenticate with Google so your Field Driver GPS & SOS write directly to Firestore and update all Command Center screens in real time.
                </p>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={onSignIn}
                  className="w-full min-h-[44px] rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>Sign in with Google</span>
                </button>
              </div>
            )}

            {/* Live 4-Agent Stream Banner */}
            {thinkingAgent && (
              <div className="p-4 rounded-[18px] rm-hero-blue text-white flex items-center gap-3">
                <Loader2 className="w-5 h-5 animate-spin text-[#dbe846] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-mono-num uppercase text-[#dbe846] font-semibold">
                    Agent {thinkingAgent.agentNumber}/04 Active
                  </div>
                  <div className="text-[12.5px] font-semibold leading-snug">
                    {thinkingAgent.agentName} calculating OSRM safe corridor...
                  </div>
                </div>
              </div>
            )}

            {/* Active Cab / Unit Frosted Summary Card */}
            <div
              className={`rounded-[20px] p-4 transition-all ${
                activeTruck?.status === 'BLOCKED'
                  ? 'bg-[#dc2626]/92 text-white border border-white/30 shadow-[0_14px_30px_rgba(220,38,38,0.22)]'
                  : isProposalForTruck
                    ? 'rm-hero-blue text-white border border-white/25'
                    : 'rm-liquid-card text-[#141619]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 min-w-0 text-[10px] font-mono-num font-semibold uppercase tracking-[0.05em]">
                <span
                  className={`inline-flex items-center gap-1.5 truncate ${
                    activeTruck?.status === 'BLOCKED' || isProposalForTruck
                      ? 'text-[#dbe846]'
                      : 'text-[#0b2cf2]'
                  }`}
                >
                  {activeTruck?.status === 'BLOCKED' ? (
                    <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Navigation className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {isDemo
                      ? 'Simulated Cab Telemetry'
                      : userProfile
                        ? `${userProfile.displayName} · Verified Link`
                        : 'Field Unit Standby'}
                  </span>
                </span>
                {activeTruck && (
                  <span className="shrink-0">ETA {activeTruck.etaMinutes}m</span>
                )}
              </div>

              <h3 className="mt-1.5 text-[16.5px] font-semibold tracking-[-0.02em] leading-snug break-words">
                {isProposalForTruck && pendingProposal
                  ? `Divert to ${pendingProposal.destinationCampName}`
                  : activeTruck
                    ? `${activeTruck.callsign} · ${activeRegion.name}`
                    : `Field Beacon · ${activeRegion.name}`}
              </h3>

              <p
                className={`mt-1 text-[12px] leading-relaxed ${
                  activeTruck?.status === 'BLOCKED' || isProposalForTruck
                    ? 'text-white/85'
                    : 'text-[#555c62]'
                }`}
              >
                {isProposalForTruck && pendingProposal
                  ? `${pendingProposal.alternativeDistanceKm.toFixed(1)} km safe detour proposed around active hazard.`
                  : isDemo
                    ? 'Demo cab link active. Tapping SOS runs the simulated corridor 4-agent reroute.'
                    : 'Real-time Firebase Firestore link active. Lock live device GPS or adjust coordinates below before transmitting SOS.'}
              </p>

              {activeTruck && (
                <div
                  className={`mt-3 pt-2.5 border-t flex items-center justify-between gap-2 text-[10.5px] font-mono-num ${
                    activeTruck?.status === 'BLOCKED' || isProposalForTruck
                      ? 'border-white/20 text-white/90'
                      : 'border-black/[0.07] text-[#5c636a]'
                  }`}
                >
                  <span className="truncate">{destCamp ? destCamp.name : activeRegion.name}</span>
                  <span className="shrink-0 font-semibold">{activeTruck.status}</span>
                </div>
              )}
            </div>

            {/* Live GPS Telemetry & Incident Form (Real Connected Mode) */}
            {!isDemo && (
              <div className="rounded-[20px] rm-liquid-card p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold">
                      Live GPS Telemetry
                    </div>
                    <div className="text-[13px] font-semibold text-[#141619] truncate">
                      {liveGps.fix.placeName || activeRegion.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleAcquireGps()}
                      disabled={liveGps.locating}
                      className="h-8 px-2.5 rounded-full bg-[#0b2cf2]/10 hover:bg-[#0b2cf2]/18 text-[#0b2cf2] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {liveGps.locating ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Crosshair className="w-3 h-3" />
                      )}
                      <span>Locate</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleLiveTrack}
                      className={`h-8 px-2.5 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                        liveGps.tracking
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-black/[0.06] hover:bg-black/[0.11] text-[#141619]'
                      }`}
                    >
                      <Satellite className="w-3 h-3" />
                      <span>{liveGps.tracking ? 'Tracking ON' : 'Live Track'}</span>
                    </button>
                  </div>
                </div>

                {/* Crisp Tabular Monospace GPS Readout Strip */}
                <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-black/[0.07] font-mono-num">
                  <div className="min-w-0">
                    <div className="text-[9.5px] uppercase text-[#5c636a]">Source</div>
                    <div className="text-[11px] font-semibold text-[#141619] truncate mt-0.5">
                      {liveGps.fix.source === 'DEVICE_GPS'
                        ? 'LIVE GPS'
                        : liveGps.fix.source === 'MANUAL_PIN'
                          ? 'MANUAL PIN'
                          : 'REGION REF'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[9.5px] uppercase text-[#5c636a]">Accuracy</div>
                    <div className="text-[11px] font-semibold text-[#141619] mt-0.5">
                      {liveGps.fix.accuracyMeters ? `±${liveGps.fix.accuracyMeters}m` : 'Manual'}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[9.5px] uppercase text-[#5c636a]">Fix Time</div>
                    <div className="text-[11px] font-semibold text-[#141619] mt-0.5">
                      {updatedClock}
                    </div>
                  </div>
                </div>

                {liveGps.error && (
                  <div className="p-2.5 rounded-[12px] bg-amber-500/12 border border-amber-500/25 text-amber-950 text-[11px] leading-snug">
                    {liveGps.error}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="text-[10.5px] font-medium text-[#5c636a]">
                    Latitude
                    <input
                      type="number"
                      step="0.0001"
                      value={liveGps.fix.latitude}
                      onChange={(e) => {
                        const nextLat = Number(e.target.value);
                        if (Number.isFinite(nextLat)) {
                          liveGps.setManualPin(nextLat, liveGps.fix.longitude);
                        }
                      }}
                      className="mt-1 w-full h-10 px-3 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                    />
                  </label>
                  <label className="text-[10.5px] font-medium text-[#5c636a]">
                    Longitude
                    <input
                      type="number"
                      step="0.0001"
                      value={liveGps.fix.longitude}
                      onChange={(e) => {
                        const nextLng = Number(e.target.value);
                        if (Number.isFinite(nextLng)) {
                          liveGps.setManualPin(liveGps.fix.latitude, nextLng);
                        }
                      }}
                      className="mt-1 w-full h-10 px-3 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                    />
                  </label>
                </div>

                <div className="space-y-2.5">
                  <label className="block text-[10.5px] font-medium text-[#5c636a]">
                    Incident Classification
                    <select
                      value={incidentType}
                      onChange={(e) => setIncidentType(e.target.value as IncidentTypeLive)}
                      className="mt-1 w-full h-10 px-3 rounded-[11px] rm-liquid-input text-[12.5px] font-medium"
                    >
                      {INCIDENT_TYPES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-[10.5px] font-medium text-[#5c636a]">
                    Field Observation Note
                    <input
                      type="text"
                      maxLength={240}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="e.g. Underpass submerged ~2ft, culvert blocked"
                      className="mt-1 w-full h-10 px-3 rounded-[11px] rm-liquid-input text-[12.5px]"
                    />
                  </label>
                </div>

                {activeTruck && userProfile && onSendLiveVehicleGps && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handlePingVehicleGps()}
                    className="w-full min-h-[44px] rounded-full bg-black/[0.06] hover:bg-black/[0.11] text-[#141619] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0b2cf2]" />
                    <span>Broadcast {activeTruck.callsign} GPS Pin</span>
                  </button>
                )}
              </div>
            )}

            {/* Active Truck Manifest */}
            {activeTruck && (
              <div className="rounded-[18px] rm-liquid-card p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-[#0b2cf2]/10 flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4 text-[#0b2cf2]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#141619] truncate">
                        {activeTruck.callsign}
                      </div>
                      <div className="text-[10.5px] font-mono-num text-[#5c636a] truncate">
                        {activeTruck.registrationLabel}
                      </div>
                    </div>
                  </div>
                  <Package className="w-4 h-4 text-[#2f8f53] shrink-0" />
                </div>
                <div className="text-[11px] font-mono-num text-[#4b5258] break-words">
                  {formatCargoSummary(activeTruck.cargo)}
                </div>
              </div>
            )}

            {submitError && (
              <div className="p-3 rounded-[14px] bg-red-500/12 border border-red-500/25 text-red-900 text-[11.5px] break-words">
                {submitError}
              </div>
            )}

            {receipt && (
              <div
                className={`p-3.5 rounded-[16px] border flex items-start gap-2.5 text-[11.5px] ${
                  receipt.mode === 'OFFLINE_QUEUED'
                    ? 'bg-amber-500/12 border-amber-500/25 text-amber-950'
                    : 'bg-emerald-500/12 border-emerald-500/25 text-emerald-950'
                }`}
              >
                {receipt.mode === 'OFFLINE_QUEUED' ? (
                  <CloudOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold">
                    {receipt.mode === 'OFFLINE_QUEUED'
                      ? `Queued Offline · ${receipt.timestamp}`
                      : receipt.mode === 'DEMO'
                        ? `Simulated SOS Triggered · ${receipt.timestamp}`
                        : `Live SOS Synced to Firestore · ${receipt.timestamp}`}
                  </div>
                  <div className="text-[11px] opacity-90 mt-0.5 break-words">{receipt.detail}</div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Thumb-Zone SOS Dock (Unified Liquid Footer) */}
          <div className="px-4 sm:px-5 py-3.5 rm-liquid-footer shrink-0 space-y-1.5">
            {onOpenEvacuationWaypoints && (
              <button
                type="button"
                onClick={onOpenEvacuationWaypoints}
                className="w-full min-h-[38px] px-3 py-2 rounded-full rm-liquid-card hover:bg-white/70 text-[#141619] font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5 text-[#0b2cf2] shrink-0" />
                <span>Export & Print Step-by-Step OSRM Evacuation Waypoints</span>
              </button>
            )}
            <button
              type="button"
              disabled={isBusy || submitting || (!isDemo && !userProfile)}
              onClick={() => void handleSendSos()}
              className="w-full min-h-[48px] px-4 py-3 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.99] text-white font-semibold text-[13px] tracking-[0.01em] flex items-center justify-center gap-2 shadow-[0_12px_26px_rgba(220,38,38,0.32)] transition-all cursor-pointer disabled:opacity-45"
            >
              {isBusy || submitting ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-[#fde047] shrink-0" />
              )}
              <span>
                {isDemo ? 'Report Road Blocked SOS (Demo)' : 'Transmit Live SOS to Command'}
              </span>
            </button>
            <div className="text-center text-[10px] font-mono-num text-[#5c636a]">
              {isDemo
                ? 'Isolated Demo Mode · does not write to live Firestore'
                : 'Writes live to Firestore incidents & hazards for instant multi-device sync'}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

DriverPreviewModal.displayName = 'DriverPreviewModal';
