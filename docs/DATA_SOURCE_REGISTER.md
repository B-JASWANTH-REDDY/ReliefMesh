# ReliefMesh AI — External Data Source Register (`DATA_SOURCE_REGISTER.md`)

This register documents every external data provider integrated into ReliefMesh AI, distinguishing **verified active live integrations** from **optional/adapter-ready integrations**.

---

## 1. Verified Active Live Providers (Zero API Key Required)

| Provider | Official URL | Proxy Endpoint | Data Type | Auth | Rate Limit & Caching | Fallback Behaviour | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Open-Meteo Forecast API** | `https://open-meteo.com/` | `GET /api/weather` | Temperature, precipitation, rain, wind speed, WMO weather code, 6-hour forecast | None (Free non-commercial) | 6s timeout; `BoundedTtlCache` (100 regions, 5m TTL) | Failover to **MET Norway Locationforecast 2.0**; if both unreachable, returns `available: false` (never coerces missing readings to `0`) | **VERIFIED LIVE** |
| **MET Norway Locationforecast 2.0** | `https://api.met.no/` | `GET /api/weather` | Secondary live meteorological temperature, precipitation, and wind telemetry | User-Agent header required | 6s timeout; shared 5m `BoundedTtlCache` | Returns explicit `WEATHER DATA UNAVAILABLE` with `null` numeric fields | **VERIFIED LIVE** |
| **OpenStreetMap Nominatim** | `https://nominatim.openstreetmap.org/` | `GET /api/regions` | Global city/region forward geocoding (`?q=`) and browser GPS reverse geocoding (`?action=reverse`) | User-Agent header required | 6s timeout; `BoundedTtlCache` (150 queries, 15m TTL) | Falls back to 11 curated global preset cities or raw GPS coordinates | **VERIFIED LIVE** |
| **OpenStreetMap Overpass API** | `https://overpass-api.de/api/interpreter` & `https://overpass.kumi.systems/api/interpreter` | `GET /api/facilities` | Real shelters, community centres, hospitals, clinics, fire stations, and police stations within 1.5–18 km | User-Agent header required | 9.5s timeout across 2 Overpass mirrors; `BoundedTtlCache` (100 regions, 20m TTL) | Failover to bounded **OSM Nominatim POI search**; never fabricates synthetic facilities | **VERIFIED LIVE** |
| **Project OSRM Public Router** | `https://router.project-osrm.org/` | `POST /api/route` | Real driving road geometry, distance (km), ETA (minutes), and perpendicular flank hazard-avoidance detours | User-Agent header required | 6.5s timeout; per-IP rate limit (60 req/min) | Returns explicitly labeled `GEOMETRIC_FALLBACK` requiring field confirmation | **VERIFIED LIVE** |
| **GDACS (Global Disaster Alert and Coordination System)** | `https://www.gdacs.org/gdacsapi/` | `GET /api/alerts` | Live global earthquake, cyclone, flood, volcano, drought, and wildfire GeoJSON alerts | None | 7.5s timeout; `BoundedTtlCache` (20 entries, 10m TTL) | Automatic failover to **NASA EONET v3** + **USGS M4.5+ Earthquake Feed** | **VERIFIED LIVE** |
| **NASA EONET v3** | `https://eonet.gsfc.nasa.gov/api/v3/events` | `GET /api/alerts` | Active natural hazard satellite events | None | 5.5s timeout; cached with alerts | Combined with USGS GeoJSON feed | **VERIFIED LIVE** |
| **USGS Earthquake Hazards Program** | `https://earthquake.usgs.gov/` | `GET /api/alerts` | Real-time M4.5+ global seismic GeoJSON feed | None | 5.5s timeout; cached with alerts | Returns `available: false` if all three alert feeds are unreachable | **VERIFIED LIVE** |
| **Browser Geolocation API** | W3C `navigator.geolocation` | Client Hook (`src/hooks/useLiveGps.ts`) | Live device GPS latitude, longitude, accuracy radius (meters), heading, and speed | Browser user permission | Continuous `watchPosition` (`maximumAge: 5000`, `timeout: 12000`) | Manual pin placement or region center fallback (`REGION_CENTER_FALLBACK`) | **VERIFIED LIVE** |

---

## 2. Authenticated Cloud & AI Providers

| Provider | Official URL | Integration Point | Purpose | Auth | Fallback Behaviour | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Gemini API (`@google/genai`)** | `https://ai.google.dev/` | `POST /api/coordinate` | Server-side operational narrative enrichment for the 4 deterministic agents | Server-side `GEMINI_API_KEY` | Automatic deterministic 4-agent summary fallback (`FALLBACK_DEMO`) with SSE notice | **VERIFIED LIVE** |
| **Firebase Auth & Cloud Firestore** | `https://firebase.google.com/` | `src/lib/firebase.ts`, `src/repositories/firestoreRepos.ts` | Google OAuth sign-in, 12 collections, real-time `onSnapshot`, atomic `runTransaction()` | `firebase-applet-config.json` + `firestore.rules` | Local offline mutation queue (`src/services/offlineQueue.ts`) until connectivity returns | **VERIFIED LIVE** |

---

## 3. Adapter-Ready / Manual Interoperability Feeds

| Source / Standard | Endpoint / Module | Verification Status | Notes |
| :--- | :--- | :--- | :--- |
| **OASIS CAP 1.2 XML (NDMA SACHET compatible)** | `POST /api/v1/cap/ingest` (`src/services/capParser.ts`) | **VERIFIED PARSER & INGESTION** | Parses and validates standard CAP 1.2 XML alerts (`<alert>`, `<info>`, `<area>`, `<polygon>`, `<circle>`). Includes `public/sample-cap-alert.xml`. |
| **RFC 7946 GeoJSON** | `GET /api/v1/geojson` & `POST /api/v1/geojson` | **VERIFIED IMPORT & EXPORT** | Full bidirectional GeoJSON FeatureCollection export and hazard polygon import. |
| **IMD (India Meteorological Department)** | `api/weather.ts` (`imdAdapterStatus`) | **ADAPTER CONFIGURED (`NOT_CONFIGURED` by default)** | Transparently reports `NOT_CONFIGURED` unless `IMD_API_KEY` is provided in server environment variables. |

---

## 4. Attribution & Licensing Compliance

- **OpenStreetMap:** Data © OpenStreetMap contributors, licensed under ODbL (`https://www.openstreetmap.org/copyright`).
- **CARTO Basemaps:** © CARTO, licensed under CC BY 4.0.
- **Open-Meteo:** Weather data by Open-Meteo.com (CC BY 4.0).
- **MET Norway:** Data from The Norwegian Meteorological Institute (CC BY 4.0).
