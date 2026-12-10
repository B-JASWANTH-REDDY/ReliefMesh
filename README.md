<p align="center">
  <img src="public/branding/reliefmesh-logo.png" alt="ReliefMesh Mountain Logo" width="440" />
</p>

<h1 align="center">ReliefMesh AI</h1>

<p align="center">
  <strong>Multi-Agent Humanitarian Disaster Logistics, Real-Time Geospatial Command, and Deterministic Safety Governance</strong>
</p>

<p align="center">
  <a href="https://github.com/B-JASWANTH-REDDY/ReliefMesh/actions/workflows/ci.yml"><img src="https://github.com/B-JASWANTH-REDDY/ReliefMesh/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/TypeScript-Strict-000000?style=flat-square&logo=typescript" alt="TypeScript Strict" />
  <img src="https://img.shields.io/badge/Google_Gemini-%40google%2Fgenai-1A73E8?style=flat-square&logo=google" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Firebase-Firestore_%26_Auth-FFCA28?style=flat-square&logo=firebase&logoColor=black" alt="Firebase Firestore & Auth" />
  <img src="https://img.shields.io/badge/License-MIT-16A34A?style=flat-square" alt="MIT License" />
</p>

**ReliefMesh AI** is a full-stack emergency response and humanitarian supply chain coordination platform engineered for rapid, verifiable relief dispatch during floods, cyclones, earthquakes, and infrastructure disruptions worldwide. By combining real-world geospatial discovery (**OpenStreetMap Overpass & Nominatim**), live road-network hazard-avoidance routing (**OSRM**), multi-provider meteorological and disaster feeds (**Open-Meteo, MET Norway, GDACS, NASA EONET, USGS**), real-time multi-device state synchronisation (**Firebase Authentication & Cloud Firestore**), and a sequential **4-Agent AI Pipeline** powered by server-side **Google Gemini (`@google/genai`)**, ReliefMesh AI empowers emergency dispatchers and field drivers to coordinate life-saving deliveries under strict deterministic safety guardrails and mandatory human-in-the-loop sign-off.

### Live Deployment & Repository Links

