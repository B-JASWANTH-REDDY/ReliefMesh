import React, { useEffect, useState } from 'react';
import { Minus, Plus, Power, Send } from 'lucide-react';
import type { TranslationSet } from '../i18n/index.ts';
import { getAvailableStock } from '../services/stockAllocator.ts';
import {
  ManualOrderInputSchema,
  SUPPLY_META,
  type CampPriority,
  type ManualOrderInput,
  type OperatorRole,
  type ReliefCamp,
  type SupplyKey,
  type Warehouse,
} from '../types/domain.ts';
import type { OperationalMode } from '../types/live.ts';

interface InventoryPanelProps {
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  activeRegionName?: string;
  operationalMode?: OperationalMode;
  operatorRole: OperatorRole;
  isBusy: boolean;
  t: TranslationSet;
  onToggleWarehouse: (warehouseId: string) => void;
  onAdjustStock: (warehouseId: string, supplyKey: SupplyKey, delta: number) => void;
  onCreateOrder: (input: ManualOrderInput) => void;
}

const SUPPLY_KEYS: SupplyKey[] = [
  'medicalKits',
  'drinkingWaterL',
  'foodPacks',
  'powerGenerators',
];

const ADJUST_STEPS: Record<SupplyKey, number> = {
  medicalKits: 25,
  drinkingWaterL: 500,
  foodPacks: 100,
  powerGenerators: 2,
};

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--';
  }
}

