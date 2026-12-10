# ReliefMesh AI — Firebase Architecture (`FIREBASE_ARCHITECTURE.md`)

## 1. Overview & Project Configuration

ReliefMesh AI uses **Firebase Authentication** and **Cloud Firestore (Enterprise Edition)** as its real-time persistent data and multi-device synchronisation layer.

- **Configuration Source:** `src/lib/firebase.ts` loads `firebase-applet-config.json` by default and supports `VITE_FIREBASE_*` environment variable overrides for external Vercel deployments.
- **Named Database Binding:** Explicitly passes `firebaseConfig.firestoreDatabaseId` to `getFirestore(app, databaseId)` so queries always target the provisioned database instance.
- **Connection Verification:** Runs `testConnection()` on startup using `getDocFromServer(doc(db, 'test', 'connection'))` to detect offline state or misconfiguration immediately.

---

## 2. Authentication & PII Isolation

- **Provider:** Google Sign-In via `signInWithPopup(auth, googleProvider)` (`src/hooks/useFirebaseAuth.ts`).
- **Automatic Profile Provisioning:** Upon first login, `ensureUserProfile()` creates:
  1. `/users/{uid}` — Public operational profile containing `uid`, `displayName`, `role`, `organisationId`, `activeRegionId`, and `schemaVersion`.
  2. `/users/{uid}/private/info` — Isolated PII subcollection storing `email` and `notificationsEnabled`, readable only by the document owner or a `PLATFORM_ADMIN`.

---

## 3. Cloud Firestore Collections (12 Canonical Collections)

Defined in `firebase-blueprint.json` and enforced in `firestore.rules`:

1. **`users/{userId}`**: Operator role (`PLATFORM_ADMIN`, `ORGANISATION_ADMIN`, `EMERGENCY_COORDINATOR`, `DISPATCHER`, `FIELD_OFFICER`, `DRIVER`, `SUPPLIER`, `VIEWER`), active organisation, and active region.
2. **`users/{userId}/private/{docId}`**: Isolated operator email & notification settings (`allow list: if false`).
3. **`organisations/{orgId}`**: Relief agencies (`GOVERNMENT_EMERGENCY_DEPT`, `NGO`, `HOSPITAL`, `LOGISTICS_OPERATOR`, `VOLUNTEER_NETWORK`).
4. **`regions/{regionId}`**: Operational theatre metadata, center coordinates, and country/state labels.
5. **`warehouses/{warehouseId}`**: Regional supply depots tracking total and reserved stock (`medicalKits`, `drinkingWaterL`, `foodPacks`, `powerGenerators` and corresponding `reserved*` counters).
6. **`relief_camps/{campId}`**: Evacuation shelters tracking `population`, `priority` (`CRITICAL`, `HIGH`, `MODERATE`), and unmet supply requirements.
7. **`trucks/{truckId}`**: Fleet units tracking `callsign`, live `latitude`/`longitude`, `gpsAccuracyMeters`, `telemetryStatus`, and `status`.
8. **`hazards/{hazardId}`**: Active flood zones, bridge collapses, outages, and road closures with `centerLat`, `centerLng`, `radiusMeters`, and `verificationStatus`.
9. **`incidents/{incidentId}`**: Field driver SOS and roadblock reports with `locationSource` (`DEVICE_GPS`, `MANUAL_PIN`, `REGION_CENTER_FALLBACK`).
10. **`relief_orders/{orderId}`**: Approved supply dispatch orders with `safetyVerdict`, `handoverOtp`, and delivery status lifecycle.
11. **`emergency_facilities/{facilityId}`**: Operator-verified OpenStreetMap hospitals, clinics, shelters, and fire/police stations.
12. **`decision_audits/{auditId}`**: Immutable append-only audit trail (`allow update, delete: if false`).

---

## 4. Real-Time Listeners & Quota Efficiency (`src/hooks/useFirestoreSync.ts`)

- **Auth Readiness Gate:** Listeners are attached only when Firebase Auth has initialized and `user !== null`.
- **Scoped Queries:** All regional listeners filter by `where('organisationId', '==', organisationId)` and `where('regionId', '==', regionId)` and cap reads with `limit(50)`.
- **Structured Error Handling:** Every `onSnapshot` error callback and `try/catch` mutation invokes `handleFirestoreError(error, operationType, path)` (`src/lib/firebase.ts`), logging rich JSON diagnostics (`operationType`, `path`, `authInfo`).

---

## 5. Atomic Inventory & Dispatch Transactions (`src/repositories/firestoreRepos.ts`)

When an authorised operator approves a dispatch proposal, `approveDispatchTransaction()` executes inside `runTransaction(db, async (tx) => { ... })`:

1. Reads `/warehouses/{originWarehouseId}` inside the transaction.
2. Verifies that unreserved stock (`total - reserved`) covers the requested cargo across all four supply types.
3. Atomically increments `reservedMedicalKits`, `reservedDrinkingWaterL`, `reservedFoodPacks`, and `reservedPowerGenerators`.
4. Creates `/relief_orders/{orderId}` with status `IN_TRANSIT` and a 6-digit `handoverOtp`.
5. Updates `/trucks/{truckId}` status to `EN_ROUTE`.
6. Appends an immutable record to `/decision_audits/{auditId}`.

If a real OSM-discovered hub is used before being registered in Firestore, the transaction safely auto-Materializes the warehouse document with verified stock bounds inside the same atomic transaction.

---

## 6. Composite Indexes (`firestore.indexes.json`)

Composite indexes are pre-configured in `firestore.indexes.json` for `warehouses`, `relief_camps`, `trucks`, `hazards`, `incidents`, `relief_orders`, and `decision_audits` on `(organisationId ASC, regionId ASC, updatedAt/createdAt DESC)`.
