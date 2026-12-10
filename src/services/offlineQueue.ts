import type {
  ExtendedOperatorRole,
  OfflineMutationType,
  QueuedMutation,
  SyncConflict,
} from '../types/domain.ts';

const DB_NAME = 'reliefmesh_offline_v1';
const STORE_NAME = 'mutation_queue';
const DB_VERSION = 1;

// Clean in-memory fallback for SSR / Node / Vitest / private browsing when IndexedDB is unavailable
let memoryQueue: QueuedMutation[] = [];

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function generateIdempotencyKey(prefix = 'MUT'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createQueuedMutation(params: {
  type: OfflineMutationType;
  organisationId: string;
  actorRole: ExtendedOperatorRole;
  payload: Record<string, unknown>;
  baseVersionTimestamp?: string;
  idempotencyKey?: string;
}): QueuedMutation {
  const key = params.idempotencyKey || generateIdempotencyKey(params.type.slice(0, 4));
  return {
    id: `Q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    idempotencyKey: key,
    type: params.type,
    organisationId: params.organisationId,
    actorRole: params.actorRole,
    createdAt: new Date().toISOString(),
    baseVersionTimestamp: params.baseVersionTimestamp,
    payload: params.payload,
    status: 'PENDING',
    retryCount: 0,
  };
}

export async function listQueuedMutations(): Promise<QueuedMutation[]> {
  if (!hasIndexedDb()) {
    return [...memoryQueue].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  try {
    const db = await openQueueDb();
    return await new Promise<QueuedMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as QueuedMutation[]) || [];
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [...memoryQueue];
  }
}

export async function enqueueOfflineMutation(mutation: QueuedMutation): Promise<QueuedMutation[]> {
  if (!hasIndexedDb()) {
    const exists = memoryQueue.some((m) => m.idempotencyKey === mutation.idempotencyKey);
    if (!exists) memoryQueue.push(mutation);
    return listQueuedMutations();
  }
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return listQueuedMutations();
  } catch {
    memoryQueue.push(mutation);
    return [...memoryQueue];
  }
}

export async function updateQueuedMutation(
  id: string,
  patch: Partial<QueuedMutation>,
): Promise<QueuedMutation[]> {
  const all = await listQueuedMutations();
  const target = all.find((m) => m.id === id);
  if (!target) return all;
  const updated: QueuedMutation = { ...target, ...patch };

  if (!hasIndexedDb()) {
    memoryQueue = all.map((m) => (m.id === id ? updated : m));
    return listQueuedMutations();
  }
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return listQueuedMutations();
  } catch {
    memoryQueue = all.map((m) => (m.id === id ? updated : m));
    return [...memoryQueue];
  }
}

export async function removeQueuedMutation(id: string): Promise<QueuedMutation[]> {
  if (!hasIndexedDb()) {
    memoryQueue = memoryQueue.filter((m) => m.id !== id);
    return listQueuedMutations();
  }
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return listQueuedMutations();
  } catch {
    memoryQueue = memoryQueue.filter((m) => m.id !== id);
    return [...memoryQueue];
  }
}

export async function clearAllQueuedMutations(): Promise<void> {
  memoryQueue = [];
  if (!hasIndexedDb()) return;
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export function attachConflictToMutation(
  mutation: QueuedMutation,
  conflict: SyncConflict,
): QueuedMutation {
  return {
    ...mutation,
    status: 'CONFLICT',
    conflictDetail: conflict,
    lastError: conflict.reason,
  };
}
