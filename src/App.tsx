import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomDock } from './components/BottomDock.tsx';
import {
  CommandMap,
  type CommandMapHandle,
  type MapTileStyle,
  type SelectedMapEntity,
} from './components/CommandMap.tsx';
import type { LiveDriverSosSubmission } from './components/DriverPreviewModal.tsx';
import { FloatingDetailCard } from './components/FloatingDetailCard.tsx';
import { KpiHeader } from './components/KpiHeader.tsx';
import { MapControlsDock } from './components/MapControlsDock.tsx';
import type { OpsHubTab } from './components/OperationsHubModal.tsx';
import { ReliefMeshGuideOrb } from './components/ReliefMeshGuideOrb.tsx';
import { WeatherOverlayWidget } from './components/WeatherOverlayWidget.tsx';

// Code-split secondary drawers, modals, and route views for lean initial bundle & faster paint
const DeliveryProofDrawer = lazy(() =>
  import('./components/DeliveryProofDrawer.tsx').then((m) => ({ default: m.DeliveryProofDrawer })),
);
const DriverPreviewModal = lazy(() =>
  import('./components/DriverPreviewModal.tsx').then((m) => ({ default: m.DriverPreviewModal })),
);
const EvidenceDrawer = lazy(() =>
  import('./components/EvidenceDrawer.tsx').then((m) => ({ default: m.EvidenceDrawer })),
);
const FacilityDetailDrawer = lazy(() =>
  import('./components/FacilityDetailDrawer.tsx').then((m) => ({ default: m.FacilityDetailDrawer })),
);
const IncidentSosDrawer = lazy(() =>
  import('./components/IncidentSosDrawer.tsx').then((m) => ({ default: m.IncidentSosDrawer })),
);
const InventoryPanel = lazy(() =>
  import('./components/InventoryPanel.tsx').then((m) => ({ default: m.InventoryPanel })),
);
const OperationsHubModal = lazy(() =>
  import('./components/OperationsHubModal.tsx').then((m) => ({ default: m.OperationsHubModal })),
);
const OrdersTable = lazy(() =>
  import('./components/OrdersTable.tsx').then((m) => ({ default: m.OrdersTable })),
);
const RegisterAssetModal = lazy(() =>
  import('./components/RegisterAssetModal.tsx').then((m) => ({ default: m.RegisterAssetModal })),
);
const EvacuationWaypointsModal = lazy(() =>
  import('./components/EvacuationWaypointsModal.tsx').then((m) => ({
    default: m.EvacuationWaypointsModal,
  })),
);
import { GlobalDisasterTrackerDock } from './components/GlobalDisasterTrackerDock.tsx';
import { createInitialSimulationState } from './data/initialState.ts';
import { useFirebaseAuth } from './hooks/useFirebaseAuth.ts';
import { useFirestoreSync } from './hooks/useFirestoreSync.ts';
import { useLiveGps } from './hooks/useLiveGps.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { getTranslations } from './i18n/index.ts';
import {
  adjustWarehouseStockInFirestore,
  commitDispatchTransactionInFirestore,
  registerReliefCampInFirestore,
  registerTruckInFirestore,
  registerWarehouseInFirestore,
  submitDriverSosInFirestore,
  toggleWarehouseStatusInFirestore,
  updateIncidentStatusInFirestore,
  updateTruckGpsInFirestore,
  verifyFacilityInFirestore,
} from './repositories/firestoreRepos.ts';
import {
  adjustWarehouseStockApi,
  fetchWorldState,
  importGeoJsonApi,
  ingestCapXmlApi,
  loadCachedWorldState,
  markTruckDeliveredApi,
  pledgeResourceOfferApi,
  publishResourceOfferApi,
  recordDeliveryProofApi,
  resetSimulationApi,
  resolveOrderDecisionApi,
  runWhatIfScenarioApi,
  streamCoordinationApi,
  submitFieldReportApi,
  submitOperatorFeedbackApi,
  syncOfflineQueueApi,
  toggleWarehouseApi,
  updateFairSharePolicyApi,
  verifyFieldReportApi,
  type WorldStateResponse,
} from './services/apiClient.ts';
import {
  createVolunteerCampApi,
  fetchGdacsAlertsForRegion,
  fetchGlobalDisastersGeoJson,
  fetchGlobalSheltersGeoJson,
  fetchLiveWeatherForRegion,
  fetchOsrmSafeRoute,
  fetchOverpassFacilities,
  fetchVolunteerCamps,
  findNearestSafeCamp,
  upvoteVolunteerCampApi,
  type SafeCampCandidate,
} from './services/liveProviders.ts';
import {
  buildLiveRegionDataSources,
  buildLiveRegionEvidence,
} from './services/liveProvenance.ts';
import {
  buildRealConnectedWorldState,
  buildRealRegionalCamps,
  buildRealRegionalWarehouses,
} from './services/realRegionMapper.ts';
import {
  attachConflictToMutation,
  createQueuedMutation,
  enqueueOfflineMutation,
  generateIdempotencyKey,
  listQueuedMutations,
  removeQueuedMutation,
  updateQueuedMutation,
} from './services/offlineQueue.ts';
import { MAP_LAYER_DEFINITIONS } from './services/interopExchange.ts';
import type {
  AgentMessage,
  AgentRole,
  AllocationPolicy,
  AppSettings,
  DataSourceRecord,
  DeliveryFailureReason,
  DeliveryStage,
  DispatchProposal,
  EvidenceRecord,
  IncidentType,
  LatLngTuple,
  ManualOrderInput,
  MapLayerId,
  OperatorFeedbackCategory,
  QueuedMutation,
  ReliefOrder,
  SupplyKey,
  SupplyTruck,
  SyncStatus,
  WhatIfScenarioId,
} from './types/domain.ts';
import {
  PRESET_REGIONS,
  type CampAvailableSupplies,
  type CampCapacityStatus,
  type DisasterCategory,
  type DiscoveredFacility,
  type FieldIncidentRecord,
  type OperationalMode,
  type OperationalRegion,
  type OsrmRouteResult,
} from './types/live.ts';

const SETTINGS_STORAGE_KEY = 'reliefmesh_v2_settings';

