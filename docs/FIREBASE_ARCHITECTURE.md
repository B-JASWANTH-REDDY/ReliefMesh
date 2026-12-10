# ReliefMesh AI — Firebase Architecture & Data Source Register

## 1. Real-Time Firebase Persistence & Authentication
- **Authentication:** Firebase Google Sign-In (`signInWithPopup`) with automatic `/users/{uid}` profile creation and isolated PII storage under `/users/{uid}/private/info`.
- **Database:** Cloud Firestore named database (`firebase-applet-config.json` -> `firestoreDatabaseId`) with Eight-Pillar zero-trust security rules (`firestore.rules`, audited with `@firebase/eslint-plugin-security-rules`).
- **Collections:** `users`, `users/{uid}/private`, `organisations`, `regions`, `warehouses`, `relief_camps`, `trucks`, `hazards`, `incidents`, `relief_orders`, `emergency_facilities`, `disaster_alerts`, `decision_audits`.
- **Transactional Integrity:** Dispatch order approval uses Firestore `runTransaction()` to atomically validate & increment warehouse stock reservations, write `relief_orders`, and append an immutable `decision_audits` record.
- **Two-Device Field Driver SOS:** Authenticated Field Drivers write live GPS or manual-pin SOS reports directly to `incidents` and `hazards`; all connected Command Center browsers receive instant `onSnapshot` updates scoped to the active region and organisation.

## 2. Live Public Data Providers (Verified, Zero API Key)
| Provider | Endpoint Proxy | Operational Honesty Policy |
| :--- | :--- | :--- |
| **Open-Meteo** | `GET /api/weather?lat=&lng=&label=` | Live temperature, rainfall, wind, and deterministic Flood/Storm Risk Index. Never coerces unavailable readings to `0`. Separates hourly forecast from confirmed floods. |
| **OSM Nominatim** | `GET /api/regions?q=` & `?action=reverse` | Global city search & GPS reverse geocoding for deploying ReliefMesh AI anywhere worldwide. |
| **OSM Overpass** | `GET /api/facilities?lat=&lng=` | Discovers real nearby hospitals, clinics, fire stations, police stations, and shelters. Tagged `COMMUNITY_REPORTED` with `UNKNOWN` operational status until verified by an authorised operator in Firestore. |
| **OSRM Public** | `POST /api/route` | Real road-network driving geometry, distances, ETAs, and perpendicular flank hazard-avoidance detours. Falls back only to explicitly labeled `GEOMETRIC_FALLBACK` if OSRM is unreachable. |
| **GDACS** | `GET /api/alerts?lat=&lng=` | Global Disaster Alert and Coordination System GeoJSON alerts with regional distance calculation, deduplication, and non-destructive expiry tagging. |

## 3. Optional / Adapter-Ready Government Integrations
- **IMD (India Meteorological Department):** Adapter ready (`IMD_API_KEY` env var). Currently reported transparently as `NOT_CONFIGURED` unless an official IMD key is supplied.
- **NDMA SACHET CAP Feeds:** Standard CAP 1.2 XML manual/feed ingestion & validation is active inside the Operations Hub (`POST /api/v1/cap-ingest`).
