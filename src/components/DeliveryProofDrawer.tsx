import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, QrCode, Truck, X } from 'lucide-react';
import {
  buildHandoverQrPayload,
  generateHandoverOtp,
  generateQrMatrix,
} from '../services/qrMatrix.ts';
import {
  formatCargoSummary,
  type DeliveryFailureReason,
  type DeliveryStage,
  type OperatorRole,
  type ReliefOrder,
} from '../types/domain.ts';

interface DeliveryProofDrawerProps {
  order: ReliefOrder | null;
  operatorRole: OperatorRole;
  isBusy: boolean;
  onClose: () => void;
  onSubmitDeliveryProof: (payload: {
    orderId: string;
    action: 'CHECKPOINT' | 'CONFIRM_FULL' | 'CONFIRM_PARTIAL' | 'REPORT_FAILURE';
    otpCode?: string;
    confirmationMethod?: 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED';
    deliveredCargo?: {
      medicalKits: number;
      drinkingWaterL: number;
      foodPacks: number;
      powerGenerators: number;
    };
    failureReason?: DeliveryFailureReason;
    stage?: DeliveryStage;
    locationLabel?: string;
    note?: string;
  }) => Promise<void>;
}

const LIFECYCLE_STAGES: DeliveryStage[] = [
  'ORDER_CREATED',
  'APPROVED',
  'STOCK_RESERVED',
  'PICKED_UP',
  'IN_TRANSIT',
  'CHECKPOINT_REACHED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
];

const FAILURE_REASONS: DeliveryFailureReason[] = [
  'ROAD_BLOCKED',
  'CAMP_INACCESSIBLE',
  'VEHICLE_FAILURE',
  'STOCK_SHORTAGE',
  'RECIPIENT_UNAVAILABLE',
  'SECURITY_CONCERN',
];

