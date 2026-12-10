# ReliefMesh AI — API Reference (`API_REFERENCE.md`)

All backend endpoints live in `/api/*.ts` and execute identically in local Express (`server.ts`) and Vercel Serverless Functions. Every endpoint enforces sliding-window IP rate limiting (`429 Too Many Requests` with `Retry-After` header), `256kb` payload limits, and Zod input validation (`400 Bad Request`).

---

## 1. Core Operational Endpoints

### `GET /api/health`
Returns service health and server-side Gemini configuration status.
- **Method:** `GET`
- **Rate Limit:** 120 req / min
- **Response (`200 OK`):**
```json
{
  "ok": true,
  "service": "reliefmesh-ai",
  "version": "2.4.0",
  "hasGeminiKey": true,
  "model": "gemini-4-hydrogen",
  "timestamp": "2026-12-10T08:30:00.000Z"
}
```

---

### `POST /api/coordinate`
Executes the sequential **4-Agent AI Pipeline** (`01 Hazard` → `02 Inventory` → `03 Route` → `04 Coordinator`), evaluates the deterministic **Safety Governor**, optionally enriches summaries via server-side Google Gemini (`@google/genai`), and streams real-time Server-Sent Events (`text/event-stream`).
- **Method:** `POST`
- **Rate Limit:** 20 req / min
- **Request Body (Real Connected Mode `liveContext` or Controlled Exercise):**
```json
{
  "incidentType": "MANUAL_DISPATCH",
  "liveAiEnabled": true,
  "liveContext": {
    "regionName": "Hyderabad",
    "weatherSummary": "Rain, 26.2°C, Wind 34 km/h",
    "originWarehouse": {
      "id": "WH-HYD-01",
      "name": "Hyderabad Central Relief Depot",
      "coords": [17.385, 78.4867],
      "medicalKits": 240,
      "drinkingWaterL": 6500,
      "foodPacks": 900,
      "powerGenerators": 6
    },
    "destinationCamp": {
      "id": "CAMP-HYD-01",
      "name": "Secunderabad Evacuation Shelter",
      "coords": [17.4399, 78.4983],
      "population": 820,
      "priority": "CRITICAL"
    },
    "truck": { "id": "TRK-HYD-01", "callsign": "Response Unit HYD-01" },
    "osrmRoute": {
      "status": "OSRM_LIVE",
      "provider": "OSRM_PUBLIC",
      "waypoints": [[17.385, 78.4867], [17.4399, 78.4983]],
      "distanceKm": 7.4,
      "etaMinutes": 14,
      "roadSummary": "Tank Bund Corridor",
      "detourApplied": true
    },
    "activeHazardsCount": 1
  }
}
```
- **SSE Stream Events:**
  - `state_sync`: Initial world state snapshot
  - `agent_thinking`: `{ role, agentNumber, agentName, stepIndex }`
  - `agent_message`: Full `AgentMessage` with decision, metrics, and provenance
  - `fallback_notice`: Emitted if Gemini falls back to deterministic summaries
  - `proposal_ready`: Complete `DispatchProposal` including 6-part `explainable` and `safetyEvaluation`
  - `complete`: Terminal stream event

---

### `GET /api/weather`
Fetches live meteorological observations, 6-hour forecast, and deterministic Flood/Storm Risk Index from Open-Meteo (with automatic failover to MET Norway).
- **Query Parameters:** `lat` (`-90..90`), `lng` (`-180..180`), `label` (optional region name)
- **Rate Limit:** 90 req / min (`BoundedTtlCache` 5m TTL)
- **Error Codes:** `400` (invalid coordinates), `405` (non-GET), `429` (rate limit)

---

### `GET /api/facilities`
Discovers real nearby shelters, community centres, hospitals, clinics, fire stations, and police stations from OpenStreetMap Overpass (with automatic failover to Overpass mirror and bounded Nominatim POI search).
- **Query Parameters:** `lat` (`-90..90`), `lng` (`-180..180`), `radius` (`1500..18000` meters), `regionId`
- **Rate Limit:** 35 req / min (`BoundedTtlCache` 20m TTL)
- **Response (`200 OK`):** `{ available: true, provider: "OPENSTREETMAP_OVERPASS", facilities: [...], notice: "..." }`

