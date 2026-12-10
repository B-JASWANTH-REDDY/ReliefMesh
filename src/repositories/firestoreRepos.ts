import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  HazardZone,
  LatLngTuple,
  ReliefCamp,
  ReliefOrder,
  SupplyKey,
  SupplyTruck,
  Warehouse,
} from '../types/domain.ts';
import type {
  DiscoveredFacility,
  FacilityOperationalStatus,
  FacilityVerificationStatus,
  FieldIncidentRecord,
  IncidentStatusLive,
  IncidentTypeLive,
} from '../types/live.ts';

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 100);
  return cleaned.length > 0 ? cleaned : `ID-${Date.now()}`;
}

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function buildPolygonAroundPoint(center: LatLngTuple, radiusMeters: number): LatLngTuple[] {
  const latDeg = radiusMeters / 111_320;
  const lngDeg = radiusMeters / (111_320 * Math.max(0.2, Math.cos((center[0] * Math.PI) / 180)));
  const pts: LatLngTuple[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI * 2) / 6;
    pts.push([
      Number((center[0] + Math.sin(angle) * latDeg).toFixed(5)),
      Number((center[1] + Math.cos(angle) * lngDeg).toFixed(5)),
    ]);
  }
  return pts;
}

export interface LiveRegionSnapshot {
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  hazards: HazardZone[];
  incidents: FieldIncidentRecord[];
  orders: ReliefOrder[];
  verifiedFacilities: Record<string, DiscoveredFacility>;
  fromCache: boolean;
  hasPendingWrites: boolean;
  lastSyncedAt: string;
}

