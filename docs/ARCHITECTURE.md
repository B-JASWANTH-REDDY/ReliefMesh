# ReliefMesh AI — System Architecture (`ARCHITECTURE.md`)

## 1. Architectural Philosophy

ReliefMesh AI is designed around a **Deterministic-First, Generative-Enriched, Human-Gated** architecture. In life-safety disaster logistics, LLM hallucinations cannot be permitted to invent coordinates, route trucks through flooded corridors, or double-spend warehouse inventory. Consequently:

1. **Deterministic Core:** All geospatial intersections, road-graph pathfinding (OSRM & Dijkstra), stock reservation math, FairShare equity scores, and Safety Governor checks run deterministically in TypeScript.
2. **Server-Side Generative Enrichment:** Google Gemini (`@google/genai`) runs exclusively on the server (`/api/coordinate.ts`) to synthesize concise operational briefings from the deterministic outputs, validated against strict Zod schemas.
3. **Real-Time Multi-Device State:** Firebase Authentication and Cloud Firestore provide multi-organisation RBAC, live `onSnapshot` operational synchronisation, and atomic `runTransaction()` inventory reservations.

---

## 2. Frontend Architecture (`src/`)

- **Entry & Shell (`src/main.tsx`, `src/App.tsx`):** React 19 functional root managing dual operational modes:
  - **Real Connected Mode (`LIVE_CLOUD`):** Connects to live global cities via Nominatim, discovers real facilities via OpenStreetMap Overpass, computes live driving geometry via OSRM, streams device GPS via `useLiveGps.ts`, and persists operational entities in Cloud Firestore via `useFirestoreSync.ts`.
  - **Controlled Exercise Mode (`EXERCISE_SIM`):** Executes reproducible disaster stress exercises (`FLASH_FLOOD`, `WAREHOUSE_OUTAGE`, `BRIDGE_COLLAPSE`) over a 14-node, 22-corridor Vijayawada road network.
- **Geospatial Canvas (`src/components/CommandMap.tsx`):**
  - Renders interactive Leaflet 1.9 CARTO Positron tiles or zero-tile Low-Bandwidth SVG vector mode.
  - Builds all map markers (`[W]` Warehouse, `[C]` Relief Camp, `[T]` Truck, `[H]` Hospital, `[S]` Shelter, `[SOS]` Incident, `[GPS]` Live User Device) using XSS-safe DOM APIs (`document.createElement`, `textContent`).
- **Liquid Glass Design System (`src/index.css`):**
  - Implements unified frosted glass surfaces (`rm-liquid-surface`, `rm-liquid-header`, `rm-liquid-footer`, `rm-liquid-card`, `rm-liquid-input`), `Plus Jakarta Sans` display/body typography, and `JetBrains Mono` tabular numerals (`tabular-nums`).

---

## 3. Backend & Serverless API Architecture (`server.ts`, `api/*.ts`)

Every handler in `/api/*.ts` uses the standard Node.js `(req: IncomingMessage, res: ServerResponse) => Promise<void>` signature so that:
- In **local development / container runtime**, `server.ts` mounts all `/api/*` handlers on an Express 4 server alongside Vite middleware on port `3000`.
- In **Vercel production deployment**, `vercel.json` compiles each `/api/*.ts` file directly as a Node.js Serverless Function.

### Bounded Memory Caching (`BoundedTtlCache`)
All external proxy routes (`api/weather.ts`, `api/facilities.ts`, `api/regions.ts`, `api/alerts.ts`) use `BoundedTtlCache<K, V>` (`src/lib/security.ts`) to cap in-memory entry counts and evict expired TTL records, preventing memory leaks and upstream rate-limit exhaustion.

---

## 4. Agent Orchestration & Event Processing

```mermaid
flowchart LR
    Trigger["Incident / SOS / Manual Order"] --> H["01 Hazard Monitor Agent"]
    H --> I["02 Inventory & Supplier Agent"]
    I --> R["03 Route Optimization Agent"]
    R --> C["04 Dispatch Coordinator Agent"]
    C --> SG["Deterministic Safety Governor"]
    SG --> Gemini["Server-Side Gemini Enrichment\n(Zod Validated / Auto-Fallback)"]
    Gemini --> SSE["SSE Stream to Command UI"]
    SSE --> HITL["Human Operator Sign-Off"]
```

---

## 5. Geospatial Processing (`src/services/geoUtils.ts`, `src/services/routeEngine.ts`)

- **Haversine Distance & Polyline Metrics:** Computes exact great-circle distances (`haversineDistanceKm`) and polyline lengths (`computePolylineLengthKm`).
- **Segment-Polygon Intersection (`polylineIntersectsPolygon`):** Tests every road segment against active hazard polygons and buffered circles (`buildCirclePolygon`) to guarantee zero-hazard routing.
- **Perpendicular Flank Detour Generation (`api/route.ts`):** When a direct OSRM route intersects an active hazard polygon, the router calculates perpendicular flank waypoints offset by $2.4 \times r_{\text{hazard}}$ and queries OSRM for a verified road-network detour.

---

## 6. Security Boundaries

| Boundary | Enforcement Mechanism |
| :--- | :--- |
| **Browser ↔ Server API** | `256kb` JSON body cap, Zod request validation, sliding-window IP rate limiting (`checkRateLimit`), zero secret leakage |
| **Server ↔ Gemini API** | Server-only `process.env.GEMINI_API_KEY`, 10-second `withTimeout` guard, `GeminiEnhancementSchema` Zod output validation |
| **Server ↔ External Providers** | `AbortController` timeouts (5.5s–9.5s), safe URL sanitization (`sanitizeExternalUrl`, `buildSafeOsmUrl`) |
| **Browser ↔ Cloud Firestore** | Firebase Google Auth + Eight-Pillar `firestore.rules` enforcing role, organisation, schema keys, and immutable audit logs |