export const InventoryPanel: React.FC<InventoryPanelProps> = React.memo(
  ({
    warehouses,
    camps,
    activeRegionName = 'Active Region',
    operationalMode = 'REAL_CONNECTED',
    operatorRole,
    isBusy,
    t,
    onToggleWarehouse,
    onAdjustStock,
    onCreateOrder,
  }) => {
    const isViewer = operatorRole === 'VIEWER';
    const isDemo = operationalMode === 'DEMONSTRATION';

    const [campId, setCampId] = useState(camps[0]?.id ?? '');
    const [priority, setPriority] = useState<CampPriority>('CRITICAL');
    const [medicalKits, setMedicalKits] = useState(60);
    const [drinkingWaterL, setDrinkingWaterL] = useState(1500);
    const [foodPacks, setFoodPacks] = useState(240);
    const [powerGenerators, setPowerGenerators] = useState(2);
    const [notes, setNotes] = useState('');
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
      if (camps.length > 0 && !camps.some((c) => c.id === campId)) {
        setCampId(camps[0].id);
      }
    }, [camps, campId]);

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const parsed = ManualOrderInputSchema.safeParse({
        campId: campId || camps[0]?.id || 'LIVE-CAMP',
        priority,
        medicalKits,
        drinkingWaterL,
        foodPacks,
        powerGenerators,
        notes: notes.trim() || undefined,
      });
      if (!parsed.success) {
        setFormError(
          parsed.error.issues[0]?.message ?? 'Enter at least one positive supply quantity.',
        );
        return;
      }
      onCreateOrder(parsed.data);
    };

    return (
      <div className="fixed inset-0 pt-[108px] lg:pt-[76px] pb-6 px-3 sm:px-6 overflow-y-auto z-20 rm-liquid-backdrop">
        <div className="max-w-[1380px] mx-auto space-y-4">
          {/* Regional Warehouses Liquid Frosted Glass Card */}
          <section data-guide-id="inventory-warehouse-cards" className="rounded-[24px] rm-liquid-surface overflow-hidden">
            <div className="px-5 py-4 rm-liquid-header flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold truncate">
                  {activeRegionName} · {isDemo ? 'Simulated Stock' : 'Live Regional Supply Network'}
                </div>
                <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.02em] text-[#141619] mt-0.5">
                  {t.inventoryTitle === 'REGIONAL WAREHOUSES & SUPPLIERS'
                    ? 'Regional Warehouses & Suppliers'
                    : t.inventoryTitle}
                </h2>
              </div>
              <div className="text-[11px] font-mono-num text-[#5c636a] shrink-0">
                {warehouses.length} hubs · {camps.length} real sites
                {isViewer ? ' · Read-only Viewer' : ''}
              </div>
            </div>

            {/* Mobile & Tablet Responsive Stacked Cards (< lg) */}
            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {warehouses.length === 0 && (
                <div className="col-span-full p-6 rounded-[18px] rm-liquid-card text-center text-[12.5px] text-[#5c636a]">
                  Discovering real OpenStreetMap supply hubs for {activeRegionName}... Use{' '}
                  <strong className="text-[#141619]">Add Hub / Camp</strong> to register a depot in Firestore.
                </div>
              )}
              {warehouses.map((wh) => {
                const avail = getAvailableStock(wh);
                const statusStyle =
                  wh.status === 'OFFLINE'
                    ? { label: 'Unavailable', dot: 'bg-[#e8554e]', text: 'text-[#c93832]' }
                    : wh.status === 'LOW_STOCK'
                      ? { label: 'Low Stock', dot: 'bg-[#e6b835]', text: 'text-[#9e7408]' }
                      : { label: 'Healthy', dot: 'bg-[#42b862]', text: 'text-[#247a3f]' };

                return (
                  <div
                    key={`card-${wh.id}`}
                    className="p-4 rounded-[18px] rm-liquid-card space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#141619] truncate">
                          {wh.name}
                        </div>
                        <div className="text-[10.5px] font-mono-num text-[#5c636a] truncate">
                          {wh.id} · {wh.region}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[10.5px] font-mono-num font-semibold shrink-0 ${statusStyle.text}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} />
                        {statusStyle.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {SUPPLY_KEYS.map((key) => {
                        const total = wh.stock[key];
                        const cap = Math.max(1, wh.capacity[key]);
                        const pct = Math.min(100, Math.round((total / cap) * 100));
                        const isLow = pct < 25;
                        const step = ADJUST_STEPS[key];

                        return (
                          <div
                            key={key}
                            className="p-2 rounded-[11px] bg-[#eff1f3] border border-black/5"
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px] text-[#6c7278]">
                              <span className="truncate">{SUPPLY_META[key].short}</span>
                              <span className="font-mono-num">{pct}%</span>
                            </div>
                            <div className="mt-0.5 text-[12px] font-mono-num font-semibold text-[#141619]">
                              {total.toLocaleString()}{' '}
                              <span className="text-[9.5px] font-normal text-[#6c7278]">
                                ({avail[key].toLocaleString()} free)
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-full rounded-full bg-black/8 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  wh.status === 'OFFLINE'
                                    ? 'bg-[#9aa1a7]'
                                    : isLow
                                      ? 'bg-[#e6b835]'
                                      : 'bg-[#0b2cf2]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="mt-1.5 flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isViewer || isBusy || total <= wh.reservedStock[key]}
                                onClick={() => onAdjustStock(wh.id, key, -step)}
                                aria-label={`Decrease ${SUPPLY_META[key].label}`}
                                className="w-6 h-6 rounded-full border border-black/12 bg-white hover:bg-[#141618] hover:text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-30"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isViewer || isBusy}
                                onClick={() => onAdjustStock(wh.id, key, step)}
                                aria-label={`Increase ${SUPPLY_META[key].label}`}
                                className="w-6 h-6 rounded-full border border-black/12 bg-white hover:bg-[#141618] hover:text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-30"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-black/6">
                      <span className="text-[10.5px] font-mono-num text-[#6c7278]">
                        Updated {formatShortTime(wh.lastUpdated)}
                      </span>
                      <button
                        type="button"
                        disabled={isViewer || isBusy}
                        onClick={() => onToggleWarehouse(wh.id)}
                        className={`h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-35 ${
                          wh.status === 'OFFLINE'
                            ? 'bg-[#42b862] text-white hover:bg-[#359e52]'
                            : 'bg-[#141618] text-white hover:bg-[#e8554e]'
                        }`}
                      >
                        <Power className="w-3 h-3" />
                        <span>{wh.status === 'OFFLINE' ? 'Restore' : 'Take Offline'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Full Data Table (lg+) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/8 text-[11px] font-medium text-[#6c7278]">
                    <th className="py-3 px-5">Warehouse</th>
                    <th className="py-3 px-4">Region</th>
                    <th className="py-3 px-4">Availability</th>
                    {SUPPLY_KEYS.map((key) => (
                      <th key={key} className="py-3 px-4">
                        {SUPPLY_META[key].label}
                      </th>
                    ))}
                    <th className="py-3 px-4">Updated</th>
                    <th className="py-3 px-5 text-right">Status Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {warehouses.map((wh, whIndex) => {
                    const avail = getAvailableStock(wh);
                    const statusStyle =
                      wh.status === 'OFFLINE'
                        ? { label: 'Unavailable', dot: 'bg-[#e8554e]', text: 'text-[#c93832]' }
                        : wh.status === 'LOW_STOCK'
                          ? { label: 'Low Stock', dot: 'bg-[#e6b835]', text: 'text-[#9e7408]' }
                          : { label: 'Healthy', dot: 'bg-[#42b862]', text: 'text-[#247a3f]' };

                    return (
                      <tr key={wh.id} className="hover:bg-white/65 transition-colors align-top">
                        <td className="py-3.5 px-5">
                          <div className="text-[13.5px] font-semibold text-[#141619]">{wh.name}</div>
                          <div className="text-[10.5px] font-mono-num text-[#6c7278]">{wh.id}</div>
                        </td>
                        <td className="py-3.5 px-4 text-[12px] text-[#555c62] whitespace-nowrap">
                          {wh.region}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${statusStyle.text}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${statusStyle.dot}`} />
                            {statusStyle.label}
                          </span>
                        </td>

                        {SUPPLY_KEYS.map((key) => {
                          const total = wh.stock[key];
                          const cap = Math.max(1, wh.capacity[key]);
                          const pct = Math.min(100, Math.round((total / cap) * 100));
                          const isLow = pct < 25;
                          const step = ADJUST_STEPS[key];

                          return (
                            <td key={key} className="py-3.5 px-4 min-w-[138px]">
                              <div className="flex items-baseline justify-between gap-2">
                                <span
                                  className={`text-[12.5px] font-mono-num font-semibold ${
                                    isLow ? 'text-[#b57f06]' : 'text-[#141619]'
                                  }`}
                                >
                                  {total.toLocaleString()}
                                </span>
                                <span className="text-[9.5px] font-mono-num text-[#6c7278]">
                                  {avail[key].toLocaleString()} free
                                </span>
                              </div>
                              <div className="mt-1.5 h-1 w-full rounded-full bg-black/8 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    wh.status === 'OFFLINE'
                                      ? 'bg-[#9aa1a7]'
                                      : isLow
                                        ? 'bg-[#e6b835]'
                                        : 'bg-[#0b2cf2]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="mt-1.5 flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isViewer || isBusy || total <= wh.reservedStock[key]}
                                  onClick={() => onAdjustStock(wh.id, key, -step)}
                                  title={`Decrease by ${step}`}
                                  className="w-5 h-5 rounded-full border border-black/12 bg-white hover:bg-[#141618] hover:text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-30 transition-colors"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isViewer || isBusy}
                                  onClick={() => onAdjustStock(wh.id, key, step)}
                                  title={`Increase by ${step}`}
                                  className="w-5 h-5 rounded-full border border-black/12 bg-white hover:bg-[#141618] hover:text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-30 transition-colors"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                                <span className="ml-1 text-[9.5px] font-mono-num text-[#6c7278]">
                                  {pct}%
                                </span>
                              </div>
                            </td>
                          );
                        })}

                        <td className="py-3.5 px-4 text-[11px] font-mono-num text-[#6c7278] whitespace-nowrap">
                          {formatShortTime(wh.lastUpdated)}
                        </td>

                        <td
                          data-guide-id={whIndex === 0 ? 'inventory-stock-controls' : undefined}
                          className="py-3.5 px-5 text-right whitespace-nowrap"
                        >
                          <button
                            type="button"
                            disabled={isViewer || isBusy}
                            onClick={() => onToggleWarehouse(wh.id)}
                            className={`h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-35 ${
                              wh.status === 'OFFLINE'
                                ? 'bg-[#42b862] text-white hover:bg-[#359e52]'
                                : 'bg-[#141618] text-white hover:bg-[#e8554e]'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            <span>{wh.status === 'OFFLINE' ? 'Restore' : 'Take Offline'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Bottom Split: Camp Unmet Demand + Create Emergency Relief Order */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 rounded-[24px] rm-liquid-surface p-5 space-y-3.5">
              <div>
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold">
                  {activeRegionName} · Real Relief Sites ({camps.length})
                </div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#141619]">
                  Relief Camps & Shelters
                </h2>
              </div>

              {camps.length === 0 ? (
                <div className="p-6 rounded-[18px] rm-liquid-card text-center text-[12.5px] text-[#5c636a]">
                  No relief camps discovered yet for {activeRegionName}. Click any OpenStreetMap shelter pin on the map to activate it in Firestore.
                </div>
              ) : (
                <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                  {camps.map((camp) => (
                    <div
                      key={camp.id}
                      className="p-4 rounded-[18px] rm-liquid-card"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#141619] truncate">
                            {camp.name}
                          </div>
                          <div className="text-[11px] font-mono-num text-[#5c636a] truncate mt-0.5">
                            {camp.sector}
                            {camp.population > 0
                              ? ` · ${camp.population.toLocaleString()} sheltered`
                              : ' · Live OSM site'}
                          </div>
                        </div>
                        <span
                          className={`font-mono-num text-[10px] font-bold shrink-0 ${
                            camp.priority === 'CRITICAL'
                              ? 'text-[#d9443d]'
                              : camp.priority === 'HIGH'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {camp.priority}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {SUPPLY_KEYS.map((key) => (
                          <div
                            key={key}
                            className="p-2.5 rounded-[12px] bg-white/55 border border-black/[0.06]"
                          >
                            <div className="text-[10px] text-[#5c636a]">{SUPPLY_META[key].short}</div>
                            <div className="text-[13px] font-mono-num font-semibold text-[#141619] mt-0.5">
                              {camp.unmetDemand[key].toLocaleString()}{' '}
                              <span className="text-[10px] font-normal text-[#5c636a]">
                                {SUPPLY_META[key].unit}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Emergency Relief Order Form (Liquid Frosted Glass + Royal Cobalt CTA) */}
            <section data-guide-id="inventory-order-form" className="lg:col-span-5 rounded-[24px] rm-liquid-surface p-5">
              <div>
                <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold">
                  4-Agent Autonomous Dispatch
                </div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#141619]">
                  {t.createOrderTitle === 'CREATE EMERGENCY RELIEF ORDER'
                    ? 'Create Emergency Relief Order'
                    : t.createOrderTitle}
                </h2>
                <p className="mt-0.5 text-[12px] text-[#5c636a]">
                  Matches best regional hub & computes a safe OpenStreetMap detour for approval.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Destination Camp
                    </span>
                    <select
                      value={campId}
                      onChange={(e) => setCampId(e.target.value)}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[12.5px]"
                    >
                      {camps.length === 0 ? (
                        <option value="">{activeRegionName} Relief Zone</option>
                      ) : (
                        camps.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))
                      )}
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Priority
                    </span>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as CampPriority)}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[12.5px] font-mono-num"
                    >
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="MODERATE">MODERATE</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Medical Kits
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={medicalKits}
                      onChange={(e) => setMedicalKits(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[13px] font-mono-num"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Drinking Water (L)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={25000}
                      step={100}
                      value={drinkingWaterL}
                      onChange={(e) => setDrinkingWaterL(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[13px] font-mono-num"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Food Packs
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={20}
                      value={foodPacks}
                      onChange={(e) => setFoodPacks(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[13px] font-mono-num"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                      Power Generators
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={powerGenerators}
                      onChange={(e) => setPowerGenerators(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[13px] font-mono-num"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="block text-[11px] font-medium text-[#5c636a] mb-1">
                    Field Notes (Optional)
                  </span>
                  <input
                    type="text"
                    maxLength={240}
                    placeholder="e.g., Cold-chain insulin priority; north gate staging"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full h-10 px-3 rounded-[12px] rm-liquid-input text-[12.5px]"
                  />
                </label>

                {formError && (
                  <div className="px-3 py-2 rounded-[12px] bg-red-500/12 border border-red-500/25 text-[11.5px] text-red-800">
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full min-h-[44px] h-11 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(11,44,242,0.28)] transition-all cursor-pointer disabled:opacity-45"
                >
                  <Send className="w-4 h-4" />
                  <span>{t.submitOrder}</span>
                </button>
              </form>
            </section>
          </div>
        </div>
      </div>
    );
  },
);

InventoryPanel.displayName = 'InventoryPanel';