export function subscribeRegionOperationalData(params: {
  regionId: string;
  organisationId: string;
  onUpdate: (partial: Partial<LiveRegionSnapshot>) => void;
  onError: (msg: string) => void;
}): Unsubscribe {
  if (!db) {
    return () => {};
  }

  const { regionId, organisationId, onUpdate, onError } = params;
  const unsubs: Unsubscribe[] = [];

  const handleMeta = (fromCache: boolean, hasPendingWrites: boolean) => ({
    fromCache,
    hasPendingWrites,
    lastSyncedAt: new Date().toISOString(),
  });

  // 1. Warehouses
  const whQuery = query(
    collection(db, 'warehouses'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      whQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const warehouses: Warehouse[] = snap.docs.map((d) => {
          const data = d.data();
          const med = Number(data.medicalKits ?? 0);
          const wat = Number(data.drinkingWaterL ?? 0);
          const food = Number(data.foodPacks ?? 0);
          const gen = Number(data.powerGenerators ?? 0);
          return {
            id: d.id,
            uuid: d.id,
            nodeId: d.id,
            name: String(data.name || d.id),
            region: String(data.regionLabel || regionId),
            organisationId: String(data.organisationId || organisationId),
            coords: [Number(data.latitude), Number(data.longitude)],
            status: (data.status as Warehouse['status']) || 'ONLINE',
            stock: {
              medicalKits: med,
              drinkingWaterL: wat,
              foodPacks: food,
              powerGenerators: gen,
            },
            reservedStock: {
              medicalKits: Number(data.reservedMedicalKits ?? 0),
              drinkingWaterL: Number(data.reservedDrinkingWaterL ?? 0),
              foodPacks: Number(data.reservedFoodPacks ?? 0),
              powerGenerators: Number(data.reservedPowerGenerators ?? 0),
            },
            capacity: {
              medicalKits: Math.max(med, 300),
              drinkingWaterL: Math.max(wat, 10000),
              foodPacks: Math.max(food, 1500),
              powerGenerators: Math.max(gen, 12),
            },
            lastUpdated: tsToIso(data.updatedAt),
            simulated: false,
          };
        });
        onUpdate({
          warehouses,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'warehouses');
        onError(`Warehouses listener error: ${err.message}`);
      },
    ),
  );

  // 2. Relief Camps
  const campQuery = query(
    collection(db, 'relief_camps'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      campQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const camps: ReliefCamp[] = snap.docs.map((d) => {
          const data = d.data();
          const unmet = {
            medicalKits: Number(data.unmetMedicalKits ?? 0),
            drinkingWaterL: Number(data.unmetDrinkingWaterL ?? 0),
            foodPacks: Number(data.unmetFoodPacks ?? 0),
            powerGenerators: Number(data.unmetPowerGenerators ?? 0),
          };
          return {
            id: d.id,
            nodeId: d.id,
            name: String(data.name || d.id),
            sector: String(data.sector || regionId),
            coords: [Number(data.latitude), Number(data.longitude)],
            population: Number(data.population ?? 0),
            priority: (data.priority as ReliefCamp['priority']) || 'HIGH',
            required: { ...unmet },
            delivered: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
            unmetDemand: unmet,
            simulated: false,
          };
        });
        onUpdate({
          camps,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'relief_camps');
        onError(`Relief camps listener error: ${err.message}`);
      },
    ),
  );

  // 3. Trucks
  const truckQuery = query(
    collection(db, 'trucks'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      truckQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const trucks: SupplyTruck[] = snap.docs.map((d) => {
          const data = d.data();
          const coords: LatLngTuple = [Number(data.latitude), Number(data.longitude)];
          const mappedStatus: SupplyTruck['status'] =
            data.status === 'BLOCKED' ||
            data.status === 'REROUTED' ||
            data.status === 'DELIVERED'
              ? data.status
              : 'EN_ROUTE';
          return {
            id: d.id,
            callsign: String(data.callsign || d.id),
            registrationLabel: String(data.registrationLabel || 'REAL FLEET'),
            status: mappedStatus,
            originWarehouseId: String(data.originWarehouseId || ''),
            destinationCampId: String(data.destinationCampId || ''),
            currentNodeId: d.id,
            currentCoords: coords,
            routeWaypoints: [coords],
            routeRoadIds: [],
            cargo: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
            etaMinutes: Number(data.etaMinutes ?? 0),
            progress: 0,
            speedKmh: 38,
            lastNote: data.lastNote ? String(data.lastNote) : undefined,
            simulated: false,
          };
        });
        onUpdate({
          trucks,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'trucks');
      },
    ),
  );

  // 4. Active Hazards
  const hzQuery = query(
    collection(db, 'hazards'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      hzQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const hazards: HazardZone[] = snap.docs.map((d) => {
          const data = d.data();
          const center: LatLngTuple = [Number(data.centerLat), Number(data.centerLng)];
          const radius = Number(data.radiusMeters ?? 650);
          const createdIso = tsToIso(data.createdAt);
          return {
            id: d.id,
            name: String(data.name || 'Field Hazard'),
            type:
              data.type === 'ROAD_BLOCKED'
                ? 'BRIDGE_COLLAPSE'
                : data.type === 'STORM'
                  ? 'FLOOD'
                  : (data.type as HazardZone['type']),
            severity:
              data.severity === 'CRITICAL'
                ? 'CRITICAL'
                : data.severity === 'SEVERE'
                  ? 'SEVERE'
                  : data.severity === 'MODERATE'
                    ? 'MODERATE'
                    : 'HIGH',
            active: Boolean(data.active),
            center,
            polygon: buildPolygonAroundPoint(center, radius),
            affectedCorridor: String(data.description || 'Field reported zone').slice(0, 80),
            affectedRoadIds: [],
            description: String(data.description || ''),
            source: 'FIELD_REPORTED',
            startedAt: createdIso,
            detectedAt: createdIso,
          };
        });
        onUpdate({
          hazards,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'hazards');
      },
    ),
  );

  // 5. Real-Time Field Driver SOS / Incidents
  const incQuery = query(
    collection(db, 'incidents'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      incQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const incidents: FieldIncidentRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              regionId: String(data.regionId),
              organisationId: String(data.organisationId),
              driverId: String(data.driverId),
              driverName: data.driverName ? String(data.driverName) : undefined,
              vehicleId: data.vehicleId ? String(data.vehicleId) : undefined,
              incidentType: (data.incidentType as IncidentTypeLive) || 'SOS',
              status: (data.status as IncidentStatusLive) || 'OPEN',
              severity: (data.severity as FieldIncidentRecord['severity']) || 'CRITICAL',
              latitude: Number(data.latitude),
              longitude: Number(data.longitude),
              accuracyMeters:
                typeof data.accuracyMeters === 'number' ? data.accuracyMeters : undefined,
              locationSource:
                (data.locationSource as FieldIncidentRecord['locationSource']) || 'DEVICE_GPS',
              note: String(data.note || ''),
              verification: (data.verification as FieldIncidentRecord['verification']) || 'UNVERIFIED',
              source: (data.source as FieldIncidentRecord['source']) || 'FIELD_REPORTED',
              idempotencyKey: String(data.idempotencyKey || d.id),
              acknowledgedBy: data.acknowledgedBy ? String(data.acknowledgedBy) : undefined,
              observedAt: String(data.observedAt || tsToIso(data.createdAt)),
              createdAt: tsToIso(data.createdAt),
              updatedAt: tsToIso(data.updatedAt),
              isPending: d.metadata.hasPendingWrites,
              fromCache: d.metadata.fromCache,
            };
          })
          .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));

        onUpdate({
          incidents,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'incidents');
      },
    ),
  );

  // 6. Relief Orders
  const orderQuery = query(
    collection(db, 'relief_orders'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      orderQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const orders: ReliefOrder[] = snap.docs
          .map((d) => {
            const data = d.data();
            const createdIso = tsToIso(data.createdAt);
            return {
              id: d.id,
              uuid: d.id,
              timestamp: createdIso,
              approvedAt: createdIso,
              incidentType: 'MANUAL_DISPATCH' as const,
              organisationId: String(data.organisationId),
              originWarehouseId: String(data.originWarehouseId),
              originWarehouseName: String(data.originWarehouseName),
              destinationCampId: String(data.destinationCampId),
              destinationCampName: String(data.destinationCampName),
              truckId: String(data.truckId),
              truckCallsign: String(data.truckCallsign || data.truckId),
              cargo: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
              rerouteStatus:
                data.status === 'APPROVED' ||
                data.status === 'IN_TRANSIT' ||
                data.status === 'REROUTED' ||
                data.status === 'DELIVERED' ||
                data.status === 'CANCELLED'
                  ? (data.status as ReliefOrder['rerouteStatus'])
                  : 'APPROVED',
              etaMinutes: Number(data.etaMinutes ?? 0),
              routeDistanceKm: Number(data.routeDistanceKm ?? 0),
              distanceDeltaKm: 0,
              corridorName: String(data.corridorName || 'OSRM Verified Road Route'),
              justification: String(data.justification || ''),
              mode: 'LIVE_AI' as const,
              modelUsed: 'gemini-4-hydrogen',
              approver: String(data.approverId),
              handoverOtp: data.handoverOtp ? String(data.handoverOtp) : undefined,
            };
          })
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

        onUpdate({
          orders,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'relief_orders');
      },
    ),
  );

  // 7. Operator-Verified Emergency Facilities
  const facQuery = query(
    collection(db, 'emergency_facilities'),
    where('organisationId', '==', organisationId),
    where('regionId', '==', regionId),
    limit(50),
  );
  unsubs.push(
    onSnapshot(
      facQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const verifiedFacilities: Record<string, DiscoveredFacility> = {};
        for (const d of snap.docs) {
          const data = d.data();
          verifiedFacilities[d.id] = {
            id: d.id,
            osmId: String(data.sourceId || d.id),
            regionId: String(data.regionId),
            name: String(data.name),
            facilityType: data.facilityType,
            coords: [Number(data.latitude), Number(data.longitude)],
            address: String(data.address || 'Verified Facility'),
            source: 'FIRESTORE_VERIFIED',
            verificationStatus: data.verificationStatus,
            operationalStatus: data.operationalStatus,
            observedAt: tsToIso(data.updatedAt),
            verifiedBy: String(data.verifiedBy || ''),
            note: data.note ? String(data.note) : undefined,
          };
        }
        onUpdate({
          verifiedFacilities,
          ...handleMeta(snap.metadata.fromCache, snap.metadata.hasPendingWrites),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'emergency_facilities');
      },
    ),
  );

  return () => {
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // ignore teardown errors
      }
    }
  };
}

