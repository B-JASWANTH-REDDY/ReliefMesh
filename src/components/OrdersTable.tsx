import React, { useMemo, useState } from 'react';
import { Download, QrCode, ShieldCheck, X } from 'lucide-react';
import type { TranslationSet } from '../i18n/index.ts';
import {
  formatCargoSummary,
  type AuditLogEntry,
  type CommandKPIs,
  type HazardZone,
  type OrderStatus,
  type ReliefOrder,
} from '../types/domain.ts';

import type { OperationalMode } from '../types/live.ts';

interface OrdersTableProps {
  orders: ReliefOrder[];
  auditLogs: AuditLogEntry[];
  activeRegionName?: string;
  operationalMode?: OperationalMode;
  kpis?: CommandKPIs;
  hazards?: HazardZone[];
  t: TranslationSet;
  onOpenDeliveryProof?: (order: ReliefOrder) => void;
  onInspectEvidence?: (ids?: string[]) => void;
}

const FILTER_OPTIONS: ('ALL' | OrderStatus)[] = [
  'ALL',
  'PENDING_APPROVAL',
  'REROUTED',
  'IN_TRANSIT',
  'DELIVERED',
  'OVERRIDDEN',
  'CANCELLED',
];

const STATUS_STYLE: Record<OrderStatus, { text: string; dot: string }> = {
  PENDING_APPROVAL: { text: 'text-amber-800', dot: 'bg-amber-500' },
  APPROVED: { text: 'text-emerald-800', dot: 'bg-emerald-600' },
  IN_TRANSIT: { text: 'text-[#0b2cf2]', dot: 'bg-[#0b2cf2]' },
  REROUTED: { text: 'text-[#0b2cf2]', dot: 'bg-[#0b2cf2]' },
  DELIVERED: { text: 'text-emerald-800', dot: 'bg-emerald-600' },
  OVERRIDDEN: { text: 'text-amber-800', dot: 'bg-amber-500' },
  CANCELLED: { text: 'text-[#5c636a]', dot: 'bg-[#949ca3]' },
};

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const OrdersTable: React.FC<OrdersTableProps> = React.memo(
  ({
    orders,
    auditLogs,
    activeRegionName = 'Active Region',
    operationalMode = 'REAL_CONNECTED',
    kpis,
    hazards,
    t,
    onOpenDeliveryProof,
    onInspectEvidence,
  }) => {
    const isDemo = operationalMode === 'DEMONSTRATION';
    const [filter, setFilter] = useState<'ALL' | OrderStatus>('ALL');
    const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

    const filteredOrders = useMemo(() => {
      if (filter === 'ALL') return orders;
      return orders.filter((o) => o.rerouteStatus === filter);
    }, [orders, filter]);

    const selectedOrder = useMemo(
      () => orders.find((o) => o.id === selectedOrderId) ?? null,
      [orders, selectedOrderId],
    );

    const selectedOrderLogs = useMemo(() => {
      if (!selectedOrder) return [];
      return auditLogs.filter((log) => log.orderId === selectedOrder.id);
    }, [auditLogs, selectedOrder]);

    const handleExportSitRepCsv = () => {
      const generatedAt = new Date().toISOString();
      const activeHazards = (hazards ?? []).filter((h) => h.active);

      const summarySection = [
        ['RELIEFMESH AI — SITUATION REPORT (SITREP)'],
        ['Generated At (UTC)', generatedAt],
        ['Corridor', `${activeRegionName} (${isDemo ? 'Simulated Demo' : 'Live Regional Operations'})`],
        ['Threat Level', kpis?.threatLevel ?? 'NOMINAL'],
        ['Active Hazards', activeHazards.map((h) => `${h.name} (${h.severity})`).join('; ') || 'None'],
        ['Total Supplies Delivered', kpis?.suppliesDelivered ?? 0],
        ['Active Reroutes', kpis?.activeReroutes ?? 0],
        ['Time Saved (min)', kpis?.timeSavedMins ?? 0],
        ['Lives Reached', kpis?.livesReached ?? 0],
        [''],
      ].map((r) => r.map(escapeCsvCell).join(','));

      const orderHeader = [
        'Order ID',
        'Timestamp',
        'Status',
        'Incident',
        'Origin Warehouse',
        'Destination Camp',
        'Vehicle',
        'Cargo',
        'Corridor',
        'Distance (km)',
        'ETA (min)',
        'Approver',
        'AI Mode',
        'Coordinator Justification',
        'Why Warehouse',
        'Why Truck',
        'Why Route',
        'Hazard Avoided',
        'Supply Fulfilled',
        'Trade-Off Selected',
        'Override Note',
      ];

      const orderRows = filteredOrders.map((o) =>
        [
          o.id,
          o.timestamp,
          o.rerouteStatus,
          o.incidentType,
          o.originWarehouseName,
          o.destinationCampName,
          o.truckId,
          formatCargoSummary(o.cargo),
          o.corridorName,
          o.routeDistanceKm,
          o.etaMinutes,
          o.approver ?? 'Pending',
          o.mode,
          o.justification,
          o.explainable?.whyWarehouse ?? '',
          o.explainable?.whyTruck ?? '',
          o.explainable?.whyRoute ?? '',
          o.explainable?.hazardAvoided ?? '',
          o.explainable?.supplyFulfilled ?? '',
          o.explainable?.tradeOffSelected ?? '',
          o.overrideNote ?? '',
        ]
          .map(escapeCsvCell)
          .join(','),
      );

      const auditHeader = [
        '',
        'AUDIT LOG TIMELINE',
        ['Audit ID', 'Timestamp', 'Order ID', 'Action', 'Actor', 'Role', 'Details']
          .map(escapeCsvCell)
          .join(','),
      ];

      const auditRows = auditLogs.map((log) =>
        [log.id, log.timestamp, log.orderId, log.action, log.actor, log.actorRole, log.details]
          .map(escapeCsvCell)
          .join(','),
      );

      const csv = [
        ...summarySection,
        orderHeader.map(escapeCsvCell).join(','),
        ...orderRows,
        ...auditHeader,
        ...auditRows,
      ].join('\n');

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `reliefmesh-sitrep-${activeRegionName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="fixed inset-0 pt-[108px] lg:pt-[76px] pb-4 px-3 sm:px-6 overflow-hidden z-20 rm-liquid-backdrop flex gap-4">
        {/* Main Liquid Frosted Glass Audit Table */}
        <div data-guide-id="orders-delivery-proof-table" className="flex-1 min-w-0 max-w-[1380px] mx-auto rounded-[24px] rm-liquid-surface flex flex-col overflow-hidden">
          <div className="px-5 py-4 rm-liquid-header flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold truncate">
                {activeRegionName} · {isDemo ? 'Simulated Audit Log' : 'Immutable Firestore Dispatch Trace'}
              </div>
              <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.02em] text-[#141619] mt-0.5">
                {t.ordersTitle === 'RELIEF ORDERS & AUDIT LOG'
                  ? 'Relief Orders & Audit Log'
                  : t.ordersTitle}
              </h2>
            </div>

            <button
              type="button"
              onClick={handleExportSitRepCsv}
              className="h-9 px-4 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12px] font-semibold inline-flex items-center gap-2 shadow-[0_8px_20px_rgba(11,44,242,0.26)] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export SitRep (CSV)</span>
            </button>
          </div>

          {/* Filter Strip */}
          <div className="px-5 py-2.5 border-b border-black/[0.07] flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap bg-white/35 shrink-0">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setFilter(opt)}
                  className={`h-8 px-3 rounded-full text-[11px] font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#141619] text-white shadow-sm'
                      : 'bg-white/65 text-[#4b5258] hover:bg-white border border-black/[0.08]'
                  }`}
                >
                  {opt.replace('_', ' ')}
                </button>
              );
            })}
            <span className="ml-auto text-[11px] font-mono-num text-[#5c636a] shrink-0 pl-2">
              {filteredOrders.length} record{filteredOrders.length === 1 ? '' : 's'}
            </span>
          </div>

          {/* Mobile Stacked Card List (< md) */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 md:hidden">
            {filteredOrders.length === 0 ? (
              <div className="py-12 text-center text-[13px] text-[#5c636a]">
                No relief orders recorded in {activeRegionName} yet.
              </div>
            ) : (
              filteredOrders.map((order) => {
                const isSel = selectedOrder?.id === order.id;
                const st = STATUS_STYLE[order.rerouteStatus];
                return (
                  <button
                    key={`mob-${order.id}`}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full text-left p-3.5 rounded-[18px] transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-[#0b2cf2]/[0.09] border border-[#0b2cf2]/35'
                        : 'rm-liquid-card hover:bg-white/85'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[12px] font-bold text-[#0b2cf2]">
                        {order.id}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[10px] font-mono-num font-semibold ${st.text}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                        {order.rerouteStatus.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[12.5px] font-semibold text-[#141619]">
                      {order.originWarehouseName} → {order.destinationCampName}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-mono-num text-[#555c62]">
                      <span>
                        {order.truckId} · {order.routeDistanceKm.toFixed(1)} km · {order.etaMinutes}m
                      </span>
                      <span>{formatDateTime(order.timestamp)}</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] text-[#4b5258] line-clamp-2">
                      {order.justification}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Desktop & Tablet Scrollable Table (md+) */}
          <div className="hidden md:block flex-1 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/8 text-[11px] font-medium text-[#6c7278] bg-white/30">
                  <th className="py-3 px-5">Order ID</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Origin → Destination</th>
                  <th className="py-3 px-4">Vehicle</th>
                  <th className="py-3 px-4">Cargo</th>
                  <th className="py-3 px-4">Route / ETA</th>
                  <th className="py-3 px-5">Justification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[13px] text-[#5c636a]">
                      No relief orders recorded in {activeRegionName} yet.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const isSel = selectedOrder?.id === order.id;
                    const st = STATUS_STYLE[order.rerouteStatus];
                    return (
                      <tr
                        key={order.id}
                        onClick={() => setSelectedOrderId(order.id)}
                        className={`cursor-pointer transition-colors ${
                          isSel ? 'bg-[#0b2cf2]/[0.08]' : 'hover:bg-white/65'
                        }`}
                      >
                        <td className="py-3.5 px-5 font-mono-num text-[12.5px] font-semibold text-[#0b2cf2] whitespace-nowrap">
                          {order.id}
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-[11.5px] text-[#555c62] whitespace-nowrap">
                          {formatDateTime(order.timestamp)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[10.5px] font-mono-num font-semibold ${st.text}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                            {order.rerouteStatus.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-[12.5px] text-[#141619] min-w-[205px]">
                          <div className="font-medium">{order.originWarehouseName}</div>
                          <div className="text-[11.5px] text-[#5c636a]">
                            → {order.destinationCampName}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-[12px] font-medium text-[#141619] whitespace-nowrap">
                          {order.truckId}
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-[11.5px] text-[#555c62] min-w-[160px]">
                          {formatCargoSummary(order.cargo)}
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-[11.5px] text-[#141619] whitespace-nowrap">
                          {order.routeDistanceKm.toFixed(1)} km · {order.etaMinutes}m
                        </td>
                        <td className="py-3.5 px-5 text-[12px] text-[#555c62] max-w-[300px] truncate">
                          {order.justification}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Slide-In Liquid Frosted Order Detail Drawer */}
        {selectedOrder && (
          <aside
            className="fixed inset-x-3 top-[108px] bottom-3 z-40 lg:static lg:inset-auto lg:z-auto lg:w-[396px] shrink-0 rounded-[24px] rm-liquid-surface flex flex-col overflow-hidden"
            aria-label="Order Detail Inspector"
          >
            <div className="px-5 py-4 rm-liquid-header flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] font-semibold text-[#0b2cf2] truncate">
                  {selectedOrder.rerouteStatus.replace('_', ' ')} · {selectedOrder.mode.replace('_', ' ')}
                </div>
                <div className="text-[16px] font-mono-num font-semibold text-[#141619] truncate">
                  {selectedOrder.id}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Close detail drawer"
                className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="p-4 rounded-[18px] rm-liquid-card space-y-2 text-[12px]">
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Origin</span>
                  <span className="font-semibold text-[#141619] text-right">
                    {selectedOrder.originWarehouseName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Destination</span>
                  <span className="font-semibold text-[#141619] text-right">
                    {selectedOrder.destinationCampName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Corridor</span>
                  <span className="font-medium text-[#0b2cf2] text-right">
                    {selectedOrder.corridorName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Cargo</span>
                  <span className="font-mono-num text-[11px] text-[#141619] text-right">
                    {formatCargoSummary(selectedOrder.cargo)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Approver</span>
                  <span className="font-medium text-[#247a3f] text-right">
                    {selectedOrder.approver ?? 'Pending'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5c636a]">Delivery Stage</span>
                  <span className="font-mono-num font-semibold text-[#0b2cf2] text-right">
                    {(selectedOrder.deliveryStage ?? selectedOrder.rerouteStatus).replace(/_/g, ' ')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {onOpenDeliveryProof && (
                  <button
                    type="button"
                    onClick={() => onOpenDeliveryProof(selectedOrder)}
                    className="h-9 px-3 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Delivery Proof</span>
                  </button>
                )}
                {onInspectEvidence && (
                  <button
                    type="button"
                    onClick={() => onInspectEvidence(selectedOrder.evidenceIds)}
                    className="h-9 px-3 rounded-full bg-[#141619] hover:bg-[#0b2cf2] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Provenance</span>
                  </button>
                )}
              </div>

              <div className="p-4 rounded-[18px] rm-liquid-card">
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#5c636a] font-semibold">
                  Coordinator Justification
                </div>
                <p className="mt-1.5 text-[12.5px] leading-[1.55] text-[#141619]">
                  {selectedOrder.justification}
                </p>
                {selectedOrder.overrideNote && (
                  <p className="mt-2 p-2.5 rounded-[12px] bg-amber-500/12 border border-amber-500/25 text-[11.5px] text-amber-950">
                    Override note: {selectedOrder.overrideNote}
                  </p>
                )}
              </div>

              {selectedOrder.explainable && (
                <div>
                  <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#5c636a] font-semibold mb-2 px-0.5">
                    Explainable AI Trace
                  </div>
                  <dl className="rounded-[18px] rm-liquid-card divide-y divide-black/[0.06]">
                    {[
                      [t.whyWarehouse, selectedOrder.explainable.whyWarehouse],
                      [t.whyTruck, selectedOrder.explainable.whyTruck],
                      [t.whyRoute, selectedOrder.explainable.whyRoute],
                      [t.hazardAvoided, selectedOrder.explainable.hazardAvoided],
                      [t.supplyFulfilled, selectedOrder.explainable.supplyFulfilled],
                      [t.tradeOffSelected, selectedOrder.explainable.tradeOffSelected],
                    ].map(([k, v]) => (
                      <div key={k} className="p-3.5">
                        <dt className="text-[9.5px] font-mono-num uppercase text-[#5c636a]">{k}</dt>
                        <dd className="mt-0.5 text-[11.5px] text-[#141619] leading-snug">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <div>
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#5c636a] font-semibold mb-2 px-0.5">
                  Audit Timeline
                </div>
                <div className="rounded-[18px] rm-liquid-card divide-y divide-black/[0.06]">
                  {selectedOrderLogs.length === 0 ? (
                    <div className="p-3.5 text-[11.5px] text-[#5c636a]">
                      No additional operator events recorded.
                    </div>
                  ) : (
                    selectedOrderLogs.map((entry) => (
                      <div key={entry.id} className="p-3.5">
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
                          <span className="font-semibold text-[#0b2cf2]">{entry.action}</span>
                          <span className="text-[#5c636a]">{formatDateTime(entry.timestamp)}</span>
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#141619]">{entry.details}</div>
                        <div className="mt-0.5 text-[9.5px] font-mono-num text-[#5c636a]">
                          {entry.actor} ({entry.actorRole})
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    );
  },
);

OrdersTable.displayName = 'OrdersTable';