export const DeliveryProofDrawer: React.FC<DeliveryProofDrawerProps> = ({
  order,
  operatorRole,
  isBusy,
  onClose,
  onSubmitDeliveryProof,
}) => {
  const [otpInput, setOtpInput] = useState('');
  const [partialMode, setPartialMode] = useState(false);
  const [partialMed, setPartialMed] = useState(0);
  const [partialWater, setPartialWater] = useState(0);
  const [failureReason, setFailureReason] = useState<DeliveryFailureReason>('ROAD_BLOCKED');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (order) {
      setOtpInput('');
      setPartialMode(false);
      setPartialMed(Math.round(order.cargo.medicalKits * 0.5));
      setPartialWater(Math.round(order.cargo.drinkingWaterL * 0.5));
      setNote('');
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [order?.id]);

  const handoverOtp = order ? order.handoverOtp || generateHandoverOtp(order.id) : '';
  const qrPayload = order
    ? buildHandoverQrPayload(order.id, handoverOtp, order.destinationCampId)
    : '';
  const qrMatrix = useMemo(() => (qrPayload ? generateQrMatrix(qrPayload) : []), [qrPayload]);

  React.useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const currentStage: DeliveryStage = order.deliveryStage ?? (order.rerouteStatus === 'DELIVERED' ? 'DELIVERED' : 'IN_TRANSIT');
  const stageIdx = Math.max(0, LIFECYCLE_STAGES.indexOf(currentStage));

  const runAction = async (
    action: 'CHECKPOINT' | 'CONFIRM_FULL' | 'CONFIRM_PARTIAL' | 'REPORT_FAILURE',
    method: 'QR_SCAN' | 'OTP_CODE' | 'OPERATOR_VERIFIED' = 'OTP_CODE',
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onSubmitDeliveryProof({
        orderId: order.id,
        action,
        otpCode: method === 'QR_SCAN' ? handoverOtp : otpInput.trim(),
        confirmationMethod: method,
        deliveredCargo:
          action === 'CONFIRM_PARTIAL'
            ? {
                medicalKits: partialMed,
                drinkingWaterL: partialWater,
                foodPacks: Math.round(order.cargo.foodPacks * 0.5),
                powerGenerators: order.cargo.powerGenerators,
              }
            : undefined,
        failureReason: action === 'REPORT_FAILURE' ? failureReason : undefined,
        stage: action === 'CHECKPOINT' ? 'CHECKPOINT_REACHED' : undefined,
        locationLabel: order.destinationCampName,
        note: note.trim() || undefined,
      });
      setSuccessMsg(
        action === 'REPORT_FAILURE'
          ? 'Delivery failure recorded — unmet demand restored & reassessment triggered.'
          : action === 'CONFIRM_PARTIAL'
            ? 'Partial delivery confirmed — remaining shortfall returned to camp demand.'
            : 'Delivery proof verified & recorded in immutable audit ledger.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delivery proof action failed.');
    }
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Last-Mile Delivery Proof and Handover Verification"
      className="fixed inset-0 z-50 rm-liquid-backdrop flex justify-end"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[450px] h-full rm-liquid-surface sm:rounded-l-[24px] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 rm-liquid-header flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] font-semibold text-[#0b2cf2] truncate">
              Last-Mile Delivery Proof · {order.id}
            </div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
              {order.destinationCampName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close delivery proof drawer"
            className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-8 space-y-4">
          {/* Lifecycle Stage Stepper */}
          <div className="p-4 rounded-[18px] rm-liquid-card">
            <div className="flex items-center justify-between gap-2 text-[11px] mb-2">
              <span className="font-mono-num uppercase text-[#5c636a]">Delivery Lifecycle</span>
              <span className="font-mono-num font-bold text-[#0b2cf2] truncate">
                {currentStage.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {LIFECYCLE_STAGES.map((st, i) => (
                <div
                  key={st}
                  title={st}
                  className={`h-2 rounded-full ${
                    currentStage === 'DELIVERY_FAILED'
                      ? 'bg-[#e8554e]'
                      : i <= stageIdx
                        ? 'bg-[#0b2cf2]'
                        : 'bg-black/10'
                  }`}
                />
              ))}
            </div>
            <div className="mt-2 text-[11px] text-[#555c62] font-mono-num break-words">
              {order.truckCallsign} · {formatCargoSummary(order.cargo)}
            </div>
          </div>

          {/* Offline Scannable QR Badge + OTP Code */}
          <div className="p-4 rounded-[18px] rm-liquid-card flex items-center gap-4">
            <div className="p-2 rounded-[12px] bg-white border border-black/10 shrink-0 shadow-xs">
              <svg width="88" height="88" viewBox="0 0 21 21" aria-label="Handover verification QR">
                {qrMatrix.map((row, r) =>
                  row.map((cell, c) =>
                    cell ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#141619" /> : null,
                  ),
                )}
              </svg>
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-mono-num uppercase text-[#5c636a] inline-flex items-center gap-1">
                <QrCode className="w-3 h-3 text-[#0b2cf2] shrink-0" />
                <span>Camp Handover Token</span>
              </div>
              <div className="text-[22px] font-mono-num font-bold tracking-[0.14em] text-[#141619]">
                {handoverOtp}
              </div>
              <div className="text-[11px] text-[#555c62] leading-snug break-words">
                Scan QR or enter 6-digit OTP at {order.destinationCampName}. Works offline.
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-[14px] bg-red-500/12 border border-red-500/25 text-[11.5px] text-red-800 break-words">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-[14px] bg-emerald-500/12 border border-emerald-500/25 text-[11.5px] text-emerald-900 break-words">
              {successMsg}
            </div>
          )}

          {/* Handover Confirmation Form */}
          <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
            <div className="text-[12px] font-semibold text-[#141619]">
              Confirm Handover ({operatorRole})
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                placeholder={`Enter OTP (e.g. ${handoverOtp})`}
                className="flex-1 min-w-0 h-9 px-3 rounded-[11px] rm-liquid-input text-[12px] font-mono-num"
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void runAction(partialMode ? 'CONFIRM_PARTIAL' : 'CONFIRM_FULL', 'QR_SCAN')}
                className="h-9 px-3 rounded-[11px] bg-[#141619] text-white text-[11px] font-semibold shrink-0 cursor-pointer hover:bg-[#0b2cf2] transition-colors"
              >
                Simulate QR Scan
              </button>
            </div>

            <label className="flex items-center gap-2 text-[11.5px] text-[#4b5258] cursor-pointer">
              <input
                type="checkbox"
                checked={partialMode}
                onChange={(e) => setPartialMode(e.target.checked)}
              />
              <span>Record Partial Delivery (returns shortfall to camp unmet demand)</span>
            </label>

            {partialMode && (
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <label className="block">
                  <span className="text-[#5c636a]">Medical Kits Delivered</span>
                  <input
                    type="number"
                    min={0}
                    max={order.cargo.medicalKits}
                    value={partialMed}
                    onChange={(e) => setPartialMed(Number(e.target.value))}
                    className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num"
                  />
                </label>
                <label className="block">
                  <span className="text-[#5c636a]">Water Delivered (L)</span>
                  <input
                    type="number"
                    min={0}
                    max={order.cargo.drinkingWaterL}
                    value={partialWater}
                    onChange={(e) => setPartialWater(Number(e.target.value))}
                    className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num"
                  />
                </label>
              </div>
            )}

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional receiving officer note..."
              className="w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12px]"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void runAction(partialMode ? 'CONFIRM_PARTIAL' : 'CONFIRM_FULL', 'OTP_CODE')}
                className="h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{partialMode ? 'Verify Partial' : 'Verify OTP'}</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void runAction('CHECKPOINT', 'OPERATOR_VERIFIED')}
                className="h-9 rounded-full bg-white/70 hover:bg-white border border-black/10 text-[#141619] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>Log Checkpoint</span>
              </button>
            </div>
          </div>

          {/* Delivery Failure Reporting -> Automatic Reassessment */}
          <div className="p-4 rounded-[18px] bg-red-500/[0.08] border border-red-500/25 space-y-2.5">
            <div className="text-[11.5px] font-semibold text-red-800 inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Report Delivery Failure & Trigger Reassessment</span>
            </div>
            <div className="flex gap-2">
              <select
                value={failureReason}
                onChange={(e) => setFailureReason(e.target.value as DeliveryFailureReason)}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-[10px] rm-liquid-input text-[11px] font-medium"
              >
                {FAILURE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void runAction('REPORT_FAILURE', 'OPERATOR_VERIFIED')}
                className="h-8 px-3.5 rounded-full bg-[#e8554e] hover:bg-red-600 text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-45"
              >
                Mark Failed
              </button>
            </div>
          </div>

          {/* Recorded Checkpoints & Confirmations */}
          <div className="space-y-2">
            <div className="px-0.5 text-[10.5px] font-mono-num uppercase tracking-[0.04em] text-[#5c636a]">
              Chain-of-Custody Checkpoints ({(order.deliveryCheckpoints ?? []).length})
            </div>
            {(order.deliveryCheckpoints ?? []).map((chk) => (
              <div
                key={chk.id}
                className="p-3 rounded-[14px] rm-liquid-card text-[11px]"
              >
                <div className="flex items-center justify-between gap-2 font-mono-num">
                  <strong className="text-[#0b2cf2] truncate">{chk.stage.replace(/_/g, ' ')}</strong>
                  <span className="text-[#5c636a] shrink-0">
                    {new Date(chk.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </span>
                </div>
                <div className="text-[#141619] mt-0.5 break-words">{chk.locationLabel}</div>
                {chk.note && <div className="text-[#5c636a] text-[10.5px] break-words">{chk.note}</div>}
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};