---

### `GET /api/regions`
Searches global cities via OpenStreetMap Nominatim or reverse-geocodes live device GPS coordinates.
- **Query Parameters:**
  - Forward search: `?q=Wayanad`
  - Reverse GPS: `?action=reverse&lat=11.6854&lng=76.1320`
  - Presets: omit `q` to receive 11 curated global regions
- **Rate Limit:** 45 req / min (`BoundedTtlCache` 15m TTL)

---

### `POST /api/route`
Computes hazard-avoiding road-network routes via OSRM Public Router. If the direct road intersects an active hazard polygon, computes perpendicular flank detour waypoints and queries OSRM for a verified bypass.
- **Method:** `POST`
- **Rate Limit:** 60 req / min
- **Request Body (`RouteProxyRequestSchema`):**
```json
{
  "origin": [17.385, 78.4867],
  "destination": [17.4399, 78.4983],
  "hazards": [
    { "id": "HZ-1", "center": [17.412, 78.491], "radiusMeters": 900 }
  ]
}
```
- **Response (`200 OK`):** `OsrmRouteResult` (`status: "OSRM_LIVE" | "GEOMETRIC_FALLBACK" | "NO_SAFE_ROUTE"`)

---

### `GET /api/alerts`
Fetches live disaster alerts from GDACS (with automatic failover to NASA EONET v3 and USGS M4.5+ Earthquake feeds) and computes distance in kilometers from the active region.
- **Query Parameters:** `lat` (`-90..90`), `lng` (`-180..180`), `radiusKm` (`50..3000`)
- **Rate Limit:** 45 req / min (`BoundedTtlCache` 10m TTL)

---

### `GET | POST | PATCH /api/orders`
- `GET /api/orders`: Lists active orders and immutable audit logs.
- `POST /api/orders`: Creates a manual relief order proposal (`ManualOrderInputSchema`).
- `PATCH /api/orders`: Approves, overrides, or rejects a pending proposal (`OrderDecisionSchema`). Enforces RBAC (`VIEWER` rejected with `403`) and idempotency keys (`409` on duplicate).

---

### `GET | POST | PATCH /api/state` & `POST /api/simulation`
- `GET /api/state`: Returns current exercise world state snapshot.
- `PATCH /api/state`: Mutates warehouse online status, adjusts stock, or marks delivery (`StateMutationSchema`).
- `POST /api/simulation`: Triggers `FLASH_FLOOD`, `WAREHOUSE_OUTAGE`, `BRIDGE_COLLAPSE`, or `RESET_SIMULATION`.

---

## 2. Interoperability & Governance v1 Endpoints (`/api/v1/*`)

| Endpoint | Method | Purpose |
| :--- | :---: | :--- |
| `/api/v1/openapi` | `GET` | Serves the OpenAPI 3.1 JSON specification |
| `/api/v1/geojson` | `GET` / `POST` | Exports operational state as RFC 7946 GeoJSON or imports external hazard polygons |
| `/api/v1/cap/ingest` | `POST` | Validates and ingests OASIS CAP 1.2 XML alerts (`422` on malformed XML) |
| `/api/v1/fairshare` | `GET` / `POST` | Computes FairShare equitable allocation scores or updates policy guardrails |
| `/api/v1/scenario` | `POST` | Executes counterfactual What-If stress scenarios (`runWhatIfScenario`) |
| `/api/v1/delivery` | `POST` | Records last-mile QR/OTP delivery confirmation, partial delivery, or roadblock failure |
| `/api/v1/reports` | `POST` | Submits or corroborates/verifies field operational reports |
| `/api/v1/network` | `POST` | Creates or pledges multi-organisation mutual-aid resource offers |
| `/api/v1/sync` | `POST` | Replays queued offline field mutations with conflict detection |
| `/api/v1/feedback` | `POST` | Records structured operator feedback on AI decision replays |
