import { useEffect, useState } from 'react';
import {
  subscribeRegionOperationalData,
  type LiveRegionSnapshot,
} from '../repositories/firestoreRepos.ts';
import type { FirebaseSyncStatus, OperationalMode } from '../types/live.ts';

const EMPTY_SNAPSHOT: LiveRegionSnapshot = {
  warehouses: [],
  camps: [],
  trucks: [],
  hazards: [],
  incidents: [],
  orders: [],
  verifiedFacilities: {},
  fromCache: false,
  hasPendingWrites: false,
  lastSyncedAt: '',
};

export function useFirestoreSync(params: {
  enabled: boolean;
  authenticated: boolean;
  regionId: string;
  organisationId: string;
  operationalMode: OperationalMode;
  browserOnline: boolean;
}) {
  const { enabled, authenticated, regionId, organisationId, operationalMode, browserOnline } =
    params;

  const [snapshot, setSnapshot] = useState<LiveRegionSnapshot>(EMPTY_SNAPSHOT);
  const [listenerError, setListenerError] = useState<string | null>(null);

  // Immediately clear region-scoped operational data on region/org switch to prevent cross-region leakage
  useEffect(() => {
    setSnapshot(EMPTY_SNAPSHOT);
    setListenerError(null);

    if (!enabled || !authenticated || operationalMode === 'DEMONSTRATION') {
      return;
    }

    const unsubscribe = subscribeRegionOperationalData({
      regionId,
      organisationId,
      onUpdate: (partial) => {
        setSnapshot((prev) => ({
          ...prev,
          ...partial,
        }));
      },
      onError: (msg) => {
        setListenerError(msg);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [enabled, authenticated, regionId, organisationId, operationalMode]);

  const syncStatus: FirebaseSyncStatus = {
    mode:
      operationalMode === 'DEMONSTRATION'
        ? 'DEMONSTRATION'
        : !browserOnline || snapshot.fromCache
          ? 'DEGRADED_CONNECTIVITY'
          : 'REAL_CONNECTED',
    authenticated,
    connected: authenticated && browserOnline && !listenerError,
    fromCache: snapshot.fromCache,
    hasPendingWrites: snapshot.hasPendingWrites,
    lastSyncedAt: snapshot.lastSyncedAt || null,
    error: listenerError,
  };

  return {
    snapshot,
    syncStatus,
  };
}
