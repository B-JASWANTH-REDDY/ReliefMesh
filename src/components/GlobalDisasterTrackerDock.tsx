import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Globe,
  Hospital,
  Loader2,
  MapPin,
  Navigation,
  PlusCircle,
  Printer,
  Radio,
  ShieldCheck,
  Tent,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { LatLngTuple } from '../types/domain.ts';
import type {
  CampAvailableSupplies,
  CampCapacityStatus,
  CrowdsourcedReliefCamp,
  DisasterCategory,
  GlobalDisasterFeature,
  GlobalShelterFeature,
  OsrmRouteResult,
} from '../types/live.ts';
import type { SafeCampCandidate } from '../services/liveProviders.ts';

export const ALL_DISASTER_CATEGORIES: {
  id: DisasterCategory;
  label: string;
  shortLabel: string;
  colorClass: string;
  dotColor: string;
}[] = [
  {
    id: 'earthquake',
    label: 'Earthquakes',
    shortLabel: 'Quakes',
    colorClass: 'border-amber-600/45 bg-amber-500/18 text-amber-950',
    dotColor: '#d97706',
  },
  {
    id: 'wildfire',
    label: 'Wildfires',
    shortLabel: 'Fires',
    colorClass: 'border-orange-600/45 bg-orange-500/18 text-orange-950',
    dotColor: '#ea580c',
  },
  {
    id: 'storm',
    label: 'Cyclones & Storms',
    shortLabel: 'Storms',
    colorClass: 'border-sky-600/45 bg-sky-500/18 text-sky-950',
    dotColor: '#0284c7',
  },
  {
    id: 'flood',
    label: 'Floods',
    shortLabel: 'Floods',
    colorClass: 'border-blue-600/45 bg-blue-500/18 text-blue-950',
    dotColor: '#2563eb',
  },
  {
    id: 'volcano',
    label: 'Volcanoes',
    shortLabel: 'Volcanoes',
    colorClass: 'border-rose-600/45 bg-rose-500/18 text-rose-950',
    dotColor: '#e11d48',
  },
  {
    id: 'tsunami',
    label: 'Tsunamis',
    shortLabel: 'Tsunamis',
    colorClass: 'border-cyan-600/45 bg-cyan-500/18 text-cyan-950',
    dotColor: '#0891b2',
  },
  {
    id: 'drought',
    label: 'Droughts',
    shortLabel: 'Droughts',
    colorClass: 'border-yellow-600/45 bg-yellow-500/20 text-yellow-950',
    dotColor: '#ca8a04',
  },
];

interface GlobalDisasterTrackerDockProps {
  disasters: GlobalDisasterFeature[];
  shelters: GlobalShelterFeature[];
  volunteerCamps: CrowdsourcedReliefCamp[];
  enabledCategories: Record<DisasterCategory, boolean>;
  onToggleCategory: (category: DisasterCategory) => void;
  showOsmShelters: boolean;
  onToggleOsmShelters: () => void;
  showOsmHospitals: boolean;
  onToggleOsmHospitals: () => void;
  showVolunteerCamps: boolean;
  onToggleVolunteerCamps: () => void;
  onFindNearestSafeCamp: () => void;
  isRoutingSafeCamp: boolean;
  safeCampTarget: SafeCampCandidate | null;
  safeCampRoute: OsrmRouteResult | null;
  safeCampNotice: string | null;
  onOpenEvacuationWaypoints: () => void;
  onCreateVolunteerCamp: (payload: {
    name: string;
    country: string;
    region: string;
    coordinates: LatLngTuple;
    capacityStatus: CampCapacityStatus;
    supplies: CampAvailableSupplies;
    reportedBy: string;
    contactOrNote?: string;
  }) => Promise<void>;
  activeCenterCoords: LatLngTuple;
  activeRegionName: string;
  activeCountryName: string;
  lastPolledAt?: string;
}

