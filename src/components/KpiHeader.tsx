import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  CloudLightning,
  CloudOff,
  CloudRain,
  Construction,
  Contrast,
  Crosshair,
  Database,
  Globe,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Siren,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
  Wind,
  ZapOff,
} from 'lucide-react';
import { LANGUAGE_OPTIONS, type TranslationSet } from '../i18n/index.ts';
import { reverseGeocodeRegion, searchGlobalRegions } from '../services/liveProviders.ts';
import {
  PRESET_REGIONS,
  type FirebaseSyncStatus,
  type FirebaseUserProfile,
  type OperationalMode,
  type OperationalRegion,
} from '../types/live.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type {
  AppSettings,
  CommandKPIs,
  IncidentType,
  ManualOrderInput,
  OperatorRole,
  OrganisationRecord,
  ReliefCamp,
  SupplyTruck,
  SyncStatus,
  ThreatLevel,
  Warehouse,
  WeatherObservation,
} from '../types/domain.ts';
import type { SelectedMapEntity } from './CommandMap.tsx';

export type QuickDispatchZoneId =
  | 'ZONE_FLOOD_KRISHNA'
  | 'ZONE_OUTAGE_CENTRAL'
  | 'ZONE_BRIDGE_VARADHI'
  | 'ZONE_CAMP_PRAKASAM'
  | 'ZONE_CAMP_BHAVANI'
  | 'ZONE_CAMP_KANURU';

const QUICK_DISPATCH_ZONES: {
  id: QuickDispatchZoneId;
  shortLabel: string;
  label: string;
  sub: string;
  incident: Exclude<IncidentType, 'MANUAL_DISPATCH'> | 'MANUAL_DISPATCH';
  campId?: string;
}[] = [
  {
    id: 'ZONE_FLOOD_KRISHNA',
    shortLabel: 'Krishna Flood',
    label: 'Krishna North Bank (Flash Flood)',
    sub: 'Blocks Bandar Rd · Reroutes Unit Alpha-01',
    incident: 'FLASH_FLOOD',
  },
  {
    id: 'ZONE_OUTAGE_CENTRAL',
    shortLabel: 'Central Hub',
    label: 'Benz Circle Depot (Power Outage)',
    sub: 'Fails over to backup regional warehouse',
    incident: 'WAREHOUSE_OUTAGE',
  },
  {
    id: 'ZONE_BRIDGE_VARADHI',
    shortLabel: 'Varadhi Bridge',
    label: 'Kanaka Durga Varadhi (Bridge Closure)',
    sub: 'Severs NH-16 span · Computes safe detour',
    incident: 'BRIDGE_COLLAPSE',
  },
  {
    id: 'ZONE_CAMP_PRAKASAM',
    shortLabel: 'Prakasam Camp',
    label: 'Prakasam Barrage Evacuation Camp',
    sub: 'Emergency surge: 80 Med · 2,000L Water · 2 Gen',
    incident: 'MANUAL_DISPATCH',
    campId: 'CAMP-PRAKASAM',
  },
  {
    id: 'ZONE_CAMP_BHAVANI',
    shortLabel: 'Bhavanipuram',
    label: 'Bhavanipuram Flood Shelter',
    sub: 'Emergency surge: 60 Med · 1,500L Water · 2 Gen',
    incident: 'MANUAL_DISPATCH',
    campId: 'CAMP-BHAVANI',
  },
  {
    id: 'ZONE_CAMP_KANURU',
    shortLabel: 'Kanuru Camp',
    label: 'Kanuru Community Relief Camp',
    sub: 'Emergency surge: 40 Med · 1,200L Water · 1 Gen',
    incident: 'MANUAL_DISPATCH',
    campId: 'CAMP-KANURU',
  },
];

interface KpiHeaderProps {
  kpis: CommandKPIs;
  settings: AppSettings;
  operationalMode: OperationalMode;
  activeRegion: OperationalRegion;
  firebaseSyncStatus: FirebaseSyncStatus;
  userProfile: FirebaseUserProfile | null;
  signingIn: boolean;
  liveIncidentsCount: number;
  regionalAlertsCount: number;
  discoveredFacilitiesCount: number;
  hasGeminiKey: boolean;
  isBusy: boolean;
  onlineWarehousesCount: number;
  pendingOrdersCount: number;
  weather: WeatherObservation | undefined;
  weatherLoading: boolean;
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  organisations?: OrganisationRecord[];
  syncStatus: SyncStatus;
  offlineQueueCount: number;
  voiceListening: boolean;
  gpsLocating?: boolean;
  gpsError?: string | null;
  t: TranslationSet;
  onSelectRegion: (region: OperationalRegion) => void;
  onLocateMyGps?: () => Promise<void>;
  onChangeOperationalMode: (mode: OperationalMode) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenIncidentsDrawer: () => void;
  onOpenRegisterAsset: () => void;
  onRunLiveRegionCoordination: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onReset: () => void;
  onTriggerDisaster: (incident: Exclude<IncidentType, 'MANUAL_DISPATCH'>) => void;
  onQuickDispatchOrder: (input: ManualOrderInput) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onOpenDriverPreview: () => void;
  onOpenOpsHub: () => void;
  onToggleVoiceDispatch: () => void;
}

