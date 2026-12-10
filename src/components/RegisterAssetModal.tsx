import React, { useEffect, useState } from 'react';
import { Crosshair, Loader2, Plus, Tent, Truck, Warehouse as WarehouseIcon, X } from 'lucide-react';
import type { FirebaseUserProfile, OperationalRegion } from '../types/live.ts';

type AssetKind = 'WAREHOUSE' | 'CAMP' | 'TRUCK';

interface RegisterAssetModalProps {
  open: boolean;
  activeRegion: OperationalRegion;
  liveGpsCoords?: [number, number] | null;
  userProfile: FirebaseUserProfile | null;
  onClose: () => void;
  onSignIn: () => void;
  onAcquireGps?: () => Promise<[number, number] | null>;
  onCreateWarehouse: (data: {
    name: string;
    latitude: number;
    longitude: number;
    medicalKits: number;
    drinkingWaterL: number;
    foodPacks: number;
    powerGenerators: number;
  }) => Promise<void>;
  onCreateCamp: (data: {
    name: string;
    sector: string;
    latitude: number;
    longitude: number;
    population: number;
    priority: 'CRITICAL' | 'HIGH' | 'MODERATE';
    unmetMedicalKits: number;
    unmetDrinkingWaterL: number;
    unmetFoodPacks: number;
    unmetPowerGenerators: number;
  }) => Promise<void>;
  onCreateTruck: (data: {
    callsign: string;
    registrationLabel: string;
    latitude: number;
    longitude: number;
  }) => Promise<void>;
}