- **Live Preview Application:** [https://ais-pre-gpwl3kihwoy37dbi4y22ij-241477232871.asia-east1.run.app](https://ais-pre-gpwl3kihwoy37dbi4y22ij-241477232871.asia-east1.run.app)
- **GitHub Repository:** [https://github.com/B-JASWANTH-REDDY/ReliefMesh](https://github.com/B-JASWANTH-REDDY/ReliefMesh)
- **Documentation Suite:** [`/docs`](./docs/)

---

## Table of Contents

1. [Problem Statement](#1-problem-statement)
2. [Our Solution](#2-our-solution)
3. [Product Vision](#3-product-vision)
4. [Key Differentiators](#4-key-differentiators)
5. [Core Features](#5-core-features)
6. [Four Specialised AI Agents](#6-four-specialised-ai-agents)
7. [End-to-End Workflow](#7-end-to-end-workflow)
8. [Product Screenshots](#8-product-screenshots)
9. [Technology Stack](#9-technology-stack)
10. [System Architecture Diagram](#10-system-architecture-diagram)
11. [Firebase Architecture](#11-firebase-architecture)
12. [Real-World Data Integrations](#12-real-world-data-integrations)
13. [Firestore Collection Design](#13-firestore-collection-design)
14. [Security Architecture](#14-security-architecture)
15. [Repository Structure](#15-repository-structure)
16. [Installation Instructions](#16-installation-instructions)
17. [Environment Variables](#17-environment-variables)
18. [Firebase Configuration](#18-firebase-configuration)
19. [Local Development](#19-local-development)
20. [Running Tests](#20-running-tests)
21. [GitHub Actions and CI/CD](#21-github-actions-and-cicd)
22. [Vercel Deployment](#22-vercel-deployment)
23. [Demo Instructions](#23-demo-instructions)
24. [Operational Limitations](#24-operational-limitations)
25. [Roadmap](#25-roadmap)
26. [Contributing Guidelines](#26-contributing-guidelines)
27. [Acknowledgements](#27-acknowledgements)
28. [License](#28-license)

---

## 1. Problem Statement

During rapid-onset disasters—such as urban flash floods, river basin inundations, bridge collapses, or power grid failures—humanitarian logistics breaks down along four critical fault lines:

1. **Fragmented Situational Awareness:** Weather radar, satellite disaster alerts, road closures, and field driver SOS reports live in disconnected silos.
2. **Unsafe or Unverifiable Routing:** Standard navigation tools route relief trucks through submerged underpasses or compromised bridges because field hazards are not dynamically intersected against road geometry.
3. **Opaque AI Hallucinations & Double-Booking:** Naive LLM-driven dispatch tools invent coordinates, allocate already-reserved warehouse inventory, or bypass human accountability.
4. **Inequitable Supply Distribution:** Remote or smaller evacuation shelters suffer supply starvation while central camps receive duplicate dispatches.

---

## 2. Our Solution

**ReliefMesh AI** solves these failure modes through a **hybrid deterministic + generative multi-agent architecture**:

- **Real Global Infrastructure Discovery:** Search any city or region worldwide or lock onto live browser GPS (`navigator.geolocation.watchPosition`) to immediately map real shelters, community centres, hospitals, fire stations, and police stations via OpenStreetMap Overpass.
- **Deterministic Ground-Truth Calculation:** Stock reservation math, FairShare equity scoring, Dijkstra/OSRM hazard-free pathfinding, and an independent **Safety Governor** execute deterministically first.
- **Server-Side Gemini Explanation Layer:** Google Gemini (`@google/genai`) enriches the verified deterministic decisions with concise operational briefings—validated against strict Zod schemas—never overriding safety invariants or inventing coordinates.
- **Transactional Human-in-the-Loop Gate:** No truck moves and no stock is deducted without an authenticated operator's explicit approval, executed via an atomic Cloud Firestore `runTransaction()` that records an immutable decision audit log.

---

## 3. Product Vision

Our vision is to establish an open, auditable, and resilient **humanitarian logistics operating system** that any government disaster management authority (such as NDMA/APSDMA), Red Cross chapter, hospital network, or volunteer relief corps can deploy in minutes for any coordinates on Earth—with zero vendor lock-in, full offline-first PWA resilience, and strict evidentiary provenance.

---

## 4. Key Differentiators

| Capability | Conventional AI Dashboards | ReliefMesh AI |
| :--- | :--- | :--- |
| **Geospatial Data** | Hardcoded static demo pins | Live **OpenStreetMap Overpass & Nominatim** discovery anywhere worldwide + real device GPS tracking |
| **Route Safety** | Straight-line polylines or unchecked directions | **OSRM** road-network geometry intersected against active hazard polygons with automatic perpendicular flank detours + deterministic **Dijkstra** corridor solver |
| **AI Reliability** | Unconstrained LLM output prone to coordinate hallucination | **Deterministic-first 4-Agent Engine** + Zod-validated server-side `@google/genai` narrative enrichment + automatic fallback |
| **Safety Governance** | Direct auto-dispatch without verification | Independent **Safety Governor** (`PASS`, `PASS_WITH_WARNINGS`, `REQUIRES_FIELD_CONFIRMATION`, `BLOCKED`) + mandatory human approval |
| **Equitable Allocation** | First-come, first-served | **FairShare Equity Engine** with 15% protected regional reserve, single-camp concentration caps, and anti-starvation wait-time boosts |
| **Multi-Device Sync** | Local-only browser state | **Firebase Auth + Cloud Firestore** real-time `onSnapshot` listeners with atomic `runTransaction()` stock reservation |

---

## 5. Core Features

- **Real Connected Mode & Global Region Switcher:** Deploy the command center in any city worldwide (Hyderabad, Vijayawada, Wayanad, Chennai, Mumbai, Guwahati, Tokyo, New York, London, Manila, Nairobi, or custom Nominatim search / live device GPS).
- **Live Device GPS & Field Driver Mobile SOS:** Real-time browser geolocation streaming (`useLiveGps.ts`) with accuracy radius rendering on the Leaflet map, paired with a dedicated Field Driver Mobile Preview & SOS transmitter that writes directly to Firestore `incidents` and `hazards`.
- **4-Agent Server-Sent Events (SSE) Streaming:** Real-time step-by-step streaming (`agent_thinking`, `agent_message`, `proposal_ready`, `complete`) with visual agent topology in the Command Dock.
- **Operations Intelligence Hub:**
  - **FairShare Equity Analyzer:** Real-time coverage scoring, protected regional reserve tracking, and anti-starvation alerts.
  - **Counterfactual What-If Simulator:** Side-by-side baseline vs. stress-scenario comparisons (`MULTI_BRIDGE_FAILURE`, `WAREHOUSE_FAILURE`, `SHELTER_DEMAND_SURGE`, etc.).
  - **Decision Replay & Impact Ledger:** Full auditability of every orchestration run, evidence ID cited, and operator override.
  - **Offline Mutation Queue & Conflict Resolution:** Queues field reports and delivery proofs when offline (`localStorage`) and synchronises with conflict detection upon reconnection.
  - **OASIS CAP 1.2 XML & RFC 7946 GeoJSON Interoperability:** Ingest standard government CAP 1.2 XML alerts and import/export GeoJSON operational layers.
- **QR & OTP Last-Mile Delivery Proof:** Verifiable chain-of-custody tracking (`STOCK_RESERVED` → `IN_TRANSIT` → `DELIVERED` / `PARTIALLY_DELIVERED`) with deterministic SVG QR code matrix generation and 6-digit handover OTP verification.

---

## 6. Four Specialised AI Agents

ReliefMesh AI enforces a strict 4-agent sequential pipeline (`src/agents/`):

| Agent # | Agent Name | Module | Primary Responsibility |
| :---: | :--- | :--- | :--- |
| **01** | **Hazard Monitor Agent** | `src/agents/hazardAgent.ts` | Evaluates active flood zones, bridge collapses, road obstructions, live Open-Meteo flood/storm risk scores, and GDACS/CAP alerts to identify blocked corridors and isolated warehouses. |
| **02** | **Inventory & Supplier Agent** | `src/agents/inventoryAgent.ts` | Audits online regional warehouses, subtracts already-reserved stock (`reservedMedicalKits`, `reservedDrinkingWaterL`, etc.), applies FairShare equity rules, and selects the optimal origin hub. |
| **03** | **Route Optimization Agent** | `src/agents/routingAgent.ts` | Computes the fastest zero-hazard road route using OSRM driving geometry (with automatic flank detour waypoints around hazard polygons) or the 14-node, 22-corridor deterministic Dijkstra solver. |
| **04** | **Dispatch Coordinator Agent** | `src/agents/coordinatorAgent.ts` | Synthesizes findings from Agents 01–03 into a 6-part explainable dispatch proposal (`whyWarehouse`, `whyTruck`, `whyRoute`, `hazardAvoided`, `supplyFulfilled`, `tradeOffSelected`) and submits it to the independent Safety Governor and Human-in-the-Loop approval gate. |

> **Architectural Invariant:** The **Safety Governor** (`src/services/decisionSafetyGuard.ts`) is an independent deterministic rule evaluator—never a 5th AI agent—ensuring that AI outputs cannot bypass safety rules.

---

## 7. End-to-End Workflow

```mermaid
sequenceDiagram
    autonumber
    actor Driver as Field Driver / GPS
    actor Dispatcher as Command Dispatcher
    participant UI as React + Leaflet Command UI
    participant FS as Cloud Firestore (Real-Time)
    participant API as Serverless API (/api/*)
    participant Orch as 4-Agent Orchestrator
    participant Gemini as Google Gemini (@google/genai)

    Driver->>FS: Transmit Live GPS & Field SOS (incidents + hazards)
    FS-->>UI: Real-time onSnapshot update (Hazard polygon & SOS pin appear)
    Dispatcher->>UI: Trigger 4-Agent Coordination / Emergency Relief Order
    UI->>API: POST /api/coordinate (SSE Stream)
    API->>Orch: Execute Agents 01 (Hazard) -> 02 (Inventory) -> 03 (Route) -> 04 (Coordinator)
    Orch-->>API: Deterministic Proposal + Safety Governor Verdict
    API->>Gemini: Request Zod-validated operational narrative enrichment
    Gemini-->>API: Validated JSON summaries (or deterministic fallback on timeout/429)
    API-->>UI: Stream SSE events (agent_thinking -> agent_message x4 -> proposal_ready)
    Dispatcher->>UI: Review 6-Part Explainability & Click "Approve Dispatch"
    UI->>FS: Atomic runTransaction() (Reserve warehouse stock + Create relief_order + Append decision_audit)
    Driver->>FS: Confirm Last-Mile Delivery via Handover OTP / QR Scan
```

---

## 8. Product Screenshots

### Real-World OpenStreetMap Facility Discovery & Provenance Card
![Real OSM Facility Discovery](public/assets/aistudio/image_f8b42db1.png)

### Operations Intelligence Hub — FairShare Equity & Anti-Starvation Guardrails
![Operations Intelligence Hub](public/assets/aistudio/image_54b25db4.png)

### Field Driver Live Firestore SOS & Device GPS Transmitter
![Field Driver Mobile Preview](public/assets/aistudio/image_55f84148.png)

### Trust Engine — Evidence & Safety Provenance Drawer
![Evidence & Safety Provenance](public/assets/aistudio/image_f842f7c2.png)

---

## 9. Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend Framework** | React 19, TypeScript 7, Vite 8 | Type-safe SPA with instant modular rendering |
| **Styling & Design System** | Tailwind CSS v4 (`@tailwindcss/vite`) | Minimalist liquid frosted glass (`rm-liquid-surface`) & Swiss cartographic precision |
| **Geospatial Engine** | Leaflet 1.9 + Custom SVG Vector Map | Interactive map canvas, custom DOM markers, hazard polygons, and zero-tile Low-Bandwidth mode |
| **AI SDK** | Google Gemini (`@google/genai` v3.9) | Server-side structured JSON narrative enrichment (`gemini-4-hydrogen` / `gemini-4-neon`) |
| **Authentication & Database** | Firebase v13 (Google Auth + Cloud Firestore) | Real-time multi-device sync, RBAC security rules, atomic inventory transactions |
| **Backend & Serverless** | Express 4 (`server.ts`) + Vercel Functions (`/api/*`) | Identical request/response handler signature across local dev and Vercel deployment |
| **Validation & Security** | Zod v4 + `@firebase/eslint-plugin-security-rules` | Runtime schema validation on every API route, Gemini response, and Firestore rule |
| **PWA & Offline Resilience** | `vite-plugin-pwa` + Workbox + Local Queue | Offline installability, cached static shell, and deterministic mutation replay |
| **Automated Testing** | Vitest 5 | 72 automated unit, integration, security, and 4-agent SSE pipeline tests |

---

## 10. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Browser Client (React 19 + Vite PWA)"]
        Map["CommandMap (Leaflet + Low-BW SVG)"]
        Header["KpiHeader & Global Region Switcher"]
        Dock["BottomDock (4-Agent Stream & HITL Gate)"]
        Hub["OperationsHubModal (FairShare, What-If, CAP/GeoJSON)"]
        DriverUI["DriverPreviewModal & Live GPS Hook (useLiveGps)"]
    end

    subgraph Firebase["Firebase Cloud Infrastructure"]
        Auth["Firebase Auth (Google Sign-In)"]
        DB[("Cloud Firestore (12 Collections + Eight-Pillar Rules)")]
    end

    subgraph Server["Serverless API Layer (/api/* — Express & Vercel)"]
        Coord["POST /api/coordinate (SSE 4-Agent Pipeline)"]
        Wx["GET /api/weather (BoundedTtlCache)"]
        Fac["GET /api/facilities (BoundedTtlCache)"]
        Reg["GET /api/regions (BoundedTtlCache)"]
        Rte["POST /api/route (Hazard-Avoiding OSRM)"]
        Alt["GET /api/alerts (BoundedTtlCache)"]
        V1["/api/v1/* (FairShare, CAP, GeoJSON, Sync, Delivery)"]
    end

    subgraph External["Live External Providers"]
        GeminiAPI["Google Gemini API (@google/genai)"]
        OSM["OpenStreetMap (Overpass & Nominatim)"]
        OSRM["OSRM Public Road Router"]
        Meteo["Open-Meteo & MET Norway"]
        GDACS["GDACS, NASA EONET & USGS"]
    end

    Client <-->|"onSnapshot & runTransaction()"| DB
    Client <-->|"Google OAuth Popup"| Auth
    Client <-->|"REST & SSE Stream"| Server
    Coord -->|"Server-Side Only"| GeminiAPI
    Fac & Reg --> OSM
    Rte --> OSRM
    Wx --> Meteo
    Alt --> GDACS
```

---

## 11. Firebase Architecture

ReliefMesh AI uses **Firebase Authentication** and **Cloud Firestore** as its real-time multi-user operational backbone:

- **Google Sign-In (`signInWithPopup`):** Automatically provisions an operator profile in `/users/{uid}` and isolates PII (email, notification preferences) inside `/users/{uid}/private/info`.
- **Scoped Real-Time Listeners (`useFirestoreSync.ts`):** Subscribes to active regional documents (`warehouses`, `relief_camps`, `trucks`, `hazards`, `incidents`, `relief_orders`, `emergency_facilities`, `decision_audits`) filtered by `organisationId` and `regionId` with bounded `limit(50)` caps.
- **Atomic Dispatch Transactions (`approveDispatchTransaction`):** Uses `runTransaction(db, ...)` to verify unreserved warehouse stock, increment reserved stock counters, create the `relief_orders` document, update the assigned `trucks` status to `EN_ROUTE`, and append an immutable `decision_audits` record in a single atomic commit.
- **Startup Connectivity Probe:** Executes `getDocFromServer(doc(db, 'test', 'connection'))` on boot and routes all permission or network errors through `handleFirestoreError()` with rich structured context.

See [`docs/FIREBASE_ARCHITECTURE.md`](./docs/FIREBASE_ARCHITECTURE.md) for full details.

---

## 12. Real-World Data Integrations

Every external provider is proxied through `/api/*` with strict timeouts, `BoundedTtlCache`, and transparent provenance labels:

| Provider | Proxy Route | Data Provided | Fallback Behaviour |
| :--- | :--- | :--- | :--- |
| **Open-Meteo** | `GET /api/weather` | Live temperature, precipitation, wind speed, hourly outlook, and deterministic Flood/Storm Risk Index | Automatic failover to **MET Norway Locationforecast 2.0**; if offline, returns `available: false` (never coerces missing data to `0`) |
| **OSM Nominatim** | `GET /api/regions` | Global city/district geocoding and device GPS reverse geocoding | Falls back to 11 curated global preset regions + raw GPS coordinates |
| **OSM Overpass** | `GET /api/facilities` | Real shelters, community centres, hospitals, clinics, fire stations, and police stations within 1.5–18 km | Automatic failover to secondary Overpass mirror (`kumi.systems`) and bounded Nominatim POI search |
| **OSRM Public** | `POST /api/route` | Real driving road geometry, distance, ETA, and perpendicular flank hazard-avoidance detours | Explicitly labeled `GEOMETRIC_FALLBACK` requiring field confirmation |
| **GDACS / NASA EONET / USGS** | `GET /api/alerts` | Live global cyclone, flood, earthquake, and wildfire alerts with Haversine distance to active region | Automatic failover from GDACS to NASA EONET v3 + USGS M4.5+ GeoJSON feed |

See [`docs/DATA_SOURCE_REGISTER.md`](./docs/DATA_SOURCE_REGISTER.md) for rate limits, attribution, and verification status.

---

## 13. Firestore Collection Design

All 12 collections are defined in `firebase-blueprint.json` and enforced verbatim in `firestore.rules`:

| Collection Path | Purpose | Key Indexed / Validated Fields |
| :--- | :--- | :--- |
| `/users/{userId}` | Public operator profile & RBAC role | `uid`, `displayName`, `role`, `organisationId`, `activeRegionId`, `schemaVersion` |
| `/users/{userId}/private/{docId}` | Isolated operator PII (owner/admin only) | `uid`, `email`, `notificationsEnabled`, `updatedAt` |
| `/organisations/{orgId}` | Relief agency / NGO / government department | `id`, `name`, `shortCode`, `type`, `regionId`, `ownerId`, `verifiedPartner` |
| `/regions/{regionId}` | Operational theatre coordinates & metadata | `id`, `name`, `country`, `latitude`, `longitude`, `organisationId` |
| `/warehouses/{warehouseId}` | Supply depots with total & reserved stock | `id`, `regionId`, `organisationId`, `status`, `medicalKits`, `reservedMedicalKits`, `verificationStatus` |
| `/relief_camps/{campId}` | Evacuation shelters & unmet demand | `id`, `regionId`, `organisationId`, `population`, `priority`, `unmetMedicalKits`, `sourceType` |
| `/trucks/{truckId}` | Response fleet vehicles & live GPS telemetry | `id`, `regionId`, `organisationId`, `callsign`, `latitude`, `longitude`, `telemetryStatus`, `status` |
| `/hazards/{hazardId}` | Active flood zones, bridge closures, roadblocks | `id`, `regionId`, `organisationId`, `type`, `severity`, `active`, `centerLat`, `centerLng`, `radiusMeters` |
| `/incidents/{incidentId}` | Field driver SOS & emergency reports | `id`, `regionId`, `organisationId`, `driverId`, `incidentType`, `status`, `locationSource`, `verification` |
| `/relief_orders/{orderId}` | Approved dispatch orders & handover OTPs | `id`, `regionId`, `organisationId`, `approverId`, `originWarehouseId`, `destinationCampId`, `safetyVerdict` |
| `/emergency_facilities/{facilityId}` | Operator-verified OSM hospitals & shelters | `id`, `regionId`, `organisationId`, `facilityType`, `verificationStatus`, `operationalStatus` |
| `/decision_audits/{auditId}` | Immutable append-only audit ledger | `id`, `regionId`, `organisationId`, `actorId`, `actorRole`, `action`, `entityId`, `details` |

---

## 14. Security Architecture

1. **Zero Client-Side Secret Exposure:** `GEMINI_API_KEY` is accessed exclusively in server-side `/api/coordinate.ts` and `/api/health.ts`. No `VITE_` secret variables exist.
2. **Eight-Pillar Firestore Security Rules (`firestore.rules`):**
   - Default-deny master gate (`allow read, write: if false;`).
   - Exact schema key allowlisting (`hasAll` + `hasOnly`) and volumetric string/number bounds synced with `firebase-blueprint.json`.
   - Path variable hardening (`isValidId(id)` regex `^[a-zA-Z0-9_-]+$`).
   - Role-based access control (`PLATFORM_ADMIN`, `ORGANISATION_ADMIN`, `EMERGENCY_COORDINATOR`, `DISPATCHER`, `FIELD_OFFICER`, `DRIVER`, `SUPPLIER`, `VIEWER`) and organisation isolation (`isSameOrg`).
   - Immutable audit logs (`allow update, delete: if false;` on `decision_audits`).
3. **XSS & URL Sanitization (`src/lib/security.ts`):** All Leaflet markers use safe DOM construction (`document.createElement`, `textContent`) with zero `innerHTML` or `dangerouslySetInnerHTML`. External alert and OSM links are validated through `sanitizeExternalUrl()` and `buildSafeOsmUrl()`.
4. **Sliding-Window Rate Limiting & Payload Caps:** Express and serverless routes enforce `256kb` JSON payload limits, per-endpoint IP rate limiting (`checkRateLimit`), and HTTP security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

See [`docs/SECURITY.md`](./docs/SECURITY.md) for the complete security audit.

---

## 15. Repository Structure

```text
reliefmesh-ai/
├── api/                                # Vercel Serverless & Express API handlers
│   ├── _store.ts                       # Deterministic state store, rate limiter & transaction helpers
│   ├── alerts.ts                       # GDACS, NASA EONET & USGS live disaster alert proxy
│   ├── coordinate.ts                   # 4-Agent SSE orchestrator + server-side @google/genai
│   ├── facilities.ts                   # OpenStreetMap Overpass & Nominatim facility discovery
│   ├── health.ts                       # Service health & Gemini configuration status endpoint
│   ├── orders.ts                       # Dispatch order creation & human approval resolution
│   ├── regions.ts                      # Global Nominatim geocoding & reverse GPS lookup
│   ├── route.ts                        # OSRM road routing & perpendicular hazard detour engine
│   ├── simulation.ts                   # Controlled disaster exercise scenario triggers
│   ├── state.ts                        # World state snapshot & RBAC inventory mutations
│   ├── v1.ts                           # OpenAPI v1, CAP 1.2 XML, GeoJSON, FairShare, What-If, Sync
│   └── weather.ts                      # Open-Meteo & MET Norway meteorological proxy
├── src/
│   ├── agents/                         # 4 Specialised AI Agents & Sequential Orchestrator
│   │   ├── hazardAgent.ts              # 01 Hazard Monitor Agent
│   │   ├── inventoryAgent.ts           # 02 Inventory & Supplier Agent
│   │   ├── routingAgent.ts             # 03 Route Optimization Agent
│   │   ├── coordinatorAgent.ts         # 04 Dispatch Coordinator Agent
│   │   └── orchestrator.ts             # Deterministic ground-truth orchestrator
│   ├── components/                     # Minimalist Liquid Frosted Glass UI Components
│   │   ├── AgentNetworkGraph.tsx       # 4-Agent pipeline topology visualizer
│   │   ├── BottomDock.tsx              # Agent telemetry dock & Human-in-the-Loop approval gate
│   │   ├── CommandMap.tsx              # Leaflet geospatial canvas + Low-BW SVG vector map
│   │   ├── DeliveryProofDrawer.tsx     # Last-mile QR matrix & handover OTP drawer
│   │   ├── DriverPreviewModal.tsx      # Field Driver mobile preview & live Firestore SOS
│   │   ├── EvidenceDrawer.tsx          # Trust Engine evidence & provenance inspector
│   │   ├── FacilityDetailDrawer.tsx    # OSM facility verification & camp activation drawer
│   │   ├── FloatingDetailCard.tsx      # Contextual map entity detail popover
│   │   ├── IncidentSosDrawer.tsx       # Field incident & hazard reporting drawer
│   │   ├── InventoryPanel.tsx          # Regional warehouse & relief camp stock ledger
│   │   ├── KpiHeader.tsx               # Top command bar, region switcher & live GPS control
│   │   ├── MapControlsDock.tsx         # Map layer filters, disaster triggers & display toggles
│   │   ├── OperationsHubModal.tsx      # FairShare, What-If Sim, Replay, Offline Sync, CAP/GeoJSON
│   │   ├── OrdersTable.tsx             # Active dispatch orders & immutable audit trail modal
│   │   ├── PWAInstallButton.tsx        # Progressive Web App install prompt
│   │   ├── RegisterAssetModal.tsx      # Firestore warehouse, camp & vehicle registration modal
│   │   ├── TerrainVisuals.tsx          # Topographic SVG contours & hazard pattern defs
│   │   └── WeatherOverlayWidget.tsx    # Compact meteorological telemetry pill & popover
│   ├── data/                           # Baseline road graph & seed exercise fixtures
│   ├── hooks/                          # React hooks (Auth, Firestore Sync, Live GPS, Online, PWA)
│   ├── i18n/                           # English, Hindi & Telugu translations
│   ├── lib/                            # Firebase SDK initialization & security sanitizers
│   ├── repositories/                   # Cloud Firestore transactional repository layer
│   ├── services/                       # FairShare, Safety Governor, Dijkstra, CAP, GeoJSON, QR
│   ├── types/                          # Strict TypeScript & Zod domain schemas
│   ├── App.tsx                         # Root Command Center application state & layout
│   ├── index.css                       # Tailwind v4 design tokens & liquid glass surface system
│   └── main.tsx                        # React 19 DOM entry point
├── tests/                              # 12 Vitest unit, integration, security & SSE test suites
├── docs/                               # Complete engineering & operational documentation suite
├── public/                             # Branding assets, PWA icons & sample CAP 1.2 XML alert
├── .github/                            # GitHub Actions CI/CD, Dependabot, Issue & PR templates
├── firestore.rules                     # Eight-Pillar hardened Cloud Firestore security rules
├── firestore.indexes.json              # Composite Firestore query indexes
├── firebase-blueprint.json             # Canonical Firestore schema blueprint
├── server.ts                           # Full-stack Express + Vite middleware server (port 3000)
├── vercel.json                         # Vercel serverless functions & SPA rewrite configuration
└── vite.config.ts                      # Vite 8 + Tailwind v4 + VitePWA build configuration
```

---

## 16. Installation Instructions

### Prerequisites

- **Node.js:** `v20.x` or `v22.x` LTS
- **npm:** `v10.x` or newer

### Clone and Install

```bash
git clone https://github.com/B-JASWANTH-REDDY/ReliefMesh.git
cd ReliefMesh
npm install
```

---

## 17. Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Scope | Required | Description |
| :--- | :--- | :---: | :--- |
| `GEMINI_API_KEY` | **Server-Only** | Optional* | Google Gemini API key read exclusively by `/api/coordinate.ts` (*if omitted, deterministic 4-agent fallback runs automatically) |
| `GEMINI_MODEL` | **Server-Only** | Optional | Defaults to `gemini-4-hydrogen` (also supports `gemini-3.5-flash-lite`, `gemini-4-neon`) |
| `IMD_API_KEY` | **Server-Only** | Optional | Optional India Meteorological Department adapter key (Open-Meteo & MET Norway require zero key) |
| `VITE_FIREBASE_API_KEY` | Client (`VITE_`) | Optional* | Override for external Vercel hosting (*defaults to `firebase-applet-config.json`) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client (`VITE_`) | Optional | Firebase Auth domain override |
| `VITE_FIREBASE_PROJECT_ID` | Client (`VITE_`) | Optional | Firebase GCP Project ID override |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client (`VITE_`) | Optional | Firebase Storage bucket override |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client (`VITE_`) | Optional | Firebase Cloud Messaging sender ID override |
| `VITE_FIREBASE_APP_ID` | Client (`VITE_`) | Optional | Firebase Web App ID override |
| `VITE_FIREBASE_DATABASE_ID` | Client (`VITE_`) | Optional | Named Cloud Firestore database ID override |

---

## 18. Firebase Configuration

1. The repository includes `firebase-applet-config.json`, `firebase.json`, `firebase-blueprint.json`, `firestore.rules`, and `firestore.indexes.json`.
2. In Google AI Studio or local development, `src/lib/firebase.ts` automatically loads `firebase-applet-config.json` and connects to the provisioned named Firestore database (`firestoreDatabaseId`).
3. To deploy updated security rules or composite indexes to your own Firebase project:

```bash
npx firebase deploy --only firestore:rules,firestore:indexes
```

---

## 19. Local Development

Start the full-stack Express + Vite server on port `3000`:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser. All `/api/*` routes and the React SPA are served from the same origin.

---

## 20. Running Tests

ReliefMesh AI includes **12 automated test suites (72 tests)** covering unit logic, external provider resilience, security sanitization, RBAC, and the full 4-agent SSE stream:

```bash
# Run all 12 test suites (72 tests)
npm test

# Run specific test tiers
npm run test:unit
npm run test:integration
npm run test:security

# Run TypeScript strict compiler check
npm run typecheck

# Lint Firestore security rules with @firebase/eslint-plugin-security-rules
npm run lint:rules

# Verify production bundle compilation
npm run build
```

---

## 21. GitHub Actions and CI/CD

Every push and pull request to `main` is validated by `.github/workflows/ci.yml`:

1. **Clean Dependency Install:** `npm ci`
2. **TypeScript Typecheck:** `npm run typecheck`
3. **Firestore Security Rules Audit:** `npm run lint:rules`
4. **Automated Test Suite (72 tests):** `npm test`
5. **Production Build Verification:** `npm run build`

Dependabot (`.github/dependabot.yml`) monitors npm and GitHub Actions dependencies weekly.

---

## 22. Vercel Deployment

The repository is pre-configured for zero-config **Vercel** deployment via `vercel.json`:

1. Import `https://github.com/B-JASWANTH-REDDY/ReliefMesh` in the Vercel Dashboard.
2. Framework Preset: **Vite** (`buildCommand: "npm run build"`, `outputDirectory: "dist"`).
3. Add `GEMINI_API_KEY` in **Vercel Project Settings → Environment Variables**.
4. Click **Deploy**. Vercel automatically compiles `/api/*.ts` into Node.js serverless functions (with a 30-second max duration for SSE streaming) and serves the SPA from `dist/`.

See [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) for step-by-step production deployment and rollback instructions.

---

## 23. Demo Instructions

Follow this 3-minute walkthrough for hackathon juries and technical evaluations:

1. **Global Region & Live GPS Discovery:**
   - Use the top-left **Region Selector** to switch to any global city (e.g., *Hyderabad*, *Wayanad*, *Tokyo*) or click the **GPS** button to lock onto your real browser coordinates.
   - Observe live Open-Meteo weather telemetry, real OpenStreetMap shelters/hospitals (`[C]` and `[H]` markers), and real OSRM road routes populate on the map.
2. **Verify Real Infrastructure & Register Assets:**
   - Click any discovered OpenStreetMap facility marker on the map to inspect its provenance card and promote it to a verified operational relief camp or supply hub.
3. **Two-Device Field Driver SOS:**
   - Click **Driver App** in the top navigation bar to open the **Field Driver Mobile Preview**.
   - Click **Use Device GPS**, select `Road Blocked` or `Flood Water Rising`, and press **Transmit Live SOS to Command**. Watch the hazard polygon immediately appear on the Command Map.
4. **4-Agent AI Coordination & Human Approval:**
   - Trigger **Run 4-Agent Dispatch** (or switch to **Exercise Sim** mode and trigger `Flash Flood` or `Bridge Collapse`).
   - Watch Agents `01 Hazard` → `02 Inventory` → `03 Route` → `04 Coordinator` stream live in the bottom dock, inspect the 6-part explainable justification and Safety Governor verdict, and click **Approve Dispatch**.
5. **Operations Hub & Last-Mile Delivery Proof:**
   - Open **Ops Hub** to inspect **FairShare** equity scores, run a **What-If Simulation**, or ingest a **CAP 1.2 XML** alert.
   - Open **Orders**, select the active order, and verify last-mile delivery using the generated **QR Matrix / 6-digit Handover OTP**.

---

## 24. Operational Limitations

ReliefMesh AI adheres to strict **Operational Honesty**:

- **OSM Capacity Status:** OpenStreetMap Overpass provides real physical locations of shelters, hospitals, and fire stations, but does not provide real-time bed or stock counts. All OSM-discovered facilities are explicitly labeled `COMMUNITY_REPORTED` with `UNKNOWN` operational capacity until verified by an authorised operator.
- **Meteorological Forecasts vs. Confirmed Floods:** Open-Meteo and MET Norway provide meteorological observations and hourly forecasts; the Flood/Storm Risk Index is a deterministic heuristic indicator, not an official hydrological gauge reading.
- **OSRM Public Server Rate Limits:** The public OSRM demo server (`router.project-osrm.org`) is rate-limited; if unreachable, `/api/route` transparently labels the path `GEOMETRIC_FALLBACK` and requires field confirmation.

---

## 25. Roadmap

- [ ] **Satellite SAR Flood Mask Overlays:** Sentinel-1 Synthetic Aperture Radar water-extent GeoTIFF tile ingestion.
- [ ] **Automated NDMA SACHET Polling Worker:** Scheduled background ingestion of live Indian regional CAP XML feeds.
- [ ] **Multi-Stop Capacitated Vehicle Routing (CVRP):** Splitting large camp orders across multiple trucks with heterogeneous payload capacities.
- [ ] **SMS / LoRaWAN Gateway Bridge:** Two-way field SOS ingestion for zero-cellular disaster zones.

---

## 26. Contributing Guidelines

We welcome contributions from engineers, humanitarian logistics specialists, and geospatial researchers. Please review [`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`SECURITY.md`](./SECURITY.md) before opening a pull request.

---

## 27. Acknowledgements

- **Geospatial Data:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (Overpass API & Nominatim), [Project OSRM](https://project-osrm.org/), and CARTO Positron basemaps.
- **Meteorological & Hazard Feeds:** [Open-Meteo](https://open-meteo.com/), [MET Norway](https://api.met.no/), [GDACS](https://www.gdacs.org/), [NASA EONET](https://eonet.gsfc.nasa.gov/), and [USGS Earthquake Hazards Program](https://earthquake.usgs.gov/).
- **AI & Cloud Infrastructure:** Google Gemini (`@google/genai`) and Firebase (Authentication & Cloud Firestore).

---

## 28. License

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for full license text.