export const GlobalDisasterTrackerDock: React.FC<GlobalDisasterTrackerDockProps> = ({
  disasters,
  shelters,
  volunteerCamps,
  enabledCategories,
  onToggleCategory,
  showOsmShelters,
  onToggleOsmShelters,
  showOsmHospitals,
  onToggleOsmHospitals,
  showVolunteerCamps,
  onToggleVolunteerCamps,
  onFindNearestSafeCamp,
  isRoutingSafeCamp,
  safeCampTarget,
  safeCampRoute,
  safeCampNotice,
  onOpenEvacuationWaypoints,
  onCreateVolunteerCamp,
  activeCenterCoords,
  activeRegionName,
  activeCountryName,
  lastPolledAt,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [campName, setCampName] = useState('');
  const [campCountry, setCampCountry] = useState(activeCountryName || 'Global');
  const [campRegion, setCampRegion] = useState(activeRegionName || 'Field Sector');
  const [campLat, setCampLat] = useState(activeCenterCoords[0].toFixed(5));
  const [campLng, setCampLng] = useState(activeCenterCoords[1].toFixed(5));
  const [capacityStatus, setCapacityStatus] = useState<CampCapacityStatus>('open');
  const [supplies, setSupplies] = useState<CampAvailableSupplies>({
    water: true,
    food: true,
    medical: true,
    power: false,
  });
  const [reportedBy, setReportedBy] = useState('Field Volunteer Responder');
  const [contactOrNote, setContactOrNote] = useState('');
  const [submittingCamp, setSubmittingCamp] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of disasters) {
      const cat = d.properties.category;
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [disasters]);

  const osmShelterCount = React.useMemo(
    () => shelters.filter((s) => s.properties.category !== 'hospital').length,
    [shelters],
  );
  const osmHospitalCount = React.useMemo(
    () => shelters.filter((s) => s.properties.category === 'hospital').length,
    [shelters],
  );

  const openReportForm = () => {
    setCampCountry(activeCountryName || 'Global');
    setCampRegion(activeRegionName || 'Field Sector');
    setCampLat(activeCenterCoords[0].toFixed(5));
    setCampLng(activeCenterCoords[1].toFixed(5));
    setSubmitError(null);
    setShowReportModal(true);
  };

  const handleUseBrowserGpsForCamp = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCampLat(pos.coords.latitude.toFixed(5));
        setCampLng(pos.coords.longitude.toFixed(5));
      },
      () => {
        // Keep active center coordinates if denied
      },
      { enableHighAccuracy: true, timeout: 5000 },
    );
  };

  const handleSubmitVolunteerCamp = async (e: React.FormEvent) => {
    e.preventDefault();
    const latNum = Number(campLat);
    const lngNum = Number(campLng);
    if (!campName.trim() || !Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setSubmitError('Please provide a valid camp name and WGS-84 coordinates.');
      return;
    }

    setSubmittingCamp(true);
    setSubmitError(null);
    try {
      await onCreateVolunteerCamp({
        name: campName.trim(),
        country: campCountry.trim() || 'Global',
        region: campRegion.trim() || 'Field Sector',
        coordinates: [latNum, lngNum],
        capacityStatus,
        supplies,
        reportedBy: reportedBy.trim() || 'Field Responder',
        contactOrNote: contactOrNote.trim() || undefined,
      });
      setCampName('');
      setContactOrNote('');
      setShowReportModal(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to pin volunteer camp.');
    } finally {
      setSubmittingCamp(false);
    }
  };

  const getCategoryIcon = (cat: DisasterCategory) => {
    switch (cat) {
      case 'wildfire':
      case 'volcano':
        return <Flame className="h-3 w-3" />;
      case 'storm':
        return <Wind className="h-3 w-3" />;
      case 'flood':
      case 'tsunami':
        return <Waves className="h-3 w-3" />;
      default:
        return <AlertTriangle className="h-3 w-3" />;
    }
  };

  const reportModalNode =
    showReportModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center rm-liquid-backdrop p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pin Live Volunteer Relief Camp"
            onClick={() => setShowReportModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="rm-liquid-surface flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] text-[#141619] shadow-2xl"
            >
              <div className="rm-liquid-header flex items-center justify-between px-5 py-3.5 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-600/35 text-amber-800 shrink-0">
                    <Tent className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-[14px] font-semibold text-[#141619]">
                      Pin Live Volunteer Relief Camp
                    </h3>
                    <p className="text-[11px] text-[#5c636a]">
                      Global crowdsourced shelter reporting with community verification
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  aria-label="Close modal"
                  className="rounded-lg rm-liquid-card p-1.5 text-[#5c636a] transition hover:bg-white hover:text-[#141619] cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                onSubmit={(e) => void handleSubmitVolunteerCamp(e)}
                className="flex-1 overflow-y-auto space-y-3.5 p-5 text-xs"
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                    Relief Camp / Shelter Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={campName}
                    onChange={(e) => setCampName(e.target.value)}
                    placeholder="e.g., St. Mary High Ground Evacuation Center"
                    className="w-full rounded-xl rm-liquid-input px-3 py-2 text-xs text-[#141619] placeholder:text-[#6c7278] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                      Country *
                    </label>
                    <input
                      type="text"
                      required
                      value={campCountry}
                      onChange={(e) => setCampCountry(e.target.value)}
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 text-xs text-[#141619] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                      Region / City *
                    </label>
                    <input
                      type="text"
                      required
                      value={campRegion}
                      onChange={(e) => setCampRegion(e.target.value)}
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 text-xs text-[#141619] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-[#141619]">
                      GPS Coordinates (Latitude / Longitude) *
                    </label>
                    <button
                      type="button"
                      onClick={handleUseBrowserGpsForCamp}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0b2cf2] hover:underline cursor-pointer"
                    >
                      <MapPin className="h-3 w-3" />
                      Use My Live GPS
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      step="any"
                      required
                      value={campLat}
                      onChange={(e) => setCampLat(e.target.value)}
                      placeholder="Latitude"
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 font-mono-num text-xs text-[#141619] focus:outline-none"
                    />
                    <input
                      type="number"
                      step="any"
                      required
                      value={campLng}
                      onChange={(e) => setCampLng(e.target.value)}
                      placeholder="Longitude"
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 font-mono-num text-xs text-[#141619] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                    Camp Capacity Status *
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'open', label: 'Open / Receiving' },
                        { id: 'urgent_needs', label: 'Urgent Needs' },
                        { id: 'full', label: 'At Full Capacity' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCapacityStatus(opt.id)}
                        className={`rounded-xl border px-2.5 py-2 text-[11px] font-semibold cursor-pointer transition ${
                          capacityStatus === opt.id
                            ? 'border-[#2f8f53] bg-[#2f8f53] text-white'
                            : 'border-black/10 bg-white/60 text-[#4b5258] hover:bg-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                    Available On-Site Supplies
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { key: 'water', label: 'Drinking Water' },
                        { key: 'food', label: 'Food Rations' },
                        { key: 'medical', label: 'Medical Aid' },
                        { key: 'power', label: 'Generator Power' },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                          supplies[item.key]
                            ? 'border-[#0b2cf2]/40 bg-[#0b2cf2]/10 text-[#0b2cf2]'
                            : 'border-black/10 bg-white/50 text-[#5c636a]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={supplies[item.key]}
                          onChange={(e) =>
                            setSupplies((prev) => ({ ...prev, [item.key]: e.target.checked }))
                          }
                          className="rounded accent-[#0b2cf2]"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                      Reported By
                    </label>
                    <input
                      type="text"
                      value={reportedBy}
                      onChange={(e) => setReportedBy(e.target.value)}
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 text-xs text-[#141619] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#141619]">
                      Field Note / Contact Info
                    </label>
                    <input
                      type="text"
                      value={contactOrNote}
                      onChange={(e) => setContactOrNote(e.target.value)}
                      placeholder="VHF Ch 16 / Intake Gate B"
                      className="w-full rounded-xl rm-liquid-input px-3 py-2 text-xs text-[#141619] placeholder:text-[#6c7278] focus:outline-none"
                    />
                  </div>
                </div>

                {submitError && (
                  <div className="rounded-xl border border-[#e8554e]/40 bg-[#e8554e]/12 px-3 py-2 text-xs font-medium text-[#991b1b]">
                    {submitError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/8">
                  <button
                    type="button"
                    onClick={() => setShowReportModal(false)}
                    className="rounded-xl rm-liquid-card px-4 py-2 text-xs font-semibold text-[#4b5258] transition hover:bg-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingCamp}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2f8f53] hover:bg-[#267a45] px-4 py-2 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50"
                  >
                    {submittingCamp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Pin Live Relief Camp
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <aside aria-label="Global Disaster & Safe Camp Mesh" data-guide-id="global-disaster-dock" className="pointer-events-auto">
        <div
          className={`rounded-[20px] rm-liquid-surface text-[#141619] transition-all duration-200 ${
            expanded ? 'w-[min(90vw,312px)] p-3' : 'w-[224px] sm:w-[244px] p-2.5'
          }`}
        >
          {/* Compact Top Header Row */}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            title="Toggle global disaster feeds and OSM shelter layer filters"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#2f8f53] shrink-0" />
              <Globe className="w-3.5 h-3.5 text-[#0b2cf2] shrink-0" />
              <span className="text-[11.5px] font-semibold text-[#141619] truncate">
                Global Disaster Mesh
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-1.5 py-0.5 rounded-full bg-[#0b2cf2]/10 text-[#0b2cf2] font-mono-num text-[9.5px] font-bold">
                {disasters.length}
              </span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#5c636a]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#5c636a]" />
              )}
            </div>
          </button>

          {/* Primary Action Buttons */}
          <div className="mt-2 space-y-1.5">
            <button
              type="button"
              data-guide-id="find-nearest-safe-camp"
              onClick={onFindNearestSafeCamp}
              disabled={isRoutingSafeCamp}
              className="w-full h-7.5 px-2.5 rounded-[11px] bg-[#2f8f53] hover:bg-[#267a45] text-white text-[10.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs disabled:opacity-50"
              title="Locate nearest safe shelter outside all active disaster danger polygons and calculate OSRM driving route"
            >
              {isRoutingSafeCamp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              <span>Find Nearest Safe Camp</span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-guide-id="evacuation-waypoints-button"
                onClick={onOpenEvacuationWaypoints}
                className="h-7 px-2 rounded-[10px] rm-liquid-card hover:bg-white text-[#141619] text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                title="Open step-by-step OSRM evacuation waypoints modal for printing and export"
              >
                <Printer className="h-3 w-3 text-[#0b2cf2]" />
                <span>Waypoints</span>
              </button>

              <button
                type="button"
                data-guide-id="pin-volunteer-camp-button"
                onClick={openReportForm}
                className="h-7 px-2 rounded-[10px] rm-liquid-card hover:bg-white text-[#141619] text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                title="Pin a live crowdsourced / volunteer relief camp anywhere in the world"
              >
                <PlusCircle className="h-3 w-3 text-[#d97706]" />
                <span>Pin Camp</span>
              </button>
            </div>
          </div>

          {/* Active Safe Camp OSRM Route Banner */}
          {(safeCampTarget || safeCampNotice) && (
            <div className="mt-2 rounded-[11px] border border-[#2f8f53]/35 bg-[#2f8f53]/12 p-2 text-[10.5px] text-[#141619]">
              {safeCampTarget && safeCampRoute ? (
                <div className="space-y-1.5">
                  <div className="flex items-start gap-1.5">
                    <Navigation className="h-3.5 w-3.5 shrink-0 text-[#2f8f53] mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#141619] truncate">
                        {safeCampTarget.name}
                      </div>
                      <div className="font-mono-num text-[9.5px] font-semibold text-[#1f6b3b]">
                        {safeCampRoute.distanceKm} km · {safeCampRoute.etaMinutes} min OSRM
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenEvacuationWaypoints}
                    className="w-full h-6 px-2 rounded-[8px] bg-[#141619] hover:bg-black text-white font-mono-num text-[9.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Compass className="h-3 w-3" />
                    <span>{safeCampRoute.steps?.length ?? 2} Turn Steps · Print/Export</span>
                  </button>
                </div>
              ) : (
                <span className="text-[#4b5258] leading-snug block">{safeCampNotice}</span>
              )}
            </div>
          )}

          {/* Expandable Global Category & Shelter Toggles (bounded max-h so it never collides with BottomDock) */}
          {expanded && (
            <div className="mt-2 max-h-[min(32vh,200px)] overflow-y-auto space-y-2 border-t border-black/8 pt-2 pr-0.5">
              <div>
                <div className="mb-1 flex items-center justify-between text-[9px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a]">
                  <span>5 Global Feeds · 3m Cache</span>
                  {lastPolledAt && (
                    <span className="text-[8.5px] text-[#5c636a]">
                      {new Date(lastPolledAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {ALL_DISASTER_CATEGORIES.map((cat) => {
                    const active = enabledCategories[cat.id];
                    const count = categoryCounts[cat.id] ?? 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => onToggleCategory(cat.id)}
                        className={`inline-flex items-center gap-1 rounded-[8px] border px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer transition ${
                          active
                            ? cat.colorClass
                            : 'border-black/10 bg-white/50 text-[#5c636a] opacity-65 hover:opacity-100'
                        }`}
                      >
                        {getCategoryIcon(cat.id)}
                        <span>{cat.shortLabel}</span>
                        <span className="font-mono-num text-[9px]">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[9px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a]">
                  OSM Overpass (24h Cache) & Live Camps
                </div>
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={onToggleOsmShelters}
                    className={`w-full flex items-center justify-between rounded-[9px] border px-2 py-1 text-[10px] font-semibold cursor-pointer transition ${
                      showOsmShelters
                        ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-950'
                        : 'border-black/10 bg-white/50 text-[#5c636a]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Tent className="h-3 w-3 text-[#2f8f53]" />
                      <span>OSM Shelters & Refugee Sites</span>
                    </span>
                    <span className="font-mono-num text-[9.5px]">{osmShelterCount}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleOsmHospitals}
                    className={`w-full flex items-center justify-between rounded-[9px] border px-2 py-1 text-[10px] font-semibold cursor-pointer transition ${
                      showOsmHospitals
                        ? 'border-rose-600/40 bg-rose-500/15 text-rose-950'
                        : 'border-black/10 bg-white/50 text-[#5c636a]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Hospital className="h-3 w-3 text-[#e8554e]" />
                      <span>Emergency Hospitals</span>
                    </span>
                    <span className="font-mono-num text-[9.5px]">{osmHospitalCount}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleVolunteerCamps}
                    className={`w-full flex items-center justify-between rounded-[9px] border px-2 py-1 text-[10px] font-semibold cursor-pointer transition ${
                      showVolunteerCamps
                        ? 'border-amber-600/40 bg-amber-500/15 text-amber-950'
                        : 'border-black/10 bg-white/50 text-[#5c636a]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Radio className="h-3 w-3 text-[#d97706]" />
                      <span>Volunteer Live Camps</span>
                    </span>
                    <span className="font-mono-num text-[9.5px]">{volunteerCamps.length}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
      {reportModalNode}
    </>
  );
};