export const RegisterAssetModal: React.FC<RegisterAssetModalProps> = ({
  open,
  activeRegion,
  liveGpsCoords,
  userProfile,
  onClose,
  onSignIn,
  onAcquireGps,
  onCreateWarehouse,
  onCreateCamp,
  onCreateTruck,
}) => {
  const [kind, setKind] = useState<AssetKind>('WAREHOUSE');
  const [name, setName] = useState('');
  const [subLabel, setSubLabel] = useState('');
  const [lat, setLat] = useState(liveGpsCoords?.[0] ?? activeRegion.latitude);
  const [lng, setLng] = useState(liveGpsCoords?.[1] ?? activeRegion.longitude);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [med, setMed] = useState(180);
  const [water, setWater] = useState(5000);
  const [food, setFood] = useState(650);
  const [gen, setGen] = useState(5);
  const [population, setPopulation] = useState(850);
  const [priority, setPriority] = useState<'CRITICAL' | 'HIGH' | 'MODERATE'>('CRITICAL');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (liveGpsCoords) {
      setLat(Number(liveGpsCoords[0].toFixed(5)));
      setLng(Number(liveGpsCoords[1].toFixed(5)));
      return;
    }
    setLat(Number((activeRegion.latitude + (kind === 'CAMP' ? 0.018 : -0.014)).toFixed(5)));
    setLng(Number((activeRegion.longitude + (kind === 'CAMP' ? 0.016 : -0.015)).toFixed(5)));
  }, [activeRegion.id, activeRegion.latitude, activeRegion.longitude, kind, liveGpsCoords]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    setSubmitting(true);
    setError(null);
    try {
      if (kind === 'WAREHOUSE') {
        await onCreateWarehouse({
          name: name.trim() || `${activeRegion.name} Central Relief Depot`,
          latitude: lat,
          longitude: lng,
          medicalKits: med,
          drinkingWaterL: water,
          foodPacks: food,
          powerGenerators: gen,
        });
      } else if (kind === 'CAMP') {
        await onCreateCamp({
          name: name.trim() || `${activeRegion.name} Emergency Shelter`,
          sector: subLabel.trim() || `${activeRegion.name} Zone`,
          latitude: lat,
          longitude: lng,
          population,
          priority,
          unmetMedicalKits: med,
          unmetDrinkingWaterL: water,
          unmetFoodPacks: food,
          unmetPowerGenerators: gen,
        });
      } else {
        await onCreateTruck({
          callsign: name.trim() || `Unit ${activeRegion.name.slice(0, 3).toUpperCase()}-01`,
          registrationLabel: subLabel.trim() || 'EMRG-FLEET',
          latitude: lat,
          longitude: lng,
        });
      }
      setName('');
      setSubLabel('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save asset to Firestore.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 rm-liquid-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Register Operational Regional Asset"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] max-h-[90dvh] rounded-[26px] rm-liquid-surface flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 rm-liquid-header flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#0b2cf2] font-semibold truncate">
              Firestore Live Asset · {activeRegion.name}
            </div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#141619] truncate">
              Register Regional Relief Asset
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Register Asset Modal"
            className="w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#141619] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 pb-6 space-y-4">
          {!userProfile ? (
            <div className="p-4 rounded-[18px] bg-amber-500/[0.09] border border-amber-500/25 text-amber-950 space-y-2.5 text-[12px]">
              <p className="leading-snug">
                Sign in with Google to register real Warehouses, Relief Camps, or Fleet Vehicles in Firestore for <strong>{activeRegion.name}</strong>.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="w-full h-9 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white font-semibold cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-white/55 border border-white/80">
                {(
                  [
                    ['WAREHOUSE', 'Warehouse', WarehouseIcon],
                    ['CAMP', 'Relief Camp', Tent],
                    ['TRUCK', 'Vehicle', Truck],
                  ] as const
                ).map(([val, lbl, Icon]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setKind(val)}
                    className={`py-1.5 rounded-full text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      kind === val ? 'bg-[#0b2cf2] text-white shadow-sm' : 'text-[#4b5258] hover:text-[#141619]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{lbl}</span>
                  </button>
                ))}
              </div>

              <div className="p-4 rounded-[18px] rm-liquid-card space-y-3">
                <label className="block text-[11px] text-[#5c636a]">
                  {kind === 'TRUCK' ? 'Vehicle Callsign' : 'Facility Name'}
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      kind === 'WAREHOUSE'
                        ? `${activeRegion.name} Central Relief Depot`
                        : kind === 'CAMP'
                          ? `${activeRegion.name} Community Relief Shelter`
                          : `Unit ${activeRegion.name.slice(0, 3).toUpperCase()}-01`
                    }
                    className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12.5px]"
                  />
                </label>

                {kind !== 'WAREHOUSE' && (
                  <label className="block text-[11px] text-[#5c636a]">
                    {kind === 'CAMP' ? 'District / Sector' : 'Registration Plate / Unit Tag'}
                    <input
                      type="text"
                      value={subLabel}
                      onChange={(e) => setSubLabel(e.target.value)}
                      placeholder={kind === 'CAMP' ? `${activeRegion.name} North` : 'EMRG-UNIT-108'}
                      className="mt-1 w-full h-9 px-3 rounded-[11px] rm-liquid-input text-[12.5px]"
                    />
                  </label>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#5c636a]">Coordinates</span>
                    {onAcquireGps && (
                      <button
                        type="button"
                        disabled={gpsBusy}
                        onClick={async () => {
                          setGpsBusy(true);
                          setError(null);
                          try {
                            const coords = await onAcquireGps();
                            if (coords) {
                              setLat(Number(coords[0].toFixed(5)));
                              setLng(Number(coords[1].toFixed(5)));
                            }
                          } finally {
                            setGpsBusy(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#0b2cf2]/10 hover:bg-[#0b2cf2]/18 text-[#0b2cf2] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {gpsBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Crosshair className="w-3 h-3" />
                        )}
                        <span>Use My GPS</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-[11px] text-[#5c636a]">
                      Latitude
                      <input
                        type="number"
                        step="0.0001"
                        required
                        value={lat}
                        onChange={(e) => setLat(Number(e.target.value))}
                        className="mt-1 w-full h-9 px-2.5 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label className="text-[11px] text-[#5c636a]">
                      Longitude
                      <input
                        type="number"
                        step="0.0001"
                        required
                        value={lng}
                        onChange={(e) => setLng(Number(e.target.value))}
                        className="mt-1 w-full h-9 px-2.5 rounded-[11px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                  </div>
                </div>

                {kind !== 'TRUCK' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-[10.5px] text-[#5c636a]">
                      {kind === 'WAREHOUSE' ? 'Medical Kits Stock' : 'Unmet Medical Kits'}
                      <input
                        type="number"
                        min={0}
                        value={med}
                        onChange={(e) => setMed(Number(e.target.value))}
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label className="text-[10.5px] text-[#5c636a]">
                      {kind === 'WAREHOUSE' ? 'Drinking Water (L)' : 'Unmet Water (L)'}
                      <input
                        type="number"
                        min={0}
                        value={water}
                        onChange={(e) => setWater(Number(e.target.value))}
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label className="text-[10.5px] text-[#5c636a]">
                      {kind === 'WAREHOUSE' ? 'Food Packs' : 'Unmet Food Packs'}
                      <input
                        type="number"
                        min={0}
                        value={food}
                        onChange={(e) => setFood(Number(e.target.value))}
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label className="text-[10.5px] text-[#5c636a]">
                      {kind === 'WAREHOUSE' ? 'Generators' : 'Unmet Generators'}
                      <input
                        type="number"
                        min={0}
                        value={gen}
                        onChange={(e) => setGen(Number(e.target.value))}
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                  </div>
                )}

                {kind === 'CAMP' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-[10.5px] text-[#5c636a]">
                      Sheltered Population
                      <input
                        type="number"
                        min={0}
                        value={population}
                        onChange={(e) => setPopulation(Number(e.target.value))}
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input font-mono-num text-[12px]"
                      />
                    </label>
                    <label className="text-[10.5px] text-[#5c636a]">
                      Priority
                      <select
                        value={priority}
                        onChange={(e) =>
                          setPriority(e.target.value as 'CRITICAL' | 'HIGH' | 'MODERATE')
                        }
                        className="mt-0.5 w-full h-8 px-2.5 rounded-[10px] rm-liquid-input text-[12px]"
                      >
                        <option value="CRITICAL">CRITICAL</option>
                        <option value="HIGH">HIGH</option>
                        <option value="MODERATE">MODERATE</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>

              {error && (
                <div className="p-2.5 rounded-[12px] bg-red-500/12 border border-red-500/25 text-red-800 text-[11.5px] break-words">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span className="truncate">Save to Firestore ({activeRegion.name})</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
