import { GuideTarget, guideRegistry } from './guideRegistry';

export interface RouteDescriptor {
  path: '/' | '/inventory' | '/orders';
  name: string;
  navGuideId: string;
  summary: string;
}

export const APP_ROUTE_MAP: Record<'/' | '/inventory' | '/orders', RouteDescriptor> = {
  '/': {
    path: '/',
    name: 'Explore & Live Command Map',
    navGuideId: 'nav-live-map',
    summary:
      'Real-time global natural disaster tracking map, relief camps, OSRM hazard-avoiding evacuation corridors, 4-agent swarm pipeline, and fleet tracking.',
  },
  '/inventory': {
    path: '/inventory',
    name: 'Warehouse Inventory & Relief Requests',
    navGuideId: 'nav-inventory',
    summary:
      'Regional warehouse capacities, medical kits, drinking water, food packs, generator stock controls, supplier readiness, and manual emergency relief request creation.',
  },
  '/orders': {
    path: '/orders',
    name: 'Dispatch Orders & Delivery Verification',
    navGuideId: 'nav-orders',
    summary:
      'Audit trail of relief dispatches, live vehicle delivery verification, photo/signature proof of delivery, and swarm response telemetry.',
  },
};

export const RELIEF_MESH_GUIDE_CATALOG: GuideTarget[] = [
  // ============================================================================
  // 1. EXPLORE / LIVE COMMAND MAP
  // ============================================================================
  {
    id: 'nav-live-map',
    title: 'Live Command Map (Explore)',
    description:
      'Switches to the primary 3D/2D OpenStreetMap & MapLibre command map showing global disaster feeds, relief camps, warehouses, and evacuation routes.',
    area: 'Explore',
    keywords: ['explore', 'live map', 'command map', 'home', 'map view', 'globe', 'main screen'],
    aliases: ['open live map', 'go to explore', 'show command map', 'back to map'],
    route: '*',
    elementType: 'navigation',
    interactionPolicy: 'SAFE_NAVIGATE',
    cursorVariant: 'delta-burst',
    cursorTone: 'solid',
    prereq: { type: 'NONE' },
  },
  {
    id: 'find-nearest-safe-camp',
    title: 'Find Nearest Safe Camp & Route',
    description:
      'Acquires your GPS location (or active region center), locates the nearest open relief shelter outside active danger polygons, and plots an OSRM evacuation route.',
    area: 'Explore',
    keywords: ['nearest', 'safe camp', 'evacuate', 'find shelter', 'closest camp', 'help me', 'safe route'],
    aliases: ['find nearest safe camp', 'route to closest shelter', 'where is the nearest relief camp'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-burst',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'map-3d-toggle',
    title: '3D Terrain Pitch Toggle',
    description:
      'Toggles MapLibre between 50-degree 3D tactical pitch and flat 2D overhead cartography for inspecting flood basins and drone corridors.',
    area: 'Explore',
    keywords: ['3d', '2d', 'pitch', 'tilt', 'perspective', 'camera angle', 'terrain view'],
    aliases: ['toggle 3d map', 'switch to 3d view', 'flatten map'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'slate',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'map-layer-switcher',
    title: 'Map Layer & Base Tile Switcher',
    description:
      'Cycles map rendering layers between Vector Command, Satellite Hybrid, and High-Contrast Emergency cartography.',
    area: 'Explore',
    keywords: ['layers', 'satellite', 'tiles', 'map style', 'basemap', 'cartography'],
    aliases: ['change map layers', 'switch map style', 'toggle satellite layers'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'outline',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'map-gps-locate',
    title: 'My Live GPS Location Lock',
    description:
      'Centers the map camera on your device GPS coordinates and calculates distance to nearby hazards and relief shelters.',
    area: 'Explore',
    keywords: ['gps', 'my location', 'locate me', 'coordinates', 'recenter'],
    aliases: ['find my location', 'center on my gps', 'recenter map'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'slate',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },

  // ============================================================================
  // 2. DISASTER ALERTS
  // ============================================================================
  {
    id: 'global-disaster-dock',
    title: 'Global Disaster Mesh Feed (USGS / NASA / GDACS / WMO)',
    description:
      'Displays cached real-time global earthquakes, wildfires, cyclones, floods, and WMO CAP weather warnings with zero external API rate limits.',
    area: 'Disaster Alerts',
    keywords: [
      'disaster',
      'alerts',
      'earthquakes',
      'wildfires',
      'floods',
      'cyclones',
      'tsunami',
      'volcano',
      'usgs',
      'nasa',
      'gdacs',
      'wmo',
      'warnings',
      'hazards',
    ],
    aliases: [
      'show disaster alerts',
      'open global disaster tracker',
      'show earthquakes and floods',
      'live hazard feed',
    ],
    route: '/',
    elementType: 'panel',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'header-alerts-bell',
    title: 'Live Incident & Disaster Alerts Drawer',
    description:
      'Opens the unified Incident & SOS Drawer listing active GDACS red/orange alerts and field driver emergency broadcasts.',
    area: 'Disaster Alerts',
    keywords: ['bell', 'notifications', 'alerts drawer', 'active incidents', 'warning bell', 'emergency feed'],
    aliases: ['open alerts drawer', 'check notifications', 'show incident alerts'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: { type: 'MODAL', modal: 'incidents', viaGuideId: 'header-alerts-bell' },
  },

  // ============================================================================
  // 3. INCIDENT MANAGEMENT
  // ============================================================================
  {
    id: 'incident-sos-drawer',
    title: 'Incident & Field SOS Command Drawer',
    description:
      'Monitors incoming field driver SOS signals, blocked road incidents, and GDACS/USGS severity telemetry with direct map fly-to.',
    area: 'Incident Management',
    keywords: ['incident', 'sos', 'emergency', 'mayday', 'blocked road', 'field incident', 'crisis'],
    aliases: ['manage incidents', 'view sos calls', 'open incident management'],
    route: '*',
    elementType: 'panel',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'slate',
    prereq: { type: 'MODAL', modal: 'incidents', viaGuideId: 'header-alerts-bell' },
  },

  // ============================================================================
  // 4. RELIEF CAMPS
  // ============================================================================
  {
    id: 'bottom-dock-camps',
    title: 'Relief Camps & Shelters Carousel',
    description:
      'Horizontal dock of verified OpenStreetMap shelters, hospitals, and volunteer relief camps with live occupancy, urgency scores, and 1-click route focus.',
    area: 'Relief Camps',
    keywords: [
      'relief camps',
      'shelters',
      'evacuation centers',
      'camps',
      'refugee',
      'assembly points',
      'hospitals',
      'camp cards',
    ],
    aliases: ['open relief camps', 'show shelters', 'browse relief camps', 'find evacuation shelters'],
    route: '/',
    elementType: 'panel',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'pin-volunteer-camp-button',
    title: 'Pin Volunteer Relief Camp',
    description:
      'Opens the crowdsourced volunteer camp reporting form to pin a new shelter with GPS coordinates, capacity status, and community upvote verification.',
    area: 'Relief Camps',
    keywords: ['pin camp', 'volunteer camp', 'report shelter', 'crowdsourced', 'new camp', 'submit shelter'],
    aliases: ['pin a relief camp', 'report new volunteer shelter', 'add volunteer camp'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'slate',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },
  {
    id: 'register-asset-button',
    title: 'Add Hub / Relief Camp / Fleet Unit',
    description:
      'Opens the asset registration modal to onboard a new warehouse hub, official relief camp, or emergency response vehicle.',
    area: 'Relief Camps',
    keywords: ['add hub', 'add camp', 'register asset', 'new warehouse', 'onboard camp', 'create hub'],
    aliases: ['register new camp or hub', 'add hub camp button', 'create new relief hub'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: { type: 'MODAL', modal: 'register_asset', viaGuideId: 'register-asset-button' },
  },

  // ============================================================================
  // 5. WAREHOUSE INVENTORY
  // ============================================================================
  {
    id: 'nav-inventory',
    title: 'Warehouse Inventory & Supplies Tab',
    description:
      'Navigates to the Warehouse Inventory workspace to inspect regional stock of medical kits, drinking water, food rations, and generators.',
    area: 'Warehouse Inventory',
    keywords: [
      'inventory',
      'warehouse',
      'supplies',
      'stock',
      'medical kits',
      'water',
      'food packs',
      'generators',
      'storage',
      'available supplies',
    ],
    aliases: [
      'find available supplies',
      'open warehouse inventory',
      'check stock levels',
      'show medical and water supplies',
    ],
    route: '*',
    elementType: 'navigation',
    interactionPolicy: 'SAFE_NAVIGATE',
    cursorVariant: 'delta-burst',
    cursorTone: 'solid',
    prereq: { type: 'NONE' },
  },
  {
    id: 'inventory-warehouse-cards',
    title: 'Regional Warehouse Stock Cards',
    description:
      'Displays live per-warehouse utilization, online/standby status, and stock breakdowns across Medical Kits, Water (L), Food Packs, and Generators.',
    area: 'Warehouse Inventory',
    keywords: ['warehouse cards', 'hub stock', 'capacity bar', 'depot', 'stock breakdown', 'supply depots'],
    aliases: ['inspect warehouse cards', 'view depot capacities', 'check regional hubs'],
    route: '/inventory',
    elementType: 'panel',
    interactionPolicy: 'SAFE_NAVIGATE',
    cursorVariant: 'delta-ripple',
    cursorTone: 'slate',
    prereq: { type: 'ROUTE', route: '/inventory', viaGuideId: 'nav-inventory' },
  },
  {
    id: 'inventory-stock-controls',
    title: 'Guarded Stock Adjustment & Hub Status Controls',
    description:
      'Allows authorized Logistics Officers to increment/decrement physical inventory or toggle warehouse Online/Standby status.',
    area: 'Warehouse Inventory',
    keywords: ['adjust stock', 'release inventory', 'toggle online', 'standby', 'modify stock', 'plus minus stock'],
    aliases: ['adjust warehouse stock', 'release supplies', 'change warehouse status'],
    route: '/inventory',
    elementType: 'safety_guarded',
    interactionPolicy: 'GUARDED_READ_ONLY',
    cursorVariant: 'arrow-ripple',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/inventory', viaGuideId: 'nav-inventory' },
    safetyNotice:
      'Safety Guard: The Guide Orb highlights stock controls but never modifies or releases inventory automatically. Explicit operator confirmation is required.',
  },

  // ============================================================================
  // 6. SUPPLIER MANAGEMENT
  // ============================================================================
  {
    id: 'ops-hub-network-tab',
    title: 'Partner Supplier & Cold-Chain Network',
    description:
      'Opens the Partner Supplier Network inside Operations Hub to review verified medical, water, and generator suppliers, lead times, and cold-chain telemetry.',
    area: 'Supplier Management',
    keywords: [
      'supplier',
      'suppliers',
      'vendors',
      'partner network',
      'procurement',
      'cold chain',
      'restock',
      'supply chain',
    ],
    aliases: ['open supplier management', 'view partner suppliers', 'check supplier network'],
    route: '*',
    elementType: 'tab',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: {
      type: 'MODAL',
      modal: 'ops_hub',
      opsHubTab: 'network',
      viaGuideId: 'header-ops-hub-button',
    },
  },

  // ============================================================================
  // 7. FLEET TRACKING
  // ============================================================================
  {
    id: 'bottom-dock-fleet-tab',
    title: 'Live Fleet Units & Convoy Tracker',
    description:
      'Switches the bottom tactical dock to Fleet Units mode to track active trucks, ambulances, cargo drones, and flood boats in real time.',
    area: 'Fleet Tracking',
    keywords: [
      'fleet',
      'track vehicle',
      'trucks',
      'convoy',
      'ambulance',
      'drone',
      'vehicles',
      'fleet units',
      'gps tracking',
    ],
    aliases: ['track a vehicle', 'show fleet units', 'open fleet tracker', 'where are the trucks'],
    route: '/',
    elementType: 'tab',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-burst',
    cursorTone: 'solid',
    prereq: {
      type: 'BOTTOM_DOCK_TAB',
      route: '/',
      dockTab: 'fleet',
      viaGuideId: 'bottom-dock-fleet-tab',
    },
  },
  {
    id: 'header-driver-button',
    title: 'Field Driver Console & Vehicle Telemetry',
    description:
      'Opens the dedicated Field Driver Preview Console with turn-by-turn mission telemetry, QR handshake scanner, and emergency SOS trigger.',
    area: 'Fleet Tracking',
    keywords: ['driver', 'driver console', 'field driver', 'cab view', 'vehicle console', 'driver app'],
    aliases: ['open driver console', 'show field driver view', 'launch driver preview'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'slate',
    prereq: { type: 'MODAL', modal: 'driver_preview', viaGuideId: 'header-driver-button' },
  },

  // ============================================================================
  // 8. ROUTE PLANNING
  // ============================================================================
  {
    id: 'evacuation-waypoints-button',
    title: 'OSRM Evacuation Waypoints & Printable Driver Manifest',
    description:
      'Opens the step-by-step OSRM hazard-avoiding route manifest with GPS waypoints, flood-zone detours, JSON/CSV/GPX export, and field print layout.',
    area: 'Route Planning',
    keywords: [
      'route',
      'routing',
      'waypoints',
      'evacuation route',
      'osrm',
      'turn by turn',
      'directions',
      'print route',
      'gpx',
      'blocked routes',
      'detour',
    ],
    aliases: [
      'show blocked routes',
      'open evacuation waypoints',
      'plan evacuation route',
      'export driver waypoints',
    ],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: {
      type: 'MODAL',
      modal: 'evacuation_waypoints',
      viaGuideId: 'evacuation-waypoints-button',
    },
  },
  {
    id: 'ops-hub-whatif-tab',
    title: 'Counterfactual Route & Bridge Blockage Simulator',
    description:
      'Simulates blocked bridges, cyclone wind plumes, and road washouts to evaluate alternative hazard-avoiding OSRM corridors before dispatching.',
    area: 'Route Planning',
    keywords: [
      'what if',
      'blocked bridge',
      'road closure',
      'route simulation',
      'alternate route',
      'counterfactual',
      'bridge collapse',
    ],
    aliases: ['simulate blocked routes', 'open route simulator', 'test bridge blockage'],
    route: '*',
    elementType: 'tab',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'slate',
    prereq: {
      type: 'MODAL',
      modal: 'ops_hub',
      opsHubTab: 'whatif',
      viaGuideId: 'header-ops-hub-button',
    },
  },

  // ============================================================================
  // 9. RELIEF REQUESTS
  // ============================================================================
  {
    id: 'inventory-order-form',
    title: 'Create Emergency Relief Request Form',
    description:
      'Form in the Inventory workspace to configure a targeted relief request by selecting destination camp, supply item, quantity, and priority level.',
    area: 'Relief Requests',
    keywords: [
      'relief request',
      'create request',
      'new order',
      'request supplies',
      'manual dispatch form',
      'order supplies',
      'aid request',
    ],
    aliases: [
      'create a relief request',
      'request emergency supplies',
      'open relief request form',
      'submit new aid order',
    ],
    route: '/inventory',
    elementType: 'safety_guarded',
    interactionPolicy: 'GUARDED_READ_ONLY',
    cursorVariant: 'arrow-ripple',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/inventory', viaGuideId: 'nav-inventory' },
    safetyNotice:
      'Safety Guard: The Guide Orb guides you to the Relief Request form but will never submit or confirm emergency requests on your behalf.',
  },

  // ============================================================================
  // 10. DISPATCH COORDINATION
  // ============================================================================
  {
    id: 'header-quick-dispatch-button',
    title: '4-Agent Swarm Dispatch Coordinator',
    description:
      'Runs the 4-Agent pipeline (Hazard, Stock, Route, Coordination) to generate a human-gated dispatch proposal with safety guardrails.',
    area: 'Dispatch Coordination',
    keywords: [
      'dispatch',
      '4-agent',
      'swarm dispatch',
      'coordinate',
      'auto plan',
      'proposal',
      'multi-agent',
    ],
    aliases: [
      'coordinate dispatch',
      'run 4-agent dispatch',
      'show dispatch proposal',
      'approve dispatch',
    ],
    route: '*',
    elementType: 'safety_guarded',
    interactionPolicy: 'GUARDED_READ_ONLY',
    cursorVariant: 'arrow-ripple',
    cursorTone: 'solid',
    prereq: { type: 'NONE' },
    safetyNotice:
      'Safety Guard: Dispatch proposals require human Incident Commander review. The Guide Orb never approves dispatches or commits stock automatically.',
  },
  {
    id: 'bottom-dock-agents-tab',
    title: 'Multi-Agent Mesh Topology & Guard Status',
    description:
      'Visualizes the 4-Agent coordination pipeline (01 Hazard, 02 Stock, 03 Route, 04 Coord) and real-time severity threshold slider.',
    area: 'Dispatch Coordination',
    keywords: ['ai agents', 'mesh topology', 'agent pipeline', 'hazard stock route coord', 'severity slider'],
    aliases: ['show multi-agent pipeline', 'inspect 4-agent topology', 'open ai agents dock'],
    route: '/',
    elementType: 'panel',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'slate',
    prereq: { type: 'ROUTE', route: '/', viaGuideId: 'nav-live-map' },
  },

  // ============================================================================
  // 11. DELIVERY VERIFICATION
  // ============================================================================
  {
    id: 'nav-orders',
    title: 'Delivery History & Dispatch Orders Ledger',
    description:
      'Navigates to the Orders & Delivery Verification ledger showing every relief shipment, ETA, assigned vehicle, and cryptographic proof status.',
    area: 'Delivery Verification',
    keywords: [
      'orders',
      'delivery',
      'delivery history',
      'shipments',
      'verification',
      'proof of delivery',
      'audit log',
      'dispatched orders',
    ],
    aliases: [
      'open delivery history',
      'verify deliveries',
      'show relief orders',
      'check proof of delivery',
    ],
    route: '*',
    elementType: 'navigation',
    interactionPolicy: 'SAFE_NAVIGATE',
    cursorVariant: 'delta-burst',
    cursorTone: 'solid',
    prereq: { type: 'NONE' },
  },
  {
    id: 'orders-delivery-proof-table',
    title: 'Tamper-Proof Delivery Verification & POD Controls',
    description:
      'Displays order fulfillment rows where field operators attach WebCrypto QR handshakes, recipient signatures, and GPS-stamped delivery proofs.',
    area: 'Delivery Verification',
    keywords: ['pod', 'proof', 'qr handshake', 'verify delivery', 'mark delivered', 'order table', 'signature'],
    aliases: ['inspect delivery verification table', 'verify aid handshake', 'view order proofs'],
    route: '/orders',
    elementType: 'safety_guarded',
    interactionPolicy: 'GUARDED_READ_ONLY',
    cursorVariant: 'arrow-ripple',
    cursorTone: 'solid',
    prereq: { type: 'ROUTE', route: '/orders', viaGuideId: 'nav-orders' },
    safetyNotice:
      'Safety Guard: Confirming physical delivery or modifying order records is restricted to human operators with appropriate permissions.',
  },

  // ============================================================================
  // 12. ANALYTICS AND REPORTS
  // ============================================================================
  {
    id: 'header-ops-hub-button',
    title: 'Operations Hub (17-Layer Frontier & Analytics Suite)',
    description:
      'Opens the unified Operations Hub containing the 17-Layer Frontier Engine, FairShare Equity Allocator, Impact Analytics, Offline Field Sync, and CAP/FHIR Standards.',
    area: 'Analytics and Reports',
    keywords: [
      'analytics',
      'reports',
      'ops hub',
      'operations hub',
      'metrics',
      'frontier stack',
      'fairshare',
      'impact report',
      'standards',
    ],
    aliases: [
      'open analytics and reports',
      'launch operations hub',
      'show frontier engine',
      'view impact reports',
    ],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: {
      type: 'MODAL',
      modal: 'ops_hub',
      opsHubTab: 'frontier',
      viaGuideId: 'header-ops-hub-button',
    },
  },
  {
    id: 'ops-hub-impact-tab',
    title: 'Humanitarian Impact & Incident Replay Analytics',
    description:
      'Displays lives protected, response time compression, fair-share Gini metrics, and chronological incident replay reports.',
    area: 'Analytics and Reports',
    keywords: ['impact', 'replay', 'kpi report', 'lives saved', 'gini', 'equity report', 'statistics'],
    aliases: ['open impact analytics', 'view incident replay report', 'show humanitarian metrics'],
    route: '*',
    elementType: 'tab',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'slate',
    prereq: {
      type: 'MODAL',
      modal: 'ops_hub',
      opsHubTab: 'impact',
      viaGuideId: 'header-ops-hub-button',
    },
  },
  {
    id: 'evidence-drawer-button',
    title: 'Decision Provenance & Safety Evidence Report',
    description:
      'Opens the mathematical provenance drawer detailing agent confidence weights, data sources, and guard invariants for every recommendation.',
    area: 'Analytics and Reports',
    keywords: ['evidence', 'provenance', 'audit report', 'explainability', 'why', 'safety log'],
    aliases: ['open evidence report', 'show decision provenance', 'inspect agent audit log'],
    route: '/',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'outline',
    prereq: { type: 'MODAL', modal: 'evidence', viaGuideId: 'evidence-drawer-button' },
  },

  // ============================================================================
  // 13. SETTINGS & GLOBAL CONTROLS
  // ============================================================================
  {
    id: 'header-settings-button',
    title: 'Workspace Settings, Role RBAC & Offline Diagnostics',
    description:
      'Opens workspace settings showing active operator role permissions, Firestore sync status, offline PMTiles/Service Worker readiness, and audio toggles.',
    area: 'Settings',
    keywords: ['settings', 'preferences', 'configuration', 'role', 'permissions', 'rbac', 'account', 'gear'],
    aliases: ['open settings', 'check my role permissions', 'configure workspace'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'arrow-burst',
    cursorTone: 'solid',
    prereq: { type: 'MODAL', modal: 'header_settings', viaGuideId: 'header-settings-button' },
  },
  {
    id: 'header-region-switcher',
    title: 'Global Region & Country Command Switcher',
    description:
      'Switches the operational theater between Hyderabad, Tokyo, San Francisco, London, Manila, or any global city via Nominatim geocoding.',
    area: 'Settings',
    keywords: [
      'region',
      'city',
      'country',
      'hyderabad',
      'tokyo',
      'san francisco',
      'london',
      'manila',
      'change location',
      'switch city',
    ],
    aliases: ['switch region', 'change active city', 'select country theater'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'delta-burst',
    cursorTone: 'slate',
    prereq: { type: 'NONE' },
  },
  {
    id: 'header-weather-kpi',
    title: 'Live Open-Meteo Telemetry & Response KPIs',
    description:
      'Shows live Open-Meteo temperature, precipitation, wind speed, and swarm response latency for the active operational zone.',
    area: 'Settings',
    keywords: ['weather', 'temperature', 'rain', 'wind', 'open-meteo', 'telemetry', 'kpi'],
    aliases: ['check live weather', 'show weather telemetry', 'view temperature and rain'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_OPEN_MODAL',
    cursorVariant: 'delta-ripple',
    cursorTone: 'outline',
    prereq: { type: 'NONE' },
  },
  {
    id: 'header-voice-dispatch',
    title: 'Voice Command & Audio Briefing Controls',
    description:
      'Activates local browser Web Speech voice recognition and spoken tactical audio briefings.',
    area: 'Settings',
    keywords: ['voice', 'microphone', 'speech', 'audio briefing', 'tts', 'speak'],
    aliases: ['use voice command', 'toggle audio briefing', 'microphone control'],
    route: '*',
    elementType: 'button',
    interactionPolicy: 'SAFE_FILTER',
    cursorVariant: 'delta-ripple',
    cursorTone: 'slate',
    prereq: { type: 'NONE' },
  },
];

// Seed singleton catalog on module load
guideRegistry.seedCatalog(RELIEF_MESH_GUIDE_CATALOG);