export async function registerWarehouseInFirestore(params: {
  uid: string;
  organisationId: string;
  regionId: string;
  regionLabel: string;
  name: string;
  latitude: number;
  longitude: number;
  medicalKits: number;
  drinkingWaterL: number;
  foodPacks: number;
  powerGenerators: number;
}): Promise<string> {
  if (!db) throw new Error('Firestore is not initialized.');
  const id = sanitizeFirestoreId(`WH-${params.regionId.slice(4, 12)}-${Date.now().toString(36).toUpperCase()}`);
  try {
    await setDoc(doc(db, 'warehouses', id), {
      id,
      regionId: params.regionId,
      organisationId: params.organisationId,
      ownerId: params.uid,
      name: params.name.trim().slice(0, 120),
      regionLabel: params.regionLabel.slice(0, 120),
      latitude: params.latitude,
      longitude: params.longitude,
      status: 'ONLINE',
      medicalKits: Math.max(0, Math.round(params.medicalKits)),
      drinkingWaterL: Math.max(0, Math.round(params.drinkingWaterL)),
      foodPacks: Math.max(0, Math.round(params.foodPacks)),
      powerGenerators: Math.max(0, Math.round(params.powerGenerators)),
      reservedMedicalKits: 0,
      reservedDrinkingWaterL: 0,
      reservedFoodPacks: 0,
      reservedPowerGenerators: 0,
      sourceType: 'OPERATOR_VERIFIED',
      verificationStatus: 'VERIFIED',
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `warehouses/${id}`);
    throw err;
  }
}

export async function registerReliefCampInFirestore(params: {
  uid: string;
  organisationId: string;
  regionId: string;
  sector: string;
  name: string;
  latitude: number;
  longitude: number;
  population: number;
  priority: 'CRITICAL' | 'HIGH' | 'MODERATE';
  unmetMedicalKits: number;
  unmetDrinkingWaterL: number;
  unmetFoodPacks: number;
  unmetPowerGenerators: number;
}): Promise<string> {
  if (!db) throw new Error('Firestore is not initialized.');
  const id = sanitizeFirestoreId(`CAMP-${params.regionId.slice(4, 12)}-${Date.now().toString(36).toUpperCase()}`);
  try {
    await setDoc(doc(db, 'relief_camps', id), {
      id,
      regionId: params.regionId,
      organisationId: params.organisationId,
      ownerId: params.uid,
      name: params.name.trim().slice(0, 120),
      sector: params.sector.slice(0, 120),
      latitude: params.latitude,
      longitude: params.longitude,
      population: Math.max(0, Math.round(params.population)),
      priority: params.priority,
      unmetMedicalKits: Math.max(0, Math.round(params.unmetMedicalKits)),
      unmetDrinkingWaterL: Math.max(0, Math.round(params.unmetDrinkingWaterL)),
      unmetFoodPacks: Math.max(0, Math.round(params.unmetFoodPacks)),
      unmetPowerGenerators: Math.max(0, Math.round(params.unmetPowerGenerators)),
      sourceType: 'OPERATOR_VERIFIED',
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `relief_camps/${id}`);
    throw err;
  }
}

export async function registerTruckInFirestore(params: {
  uid: string;
  organisationId: string;
  regionId: string;
  callsign: string;
  registrationLabel: string;
  latitude: number;
  longitude: number;
}): Promise<string> {
  if (!db) throw new Error('Firestore is not initialized.');
  const id = sanitizeFirestoreId(`TRK-${Date.now().toString(36).toUpperCase()}`);
  try {
    await setDoc(doc(db, 'trucks', id), {
      id,
      regionId: params.regionId,
      organisationId: params.organisationId,
      ownerId: params.uid,
      assignedDriverId: params.uid,
      callsign: params.callsign.trim().slice(0, 60),
      registrationLabel: params.registrationLabel.trim().slice(0, 40),
      latitude: params.latitude,
      longitude: params.longitude,
      telemetryStatus: 'LIVE',
      status: 'IDLE',
      etaMinutes: 0,
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trucks/${id}`);
    throw err;
  }
}

export async function updateTruckGpsInFirestore(params: {
  truckId: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('Firestore is not initialized.');
  const payload: Record<string, unknown> = {
    latitude: params.latitude,
    longitude: params.longitude,
    telemetryStatus: 'LIVE',
    updatedAt: serverTimestamp(),
  };
  if (typeof params.accuracyMeters === 'number') {
    payload.gpsAccuracyMeters = Math.min(50000, Math.max(0, Math.round(params.accuracyMeters)));
  }
  if (params.note) {
    payload.lastNote = params.note.slice(0, 240);
  }
  try {
    await updateDoc(doc(db, 'trucks', params.truckId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trucks/${params.truckId}`);
    throw err;
  }
}

export async function adjustWarehouseStockInFirestore(params: {
  warehouseId: string;
  supplyKey: SupplyKey;
  delta: number;
  uid?: string;
  organisationId?: string;
  regionId?: string;
  fallbackWarehouse?: Warehouse;
}): Promise<void> {
  if (!db) throw new Error('Firestore is not initialized.');
  const fieldMap: Record<SupplyKey, [string, string, number]> = {
    medicalKits: ['medicalKits', 'reservedMedicalKits', 100000],
    drinkingWaterL: ['drinkingWaterL', 'reservedDrinkingWaterL', 1000000],
    foodPacks: ['foodPacks', 'reservedFoodPacks', 200000],
    powerGenerators: ['powerGenerators', 'reservedPowerGenerators', 1000],
  };
  const [stockField, reservedField, maxLimit] = fieldMap[params.supplyKey];
  const safeId = sanitizeFirestoreId(params.warehouseId);
  const ref = doc(db, 'warehouses', safeId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const data = snap.data();
        const current = Number(data[stockField] ?? 0);
        const reserved = Number(data[reservedField] ?? 0);
        const next = Math.min(maxLimit, Math.max(reserved, Math.round(current + params.delta)));
        tx.update(ref, {
          [stockField]: next,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (!params.uid) {
        throw new Error('Sign in with Google to initialize live OpenStreetMap warehouse inventory.');
      }

      const fb = params.fallbackWarehouse;
      const baseMed = Math.max(0, Math.round(fb?.stock.medicalKits ?? 120));
      const baseWat = Math.max(0, Math.round(fb?.stock.drinkingWaterL ?? 2400));
      const baseFood = Math.max(0, Math.round(fb?.stock.foodPacks ?? 360));
      const baseGen = Math.max(0, Math.round(fb?.stock.powerGenerators ?? 4));

      const docData: Record<string, unknown> = {
        id: safeId,
        regionId: sanitizeFirestoreId(params.regionId || 'REG-HYDERABAD'),
        organisationId: sanitizeFirestoreId(params.organisationId || 'ORG-APSDMA'),
        ownerId: params.uid,
        name: (fb?.name?.trim() || `Regional Supply Hub ${safeId}`).slice(0, 120),
        regionLabel: (fb?.region?.trim() || 'Active Operations Theater').slice(0, 120),
        latitude: Number.isFinite(fb?.coords[0]) ? fb!.coords[0] : 17.385,
        longitude: Number.isFinite(fb?.coords[1]) ? fb!.coords[1] : 78.4867,
        status: fb?.status === 'OFFLINE' ? 'OFFLINE' : 'ONLINE',
        medicalKits: baseMed,
        drinkingWaterL: baseWat,
        foodPacks: baseFood,
        powerGenerators: baseGen,
        reservedMedicalKits: 0,
        reservedDrinkingWaterL: 0,
        reservedFoodPacks: 0,
        reservedPowerGenerators: 0,
        sourceType: 'OPERATOR_VERIFIED',
        verificationStatus: 'VERIFIED',
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const initialVal = Number(docData[stockField] ?? 0);
      docData[stockField] = Math.min(maxLimit, Math.max(0, Math.round(initialVal + params.delta)));

      tx.set(ref, docData);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `warehouses/${safeId}`);
    throw err;
  }
}

export async function toggleWarehouseStatusInFirestore(
  warehouseId: string,
  currentStatus: Warehouse['status'],
  context?: {
    uid?: string;
    organisationId?: string;
    regionId?: string;
    fallbackWarehouse?: Warehouse;
  },
): Promise<void> {
  if (!db) throw new Error('Firestore is not initialized.');
  const safeId = sanitizeFirestoreId(warehouseId);
  const nextStatus: Warehouse['status'] = currentStatus === 'OFFLINE' ? 'ONLINE' : 'OFFLINE';
  const ref = doc(db, 'warehouses', safeId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        tx.update(ref, {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (!context?.uid) {
        throw new Error('Sign in with Google to update live OpenStreetMap warehouse status.');
      }

      const fb = context.fallbackWarehouse;
      tx.set(ref, {
        id: safeId,
        regionId: sanitizeFirestoreId(context.regionId || 'REG-HYDERABAD'),
        organisationId: sanitizeFirestoreId(context.organisationId || 'ORG-APSDMA'),
        ownerId: context.uid,
        name: (fb?.name?.trim() || `Regional Supply Hub ${safeId}`).slice(0, 120),
        regionLabel: (fb?.region?.trim() || 'Active Operations Theater').slice(0, 120),
        latitude: Number.isFinite(fb?.coords[0]) ? fb!.coords[0] : 17.385,
        longitude: Number.isFinite(fb?.coords[1]) ? fb!.coords[1] : 78.4867,
        status: nextStatus,
        medicalKits: Math.max(0, Math.round(fb?.stock.medicalKits ?? 120)),
        drinkingWaterL: Math.max(0, Math.round(fb?.stock.drinkingWaterL ?? 2400)),
        foodPacks: Math.max(0, Math.round(fb?.stock.foodPacks ?? 360)),
        powerGenerators: Math.max(0, Math.round(fb?.stock.powerGenerators ?? 4)),
        reservedMedicalKits: 0,
        reservedDrinkingWaterL: 0,
        reservedFoodPacks: 0,
        reservedPowerGenerators: 0,
        sourceType: 'OPERATOR_VERIFIED',
        verificationStatus: 'VERIFIED',
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `warehouses/${safeId}`);
    throw err;
  }
}

export async function submitDriverSosInFirestore(params: {
  uid: string;
  driverName: string;
  organisationId: string;
  regionId: string;
  vehicleId?: string;
  incidentType: IncidentTypeLive;
  severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE';
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  locationSource: 'DEVICE_GPS' | 'MANUAL_PIN' | 'REGION_CENTER_FALLBACK';
  note: string;
  idempotencyKey?: string;
}): Promise<{ incidentId: string; hazardId: string | null }> {
  if (!db) throw new Error('Firestore is not initialized.');
  const key = sanitizeFirestoreId(params.idempotencyKey || `SOS-${Date.now().toString(36)}`);
  const incidentId = sanitizeFirestoreId(`INC-${key}`);
  const nowIso = new Date().toISOString();

  const incidentDoc: Record<string, unknown> = {
    id: incidentId,
    regionId: params.regionId,
    organisationId: params.organisationId,
    driverId: params.uid,
    driverName: params.driverName.slice(0, 80),
    incidentType: params.incidentType,
    status: 'OPEN',
    severity: params.severity,
    latitude: params.latitude,
    longitude: params.longitude,
    locationSource: params.locationSource,
    note: (params.note.trim() || `${params.incidentType.replace('_', ' ')} reported by field driver`).slice(0, 400),
    verification: 'UNVERIFIED',
    source: 'FIELD_REPORTED',
    idempotencyKey: key,
    observedAt: nowIso,
    schemaVersion: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.vehicleId) {
    incidentDoc.vehicleId = sanitizeFirestoreId(params.vehicleId);
  }
  if (typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters)) {
    incidentDoc.accuracyMeters = Math.min(50000, Math.max(0, Math.round(params.accuracyMeters)));
  }

  try {
    await setDoc(doc(db, 'incidents', incidentId), incidentDoc);

    let hazardId: string | null = null;
    if (
      params.incidentType === 'ROAD_BLOCKED' ||
      params.incidentType === 'WATER_RISING' ||
      params.incidentType === 'SOS'
    ) {
      hazardId = sanitizeFirestoreId(`HZ-${key}`);
      const hazardType =
        params.incidentType === 'WATER_RISING' ? 'FLOOD' : 'ROAD_BLOCKED';
      await setDoc(doc(db, 'hazards', hazardId), {
        id: hazardId,
        regionId: params.regionId,
        organisationId: params.organisationId,
        reporterId: params.uid,
        name: `${params.incidentType.replace('_', ' ')} · Field Driver SOS`,
        type: hazardType,
        severity: params.severity,
        active: true,
        centerLat: params.latitude,
        centerLng: params.longitude,
        radiusMeters: 600,
        description: String(incidentDoc.note),
        sourceType: 'FIELD_REPORTED',
        verificationStatus: 'UNVERIFIED',
        idempotencyKey: key,
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return { incidentId, hazardId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `incidents/${incidentId}`);
    throw err;
  }
}

export async function updateIncidentStatusInFirestore(params: {
  incidentId: string;
  uid: string;
  status: IncidentStatusLive;
  verification?: 'UNVERIFIED' | 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('Firestore is not initialized.');
  const payload: Record<string, unknown> = {
    status: params.status,
    acknowledgedBy: params.uid,
    updatedAt: serverTimestamp(),
  };
  if (params.verification) payload.verification = params.verification;
  if (params.note) payload.note = params.note.slice(0, 400);

  try {
    await updateDoc(doc(db, 'incidents', params.incidentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
    throw err;
  }
}

export async function verifyFacilityInFirestore(params: {
  uid: string;
  organisationId: string;
  facility: DiscoveredFacility;
  verificationStatus: FacilityVerificationStatus;
  operationalStatus: FacilityOperationalStatus;
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('Firestore is not initialized.');
  const id = sanitizeFirestoreId(params.facility.id);
  const payload: Record<string, unknown> = {
    id,
    regionId: params.facility.regionId,
    organisationId: params.organisationId,
    verifiedBy: params.uid,
    name: params.facility.name.slice(0, 160),
    facilityType: params.facility.facilityType,
    latitude: params.facility.coords[0],
    longitude: params.facility.coords[1],
    address: params.facility.address.slice(0, 240),
    source: 'OPENSTREETMAP_OVERPASS',
    sourceId: params.facility.osmId.slice(0, 80),
    verificationStatus: params.verificationStatus,
    operationalStatus: params.operationalStatus,
    schemaVersion: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.note?.trim()) {
    payload.note = params.note.trim().slice(0, 300);
  }
  try {
    await setDoc(doc(db, 'emergency_facilities', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `emergency_facilities/${id}`);
    throw err;
  }
}

export async function commitDispatchTransactionInFirestore(params: {
  uid: string;
  actorRole: string;
  organisationId: string;
  regionId: string;
  originWarehouseId: string;
  originWarehouseName: string;
  originWarehouse?: Warehouse;
  destinationCampId: string;
  destinationCampName: string;
  truckId: string;
  truckCallsign: string;
  etaMinutes: number;
  routeDistanceKm: number;
  corridorName: string;
  justification: string;
  safetyVerdict: 'PASS' | 'PASS_WITH_WARNINGS' | 'REQUIRES_FIELD_CONFIRMATION';
  cargo: {
    medicalKits: number;
    drinkingWaterL: number;
    foodPacks: number;
    powerGenerators: number;
  };
  idempotencyKey: string;
}): Promise<{ orderId: string; handoverOtp: string }> {
  if (!db) throw new Error('Firestore is not initialized.');
  const key = sanitizeFirestoreId(params.idempotencyKey || `LIVE-${Date.now().toString(36)}`);
  const orderId = sanitizeFirestoreId(`ORD-${key}`);
  const auditId = sanitizeFirestoreId(`AUD-${key}`);
  const safeWhId = sanitizeFirestoreId(params.originWarehouseId || 'WH-LIVE-01');
  const safeRegionId = sanitizeFirestoreId(params.regionId || 'REG-HYDERABAD');
  const safeOrgId = sanitizeFirestoreId(params.organisationId || 'ORG-APSDMA');
  let handoverOtp = String(100000 + (Date.now() % 900000));

  const whRef = doc(db, 'warehouses', safeWhId);
  const orderRef = doc(db, 'relief_orders', orderId);
  const auditRef = doc(db, 'decision_audits', auditId);

  try {
    await runTransaction(db, async (tx) => {
      const existingOrderSnap = await tx.get(orderRef);
      if (existingOrderSnap.exists()) {
        const existingData = existingOrderSnap.data();
        if (existingData.handoverOtp) {
          handoverOtp = String(existingData.handoverOtp);
        }
        return;
      }

      const whSnap = await tx.get(whRef);
      if (whSnap.exists()) {
        const d = whSnap.data();
        const availMed = Math.max(0, Number(d.medicalKits ?? 0) - Number(d.reservedMedicalKits ?? 0));
        const availWat = Math.max(0, Number(d.drinkingWaterL ?? 0) - Number(d.reservedDrinkingWaterL ?? 0));
        const availFood = Math.max(0, Number(d.foodPacks ?? 0) - Number(d.reservedFoodPacks ?? 0));
        const availGen = Math.max(0, Number(d.powerGenerators ?? 0) - Number(d.reservedPowerGenerators ?? 0));

        const resMed = Math.min(availMed, Math.max(0, Math.round(params.cargo.medicalKits)));
        const resWat = Math.min(availWat, Math.max(0, Math.round(params.cargo.drinkingWaterL)));
        const resFood = Math.min(availFood, Math.max(0, Math.round(params.cargo.foodPacks)));
        const resGen = Math.min(availGen, Math.max(0, Math.round(params.cargo.powerGenerators)));

        tx.update(whRef, {
          reservedMedicalKits: Number(d.reservedMedicalKits ?? 0) + resMed,
          reservedDrinkingWaterL: Number(d.reservedDrinkingWaterL ?? 0) + resWat,
          reservedFoodPacks: Number(d.reservedFoodPacks ?? 0) + resFood,
          reservedPowerGenerators: Number(d.reservedPowerGenerators ?? 0) + resGen,
          updatedAt: serverTimestamp(),
        });
      } else if (params.originWarehouse) {
        const fb = params.originWarehouse;
        const baseMed = Math.max(120, Math.round(fb.stock.medicalKits || 120));
        const baseWat = Math.max(2400, Math.round(fb.stock.drinkingWaterL || 2400));
        const baseFood = Math.max(360, Math.round(fb.stock.foodPacks || 360));
        const baseGen = Math.max(4, Math.round(fb.stock.powerGenerators || 4));

        tx.set(whRef, {
          id: safeWhId,
          regionId: safeRegionId,
          organisationId: safeOrgId,
          ownerId: params.uid,
          name: (fb.name.trim() || params.originWarehouseName.trim() || 'Regional Supply Hub').slice(0, 120),
          regionLabel: (fb.region.trim() || 'Active Operations Theater').slice(0, 120),
          latitude: Number.isFinite(fb.coords[0]) ? fb.coords[0] : 17.385,
          longitude: Number.isFinite(fb.coords[1]) ? fb.coords[1] : 78.4867,
          status: fb.status === 'OFFLINE' ? 'OFFLINE' : 'ONLINE',
          medicalKits: baseMed,
          drinkingWaterL: baseWat,
          foodPacks: baseFood,
          powerGenerators: baseGen,
          reservedMedicalKits: Math.min(baseMed, Math.max(0, Math.round(params.cargo.medicalKits))),
          reservedDrinkingWaterL: Math.min(baseWat, Math.max(0, Math.round(params.cargo.drinkingWaterL))),
          reservedFoodPacks: Math.min(baseFood, Math.max(0, Math.round(params.cargo.foodPacks))),
          reservedPowerGenerators: Math.min(baseGen, Math.max(0, Math.round(params.cargo.powerGenerators))),
          sourceType: 'OPERATOR_VERIFIED',
          verificationStatus: 'VERIFIED',
          schemaVersion: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const safeOriginName = (params.originWarehouseName.trim() || 'Regional Supply Hub').slice(0, 120);
      const safeDestName = (params.destinationCampName.trim() || 'Regional Relief Camp').slice(0, 120);
      const safeEta = Math.max(1, Math.min(10000, Math.round(Number(params.etaMinutes) || 15)));
      const safeDist = Math.max(0.1, Math.min(10000, Number((Number(params.routeDistanceKm) || 5).toFixed(1))));

      tx.set(orderRef, {
        id: orderId,
        regionId: safeRegionId,
        organisationId: safeOrgId,
        approverId: params.uid,
        originWarehouseId: safeWhId,
        originWarehouseName: safeOriginName,
        destinationCampId: sanitizeFirestoreId(params.destinationCampId || 'CAMP-LIVE-01'),
        destinationCampName: safeDestName,
        truckId: sanitizeFirestoreId(params.truckId || 'TRK-LIVE-01'),
        truckCallsign: (params.truckCallsign.trim() || 'Response Unit 01').slice(0, 60),
        status: 'APPROVED',
        etaMinutes: safeEta,
        routeDistanceKm: safeDist,
        corridorName: (params.corridorName.trim() || 'Primary Emergency Corridor').slice(0, 160),
        justification: (params.justification.trim() || 'Approved by emergency dispatch operator.').slice(0, 500),
        safetyVerdict: params.safetyVerdict,
        handoverOtp,
        idempotencyKey: key,
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        id: auditId,
        regionId: safeRegionId,
        organisationId: safeOrgId,
        actorId: params.uid,
        actorRole: (params.actorRole.trim() || 'DISPATCHER').slice(0, 40),
        action: 'DISPATCH_ORDER_APPROVED',
        entityId: orderId,
        details: `${safeOriginName} -> ${safeDestName} (${safeDist.toFixed(1)} km, ETA ${safeEta}m, verdict ${params.safetyVerdict})`.slice(0, 500),
        schemaVersion: 1,
        createdAt: serverTimestamp(),
      });
    });

    return { orderId, handoverOtp };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `relief_orders/${orderId}`);
    throw err;
  }
}
