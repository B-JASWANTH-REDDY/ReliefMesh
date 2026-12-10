import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  ShieldCheck,
  Tent,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { buildSafeOsmUrl } from '../lib/security.ts';
import type {
  DiscoveredFacility,
  FacilityOperationalStatus,
  FacilityVerificationStatus,
  FirebaseUserProfile,
} from '../types/live.ts';

interface FacilityDetailDrawerProps {
  facility: DiscoveredFacility | null;
  userProfile: FirebaseUserProfile | null;
  onClose: () => void;
  onSignIn: () => void;
  onVerifyFacility: (params: {
    facility: DiscoveredFacility;
    verificationStatus: FacilityVerificationStatus;
    operationalStatus: FacilityOperationalStatus;
    note: string;
  }) => Promise<void>;
  onRegisterAsWarehouse: (facility: DiscoveredFacility) => Promise<void>;
  onRegisterAsCamp: (facility: DiscoveredFacility) => Promise<void>;
}

const VERIFICATION_OPTIONS: { value: FacilityVerificationStatus; label: string }[] = [
  { value: 'VERIFIED_OFFICIAL', label: 'Verified Official' },
  { value: 'PARTNER_VERIFIED', label: 'Partner Verified' },
  { value: 'COMMUNITY_REPORTED', label: 'Community Reported' },
  { value: 'CLOSED', label: 'Confirmed Closed' },
];

const OPERATIONAL_OPTIONS: { value: FacilityOperationalStatus; label: string }[] = [
  { value: 'OPEN', label: 'Open / Operational' },
  { value: 'LIMITED', label: 'Limited Capacity' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'UNKNOWN', label: 'Unknown' },
];

export const FacilityDetailDrawer: React.FC<FacilityDetailDrawerProps> = ({
  facility,
  userProfile,
  onClose,
  onSignIn,
  onVerifyFacility,
  onRegisterAsWarehouse,
  onRegisterAsCamp,
}) => {
  const [verificationStatus, setVerificationStatus] =
    useState<FacilityVerificationStatus>('VERIFIED_OFFICIAL');
  const [operationalStatus, setOperationalStatus] = useState<FacilityOperationalStatus>('OPEN');
  const [note, setNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!facility) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [facility, onClose]);

  if (!facility) return null;

  const handleVerify = async () => {
    setBusyAction('verify');
    setError(null);
    setFeedback(null);
    try {
      await onVerifyFacility({
        facility,
        verificationStatus,
        operationalStatus,
        note,
      });
      setFeedback('Facility verification persisted to Firestore.');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification write failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePromote = async (target: 'warehouse' | 'camp') => {
    setBusyAction(target);
    setError(null);
    setFeedback(null);
    try {
      if (target === 'warehouse') {
        await onRegisterAsWarehouse(facility);
        setFeedback('Registered as live regional Warehouse in Firestore.');
      } else {
        await onRegisterAsCamp(facility);
        setFeedback('Registered as live Relief Camp in Firestore.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset registration failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const osmLink = buildSafeOsmUrl(facility.osmId);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end rm-liquid-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Facility Provenance & Verification Drawer"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[430px] h-full rm-liquid-surface sm:rounded-l-[24px] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 rm-liquid-header flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold truncate">
              {facility.facilityType.replace('_', ' ')} ·{' '}
              {facility.source === 'FIRESTORE_VERIFIED' ? 'OPERATOR VERIFIED' : 'OSM OVERPASS'}
            </div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#141619] leading-snug mt-0.5 break-words">
              {facility.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Facility Drawer"
            className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 pb-8 space-y-4">
          {/* Honest Provenance Summary */}
          <div className="p-4 rounded-[18px] rm-liquid-card space-y-2.5 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5c636a]">Verification State</span>
              <span className="font-mono-num text-[11px] font-semibold text-[#141619]">
                {facility.verificationStatus.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5c636a]">Operational Status</span>
              <span className="font-mono-num text-[11px] font-semibold text-[#0b2cf2]">
                {facility.operationalStatus}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[#5c636a] shrink-0">Coordinates</span>
              <span className="font-mono-num text-[11px] text-right text-[#141619]">
                {facility.coords[0].toFixed(5)}, {facility.coords[1].toFixed(5)}
              </span>
            </div>
            <div className="flex items-start gap-1.5 text-[11.5px] text-[#4b5258] pt-2 border-t border-black/[0.06] break-words">
              <MapPin className="w-3.5 h-3.5 text-[#0b2cf2] shrink-0 mt-0.5" />
              <span className="min-w-0 break-words leading-snug">{facility.address}</span>
            </div>
            {osmLink && (
              <a
                href={osmLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[#0b2cf2] hover:underline font-medium"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span className="truncate">Inspect OpenStreetMap record ({facility.osmId})</span>
              </a>
            )}
          </div>

          {facility.source === 'OPENSTREETMAP_OVERPASS' && (
            <div className="p-3.5 rounded-[16px] bg-amber-500/[0.09] border border-amber-500/25 text-amber-950 text-[11.5px] leading-snug">
              Mapped from OpenStreetMap Overpass. Operational capacity and open/closed status remain{' '}
              <strong>UNKNOWN</strong> until verified by an authorised officer.
            </div>
          )}

          {/* Operator Verification Form */}
          <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#141619]">
              <ShieldCheck className="w-4 h-4 text-[#0b2cf2] shrink-0" />
              <span>Authorised Operator Verification</span>
            </div>

            {!userProfile ? (
              <div className="space-y-2.5">
                <p className="text-[11.5px] text-[#5c636a] leading-snug">
                  Sign in with Google to save verification status or register this real facility as an active ReliefMesh supply hub or relief camp.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="w-full h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  Sign in with Google
                </button>
              </div>
            ) : (
              <>
                <label className="block text-[11px] text-[#5c636a]">
                  Verification Level
                  <select
                    value={verificationStatus}
                    onChange={(e) =>
                      setVerificationStatus(e.target.value as FacilityVerificationStatus)
                    }
                    className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                  >
                    {VERIFICATION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] text-[#5c636a]">
                  Operational Status
                  <select
                    value={operationalStatus}
                    onChange={(e) =>
                      setOperationalStatus(e.target.value as FacilityOperationalStatus)
                    }
                    className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                  >
                    {OPERATIONAL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] text-[#5c636a]">
                  Field Verification Note
                  <input
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Confirmed backup generator & trauma bay active"
                    className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
                  />
                </label>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleVerify()}
                  className="w-full h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'verify' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5" />
                  )}
                  <span>Save Verification to Firestore</span>
                </button>

                <div className="pt-3 border-t border-black/[0.07] space-y-2">
                  <div className="text-[11px] font-semibold text-[#4b5258]">
                    Activate in Regional Supply Network
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePromote('warehouse')}
                      className="h-9 px-2.5 rounded-[12px] bg-[#0b2cf2]/10 hover:bg-[#0b2cf2]/18 border border-[#0b2cf2]/20 text-[#0b2cf2] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <WarehouseIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Use as Depot</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePromote('camp')}
                      className="h-9 px-2.5 rounded-[12px] bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-800 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Tent className="w-3.5 h-3.5 shrink-0" />
                      <span>Use as Camp</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {feedback && (
            <div className="p-3 rounded-[14px] bg-emerald-500/12 border border-emerald-500/25 text-emerald-900 text-[11.5px] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="min-w-0 break-words">{feedback}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-[14px] bg-red-500/12 border border-red-500/25 text-red-800 text-[11.5px] break-words">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