const DEFAULT_SETTINGS: AppSettings = {
  liveAiEnabled: true,
  language: 'en',
  lowBandwidth: false,
  highContrast: false,
  operatorRole: 'DISPATCHER',
  organisationId: 'ORG-APSDMA',
  voiceReadbackMuted: false,
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class CommandErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#e5e7e9] text-[#141619] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[22px] rm-liquid-surface p-6">
            <div className="text-[11px] font-mono-num uppercase text-[#e8554e]">
              Recovery Boundary
            </div>
            <h1 className="mt-1 text-[18px] font-semibold">ReliefMesh AI UI Recovered</h1>
            <p className="mt-2 text-[13px] text-[#6c7278]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 h-10 px-5 rounded-full bg-[#0b2cf2] text-white text-[12.5px] font-semibold cursor-pointer"
            >
              Reload Command Center
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ReliefMeshShell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const browserOnline = useOnlineStatus();

  // Default launch mode: REAL_CONNECTED (all real places with real data only)
  const [operationalMode, setOperationalMode] = useState<OperationalMode>('REAL_CONNECTED');
  const [activeRegion, setActiveRegion] = useState<OperationalRegion>(PRESET_REGIONS[0]); // Hyderabad default

  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [selectedEntity, setSelectedEntity] = useState<SelectedMapEntity | null>(null);
  const [detailCardOpen, setDetailCardOpen] = useState(false);
  const [tileStyle, setTileStyle] = useState<MapTileStyle>('OSM');
  const [is3D, setIs3D] = useState(false);
  const [showRoadGraph, setShowRoadGraph] = useState(true);
  const [enabledLayers, setEnabledLayers] = useState<Set<MapLayerId>>(
    () => new Set(MAP_LAYER_DEFINITIONS.filter((l) => l.defaultEnabled).map((l) => l.id)),
  );
  const [projectedWaypoints, setProjectedWaypoints] = useState<LatLngTuple[] | null>(null);

  // Live Real-Connected State (OSRM route, 4-agent stream messages, proposal, drawers)
  const [liveOsrmRoute, setLiveOsrmRoute] = useState<OsrmRouteResult | null>(null);
  const [liveAgentFeed, setLiveAgentFeed] = useState<AgentMessage[]>([]);
  const [livePendingProposal, setLivePendingProposal] = useState<DispatchProposal | null>(null);
  const [selectedFacility, setSelectedFacility] = useState<DiscoveredFacility | null>(null);
  const [incidentsDrawerOpen, setIncidentsDrawerOpen] = useState(false);
  const [registerAssetOpen, setRegisterAssetOpen] = useState(false);

  const [driverPreviewOpen, setDriverPreviewOpen] = useState(false);
  const [opsHubOpen, setOpsHubOpen] = useState(false);
  const [opsHubTab, setOpsHubTab] = useState<OpsHubTab>('frontier');
  const [bottomDockTab, setBottomDockTab] = useState<'agents' | 'fleet'>('agents');
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceHighlightIds, setEvidenceHighlightIds] = useState<string[] | undefined>(undefined);
  const [deliveryProofOrderId, setDeliveryProofOrderId] = useState<string | null>(null);
  const [evacuationWaypointsOpen, setEvacuationWaypointsOpen] = useState(false);

  // Global Natural Disaster & Safe Camp Mesh State
  const [enabledDisasterCategories, setEnabledDisasterCategories] = useState<
    Record<DisasterCategory, boolean>
  >({
    earthquake: true,
    wildfire: true,
    storm: true,
    flood: true,
    volcano: true,
    tsunami: true,
    drought: true,
    other: true,
  });
  const [showOsmShelters, setShowOsmShelters] = useState(true);
  const [showOsmHospitals, setShowOsmHospitals] = useState(true);
  const [showVolunteerCamps, setShowVolunteerCamps] = useState(true);
  const [shelterScanCenter, setShelterScanCenter] = useState<LatLngTuple | null>(null);
  const [isRoutingSafeCamp, setIsRoutingSafeCamp] = useState(false);
  const [safeCampTarget, setSafeCampTarget] = useState<SafeCampCandidate | null>(null);
  const [safeCampNotice, setSafeCampNotice] = useState<string | null>(null);

  // Offline PWA Queue & Sync State
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedMutation[]>([]);

  // Voice Dispatch (Web Speech API)
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const [thinkingAgent, setThinkingAgent] = useState<{
    role: AgentRole;
    agentNumber: string;
    agentName: string;
  } | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isResolvingProposal, setIsResolvingProposal] = useState(false);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const mapHandleRef = useRef<CommandMapHandle | null>(null);

  const isDemo = operationalMode === 'DEMONSTRATION';
  const effectiveOnline = browserOnline && !simulateOffline;
  const syncStatus: SyncStatus = !effectiveOnline
    ? 'OFFLINE'
    : isSyncingQueue
      ? 'SYNCING'
      : 'ONLINE';

  const t = useMemo(() => getTranslations(settings.language), [settings.language]);

  // 1. Firebase Auth & Real-Time Firestore Region Sync
  const firebaseAuth = useFirebaseAuth(activeRegion.id);
  const effectiveOrgId = firebaseAuth.profile?.organisationId ?? settings.organisationId ?? 'ORG-APSDMA';

  const { snapshot: firestoreData, syncStatus: firebaseSyncStatus } = useFirestoreSync({
    enabled: firebaseAuth.isFirebaseConfigured && !isDemo,
    authenticated: Boolean(firebaseAuth.user && firebaseAuth.profile),
    regionId: activeRegion.id,
    organisationId: effectiveOrgId,
    operationalMode,
    browserOnline: effectiveOnline,
  });

  // 1b. Live Device GPS (shared across Map Beacon, Region Picker, Register Asset, and Driver Console)
  const liveGps = useLiveGps(activeRegion);

  // 2. Demo World State (strictly isolated — fetched ONLY when Demo Mode is explicitly enabled)
  const { data: demoWorld } = useQuery<WorldStateResponse>({
    queryKey: ['worldState'],
    queryFn: fetchWorldState,
    initialData: () => loadCachedWorldState() ?? createInitialSimulationState(),
    refetchOnWindowFocus: false,
    staleTime: 10_000,
    enabled: isDemo,
  });

  // 3. Live Open-Meteo Weather for Active Region (auto-refresh every 5 min with clean teardown)
  const { data: liveWeather, isLoading: weatherLoading } = useQuery({
    queryKey: ['liveWeather', activeRegion.id, activeRegion.latitude, activeRegion.longitude],
    queryFn: () => fetchLiveWeatherForRegion(activeRegion),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  // 4. Live OpenStreetMap Overpass Emergency Facilities for Active Region
  const { data: overpassData } = useQuery({
    queryKey: ['overpassFacilities', activeRegion.id, activeRegion.latitude, activeRegion.longitude],
    queryFn: () => fetchOverpassFacilities(activeRegion),
    staleTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    enabled: !isDemo,
  });

  // 5. Live GDACS Global & Regional Disaster Alerts
  const { data: gdacsData } = useQuery({
    queryKey: ['gdacsAlerts', activeRegion.id, activeRegion.latitude, activeRegion.longitude],
    queryFn: () => fetchGdacsAlertsForRegion(activeRegion, 800),
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: false,
    enabled: !isDemo,
  });

  // 6. Worldwide 5-Feed Real-Time Disaster GeoJSON (3-minute silent polling, zero rate limit, offline cached)
  const { data: globalDisastersGeoJson } = useQuery({
    queryKey: ['globalDisastersGeoJson'],
    queryFn: fetchGlobalDisastersGeoJson,
    staleTime: 3 * 60_000,
    refetchInterval: 3 * 60_000,
    refetchOnWindowFocus: false,
  });

  // 7. Global OpenStreetMap Overpass Shelters, Refugee Sites & Emergency Hospitals (24-hour backend grid cache)
  const activeShelterQueryCenter: LatLngTuple = useMemo(
    () => shelterScanCenter ?? [activeRegion.latitude, activeRegion.longitude],
    [shelterScanCenter, activeRegion.latitude, activeRegion.longitude],
  );
  const { data: globalSheltersGeoJson } = useQuery({
    queryKey: [
      'globalSheltersGeoJson',
      activeShelterQueryCenter[0].toFixed(2),
      activeShelterQueryCenter[1].toFixed(2),
    ],
    queryFn: () =>
      fetchGlobalSheltersGeoJson(
        activeShelterQueryCenter[0],
        activeShelterQueryCenter[1],
        15_000,
      ),
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });

  // 8. Global Crowdsourced / Volunteer Live Relief Camps (/api/camps)
  const { data: volunteerCampsData } = useQuery({
    queryKey: ['volunteerCampsGlobal'],
    queryFn: fetchVolunteerCamps,
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: false,
  });

  // Merge Overpass discoveries with operator-verified Firestore facility records
  const mergedFacilities = useMemo<DiscoveredFacility[]>(() => {
    if (isDemo) return [];
    const verifiedMap = firestoreData.verifiedFacilities;
    const base = overpassData?.facilities ?? [];
    const seen = new Set<string>();
    const combined: DiscoveredFacility[] = base.map((f) => {
      seen.add(f.id);
      return verifiedMap[f.id] ? verifiedMap[f.id] : f;
    });
    for (const [id, vf] of Object.entries(verifiedMap)) {
      if (!seen.has(id)) combined.push(vf);
    }
    return combined;
  }, [isDemo, overpassData?.facilities, firestoreData.verifiedFacilities]);

  // Convert real OpenStreetMap discovered shelters/hospitals + Firestore assets into live regional camps & hubs
  const realRegionalCamps = useMemo(
    () =>
      buildRealRegionalCamps({
        activeRegion,
        firestoreCamps: firestoreData.camps,
        discoveredFacilities: mergedFacilities,
      }),
    [activeRegion, firestoreData.camps, mergedFacilities],
  );

  const realRegionalWarehouses = useMemo(
    () =>
      buildRealRegionalWarehouses({
        activeRegion,
        firestoreWarehouses: firestoreData.warehouses,
        discoveredFacilities: mergedFacilities,
      }),
    [activeRegion, firestoreData.warehouses, mergedFacilities],
  );

  // Active Operational Entities: strictly isolated between Real Connected (Firestore + Real OSM) and Demo
  const activeWarehouses = isDemo ? demoWorld.warehouses : realRegionalWarehouses;
  const activeCamps = isDemo ? demoWorld.camps : realRegionalCamps;
  const activeTrucks = isDemo ? demoWorld.trucks : firestoreData.trucks;
  const activeHazards = isDemo ? demoWorld.hazards : firestoreData.hazards;
  const activeOrders = isDemo ? demoWorld.orders : firestoreData.orders;
  const activeAgentFeed = isDemo ? demoWorld.agentFeed : liveAgentFeed;
  const activePendingProposal = isDemo ? demoWorld.pendingProposal : livePendingProposal;

  const activeKpis = useMemo(() => {
    if (isDemo) return demoWorld.kpis;
    const openSosCount = firestoreData.incidents.filter(
      (i) => i.status === 'OPEN' || i.status === 'ACKNOWLEDGED',
    ).length;
    const riskLevel = liveWeather?.floodStormRiskLevel;
    const threatLevel =
      openSosCount > 0 || riskLevel === 'CRITICAL'
        ? ('CRITICAL' as const)
        : (gdacsData?.regionalAlerts.length ?? 0) > 0 || riskLevel === 'HIGH'
          ? ('SEVERE' as const)
          : riskLevel === 'MODERATE'
            ? ('ELEVATED' as const)
            : ('NOMINAL' as const);
    return {
      suppliesDelivered: activeOrders.length,
      activeReroutes: activeHazards.filter((h) => h.active).length,
      timeSavedMins: liveOsrmRoute?.detourApplied ? 14 : 0,
      livesReached: activeCamps.reduce((sum, c) => sum + c.population, 0),
      threatLevel,
    };
  }, [
    isDemo,
    demoWorld.kpis,
    firestoreData.incidents,
    liveWeather?.floodStormRiskLevel,
    gdacsData?.regionalAlerts.length,
    activeOrders.length,
    activeHazards,
    liveOsrmRoute?.detourApplied,
    activeCamps,
  ]);

  const activeEvidenceRecords = useMemo<EvidenceRecord[]>(() => {
    if (isDemo) return demoWorld.evidenceRecords ?? [];
    return buildLiveRegionEvidence({
      activeRegion,
      liveWeather,
      mergedFacilityCount: mergedFacilities.length,
      verifiedFacilityCount: Object.keys(firestoreData.verifiedFacilities).length,
      gdacsData,
      liveOsrmRoute,
      warehouseCount: firestoreData.warehouses.length,
      campCount: firestoreData.camps.length,
      truckCount: firestoreData.trucks.length,
      incidentCount: firestoreData.incidents.length,
      orderCount: firestoreData.orders.length,
    });
  }, [
    isDemo,
    demoWorld.evidenceRecords,
    activeRegion,
    liveWeather,
    mergedFacilities.length,
    firestoreData,
    gdacsData,
    liveOsrmRoute,
  ]);

  const activeDataSources = useMemo<DataSourceRecord[]>(() => {
    if (isDemo) return demoWorld.dataSources ?? [];
    return buildLiveRegionDataSources(activeRegion.name);
  }, [isDemo, demoWorld.dataSources, activeRegion.name]);

  // Real Connected World State for Operations Hub & Orders Audit Trail (zero Vijayawada demo leakage)
  const realConnectedWorld = useMemo(
    () =>
      buildRealConnectedWorldState({
        activeRegion,
        warehouses: realRegionalWarehouses,
        camps: realRegionalCamps,
        trucks: firestoreData.trucks,
        hazards: firestoreData.hazards,
        orders: firestoreData.orders,
        incidents: firestoreData.incidents,
        agentFeed: liveAgentFeed,
        pendingProposal: livePendingProposal,
        kpis: activeKpis,
        evidenceRecords: activeEvidenceRecords,
        dataSources: activeDataSources,
        organisationId: effectiveOrgId,
      }),
    [
      activeRegion,
      realRegionalWarehouses,
      realRegionalCamps,
      firestoreData.trucks,
      firestoreData.hazards,
      firestoreData.orders,
      firestoreData.incidents,
      liveAgentFeed,
      livePendingProposal,
      activeKpis,
      activeEvidenceRecords,
      activeDataSources,
      effectiveOrgId,
    ],
  );

  const speakAlert = useCallback(
    (text: string) => {
      if (
        settings.voiceReadbackMuted ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore browser autoplay restriction
      }
    },
    [settings.voiceReadbackMuted],
  );

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    if (patch.organisationId) {
      void firebaseAuth.persistOrgPref(patch.organisationId);
    }
  }, [firebaseAuth]);

  const handleSelectRegion = useCallback(
    (region: OperationalRegion) => {
      setActiveRegion(region);
      setLiveOsrmRoute(null);
      setLivePendingProposal(null);
      setSelectedEntity(null);
      setSelectedFacility(null);
      setDetailCardOpen(false);
      setBannerError(null);
      if (isDemo) setOperationalMode('REAL_CONNECTED');
      void firebaseAuth.persistRegionPref(region.id);
    },
    [isDemo, firebaseAuth],
  );

  // One-tap real device GPS locator: pins live beacon on map and switches to operator's real city
  const handleLocateMyGps = useCallback(async () => {
    const res = await liveGps.acquireFix({ resolveRegion: true });
    if (!res) return;
    if (res.region) {
      handleSelectRegion(res.region);
    }
    mapHandleRef.current?.flyToCoords([res.fix.latitude, res.fix.longitude], 14);
  }, [liveGps, handleSelectRegion]);

  const handleChangeOperationalMode = useCallback((mode: OperationalMode) => {
    setOperationalMode(mode);
    setLiveOsrmRoute(null);
    setLivePendingProposal(null);
    setSelectedFacility(null);
    setBannerError(null);
    if (mode === 'DEMONSTRATION') {
      const vjw = PRESET_REGIONS.find((r) => r.id === 'REG-VIJAYAWADA') ?? PRESET_REGIONS[1];
      setActiveRegion(vjw);
      setSelectedEntity({ kind: 'CAMP', id: 'CAMP-PRAKASAM' });
      setDetailCardOpen(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
    } else {
      setSelectedEntity(null);
      setDetailCardOpen(false);
    }
  }, []);

  useEffect(() => {
    void listQueuedMutations().then(setOfflineQueue);
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const setWorldCache = useCallback(
    (updater: (prev: WorldStateResponse) => WorldStateResponse) => {
      queryClient.setQueryData<WorldStateResponse>(['worldState'], (prev) => {
        const base = prev ?? createInitialSimulationState();
        return updater(base);
      });
    },
    [queryClient],
  );

  const allEntities = useMemo<SelectedMapEntity[]>(
    () => [
      ...activeCamps.map((c) => ({ kind: 'CAMP' as const, id: c.id })),
      ...activeWarehouses.map((w) => ({ kind: 'WAREHOUSE' as const, id: w.id })),
      ...activeTrucks.map((tr) => ({ kind: 'TRUCK' as const, id: tr.id })),
    ],
    [activeCamps, activeWarehouses, activeTrucks],
  );

  const getCoordsForEntity = useCallback(
    (entity: SelectedMapEntity | null) => {
      if (!entity) return undefined;
      if (entity.kind === 'CAMP') return activeCamps.find((c) => c.id === entity.id)?.coords;
      if (entity.kind === 'WAREHOUSE') return activeWarehouses.find((w) => w.id === entity.id)?.coords;
      return activeTrucks.find((tr) => tr.id === entity.id)?.currentCoords;
    },
    [activeCamps, activeWarehouses, activeTrucks],
  );

  const handleSelectEntity = useCallback(
    (entity: SelectedMapEntity) => {
      setSelectedEntity(entity);
      setDetailCardOpen(true);
      const coords = getCoordsForEntity(entity);
      if (coords) mapHandleRef.current?.flyToCoords(coords, 13);
    },
    [getCoordsForEntity],
  );

  const handleCycleEntity = useCallback(
    (delta: -1 | 1) => {
      if (allEntities.length === 0) return;
      const idx = selectedEntity
        ? allEntities.findIndex((e) => e.kind === selectedEntity.kind && e.id === selectedEntity.id)
        : 0;
      const next = allEntities[(idx + delta + allEntities.length) % allEntities.length];
      if (next) handleSelectEntity(next);
    },
    [allEntities, selectedEntity, handleSelectEntity],
  );

  const handleFocusOnMap = useCallback(() => {
    if (activePendingProposal?.detourWaypoints?.[0]) {
      mapHandleRef.current?.flyToCoords(activePendingProposal.detourWaypoints[0], 13);
      return;
    }
    const coords = getCoordsForEntity(selectedEntity);
    if (coords) mapHandleRef.current?.flyToCoords(coords, 13);
    else mapHandleRef.current?.recenter();
  }, [activePendingProposal, selectedEntity, getCoordsForEntity]);

  // REAL CONNECTED 4-AGENT + OSRM ROUTING COORDINATION FOR ANY CITY WORLDWIDE
  const runLiveRegionCoordination = useCallback(
    async (incidentContext?: FieldIncidentRecord) => {
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;

      setIsStreaming(true);
      setFallbackNotice(null);
      setProposalError(null);
      setBannerError(null);
      setDetailCardOpen(true);
      setThinkingAgent({
        role: 'HAZARD',
        agentNumber: '01',
        agentName: 'Hazard Monitor Agent',
      });

      try {
        // Pick real origin warehouse (Firestore first, or verified/OSM hospital facility) & destination camp/shelter
        const onlineWh = activeWarehouses.find((w) => w.status !== 'OFFLINE');
        const fallbackFacOrigin = mergedFacilities[0];
        const fallbackFacDest =
          mergedFacilities.find(
            (f) => f.id !== fallbackFacOrigin?.id && f.facilityType === 'SHELTER',
          ) ??
          mergedFacilities.find((f) => f.id !== fallbackFacOrigin?.id);

        const originWh = onlineWh
          ? {
              id: onlineWh.id,
              name: onlineWh.name,
              coords: onlineWh.coords,
              medicalKits: Math.max(0, onlineWh.stock.medicalKits - onlineWh.reservedStock.medicalKits),
              drinkingWaterL: Math.max(
                0,
                onlineWh.stock.drinkingWaterL - onlineWh.reservedStock.drinkingWaterL,
              ),
              foodPacks: Math.max(0, onlineWh.stock.foodPacks - onlineWh.reservedStock.foodPacks),
              powerGenerators: Math.max(
                0,
                onlineWh.stock.powerGenerators - onlineWh.reservedStock.powerGenerators,
              ),
            }
          : fallbackFacOrigin
            ? {
                id: fallbackFacOrigin.id,
                name: `${fallbackFacOrigin.name} (OSM Hub)`,
                coords: fallbackFacOrigin.coords,
                medicalKits: 80,
                drinkingWaterL: 2000,
                foodPacks: 250,
                powerGenerators: 2,
              }
            : {
                id: `HUB-${activeRegion.id}`,
                name: `${activeRegion.name} Staging Point`,
                coords: [activeRegion.latitude - 0.015, activeRegion.longitude - 0.015] as LatLngTuple,
                medicalKits: 80,
                drinkingWaterL: 2000,
                foodPacks: 250,
                powerGenerators: 2,
              };

        const targetCamp = activeCamps[0];
        const destCamp = incidentContext
          ? {
              id: incidentContext.id,
              name: `SOS Site · ${incidentContext.incidentType.replace('_', ' ')}`,
              coords: [incidentContext.latitude, incidentContext.longitude] as LatLngTuple,
              population: 250,
              priority: 'CRITICAL' as const,
            }
          : targetCamp
            ? {
                id: targetCamp.id,
                name: targetCamp.name,
                coords: targetCamp.coords,
                population: targetCamp.population,
                priority: targetCamp.priority,
              }
            : fallbackFacDest
              ? {
                  id: fallbackFacDest.id,
                  name: `${fallbackFacDest.name} (OSM Site)`,
                  coords: fallbackFacDest.coords,
                  population: 400,
                  priority: 'HIGH' as const,
                }
              : {
                  id: `SITE-${activeRegion.id}`,
                  name: `${activeRegion.name} Relief Zone`,
                  coords: [activeRegion.latitude + 0.018, activeRegion.longitude + 0.018] as LatLngTuple,
                  population: 400,
                  priority: 'HIGH' as const,
                };

        const truckObj = activeTrucks[0]
          ? { id: activeTrucks[0].id, callsign: activeTrucks[0].callsign }
          : { id: 'TRK-FIELD-01', callsign: `Response Unit ${activeRegion.name.slice(0, 3).toUpperCase()}-01` };

        // Step 1: Query real OSRM road-network route avoiding active hazards
        const hazardPayload = activeHazards
          .filter((h) => h.active)
          .map((h) => ({
            id: h.id,
            center: h.center,
            radiusMeters: 650,
            polygon: h.polygon,
          }));

        const osrmRoute = await fetchOsrmSafeRoute({
          origin: originWh.coords,
          destination: destCamp.coords,
          hazards: hazardPayload,
        });
        setLiveOsrmRoute(osrmRoute);
        if (osrmRoute.waypoints.length >= 2) {
          mapHandleRef.current?.flyToCoords(osrmRoute.waypoints[Math.floor(osrmRoute.waypoints.length / 2)], 13);
        }

        const weatherSummary = liveWeather?.available
          ? `${liveWeather.condition}, ${liveWeather.temperatureC?.toFixed(1)}°C, Rain ${liveWeather.precipitationMm ?? 0} mm/hr, Wind ${liveWeather.windSpeedKmh ?? 0} km/h, Risk ${liveWeather.floodStormRiskScore ?? 0}/100 (${liveWeather.floodStormRiskLevel})`
          : 'Live Open-Meteo weather temporarily unavailable';

        await streamCoordinationApi(
          {
            incidentType: 'MANUAL_DISPATCH',
            liveAiEnabled: settings.liveAiEnabled,
            liveContext: {
              regionName: activeRegion.name,
              weatherSummary,
              originWarehouse: originWh,
              destinationCamp: destCamp,
              truck: truckObj,
              osrmRoute,
              activeHazardsCount: hazardPayload.length,
              incidentSummary: incidentContext
                ? `Triggered by live Driver SOS: ${incidentContext.note}`
                : undefined,
            },
          },
          (event) => {
            if (event.type === 'agent_thinking') {
              setThinkingAgent({
                role: event.role,
                agentNumber: event.agentNumber,
                agentName: event.agentName,
              });
            } else if (event.type === 'agent_message') {
              setThinkingAgent(null);
              setLiveAgentFeed((prev) => [event.message, ...prev].slice(0, 40));
            } else if (event.type === 'fallback_notice') {
              setFallbackNotice(event.reason);
            } else if (event.type === 'proposal_ready') {
              setLivePendingProposal(event.proposal);
              if (event.proposal) {
                speakAlert(
                  `Live OSRM dispatch ready in ${activeRegion.name}. ${osrmRoute.distanceKm} kilometers, ETA ${osrmRoute.etaMinutes} minutes.`,
                );
              }
            } else if (event.type === 'complete') {
              setThinkingAgent(null);
            }
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setBannerError(err instanceof Error ? err.message : 'Live 4-agent OSRM coordination failed.');
        }
      } finally {
        setThinkingAgent(null);
        setIsStreaming(false);
      }
    },
    [
      activeRegion,
      activeWarehouses,
      activeCamps,
      activeTrucks,
      activeHazards,
      mergedFacilities,
      liveWeather,
      settings.liveAiEnabled,
      speakAlert,
    ],
  );

  // DEMO MODE 4-AGENT COORDINATION (isolated from Firestore)
  const runDemoCoordination = useCallback(
    async (incidentType: IncidentType, manualOrder?: ManualOrderInput) => {
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;

      setDetailCardOpen(true);
      setIsStreaming(true);
      setFallbackNotice(null);
      setProposalError(null);
      setBannerError(null);
      setThinkingAgent({
        role: 'HAZARD',
        agentNumber: '01',
        agentName: 'Hazard Monitor Agent',
      });

      try {
        await streamCoordinationApi(
          {
            incidentType,
            liveAiEnabled: settings.liveAiEnabled,
            manualOrder,
          },
          (event) => {
            if (event.type === 'state_sync') {
              setWorldCache((prev) => ({ ...event.state, meta: prev.meta }));
            } else if (event.type === 'agent_thinking') {
              setThinkingAgent({
                role: event.role,
                agentNumber: event.agentNumber,
                agentName: event.agentName,
              });
            } else if (event.type === 'agent_message') {
              setThinkingAgent(null);
              setWorldCache((prev) => ({
                ...prev,
                agentFeed: [event.message, ...prev.agentFeed].slice(0, 40),
              }));
            } else if (event.type === 'fallback_notice') {
              setFallbackNotice(event.reason);
            } else if (event.type === 'proposal_ready') {
              setWorldCache((prev) => ({ ...prev, pendingProposal: event.proposal }));
            } else if (event.type === 'complete') {
              setThinkingAgent(null);
            }
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setBannerError(err instanceof Error ? err.message : 'Coordination pipeline failed.');
        }
      } finally {
        setThinkingAgent(null);
        setIsStreaming(false);
        void queryClient.invalidateQueries({ queryKey: ['worldState'] });
      }
    },
    [settings.liveAiEnabled, setWorldCache, queryClient],
  );

  const handleTriggerDisaster = useCallback(
    (incident: Exclude<IncidentType, 'MANUAL_DISPATCH'>) => {
      void runDemoCoordination(incident);
    },
    [runDemoCoordination],
  );

  const handleCreateOrder = useCallback(
    (input: ManualOrderInput) => {
      navigate('/');
      if (isDemo) {
        void runDemoCoordination('MANUAL_DISPATCH', input);
      } else {
        void runLiveRegionCoordination();
      }
    },
    [navigate, isDemo, runDemoCoordination, runLiveRegionCoordination],
  );

  const handleDriverRoadBlockedSos = useCallback(
    (truck: SupplyTruck) => {
      navigate('/');
      setSelectedEntity({ kind: 'TRUCK', id: truck.id });
      mapHandleRef.current?.flyToCoords(truck.currentCoords, 13);
      const incident: Exclude<IncidentType, 'MANUAL_DISPATCH'> =
        truck.id === 'TRK-01' ? 'FLASH_FLOOD' : 'BRIDGE_COLLAPSE';
      void runDemoCoordination(incident);
    },
    [navigate, runDemoCoordination],
  );

  // AUTHENTICATED LIVE DRIVER SOS -> FIRESTORE (OR OFFLINE QUEUE)
  const handleSubmitLiveDriverSos = useCallback(
    async (payload: LiveDriverSosSubmission) => {
      const idempotencyKey = generateIdempotencyKey('SOS');
      if (!effectiveOnline) {
        const mut = createQueuedMutation({
          type: 'ROAD_DAMAGE_REPORT',
          organisationId: effectiveOrgId,
          actorRole: settings.operatorRole,
          payload: { ...payload, regionId: activeRegion.id },
        });
        const nextQueue = await enqueueOfflineMutation(mut);
        setOfflineQueue(nextQueue);
        return { delivered: false, queuedOffline: true, incidentId: mut.id };
      }

      if (!firebaseAuth.user || !firebaseAuth.profile) {
        throw new Error('Sign in with Google before transmitting live SOS.');
      }

      const res = await submitDriverSosInFirestore({
        uid: firebaseAuth.user.uid,
        driverName: firebaseAuth.profile.displayName,
        organisationId: effectiveOrgId,
        regionId: activeRegion.id,
        vehicleId: payload.vehicleId,
        incidentType: payload.incidentType,
        severity: payload.severity,
        latitude: payload.latitude,
        longitude: payload.longitude,
        accuracyMeters: payload.accuracyMeters,
        locationSource: payload.locationSource,
        note: payload.note,
        idempotencyKey,
      });

      mapHandleRef.current?.flyToCoords([payload.latitude, payload.longitude], 14);
      speakAlert(`Live Field Driver SOS received in ${activeRegion.name}.`);
      return { delivered: true, queuedOffline: false, incidentId: res.incidentId };
    },
    [
      effectiveOnline,
      effectiveOrgId,
      settings.operatorRole,
      activeRegion.id,
      activeRegion.name,
      firebaseAuth.user,
      firebaseAuth.profile,
      speakAlert,
    ],
  );

  // HUMAN APPROVAL OF PROPOSAL (Firestore Transaction in Real Mode, Express API in Demo Mode)
  const handleResolveProposal = useCallback(
    async (params: {
      decision: 'APPROVE' | 'OVERRIDE' | 'CANCEL';
      overrideWarehouseId?: string;
      overrideTruckId?: string;
      note?: string;
    }) => {
      if (!activePendingProposal) return;
      setIsResolvingProposal(true);
      setProposalError(null);
      try {
        if (!isDemo) {
          if (params.decision === 'CANCEL') {
            setLivePendingProposal(null);
            return;
          }
          if (!firebaseAuth.user || !firebaseAuth.profile) {
            throw new Error('Sign in with Google to commit transactional dispatch orders to Firestore.');
          }
          const verdict = activePendingProposal.safetyEvaluation?.verdict ?? 'PASS';
          if (verdict === 'BLOCKED') {
            throw new Error('Safety Governor blocked this dispatch proposal.');
          }
          const targetWarehouseId =
            params.overrideWarehouseId || activePendingProposal.originWarehouseId;
          const originWh = activeWarehouses.find((w) => w.id === targetWarehouseId);
          const { orderId } = await commitDispatchTransactionInFirestore({
            uid: firebaseAuth.user.uid,
            actorRole: firebaseAuth.profile.role,
            organisationId: effectiveOrgId,
            regionId: activeRegion.id,
            originWarehouseId: targetWarehouseId,
            originWarehouseName: originWh?.name || activePendingProposal.originWarehouseName,
            originWarehouse: originWh,
            destinationCampId: activePendingProposal.destinationCampId,
            destinationCampName: activePendingProposal.destinationCampName,
            truckId: params.overrideTruckId || activePendingProposal.truckId,
            truckCallsign: activePendingProposal.truckCallsign,
            etaMinutes: activePendingProposal.updatedEtaMinutes,
            routeDistanceKm: activePendingProposal.alternativeDistanceKm,
            corridorName: activePendingProposal.explainable.whyRoute,
            justification: params.note
              ? `${activePendingProposal.justification} [Operator note: ${params.note}]`
              : activePendingProposal.justification,
            safetyVerdict: verdict,
            cargo: activePendingProposal.cargo,
            idempotencyKey: activePendingProposal.idempotencyKey,
          });
          setLivePendingProposal(null);
          speakAlert(`Order ${orderId} committed to Firestore and dispatched.`);
          return;
        }

        const res = await resolveOrderDecisionApi({
          proposalId: activePendingProposal.id,
          idempotencyKey: activePendingProposal.idempotencyKey,
          decision: params.decision,
          operatorRole: settings.operatorRole,
          organisationId: effectiveOrgId,
          overrideWarehouseId: params.overrideWarehouseId,
          overrideTruckId: params.overrideTruckId,
          note: params.note,
        });
        setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
        if (params.decision !== 'CANCEL') {
          speakAlert(`Order ${res.order.id} approved and dispatched.`);
        }
      } catch (err) {
        setProposalError(err instanceof Error ? err.message : 'Failed to process approval.');
      } finally {
        setIsResolvingProposal(false);
      }
    },
    [
      activePendingProposal,
      activeWarehouses,
      isDemo,
      firebaseAuth.user,
      firebaseAuth.profile,
      effectiveOrgId,
      activeRegion.id,
      settings.operatorRole,
      setWorldCache,
      speakAlert,
    ],
  );

  // Hands-Free Voice Dispatch
  const handleToggleVoiceDispatch = useCallback(() => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceNotice('Web Speech API unavailable in this browser — use header controls.');
      setTimeout(() => setVoiceNotice(null), 4000);
      return;
    }

    if (voiceListening) {
      setVoiceListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setVoiceListening(true);
      setVoiceNotice('Listening... Say "Dispatch", "Alerts", "Driver SOS", or "Demo flood"');

      recognition.onresult = (event: any) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript ?? '').toLowerCase();
        setVoiceListening(false);
        setVoiceNotice(`Voice command: "${transcript}"`);
        setTimeout(() => setVoiceNotice(null), 4000);

        if (transcript.includes('alert') || transcript.includes('sos')) {
          setIncidentsDrawerOpen(true);
        } else if (transcript.includes('driver')) {
          setDriverPreviewOpen(true);
        } else if (transcript.includes('dispatch')) {
          if (isDemo) {
            handleTriggerDisaster('FLASH_FLOOD');
          } else {
            void runLiveRegionCoordination();
          }
        } else if (transcript.includes('hub') || transcript.includes('what if')) {
          setOpsHubTab('whatif');
          setOpsHubOpen(true);
        }
      };
      recognition.onerror = () => setVoiceListening(false);
      recognition.onend = () => setVoiceListening(false);
      recognition.start();
    } catch {
      setVoiceListening(false);
    }
  }, [voiceListening, isDemo, handleTriggerDisaster, runLiveRegionCoordination]);

  // Offline Queue Sync Loop
  const handleRetryOfflineSync = useCallback(
    async (
      resolutionOverrides?: Record<string, 'KEEP_SERVER' | 'APPLY_CLIENT_DELTA' | 'DISCARD'>,
    ) => {
      const currentQueue = await listQueuedMutations();
      if (currentQueue.length === 0) return;
      setIsSyncingQueue(true);
      try {
        const res = await syncOfflineQueueApi(currentQueue, resolutionOverrides);
        setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
        for (const r of res.results) {
          if (r.outcome === 'APPLIED' || r.outcome === 'DUPLICATE_IGNORED') {
            await removeQueuedMutation(r.mutationId);
          } else if (r.outcome === 'CONFLICT' && r.conflict) {
            const target = currentQueue.find((m) => m.id === r.mutationId);
            if (target) {
              await updateQueuedMutation(r.mutationId, attachConflictToMutation(target, r.conflict));
            }
          }
        }
        setOfflineQueue(await listQueuedMutations());
      } finally {
        setIsSyncingQueue(false);
      }
    },
    [setWorldCache],
  );

  useEffect(() => {
    if (effectiveOnline && offlineQueue.some((m) => m.status === 'PENDING')) {
      void handleRetryOfflineSync();
    }
  }, [effectiveOnline, offlineQueue.length, handleRetryOfflineSync]);

  const handleSubmitFieldMutation = useCallback(
    async (params: {
      type: 'ROAD_DAMAGE_REPORT' | 'WAREHOUSE_STOCK_UPDATE' | 'EMERGENCY_SUPPLY_REQUEST';
      payload: Record<string, unknown>;
      baseVersionTimestamp?: string;
    }) => {
      const mut = createQueuedMutation({
        type: params.type,
        organisationId: effectiveOrgId,
        actorRole: settings.operatorRole,
        payload: params.payload,
        baseVersionTimestamp: params.baseVersionTimestamp,
      });
      if (!effectiveOnline || params.type === 'WAREHOUSE_STOCK_UPDATE') {
        const nextQueue = await enqueueOfflineMutation(mut);
        setOfflineQueue(nextQueue);
        if (effectiveOnline) await handleRetryOfflineSync();
        return;
      }
      if (params.type === 'ROAD_DAMAGE_REPORT') {
        const res = await submitFieldReportApi({
          idempotencyKey: mut.idempotencyKey,
          category: (params.payload.category as any) || 'DAMAGED_ROAD',
          title: String(params.payload.title || 'Field Report'),
          description: String(params.payload.description || ''),
          coords: (params.payload.coords as LatLngTuple) || [
            activeRegion.latitude,
            activeRegion.longitude,
          ],
          locationAccuracyMeters: Number(params.payload.locationAccuracyMeters ?? 35),
          organisationId: effectiveOrgId,
          reporterRef: String(params.payload.reporterRef || 'Field Officer'),
        });
        setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
      }
    },
    [effectiveOnline, effectiveOrgId, settings.operatorRole, activeRegion, handleRetryOfflineSync, setWorldCache],
  );

  const handleToggleWarehouse = useCallback(
    async (warehouseId: string) => {
      setBannerError(null);
      try {
        if (!isDemo) {
          if (!firebaseAuth.user) {
            throw new Error('Sign in with Google to update live Firestore warehouse status.');
          }
          const wh = activeWarehouses.find((w) => w.id === warehouseId);
          if (wh) {
            await toggleWarehouseStatusInFirestore(warehouseId, wh.status, {
              uid: firebaseAuth.user.uid,
              organisationId: effectiveOrgId,
              regionId: activeRegion.id,
              fallbackWarehouse: wh,
            });
          }
          return;
        }
        const next = await toggleWarehouseApi(warehouseId, settings.operatorRole);
        setWorldCache((prev) => ({ ...next, meta: prev.meta }));
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Warehouse status update failed.');
      }
    },
    [
      isDemo,
      firebaseAuth.user,
      activeWarehouses,
      effectiveOrgId,
      activeRegion.id,
      settings.operatorRole,
      setWorldCache,
    ],
  );

  const handleAdjustStock = useCallback(
    async (warehouseId: string, supplyKey: SupplyKey, delta: number) => {
      setBannerError(null);
      try {
        if (!isDemo) {
          if (!firebaseAuth.user) {
            throw new Error('Sign in with Google to adjust live Firestore warehouse inventory.');
          }
          const wh = activeWarehouses.find((w) => w.id === warehouseId);
          await adjustWarehouseStockInFirestore({
            warehouseId,
            supplyKey,
            delta,
            uid: firebaseAuth.user.uid,
            organisationId: effectiveOrgId,
            regionId: activeRegion.id,
            fallbackWarehouse: wh,
          });
          return;
        }
        const next = await adjustWarehouseStockApi(
          warehouseId,
          supplyKey,
          delta,
          settings.operatorRole,
        );
        setWorldCache((prev) => ({ ...next, meta: prev.meta }));
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Stock adjustment rejected.');
      }
    },
    [
      isDemo,
      firebaseAuth.user,
      activeWarehouses,
      effectiveOrgId,
      activeRegion.id,
      settings.operatorRole,
      setWorldCache,
    ],
  );

  const handleTruckDelivered = useCallback(
    async (truckId: string) => {
      if (!isDemo) return;
      try {
        const next = await markTruckDeliveredApi(truckId);
        setWorldCache((prev) => ({ ...next, meta: prev.meta }));
      } catch {
        // non-blocking
      }
    },
    [isDemo, setWorldCache],
  );

  const handleResetDemo = useCallback(async () => {
    if (!isDemo) return;
    streamAbortRef.current?.abort();
    setThinkingAgent(null);
    setFallbackNotice(null);
    setProposalError(null);
    setBannerError(null);
    setProjectedWaypoints(null);
    try {
      const fresh = await resetSimulationApi();
      setWorldCache((prev) => ({ ...fresh, meta: prev.meta }));
      mapHandleRef.current?.recenter();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Simulation reset failed.');
    }
  }, [isDemo, setWorldCache]);

  const handleToggleLayer = useCallback((layerId: MapLayerId) => {
    setEnabledLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  }, []);

  const handleOpenEvidence = useCallback((ids?: string[]) => {
    setEvidenceHighlightIds(ids);
    setEvidenceOpen(true);
  }, []);

  const handleToggleDisasterCategory = useCallback((category: DisasterCategory) => {
    setEnabledDisasterCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  }, []);

  const handleCreateVolunteerCamp = useCallback(
    async (payload: {
      name: string;
      country: string;
      region: string;
      coordinates: LatLngTuple;
      capacityStatus: CampCapacityStatus;
      supplies: CampAvailableSupplies;
      reportedBy: string;
      contactOrNote?: string;
    }) => {
      await createVolunteerCampApi(payload);
      await queryClient.invalidateQueries({ queryKey: ['volunteerCampsGlobal'] });
      mapHandleRef.current?.flyToCoords(payload.coordinates, 13);
    },
    [queryClient],
  );

  const handleUpvoteVolunteerCamp = useCallback(
    async (campId: string) => {
      try {
        await upvoteVolunteerCampApi(campId);
        await queryClient.invalidateQueries({ queryKey: ['volunteerCampsGlobal'] });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to upvote volunteer camp.');
      }
    },
    [queryClient],
  );

  const handleRouteToSafeCoords = useCallback(
    async (targetCoords: LatLngTuple, targetName: string) => {
      setIsRoutingSafeCamp(true);
      setSafeCampNotice(null);
      try {
        const originCoords: LatLngTuple =
          liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
            ? [liveGps.fix.latitude, liveGps.fix.longitude]
            : activeWarehouses[0]?.coords ?? [activeRegion.latitude, activeRegion.longitude];

        const activeHazardPayload = activeHazards
          .filter((h) => h.active)
          .map((h) => ({
            id: h.id,
            center: h.center,
            radiusMeters: 900,
            polygon: h.polygon,
          }));

        const route = await fetchOsrmSafeRoute({
          origin: originCoords,
          destination: targetCoords,
          hazards: activeHazardPayload,
        });

        setLiveOsrmRoute(route);
        setSafeCampTarget({
          id: `TARGET-${Date.now()}`,
          name: targetName,
          categoryLabel: 'SAFE EVACUATION DESTINATION',
          sourceLabel: 'OSM_SHELTER',
          coords: targetCoords,
          distanceKm: route.distanceKm,
        });
        if (route.waypoints.length >= 2) {
          mapHandleRef.current?.flyToCoords(
            route.waypoints[Math.floor(route.waypoints.length / 2)],
            13,
          );
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to compute OSRM evacuation route.');
      } finally {
        setIsRoutingSafeCamp(false);
      }
    },
    [liveGps.fix, activeWarehouses, activeRegion, activeHazards],
  );

  const handleFindNearestSafeCamp = useCallback(async () => {
    setIsRoutingSafeCamp(true);
    setSafeCampNotice(null);
    try {
      const originCoords: LatLngTuple =
        liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
          ? [liveGps.fix.latitude, liveGps.fix.longitude]
          : [activeRegion.latitude, activeRegion.longitude];

      const solverResult = findNearestSafeCamp({
        origin: originCoords,
        shelters: globalSheltersGeoJson?.features ?? [],
        volunteerCamps: volunteerCampsData?.camps ?? [],
        regionalCamps: activeCamps,
        disasters: globalDisastersGeoJson?.features ?? [],
        hazards: activeHazards,
      });

      if (!solverResult.nearestSafe) {
        setSafeCampTarget(null);
        setSafeCampNotice(
          `No verified safe shelter found outside danger polygons (${solverResult.excludedUnsafeCount} excluded). Pan or pin a volunteer camp.`,
        );
        return;
      }

      const activeHazardPayload = activeHazards
        .filter((h) => h.active)
        .map((h) => ({
          id: h.id,
          center: h.center,
          radiusMeters: 900,
          polygon: h.polygon,
        }));

      const route = await fetchOsrmSafeRoute({
        origin: originCoords,
        destination: solverResult.nearestSafe.coords,
        hazards: activeHazardPayload,
      });

      setLiveOsrmRoute(route);
      setSafeCampTarget({
        ...solverResult.nearestSafe,
        distanceKm: route.distanceKm || solverResult.nearestSafe.distanceKm,
      });
      if (route.waypoints.length >= 2) {
        mapHandleRef.current?.flyToCoords(
          route.waypoints[Math.floor(route.waypoints.length / 2)],
          13,
        );
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to route to nearest safe camp.');
    } finally {
      setIsRoutingSafeCamp(false);
    }
  }, [
    liveGps.fix,
    activeRegion,
    globalSheltersGeoJson?.features,
    volunteerCampsData?.camps,
    activeCamps,
    globalDisastersGeoJson?.features,
    activeHazards,
  ]);

  const deliveryProofOrder: ReliefOrder | null = useMemo(
    () => activeOrders.find((o) => o.id === deliveryProofOrderId) ?? null,
    [activeOrders, deliveryProofOrderId],
  );

  const onlineWarehousesCount = useMemo(
    () => activeWarehouses.filter((w) => w.status !== 'OFFLINE').length,
    [activeWarehouses],
  );
  const pendingOrdersCount = activePendingProposal ? 1 : 0;
  const openLiveIncidentsCount = useMemo(
    () =>
      firestoreData.incidents.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CANCELLED')
        .length,
    [firestoreData.incidents],
  );

  return (
    <div
      className={`relative w-full h-[100dvh] overflow-hidden ${
        settings.highContrast ? 'high-contrast' : ''
      }`}
    >
      {/* Keyboard Skip Link for Accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-full focus:bg-[#0b2cf2] focus:text-white focus:text-[12px] focus:font-semibold focus:shadow-lg"
      >
        Skip to live command map and controls
      </a>

      {/* Screen-reader live operational announcer */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {thinkingAgent
          ? `${thinkingAgent.agentName} is evaluating ${activeRegion.name}.`
          : `Active region ${activeRegion.name}, threat level ${activeKpis.threatLevel}.`}
      </div>

      {/* Full-Viewport Minimalist Light OpenStreetMap Stage */}
      <CommandMap
        ref={mapHandleRef}
        regionCenter={[activeRegion.latitude, activeRegion.longitude]}
        regionZoom={activeRegion.zoom}
        warehouses={activeWarehouses}
        camps={activeCamps}
        trucks={activeTrucks}
        roadSegments={isDemo ? demoWorld.roadSegments : []}
        hazards={activeHazards}
        pendingProposal={activePendingProposal}
        selectedEntity={selectedEntity}
        weather={liveWeather}
        lowBandwidth={settings.lowBandwidth}
        tileStyle={tileStyle}
        is3D={is3D}
        showRoadGraph={showRoadGraph}
        enabledLayers={enabledLayers}
        operationalReports={isDemo ? demoWorld.operationalReports : []}
        projectedWaypoints={projectedWaypoints}
        discoveredFacilities={mergedFacilities}
        liveIncidents={isDemo ? [] : firestoreData.incidents}
        liveAlerts={isDemo ? [] : gdacsData?.regionalAlerts}
        liveOsrmRoute={liveOsrmRoute}
        liveGpsFix={liveGps.fix}
        globalDisasters={globalDisastersGeoJson?.features ?? []}
        enabledDisasterCategories={enabledDisasterCategories}
        globalShelters={globalSheltersGeoJson?.features ?? []}
        showOsmShelters={showOsmShelters}
        showOsmHospitals={showOsmHospitals}
        volunteerCamps={volunteerCampsData?.camps ?? []}
        showVolunteerCamps={showVolunteerCamps}
        onSelectEntity={handleSelectEntity}
        onSelectFacility={(fac) => setSelectedFacility(fac)}
        onSelectIncident={() => setIncidentsDrawerOpen(true)}
        onRouteToSafeCoords={(coords, name) => void handleRouteToSafeCoords(coords, name)}
        onUpvoteVolunteerCamp={(campId) => void handleUpvoteVolunteerCamp(campId)}
        onInspectDisasterArea={(coords) => {
          setShelterScanCenter(coords);
          mapHandleRef.current?.flyToCoords(coords, 11);
        }}
        onTruckDelivered={handleTruckDelivered}
      />

      {/* Floating Header with Global Region Switcher, Auth & Mode Control */}
      <KpiHeader
        kpis={activeKpis}
        settings={settings}
        operationalMode={operationalMode}
        activeRegion={activeRegion}
        firebaseSyncStatus={firebaseSyncStatus}
        userProfile={firebaseAuth.profile}
        signingIn={firebaseAuth.signingIn}
        liveIncidentsCount={openLiveIncidentsCount}
        regionalAlertsCount={gdacsData?.regionalAlerts.length ?? 0}
        discoveredFacilitiesCount={mergedFacilities.length}
        hasGeminiKey={Boolean(demoWorld.meta?.hasGeminiKey)}
        isBusy={isStreaming}
        onlineWarehousesCount={onlineWarehousesCount}
        pendingOrdersCount={pendingOrdersCount}
        weather={liveWeather}
        weatherLoading={weatherLoading}
        warehouses={activeWarehouses}
        camps={activeCamps}
        trucks={activeTrucks}
        organisations={isDemo ? demoWorld.organisations : realConnectedWorld.organisations}
        syncStatus={syncStatus}
        offlineQueueCount={offlineQueue.length}
        voiceListening={voiceListening}
        gpsLocating={liveGps.locating}
        gpsError={liveGps.error}
        t={t}
        onSelectRegion={handleSelectRegion}
        onLocateMyGps={handleLocateMyGps}
        onChangeOperationalMode={handleChangeOperationalMode}
        onSignIn={() => void firebaseAuth.signIn()}
        onSignOut={() => void firebaseAuth.signOut()}
        onOpenIncidentsDrawer={() => setIncidentsDrawerOpen(true)}
        onOpenRegisterAsset={() => setRegisterAssetOpen(true)}
        onRunLiveRegionCoordination={() => void runLiveRegionCoordination()}
        onUpdateSettings={handleUpdateSettings}
        onReset={() => void handleResetDemo()}
        onTriggerDisaster={handleTriggerDisaster}
        onQuickDispatchOrder={handleCreateOrder}
        onSelectEntity={handleSelectEntity}
        onOpenDriverPreview={() => setDriverPreviewOpen(true)}
        onOpenOpsHub={() => setOpsHubOpen(true)}
        onToggleVoiceDispatch={handleToggleVoiceDispatch}
      />

      {voiceNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[146px] lg:top-[108px] left-1/2 -translate-x-1/2 max-w-[92vw] z-40 px-4 py-2 rounded-full bg-[#141618] text-white text-[12px] font-medium shadow-lg"
        >
          {voiceNotice}
        </div>
      )}

      {/* Lazy-Loaded Secondary Modals & Drawers (zero initial bundle cost until opened) */}
      <Suspense fallback={null}>
        {driverPreviewOpen && (
          <DriverPreviewModal
            open={driverPreviewOpen}
            operationalMode={operationalMode}
            activeRegion={activeRegion}
            browserOnline={effectiveOnline}
            userProfile={firebaseAuth.profile}
            signingIn={firebaseAuth.signingIn}
            trucks={activeTrucks}
            camps={activeCamps}
            pendingProposal={activePendingProposal}
            thinkingAgent={thinkingAgent}
            isBusy={isStreaming}
            liveGps={liveGps}
            onClose={() => setDriverPreviewOpen(false)}
            onSignIn={() => void firebaseAuth.signIn()}
            onFocusGpsOnMap={(coords) => mapHandleRef.current?.flyToCoords(coords, 14)}
            onReportRoadBlockedSos={handleDriverRoadBlockedSos}
            onSubmitLiveDriverSos={handleSubmitLiveDriverSos}
            onSendLiveVehicleGps={async (p) => {
              await updateTruckGpsInFirestore(p);
            }}
            onOpenEvacuationWaypoints={() => {
              setDriverPreviewOpen(false);
              setEvacuationWaypointsOpen(true);
            }}
          />
        )}

        {selectedFacility && (
          <FacilityDetailDrawer
            facility={selectedFacility}
            userProfile={firebaseAuth.profile}
            onClose={() => setSelectedFacility(null)}
            onSignIn={() => void firebaseAuth.signIn()}
            onVerifyFacility={async (p) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await verifyFacilityInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                facility: p.facility,
                verificationStatus: p.verificationStatus,
                operationalStatus: p.operationalStatus,
                note: p.note,
              });
            }}
            onRegisterAsWarehouse={async (fac) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await registerWarehouseInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                regionId: activeRegion.id,
                regionLabel: activeRegion.name,
                name: fac.name,
                latitude: fac.coords[0],
                longitude: fac.coords[1],
                medicalKits: 150,
                drinkingWaterL: 4500,
                foodPacks: 600,
                powerGenerators: 4,
              });
            }}
            onRegisterAsCamp={async (fac) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await registerReliefCampInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                regionId: activeRegion.id,
                sector: activeRegion.name,
                name: fac.name,
                latitude: fac.coords[0],
                longitude: fac.coords[1],
                population: 500,
                priority: 'HIGH',
                unmetMedicalKits: 80,
                unmetDrinkingWaterL: 2000,
                unmetFoodPacks: 300,
                unmetPowerGenerators: 2,
              });
            }}
          />
        )}

        {incidentsDrawerOpen && (
          <IncidentSosDrawer
            open={incidentsDrawerOpen}
            activeRegion={activeRegion}
            incidents={firestoreData.incidents}
            regionalAlerts={gdacsData?.regionalAlerts ?? []}
            globalAlerts={gdacsData?.globalAlerts ?? []}
            alertsProvider={gdacsData?.provider ?? 'GDACS'}
            userProfile={firebaseAuth.profile}
            onClose={() => setIncidentsDrawerOpen(false)}
            onFocusCoords={(coords) => {
              mapHandleRef.current?.flyToCoords(coords, 13);
              setIncidentsDrawerOpen(false);
            }}
            onUpdateIncidentStatus={async (p) => {
              if (!firebaseAuth.user) return;
              await updateIncidentStatusInFirestore({
                incidentId: p.incidentId,
                uid: firebaseAuth.user.uid,
                status: p.status,
                verification: p.verification,
              });
            }}
            onRunAgentRerouteForIncident={(inc) => {
              void runLiveRegionCoordination(inc);
            }}
          />
        )}

        {registerAssetOpen && (
          <RegisterAssetModal
            open={registerAssetOpen}
            activeRegion={activeRegion}
            userProfile={firebaseAuth.profile}
            liveGpsCoords={
              liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
                ? [liveGps.fix.latitude, liveGps.fix.longitude]
                : undefined
            }
            onAcquireGps={async () => {
              const res = await liveGps.acquireFix({ resolveRegion: false });
              return res ? [res.fix.latitude, res.fix.longitude] : null;
            }}
            onClose={() => setRegisterAssetOpen(false)}
            onSignIn={() => void firebaseAuth.signIn()}
            onCreateWarehouse={async (data) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await registerWarehouseInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                regionId: activeRegion.id,
                regionLabel: activeRegion.name,
                ...data,
              });
            }}
            onCreateCamp={async (data) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await registerReliefCampInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                regionId: activeRegion.id,
                ...data,
              });
            }}
            onCreateTruck={async (data) => {
              if (!firebaseAuth.user) throw new Error('Sign in required.');
              await registerTruckInFirestore({
                uid: firebaseAuth.user.uid,
                organisationId: effectiveOrgId,
                regionId: activeRegion.id,
                ...data,
              });
            }}
          />
        )}

        {opsHubOpen && (
          <OperationsHubModal
            open={opsHubOpen}
            initialTab={opsHubTab}
            operationalMode={operationalMode}
            activeRegion={activeRegion}
            liveGpsCoords={
              liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
                ? [liveGps.fix.latitude, liveGps.fix.longitude]
                : undefined
            }
            world={isDemo ? demoWorld : realConnectedWorld}
            operatorRole={settings.operatorRole}
            organisationId={effectiveOrgId}
            syncStatus={syncStatus}
            simulateOffline={simulateOffline}
            offlineQueue={offlineQueue}
            activeProjectedWaypoints={projectedWaypoints}
            onClose={() => setOpsHubOpen(false)}
            onToggleSimulateOffline={() => setSimulateOffline((p) => !p)}
            onUpdateFairSharePolicy={async (patch: Partial<AllocationPolicy>) => {
              const res = await updateFairSharePolicyApi(patch, settings.operatorRole);
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
            onRunWhatIf={async (scenarioId: WhatIfScenarioId, seed: number) => {
              const res = await runWhatIfScenarioApi({
                scenarioId,
                seed,
                operatorRole: settings.operatorRole,
              });
              return res.comparison;
            }}
            onProjectWhatIfRoute={(pts) => setProjectedWaypoints(pts)}
            onSubmitFieldMutation={handleSubmitFieldMutation}
            onRetryOfflineSync={handleRetryOfflineSync}
            onVerifyReport={async (p) => {
              const res = await verifyFieldReportApi({
                reportId: p.reportId,
                decision: p.decision,
                actorRef: `Operator (${settings.operatorRole})`,
                actorRole: settings.operatorRole,
                note: p.note,
              });
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
            onIngestCapXml={async (xml) => {
              const res = await ingestCapXmlApi(xml);
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
              return res.validation;
            }}
            onImportGeoJson={async (rawJson) => {
              const parsed = JSON.parse(rawJson);
              const res = await importGeoJsonApi(parsed, settings.operatorRole);
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
              return res.importedCount;
            }}
            onPublishOffer={async (p) => {
              const res = await publishResourceOfferApi({
                idempotencyKey: generateIdempotencyKey('OFF'),
                organisationId: effectiveOrgId,
                warehouseId: p.warehouseId,
                cargo: {
                  medicalKits: p.medicalKits,
                  drinkingWaterL: p.drinkingWaterL,
                  foodPacks: p.foodPacks,
                  powerGenerators: p.powerGenerators,
                },
                transportVehicleCapacity: 1,
                note: p.note,
                actorRole: settings.operatorRole,
              });
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
            onPledgeOffer={async (offerId) => {
              const res = await pledgeResourceOfferApi({
                offerId,
                idempotencyKey: generateIdempotencyKey('PLG'),
                claimingOrgId: effectiveOrgId,
                actorRole: settings.operatorRole,
              });
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
            onSubmitFeedback={async (p: {
              replayId: string;
              orderId?: string;
              category: OperatorFeedbackCategory;
              note: string;
            }) => {
              const res = await submitOperatorFeedbackApi({
                ...p,
                actorRole: settings.operatorRole,
                organisationId: effectiveOrgId,
              });
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
            onOpenEvidenceDrawer={handleOpenEvidence}
          />
        )}

        {evidenceOpen && (
          <EvidenceDrawer
            open={evidenceOpen}
            evidenceRecords={activeEvidenceRecords}
            dataSources={activeDataSources}
            highlightIds={evidenceHighlightIds}
            safetyEvaluation={activePendingProposal?.safetyEvaluation}
            onClose={() => setEvidenceOpen(false)}
          />
        )}

        {deliveryProofOrder && (
          <DeliveryProofDrawer
            order={deliveryProofOrder}
            operatorRole={settings.operatorRole}
            isBusy={isStreaming}
            onClose={() => setDeliveryProofOrderId(null)}
            onSubmitDeliveryProof={async (payload: {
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
            }) => {
              const res = await recordDeliveryProofApi({
                ...payload,
                actorRef: `Operator (${settings.operatorRole})`,
                actorRole: settings.operatorRole,
              });
              setWorldCache((prev) => ({ ...res.state, meta: prev.meta }));
            }}
          />
        )}

        {evacuationWaypointsOpen && (
          <EvacuationWaypointsModal
            open={evacuationWaypointsOpen}
            onClose={() => setEvacuationWaypointsOpen(false)}
            routeResult={liveOsrmRoute}
            originLabel={
              liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
                ? liveGps.fix.placeName
                : activeWarehouses[0]?.name ?? `${activeRegion.name} Staging Point`
            }
            originCoords={
              liveGps.fix.source === 'DEVICE_GPS' || liveGps.fix.source === 'MANUAL_PIN'
                ? [liveGps.fix.latitude, liveGps.fix.longitude]
                : activeWarehouses[0]?.coords ?? [activeRegion.latitude, activeRegion.longitude]
            }
            destinationLabel={
              safeCampTarget?.name ??
              activePendingProposal?.destinationCampName ??
              activeCamps[0]?.name ??
              `${activeRegion.name} Safe Relief Camp`
            }
            destinationCoords={
              safeCampTarget?.coords ??
              activeCamps[0]?.coords ?? [
                activeRegion.latitude + 0.018,
                activeRegion.longitude + 0.018,
              ]
            }
            vehicleCallsign={
              activePendingProposal?.truckCallsign ??
              activeTrucks[0]?.callsign ??
              'FIELD-EVAC-01'
            }
          />
        )}
      </Suspense>

      {/* Error Toast */}
      {(bannerError || firebaseAuth.authError) && (
        <div
          role="alert"
          className="fixed top-[148px] lg:top-[110px] left-1/2 -translate-x-1/2 max-w-[92vw] z-40 px-4 py-2 rounded-full bg-[#e8554e] text-white text-[12px] font-medium shadow-lg flex items-center gap-3"
        >
          <span>{bannerError || firebaseAuth.authError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="underline text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Semantic Main Content Landmark */}
      <main id="main-content" aria-label="ReliefMesh Operational Workspace">
        <Suspense fallback={null}>
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <div className="fixed left-3 sm:left-4 top-[140px] md:top-[98px] z-23 flex flex-col items-start gap-2 pointer-events-none">
                    {isDemo && (
                      <WeatherOverlayWidget
                        weather={liveWeather}
                        hazards={activeHazards}
                        threatLevel={activeKpis.threatLevel}
                        operationalMode={operationalMode}
                        regionName={activeRegion.name}
                      />
                    )}

                    <GlobalDisasterTrackerDock
                      disasters={globalDisastersGeoJson?.features ?? []}
                      shelters={globalSheltersGeoJson?.features ?? []}
                      volunteerCamps={volunteerCampsData?.camps ?? []}
                      enabledCategories={enabledDisasterCategories}
                      onToggleCategory={handleToggleDisasterCategory}
                      showOsmShelters={showOsmShelters}
                      onToggleOsmShelters={() => setShowOsmShelters((p) => !p)}
                      showOsmHospitals={showOsmHospitals}
                      onToggleOsmHospitals={() => setShowOsmHospitals((p) => !p)}
                      showVolunteerCamps={showVolunteerCamps}
                      onToggleVolunteerCamps={() => setShowVolunteerCamps((p) => !p)}
                      onFindNearestSafeCamp={() => void handleFindNearestSafeCamp()}
                      isRoutingSafeCamp={isRoutingSafeCamp}
                      safeCampTarget={safeCampTarget}
                      safeCampRoute={liveOsrmRoute}
                      safeCampNotice={safeCampNotice}
                      onOpenEvacuationWaypoints={() => setEvacuationWaypointsOpen(true)}
                      onCreateVolunteerCamp={handleCreateVolunteerCamp}
                      activeCenterCoords={[activeRegion.latitude, activeRegion.longitude]}
                      activeRegionName={activeRegion.name}
                      activeCountryName={activeRegion.country}
                      lastPolledAt={globalDisastersGeoJson?.meta.generatedAt}
                    />
                  </div>

                  <FloatingDetailCard
                    visible={detailCardOpen || Boolean(activePendingProposal)}
                    activeRegionName={activeRegion.name}
                    operationalMode={operationalMode}
                    selectedEntity={
                      selectedEntity ?? {
                        kind: 'CAMP',
                        id: activeCamps[0]?.id ?? '',
                      }
                    }
                    pendingProposal={activePendingProposal}
                    thinkingAgent={thinkingAgent}
                    fallbackNotice={fallbackNotice}
                    warehouses={activeWarehouses}
                    camps={activeCamps}
                    trucks={activeTrucks}
                    operatorRole={firebaseAuth.profile?.role ?? settings.operatorRole}
                    isResolvingProposal={isResolvingProposal}
                    proposalError={proposalError}
                    t={t}
                    onClose={() => setDetailCardOpen(false)}
                    onCycleEntity={handleCycleEntity}
                    onFocusOnMap={handleFocusOnMap}
                    onResolveProposal={handleResolveProposal}
                    onOpenInventoryOrder={() => navigate('/inventory')}
                    onInspectEvidence={handleOpenEvidence}
                  />

                  <MapControlsDock
                    activeRegionName={activeRegion.name}
                    is3D={is3D}
                    tileStyle={tileStyle}
                    showRoadGraph={showRoadGraph}
                    enabledLayers={enabledLayers}
                    gpsLocating={liveGps.locating}
                    gpsActive={liveGps.fix.source === 'DEVICE_GPS'}
                    onLocateMe={() => void handleLocateMyGps()}
                    onToggle3D={() => setIs3D((p) => !p)}
                    onToggleTileStyle={() => setTileStyle((p) => (p === 'OSM' ? 'TOPO' : 'OSM'))}
                    onZoomIn={() => mapHandleRef.current?.zoomIn()}
                    onZoomOut={() => mapHandleRef.current?.zoomOut()}
                    onRecenter={() => mapHandleRef.current?.recenter()}
                    onToggleRoadGraph={() => setShowRoadGraph((p) => !p)}
                    onToggleLayer={handleToggleLayer}
                  />

                  <BottomDock
                    activeRegionName={activeRegion.name}
                    operationalMode={operationalMode}
                    messages={activeAgentFeed}
                    thinkingAgent={thinkingAgent}
                    threatLevel={activeKpis.threatLevel}
                    camps={activeCamps}
                    warehouses={activeWarehouses}
                    trucks={activeTrucks}
                    selectedEntity={
                      selectedEntity ?? { kind: 'CAMP', id: activeCamps[0]?.id ?? '' }
                    }
                    safetyVerdict={activePendingProposal?.safetyEvaluation?.verdict}
                    lastTiming={isDemo ? demoWorld.lastCoordinationTiming : undefined}
                    onSelectEntity={handleSelectEntity}
                    onInspectEvidence={handleOpenEvidence}
                    externalLeftTab={bottomDockTab}
                    onLeftTabChange={setBottomDockTab}
                  />
                </>
              }
            />

            <Route
              path="/inventory"
              element={
                <InventoryPanel
                  activeRegionName={activeRegion.name}
                  operationalMode={operationalMode}
                  warehouses={activeWarehouses}
                  camps={activeCamps}
                  operatorRole={firebaseAuth.profile?.role ?? settings.operatorRole}
                  isBusy={isStreaming}
                  t={t}
                  onToggleWarehouse={handleToggleWarehouse}
                  onAdjustStock={handleAdjustStock}
                  onCreateOrder={handleCreateOrder}
                />
              }
            />

            <Route
              path="/orders"
              element={
                <OrdersTable
                  activeRegionName={activeRegion.name}
                  operationalMode={operationalMode}
                  orders={activeOrders}
                  auditLogs={isDemo ? demoWorld.auditLogs : realConnectedWorld.auditLogs}
                  kpis={activeKpis}
                  hazards={activeHazards}
                  t={t}
                  onOpenDeliveryProof={(order) => setDeliveryProofOrderId(order.id)}
                  onInspectEvidence={handleOpenEvidence}
                />
              }
            />
          </Routes>
        </Suspense>
      </main>

      {/* Offline, Page-Aware Interactive ReliefMesh Guide Orb */}
      <ReliefMeshGuideOrb
        currentRoute={
          location.pathname === '/inventory' || location.pathname === '/orders'
            ? location.pathname
            : '/'
        }
        onNavigateRoute={(route) => navigate(route)}
        onOpenIncidentsDrawer={() => setIncidentsDrawerOpen(true)}
        onOpenDriverPreview={() => setDriverPreviewOpen(true)}
        onOpenRegisterAsset={() => setRegisterAssetOpen(true)}
        onOpenEvacuationWaypoints={() => setEvacuationWaypointsOpen(true)}
        onOpenEvidenceDrawer={() => handleOpenEvidence()}
        onOpenOpsHubTab={(tab) => {
          setOpsHubTab(tab);
          setOpsHubOpen(true);
        }}
        onSelectBottomDockTab={(tab) => setBottomDockTab(tab)}
      />
    </div>
  );
}

export default function App() {
  return (
    <CommandErrorBoundary>
      <ReliefMeshShell />
    </CommandErrorBoundary>
  );
}