const THREAT_DOT: Record<ThreatLevel, string> = {
  NOMINAL: 'bg-[#69c964]',
  ELEVATED: 'bg-[#e6c645]',
  SEVERE: 'bg-[#e8554e]',
  CRITICAL: 'bg-[#e8554e]',
};

const ROLES: { value: OperatorRole; label: string }[] = [
  { value: 'PLATFORM_ADMIN', label: 'Platform Admin' },
  { value: 'ORGANISATION_ADMIN', label: 'Org Admin' },
  { value: 'DISPATCHER', label: 'Dispatcher' },
  { value: 'FIELD_OFFICER', label: 'Field Officer' },
  { value: 'SUPPLIER', label: 'Supplier' },
  { value: 'VIEWER', label: 'Viewer (RO)' },
];

export const KpiHeader: React.FC<KpiHeaderProps> = React.memo(
  ({
    kpis,
    settings,
    operationalMode,
    activeRegion,
    firebaseSyncStatus,
    userProfile,
    signingIn,
    liveIncidentsCount,
    regionalAlertsCount,
    discoveredFacilitiesCount,
    hasGeminiKey,
    isBusy,
    onlineWarehousesCount,
    pendingOrdersCount,
    weather,
    weatherLoading,
    warehouses,
    camps,
    trucks,
    organisations,
    syncStatus,
    offlineQueueCount,
    voiceListening,
    gpsLocating: externalGpsLocating,
    gpsError,
    t,
    onSelectRegion,
    onLocateMyGps,
    onChangeOperationalMode,
    onSignIn,
    onSignOut,
    onOpenIncidentsDrawer,
    onOpenRegisterAsset,
    onRunLiveRegionCoordination,
    onUpdateSettings,
    onReset,
    onTriggerDisaster,
    onQuickDispatchOrder,
    onSelectEntity,
    onOpenDriverPreview,
    onOpenOpsHub,
    onToggleVoiceDispatch,
  }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const isLiveMap = location.pathname === '/';
    const isDemo = operationalMode === 'DEMONSTRATION';

    const [openMenu, setOpenMenu] = useState<'settings' | 'telemetry' | 'quickZone' | 'region' | null>(
      null,
    );
    const [selectedZoneId, setSelectedZoneId] = useState<QuickDispatchZoneId>('ZONE_FLOOD_KRISHNA');
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [cityQuery, setCityQuery] = useState('');
    const [cityResults, setCityResults] = useState<OperationalRegion[]>([]);
    const [citySearching, setCitySearching] = useState(false);
    const [localGpsLocating, setLocalGpsLocating] = useState(false);
    const gpsLocating = externalGpsLocating ?? localGpsLocating;
    const headerRef = useRef<HTMLDivElement | null>(null);

    const selectedZone =
      QUICK_DISPATCH_ZONES.find((z) => z.id === selectedZoneId) ?? QUICK_DISPATCH_ZONES[0];

    useEffect(() => {
      const handleOutside = (e: MouseEvent) => {
        if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
          setOpenMenu(null);
          setSearchOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    // Debounced Nominatim Global City Search
    useEffect(() => {
      const q = cityQuery.trim();
      if (q.length < 2) {
        setCityResults([]);
        return;
      }
      const timer = setTimeout(() => {
        setCitySearching(true);
        void searchGlobalRegions(q)
          .then((res) => setCityResults(res.results))
          .catch(() => setCityResults([]))
          .finally(() => setCitySearching(false));
      }, 360);
      return () => clearTimeout(timer);
    }, [cityQuery]);

    const handleLocateMyCity = async () => {
      if (onLocateMyGps) {
        await onLocateMyGps();
        return;
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      setLocalGpsLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void reverseGeocodeRegion(pos.coords.latitude, pos.coords.longitude)
            .then(({ region }) => {
              onSelectRegion(region);
              setOpenMenu(null);
            })
            .finally(() => setLocalGpsLocating(false));
        },
        () => setLocalGpsLocating(false),
        { enableHighAccuracy: false, timeout: 7000 },
      );
    };

    const handleQuickDispatchNow = () => {
      if (isBusy) return;
      setOpenMenu(null);
      if (!isLiveMap) navigate('/');

      if (!isDemo) {
        onRunLiveRegionCoordination();
        return;
      }

      if (selectedZone.incident === 'MANUAL_DISPATCH' && selectedZone.campId) {
        const isCritical = selectedZone.campId === 'CAMP-PRAKASAM';
        onQuickDispatchOrder({
          campId: selectedZone.campId,
          priority: isCritical ? 'CRITICAL' : 'HIGH',
          medicalKits: isCritical ? 80 : 60,
          drinkingWaterL: isCritical ? 2000 : 1500,
          foodPacks: isCritical ? 320 : 220,
          powerGenerators: isCritical ? 2 : 1,
          notes: `Header Quick-Dispatch initiated for ${selectedZone.label}`,
        });
      } else if (selectedZone.incident !== 'MANUAL_DISPATCH') {
        onTriggerDisaster(selectedZone.incident);
      }
    };

    const searchResults = React.useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return [];
      const items: { label: string; sub: string; entity: SelectedMapEntity }[] = [];
      for (const w of warehouses) {
        if (w.name.toLowerCase().includes(q) || w.id.toLowerCase().includes(q)) {
          items.push({ label: w.name, sub: `Warehouse · ${w.status}`, entity: { kind: 'WAREHOUSE', id: w.id } });
        }
      }
      for (const c of camps) {
        if (c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) {
          items.push({ label: c.name, sub: `Camp · ${c.priority}`, entity: { kind: 'CAMP', id: c.id } });
        }
      }
      for (const tr of trucks) {
        if (tr.callsign.toLowerCase().includes(q) || tr.id.toLowerCase().includes(q)) {
          items.push({ label: tr.callsign, sub: `${tr.id} · ${tr.status}`, entity: { kind: 'TRUCK', id: tr.id } });
        }
      }
      return items.slice(0, 6);
    }, [searchQuery, warehouses, camps, trucks]);

    const navTabClass = ({ isActive }: { isActive: boolean }) =>
      `inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full text-[11.5px] sm:text-[12.5px] font-medium transition-all whitespace-nowrap shrink-0 ${
        isActive
          ? 'bg-[#141618] text-white shadow-[0_4px_12px_rgba(0,0,0,0.18)]'
          : 'text-white hover:bg-white/15'
      }`;

    const firebaseBadgeText = isDemo
      ? 'DEMO MODE'
      : !firebaseSyncStatus.authenticated
        ? 'Sign in'
        : firebaseSyncStatus.fromCache
          ? 'Cached'
          : firebaseSyncStatus.connected
            ? 'Firestore Live'
            : 'Offline';

    return (
      <div ref={headerRef} className="pointer-events-none fixed top-0 left-0 right-0 z-30">
        {/* ROW 1: Floating Responsive Top Header Bar */}
        <header className="pt-2.5 sm:pt-3 px-3 sm:px-5 flex items-center justify-between gap-2 w-full max-w-full relative">
          {/* Left: Brand Logo + Mode Indicator */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <NavLink to="/" className="inline-flex items-center gap-1.5 sm:gap-2 text-[#131518]">
              <span className="w-6 h-5 sm:w-7 sm:h-6 flex items-center justify-center shrink-0">
                <svg width="26" height="20" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                  <path
                    d="M4 44.5L20.2 10.2C21.8 6.8 26.6 6.8 28.2 10.2L37.2 29.5L42.8 18.4C44.3 15.5 48.5 15.5 50 18.4L58 44.5C58.7 46.4 57.3 48.2 55.3 48.2H46.1C44.8 48.2 43.7 47.3 43.3 46.1L40.6 36.8L37.6 46.1C37.2 47.3 36.1 48.2 34.8 48.2H24.2C22.6 48.2 21.3 46.9 21.3 45.3V31L14.3 46.1C13.8 47.3 12.6 48.2 11.3 48.2H6.8C4.8 48.2 3.3 46.3 4 44.5Z"
                    fill="#141619"
                  />
                </svg>
              </span>
              <span className="hidden min-[380px]:inline text-[14.5px] sm:text-[16px] font-bold tracking-[-0.03em] text-[#131518] whitespace-nowrap">
                ReliefMesh
              </span>
            </NavLink>

            <button
              type="button"
              onClick={() =>
                onChangeOperationalMode(isDemo ? 'REAL_CONNECTED' : 'DEMONSTRATION')
              }
              title={
                isDemo
                  ? 'Currently in isolated Simulated Demo Mode. Click to return to Real Connected Data.'
                  : 'Currently in Real Connected Mode (live weather, Overpass, GDACS, OSRM, Firestore). Click to try isolated Demo Exercise.'
              }
              className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono-num font-bold tracking-wide cursor-pointer transition-colors border ${
                isDemo
                  ? 'bg-amber-100/95 text-amber-950 border-amber-300'
                  : 'bg-white/90 text-[#141619] border-black/10 hover:bg-white'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isDemo ? 'bg-amber-600' : 'bg-[#2f8f53]'
                }`}
              />
              <span>{isDemo ? 'SIMULATED DEMO' : 'LIVE · REAL DATA'}</span>
            </button>
          </div>

          {/* Center (Tablet & Desktop md+): Floating Frosted Navigation Pill Group */}
          <nav
            aria-label="Primary Navigation"
            className="pointer-events-auto hidden md:inline-flex items-center gap-1 p-1 rounded-full rm-glass-pill shrink-0"
          >
            <NavLink to="/" end data-guide-id="nav-live-map" className={navTabClass}>
              <span>{t.navLive === 'LIVE OPERATIONS' ? 'Live Map' : t.navLive}</span>
            </NavLink>

            <NavLink to="/inventory" data-guide-id="nav-inventory" className={navTabClass}>
              <span>{t.navInventory === 'INVENTORY & SUPPLIERS' ? 'Inventory' : t.navInventory}</span>
              <span className="w-5 h-5 rounded-full bg-white/25 inline-flex items-center justify-center text-[10px] font-mono-num">
                {onlineWarehousesCount}
              </span>
            </NavLink>

            <NavLink to="/orders" data-guide-id="nav-orders" className={navTabClass}>
              <span>{t.navOrders === 'RELIEF ORDERS' ? 'Orders' : t.navOrders}</span>
              <span className="w-5 h-5 rounded-full bg-white/25 inline-flex items-center justify-center text-[10px] font-mono-num">
                {pendingOrdersCount > 0 ? `${pendingOrdersCount}!` : '✓'}
              </span>
            </NavLink>
          </nav>

          {/* Right Controls */}
          <div className="pointer-events-auto flex items-center justify-end gap-1.5 shrink-0 relative">
            {/* Firebase Auth & Firestore Status Pill */}
            {!isDemo && (
              <button
                type="button"
                disabled={signingIn}
                onClick={userProfile ? () => setOpenMenu(openMenu === 'settings' ? null : 'settings') : onSignIn}
                title={
                  userProfile
                    ? `Signed in as ${userProfile.displayName} (${userProfile.role}) · ${firebaseBadgeText}`
                    : 'Sign in with Google to enable real-time Firestore sync & two-device Driver SOS'
                }
                className={`h-[34px] sm:h-[36px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
                  userProfile
                    ? 'rm-glass-pill text-white'
                    : 'bg-[#141618] hover:bg-[#0b2cf2] text-white shadow-md'
                }`}
              >
                {signingIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : userProfile ? (
                  <Database className="w-3.5 h-3.5 text-[#69c964]" />
                ) : (
                  <LogIn className="w-3.5 h-3.5 text-[#dbe846]" />
                )}
                <span className="hidden lg:inline whitespace-nowrap">
                  {userProfile ? firebaseBadgeText : 'Sign in'}
                </span>
              </button>
            )}

            {/* Live SOS & GDACS Alerts Bell Button */}
            <button
              type="button"
              data-guide-id="header-alerts-bell"
              onClick={() => {
                setOpenMenu(null);
                onOpenIncidentsDrawer();
              }}
              title="Open Live Field Driver SOS & GDACS Disaster Alerts"
              aria-label="Live Incidents and Alerts"
              className="h-[34px] sm:h-[36px] px-2.5 rounded-full rm-glass-pill text-white text-[11px] font-mono-num font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 relative"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Alerts</span>
              {(liveIncidentsCount > 0 || regionalAlertsCount > 0) && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#e8554e] text-white text-[9.5px] font-bold">
                  {liveIncidentsCount + regionalAlertsCount}
                </span>
              )}
            </button>

            {/* Operations Hub */}
            <button
              type="button"
              data-guide-id="header-ops-hub-button"
              onClick={() => {
                setOpenMenu(null);
                onOpenOpsHub();
              }}
              title="Open Operations Intelligence Hub & 17-Layer Frontier Stack"
              aria-label="Operations Intelligence Hub"
              className="h-[34px] sm:h-[36px] px-2.5 xl:px-3 rounded-full rm-glass-pill text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 relative"
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline whitespace-nowrap">Ops Hub</span>
              {(offlineQueueCount > 0 || syncStatus === 'OFFLINE') && (
                <span className="w-2 h-2 rounded-full bg-[#e8554e]" />
              )}
            </button>

            {/* Hands-Free Voice Dispatch Mic */}
            <div data-guide-id="header-voice-dispatch" className="hidden sm:inline-flex items-center rounded-full rm-glass-pill overflow-hidden shrink-0">
              <button
                type="button"
                onClick={onToggleVoiceDispatch}
                title="Hands-Free Voice Dispatch"
                aria-label="Hands-Free Voice Dispatch"
                className={`h-[34px] sm:h-[36px] px-2.5 inline-flex items-center justify-center cursor-pointer transition-colors ${
                  voiceListening ? 'bg-[#e8554e] text-white' : 'text-white hover:bg-white/15'
                }`}
              >
                {voiceListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ voiceReadbackMuted: !settings.voiceReadbackMuted })}
                title={settings.voiceReadbackMuted ? 'Unmute Voice Readback' : 'Mute Voice Readback'}
                aria-label="Toggle AI Voice Readback"
                className="h-[34px] sm:h-[36px] px-2 border-l border-white/20 text-white hover:bg-white/15 inline-flex items-center justify-center cursor-pointer"
              >
                {settings.voiceReadbackMuted ? (
                  <VolumeX className="w-3.5 h-3.5 opacity-70" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Field Driver Console / Live SOS Button */}
            <button
              type="button"
              data-guide-id="header-driver-button"
              onClick={() => {
                setOpenMenu(null);
                onOpenDriverPreview();
              }}
              title="Open Field Driver Console & Live SOS"
              aria-label="Field Driver Console"
              className="h-[34px] sm:h-[36px] px-2.5 xl:px-3 rounded-full rm-glass-pill text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline whitespace-nowrap">Driver SOS</span>
            </button>

            {/* Quick-Dispatch Split Emergency Pill Button */}
            <div data-guide-id="header-quick-dispatch-button" className="inline-flex items-center rounded-full bg-[#0b2cf2] shadow-[0_8px_20px_rgba(11,44,242,0.32)] border border-white/25 overflow-hidden shrink-0">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleQuickDispatchNow}
                title={
                  isDemo
                    ? `Initiate simulated 4-agent sequence for ${selectedZone.label}`
                    : `Run live 4-agent OSRM coordination for ${activeRegion.name}`
                }
                className="h-[34px] sm:h-[36px] pl-2.5 sm:pl-3 pr-2.5 text-white text-[11px] sm:text-[11.5px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#1436ff] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {isBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Siren className="w-3.5 h-3.5 text-[#dbe846] shrink-0" />
                )}
                <span className="lg:hidden">Dispatch</span>
                <span className="hidden lg:inline">
                  {isDemo ? 'Quick Dispatch' : '4-Agent Dispatch'}
                </span>
              </button>

              {isDemo && (
                <button
                  type="button"
                  aria-label="Select disaster zone for Quick Dispatch"
                  onClick={() => setOpenMenu(openMenu === 'quickZone' ? null : 'quickZone')}
                  className="h-[34px] sm:h-[36px] px-1.5 sm:px-2 border-l border-white/20 text-white hover:bg-[#1436ff] inline-flex items-center justify-center cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      openMenu === 'quickZone' ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>

            {/* Weather Pill */}
            <button
              type="button"
              data-guide-id="header-weather-kpi"
              onClick={() => setOpenMenu(openMenu === 'telemetry' ? null : 'telemetry')}
              aria-label="Live Weather and KPIs"
              className="h-[34px] sm:h-[36px] px-2.5 sm:px-3 rounded-full rm-glass-pill text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${THREAT_DOT[kpis.threatLevel]}`} />
              <span className="hidden sm:inline whitespace-nowrap font-mono-num">
                {weatherLoading
                  ? '...'
                  : weather?.available && weather.temperatureC !== null
                    ? `${weather.temperatureC.toFixed(0)}°C`
                    : 'N/A'}
              </span>
            </button>

            {/* Settings Button */}
            <button
              type="button"
              data-guide-id="header-settings-button"
              aria-label="Workspace Settings"
              onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
              className={`w-[34px] h-[34px] sm:w-[36px] sm:h-[36px] rounded-full rm-glass-pill text-white flex items-center justify-center cursor-pointer transition-transform shrink-0 ${
                openMenu === 'settings' ? 'bg-[#141618] rotate-45' : 'hover:rotate-12'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Quick Dispatch Zone Picker Popover (Demo Mode) */}
            {isDemo && openMenu === 'quickZone' && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-[54px] sm:top-[44px] w-[min(92vw,316px)] rounded-[22px] rm-liquid-surface p-3.5 text-[#141619] z-50">
                <div className="px-2 pb-2 border-b border-black/8">
                  <div className="text-[10px] font-mono-num uppercase text-[#0b2cf2] font-semibold">
                    Simulated Exercise Target
                  </div>
                  <div className="text-[12.5px] font-semibold">4-Agent Quick-Dispatch Zone</div>
                </div>
                <div className="mt-2 space-y-1 max-h-[280px] overflow-y-auto">
                  {QUICK_DISPATCH_ZONES.map((zone) => {
                    const active = zone.id === selectedZoneId;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => {
                          setSelectedZoneId(zone.id);
                          setOpenMenu(null);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-[12px] transition-colors cursor-pointer ${
                          active ? 'bg-[#0b2cf2] text-white' : 'hover:bg-white/75 text-[#141619]'
                        }`}
                      >
                        <div className="text-[12px] font-semibold">{zone.label}</div>
                        <div className={`text-[10.5px] ${active ? 'text-white/80' : 'text-[#6c7278]'}`}>
                          {zone.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleQuickDispatchNow}
                  className="mt-2.5 w-full h-9 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Siren className="w-3.5 h-3.5 text-[#dbe846]" />
                  <span>Launch 4-Agent Sequence Now</span>
                </button>
              </div>
            )}

            {/* Telemetry & Weather Popover */}
            {openMenu === 'telemetry' && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-[54px] sm:top-[44px] w-[min(92vw,312px)] rounded-[22px] rm-liquid-surface p-4 text-[#141619] z-50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-mono-num uppercase tracking-[0.08em] text-[#6c7278]">
                      {activeRegion.name} · {isDemo ? 'SIMULATED' : 'LIVE DATA'}
                    </div>
                    <div className="text-[14px] font-semibold mt-0.5">Live Weather & Regional Stats</div>
                  </div>
                  <span className="text-[10px] font-mono-num px-2 py-0.5 rounded-full bg-[#141619]/10 text-[#141619]">
                    {weather?.available
                      ? (weather as { provider?: string }).provider === 'MET_NORWAY'
                        ? 'MET Norway'
                        : 'Open-Meteo'
                      : 'Unavailable'}
                  </span>
                </div>

                {weather?.available ? (
                  <div className="mt-3 p-3 rounded-[14px] rm-liquid-card flex items-center justify-between text-[12px]">
                    <div>
                      <div className="text-[18px] font-mono-num font-semibold">
                        {weather.temperatureC?.toFixed(1)}°C
                      </div>
                      <div className="text-[11px] text-[#6c7278]">{weather.condition}</div>
                    </div>
                    <div className="text-right font-mono-num text-[11px] text-[#6c7278] space-y-1">
                      <div className="inline-flex items-center gap-1">
                        <CloudRain className="w-3.5 h-3.5 text-[#0b2cf2]" />
                        {weather.precipitationMm ?? '—'} mm
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <Wind className="w-3.5 h-3.5" />
                        {weather.windSpeedKmh ?? '—'} km/h
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 p-2.5 rounded-[12px] bg-amber-50/90 border border-amber-200 text-[11px] font-mono-num text-amber-900">
                    {t.weatherUnavailable}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-[12px] rm-liquid-card">
                    <div className="text-[10px] text-[#6c7278]">OSM Facilities</div>
                    <div className="text-[15px] font-mono-num font-semibold">
                      {discoveredFacilitiesCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-[12px] rm-liquid-card">
                    <div className="text-[10px] text-[#6c7278]">Live Driver SOS</div>
                    <div className="text-[15px] font-mono-num font-semibold text-[#e8554e]">
                      {liveIncidentsCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-[12px] rm-liquid-card">
                    <div className="text-[10px] text-[#6c7278]">Active Hubs</div>
                    <div className="text-[15px] font-mono-num font-semibold text-[#0b2cf2]">
                      {onlineWarehousesCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-[12px] rm-liquid-card">
                    <div className="text-[10px] text-[#6c7278]">Nearby Alerts</div>
                    <div className="text-[15px] font-mono-num font-semibold text-[#2f8f53]">
                      {regionalAlertsCount}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Settings & Account Popover */}
            {openMenu === 'settings' && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-[54px] sm:top-[44px] w-[min(92vw,312px)] rounded-[22px] rm-liquid-surface p-4 text-[#141619] z-50 space-y-3 max-h-[82dvh] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="text-[13.5px] font-semibold">Command Settings</span>
                  <span className="text-[10px] font-mono-num text-[#6c7278]">
                    {isDemo ? 'SIMULATED' : 'LIVE CONNECTED'}
                  </span>
                </div>

                {/* Operational Mode Toggle */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-black/6">
                  <button
                    type="button"
                    onClick={() => onChangeOperationalMode('REAL_CONNECTED')}
                    className={`py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                      !isDemo ? 'bg-[#141618] text-white' : 'text-[#4b5258]'
                    }`}
                  >
                    Real Connected
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeOperationalMode('DEMONSTRATION')}
                    className={`py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                      isDemo ? 'bg-amber-600 text-white' : 'text-[#4b5258]'
                    }`}
                  >
                    Demo Exercise
                  </button>
                </div>

                {/* Firebase Account Card */}
                <div className="p-3 rounded-[14px] rm-liquid-card text-[11.5px] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Firebase Operator Auth</span>
                    <span className="font-mono-num text-[10px] text-[#2f8f53]">
                      {firebaseBadgeText}
                    </span>
                  </div>
                  {userProfile ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{userProfile.displayName}</div>
                        <div className="text-[10px] font-mono-num text-[#6c7278]">
                          {userProfile.role} · {userProfile.organisationId}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="px-2.5 py-1 rounded-full bg-black/8 hover:bg-black/14 text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={onSignIn}
                      className="w-full h-8 rounded-full bg-[#0b2cf2] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign in with Google</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onUpdateSettings({ liveAiEnabled: !settings.liveAiEnabled })}
                  className={`w-full px-3 py-2 rounded-[12px] flex items-center justify-between text-[12px] font-medium cursor-pointer transition-colors ${
                    settings.liveAiEnabled
                      ? 'bg-[#0b2cf2] text-white'
                      : 'bg-white/80 text-[#141619] border border-black/8'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    {settings.liveAiEnabled ? t.modeLiveAi : t.modeDemo}
                  </span>
                  <span className="text-[10px] font-mono-num opacity-80">
                    {hasGeminiKey ? 'Gemini Ready' : 'Deterministic'}
                  </span>
                </button>

                <div>
                  <div className="text-[10px] font-medium text-[#6c7278] mb-1.5">Language</div>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/6">
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => onUpdateSettings({ language: opt.code })}
                        className={`py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                          settings.language === opt.code
                            ? 'bg-[#141618] text-white'
                            : 'text-[#141619] hover:bg-white/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-medium text-[#6c7278] mb-1">
                    Active Organisation (Tenant Scope)
                  </div>
                  <select
                    aria-label="Select Active Organisation"
                    value={settings.organisationId ?? 'ORG-APSDMA'}
                    onChange={(e) => onUpdateSettings({ organisationId: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-[11px] rm-liquid-input text-[11.5px] font-medium"
                  >
                    {(organisations ?? [
                      { id: 'ORG-APSDMA', name: 'APSDMA Emergency Ops' },
                      { id: 'ORG-REDCROSS', name: 'Indian Red Cross' },
                      { id: 'ORG-MEDSUPPLY', name: 'MedSupply Logistics' },
                      { id: 'ORG-HOSPITAL', name: 'District Hospital Network' },
                    ]).map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="text-[10px] font-medium text-[#6c7278] mb-1">
                    Operator Role (RBAC)
                  </div>
                  <select
                    aria-label="Select Operator Role"
                    value={settings.operatorRole === 'ADMIN' ? 'ORGANISATION_ADMIN' : settings.operatorRole}
                    onChange={(e) => onUpdateSettings({ operatorRole: e.target.value as OperatorRole })}
                    className="w-full h-9 px-2.5 rounded-[11px] rm-liquid-input text-[11.5px] font-mono-num font-medium"
                  >
                    {ROLES.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ lowBandwidth: !settings.lowBandwidth })}
                    className={`px-2.5 py-2 rounded-[11px] text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
                      settings.lowBandwidth
                        ? 'bg-[#141618] text-white border-[#141618]'
                        : 'bg-white/75 text-[#141619] border-black/8'
                    }`}
                  >
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>Low-BW</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ highContrast: !settings.highContrast })}
                    className={`px-2.5 py-2 rounded-[11px] text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
                      settings.highContrast
                        ? 'bg-[#141618] text-white border-[#141618]'
                        : 'bg-white/75 text-[#141619] border-black/8'
                    }`}
                  >
                    <Contrast className="w-3.5 h-3.5" />
                    <span>Contrast</span>
                  </button>
                </div>

                <PWAInstallButton />

                {syncStatus === 'OFFLINE' && (
                  <div className="px-2.5 py-1.5 rounded-[10px] bg-red-50 border border-red-200 text-red-700 text-[10.5px] inline-flex items-center gap-1.5 w-full">
                    <CloudOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Offline mode active · {offlineQueueCount} queued</span>
                  </div>
                )}

                {isDemo && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      onReset();
                      setOpenMenu(null);
                    }}
                    className="w-full py-2 rounded-full bg-black/8 hover:bg-black/14 text-[#141619] text-[12px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Simulated Demo Baseline</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Responsive Mobile Nav Pill Group (< md only) */}
        <div className="mt-1.5 px-3 flex justify-center md:hidden">
          <nav
            aria-label="Mobile Navigation"
            className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-full rm-glass-pill max-w-full overflow-x-auto no-scrollbar"
          >
            <NavLink to="/" end className={navTabClass}>
              <span>{t.navLive === 'LIVE OPERATIONS' ? 'Live Map' : t.navLive}</span>
            </NavLink>
            <NavLink to="/inventory" className={navTabClass}>
              <span>{t.navInventory === 'INVENTORY & SUPPLIERS' ? 'Inventory' : t.navInventory}</span>
              <span className="w-4 h-4 rounded-full bg-white/25 inline-flex items-center justify-center text-[9.5px] font-mono-num">
                {onlineWarehousesCount}
              </span>
            </NavLink>
            <NavLink to="/orders" className={navTabClass}>
              <span>{t.navOrders === 'RELIEF ORDERS' ? 'Orders' : t.navOrders}</span>
              <span className="w-4 h-4 rounded-full bg-white/25 inline-flex items-center justify-center text-[9.5px] font-mono-num">
                {pendingOrdersCount > 0 ? `${pendingOrdersCount}!` : '✓'}
              </span>
            </NavLink>
          </nav>
        </div>

        {/* ROW 2: Global Region Switcher + Real Connected / Demo Action Bar */}
        {isLiveMap && (
          <div className="mt-1.5 sm:mt-2 px-3 sm:px-4 flex justify-center relative">
            <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5 no-scrollbar">
              {/* Global Multi-Region & Any-City Search Trigger */}
              <button
                type="button"
                data-guide-id="header-region-switcher"
                onClick={() => setOpenMenu(openMenu === 'region' ? null : 'region')}
                className="h-[34px] px-3 rounded-full bg-[#141618] hover:bg-[#0b2cf2] text-white text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-md transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-[#dbe846]" />
                <span>{activeRegion.name}</span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>

              {!isDemo ? (
                <>
                  {/* Curated Worldwide Quick-Switch Presets (excluding current active region to prevent duplicate side-by-side pills) */}
                  {PRESET_REGIONS.filter((p) => p.id !== activeRegion.id)
                    .slice(0, 4)
                    .map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectRegion(preset)}
                        className="hidden md:inline-flex h-[34px] px-3 rounded-full text-[11.5px] font-medium items-center whitespace-nowrap shrink-0 cursor-pointer transition-colors rm-glass-pill text-white hover:bg-white/20"
                      >
                        {preset.name}
                      </button>
                    ))}

                  <button
                    type="button"
                    data-guide-id="register-asset-button"
                    onClick={onOpenRegisterAsset}
                    className="h-[34px] px-3 rounded-full rm-glass-pill text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer hover:bg-white/20"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#dbe846]" />
                    <span>Add Hub / Camp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ liveAiEnabled: !settings.liveAiEnabled })}
                    className={`h-[34px] px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      settings.liveAiEnabled
                        ? 'bg-[#0b2cf2] text-white shadow-md'
                        : 'rm-glass-pill text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{settings.liveAiEnabled ? 'Gemini 4 Agents' : 'Deterministic'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label="Search simulated entities"
                    onClick={() => setSearchOpen((prev) => !prev)}
                    className="w-[34px] h-[34px] rounded-full bg-[#141618] text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onTriggerDisaster('FLASH_FLOOD')}
                    className="h-[34px] pl-3 pr-2 rounded-full rm-glass-pill text-white text-[11.5px] sm:text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#e8554e]" />
                    <span>Sim Flood</span>
                    <span className="w-5 h-5 rounded-full bg-white/20 inline-flex items-center justify-center">
                      <CloudLightning className="w-3 h-3" />
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onTriggerDisaster('WAREHOUSE_OUTAGE')}
                    className="h-[34px] pl-3 pr-2 rounded-full rm-glass-pill text-white text-[11.5px] sm:text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#e6c645]" />
                    <span>Sim Outage</span>
                    <span className="w-5 h-5 rounded-full bg-white/20 inline-flex items-center justify-center">
                      <ZapOff className="w-3 h-3" />
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onTriggerDisaster('BRIDGE_COLLAPSE')}
                    className="h-[34px] pl-3 pr-2 rounded-full rm-glass-pill text-white text-[11.5px] sm:text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#e8554e]" />
                    <span>Sim Bridge</span>
                    <span className="w-5 h-5 rounded-full bg-white/20 inline-flex items-center justify-center">
                      <Construction className="w-3 h-3" />
                    </span>
                  </button>
                </>
              )}
            </div>

            {/* Global Region Search Popover (OpenStreetMap Nominatim + GPS + Worldwide Presets) */}
            {openMenu === 'region' && (
              <div className="pointer-events-auto fixed sm:absolute left-1/2 -translate-x-1/2 top-[112px] sm:top-[44px] w-[min(94vw,404px)] max-h-[78dvh] rounded-[22px] rm-liquid-surface p-4 text-[#141619] z-50 flex flex-col gap-3 overflow-hidden">
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono-num uppercase text-[#0b2cf2] font-semibold truncate">
                      Worldwide Deployment · OSM Nominatim
                    </div>
                    <div className="text-[14px] font-semibold tracking-[-0.01em] truncate">
                      Deploy Anywhere in the World
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={gpsLocating}
                    onClick={() => void handleLocateMyCity()}
                    className="px-2.5 py-1.5 rounded-full bg-[#0b2cf2]/10 hover:bg-[#0b2cf2]/18 text-[#0b2cf2] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
                  >
                    {gpsLocating ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Crosshair className="w-3 h-3" />
                    )}
                    <span>My GPS</span>
                  </button>
                </div>

                {gpsError && (
                  <div className="px-3 py-2 rounded-[11px] bg-amber-50/95 border border-amber-200 text-amber-900 text-[10.5px] leading-snug shrink-0">
                    {gpsError}
                  </div>
                )}

                <div className="relative shrink-0">
                  <Search className="w-3.5 h-3.5 text-[#6c7278] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    placeholder="Search any city worldwide (e.g. Tokyo, Paris, Miami, Lagos)..."
                    className="w-full h-9 pl-8 pr-3 rounded-[12px] rm-liquid-input text-[12px] placeholder-[#6c7278]"
                  />
                </div>

                {citySearching && (
                  <div className="text-[11px] text-[#6c7278] inline-flex items-center gap-1.5 px-1 shrink-0">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Searching global OpenStreetMap coordinates...</span>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
                  {cityResults.length > 0 && (
                    <div className="space-y-1 border-b border-black/8 pb-2.5">
                      <div className="text-[9.5px] font-mono-num uppercase text-[#6c7278] px-1">
                        Global Geocoding Matches
                      </div>
                      {cityResults.map((reg) => (
                        <button
                          key={reg.id}
                          type="button"
                          onClick={() => {
                            onSelectRegion(reg);
                            setCityQuery('');
                            setCityResults([]);
                            setOpenMenu(null);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-[12px] hover:bg-white/75 flex items-start gap-2 cursor-pointer transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#0b2cf2] shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-semibold truncate">{reg.name}</div>
                            <div className="text-[10px] text-[#6c7278] truncate">{reg.displayName}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  <div>
                    <div className="text-[9.5px] font-mono-num uppercase text-[#6c7278] px-1 mb-1.5">
                      Worldwide Emergency Hubs ({PRESET_REGIONS.length})
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PRESET_REGIONS.map((preset) => {
                        const active = preset.id === activeRegion.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              onSelectRegion(preset);
                              setOpenMenu(null);
                            }}
                            className={`px-3 py-2 rounded-[12px] text-left cursor-pointer transition-all min-w-0 ${
                              active
                                ? 'bg-[#0b2cf2] text-white shadow-sm'
                                : 'rm-liquid-card hover:bg-white/90 text-[#141619]'
                            }`}
                          >
                            <div className="text-[11.5px] font-semibold truncate">{preset.name}</div>
                            <div
                              className={`text-[9.5px] truncate mt-0.5 ${
                                active ? 'text-white/80' : 'text-[#6c7278]'
                              }`}
                            >
                              {preset.state || preset.country}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Demo Entity Search Popover */}
        {isLiveMap && isDemo && searchOpen && (
          <div className="mt-2 flex justify-center px-4">
            <div className="pointer-events-auto w-full max-w-[310px] rounded-[18px] rm-liquid-surface p-2">
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to Prakasam, Benz Circle, TRK-01..."
                className="w-full px-3 py-1.5 text-[12.5px] bg-transparent text-[#141619] placeholder-[#6c7278] focus:outline-none"
              />
              {searchResults.length > 0 && (
                <div className="mt-1 pt-1 border-t border-black/8 flex flex-col gap-0.5">
                  {searchResults.map((item) => (
                    <button
                      key={`${item.entity.kind}-${item.entity.id}`}
                      type="button"
                      onClick={() => {
                        onSelectEntity(item.entity);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="w-full px-3 py-1.5 rounded-[10px] hover:bg-black/6 text-left flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-[12px] font-medium text-[#141619] truncate">
                        {item.label}
                      </span>
                      <span className="text-[10px] font-mono-num text-[#6c7278] shrink-0">
                        {item.sub}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  },
);

KpiHeader.displayName = 'KpiHeader';
