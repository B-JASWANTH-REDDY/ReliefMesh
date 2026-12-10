import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';
import type { FirebaseUserProfile } from '../types/live.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'beyondtheearth75@gmail.com';
export const DEFAULT_ORGANISATION_ID = 'ORG-APSDMA';

const inFlightProfileEnsures = new Map<string, Promise<FirebaseUserProfile>>();

function safeRuleId(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): ResolvedFirebaseConfig | null {
  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;

  if (envApiKey && envProjectId) {
    return {
      apiKey: envApiKey,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
      firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || undefined,
    };
  }

  if (appletFirebaseConfig?.apiKey && appletFirebaseConfig?.projectId) {
    return {
      apiKey: appletFirebaseConfig.apiKey,
      authDomain: appletFirebaseConfig.authDomain,
      projectId: appletFirebaseConfig.projectId,
      storageBucket: appletFirebaseConfig.storageBucket,
      messagingSenderId: appletFirebaseConfig.messagingSenderId,
      appId: appletFirebaseConfig.appId,
      firestoreDatabaseId: appletFirebaseConfig.firestoreDatabaseId || undefined,
    };
  }

  return null;
}

const resolvedConfig = resolveFirebaseConfig();

export const isFirebaseConfigured = Boolean(resolvedConfig);
export const firebaseProjectId = resolvedConfig?.projectId ?? null;
export const firebaseDatabaseId = resolvedConfig?.firestoreDatabaseId ?? '(default)';

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (resolvedConfig) {
  appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedConfig);
  // CRITICAL: Connect to the named Firestore database provisioned in firebase-applet-config.json
  dbInstance = resolvedConfig.firestoreDatabaseId
    ? getFirestore(appInstance, resolvedConfig.firestoreDatabaseId)
    : getFirestore(appInstance);
  authInstance = getAuth(appInstance);
}

export const firebaseApp = appInstance;
export const db = dbInstance;
export const auth = authInstance;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return errInfo;
}

export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  error?: string;
}> {
  if (!db) {
    return { reachable: false, error: 'Firebase configuration missing.' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('offline')) {
      return { reachable: false, error: 'Firestore client is offline or unreachable.' };
    }
    // Permission denied when unauthenticated still proves Firestore server is reachable
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
      return { reachable: true };
    }
    return { reachable: false, error: msg };
  }
}

export async function ensureUserProfile(
  user: User,
  activeRegionId = 'REG-HYDERABAD',
): Promise<FirebaseUserProfile> {
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }

  // Deduplicate concurrent sign-in + onAuthStateChanged calls for the same UID
  const existingPromise = inFlightProfileEnsures.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<FirebaseUserProfile> => {
    const firestore = db;
    const profileRef = doc(firestore, 'users', user.uid);
    const privateRef = doc(firestore, 'users', user.uid, 'private', 'info');
    const displayName = (
      user.displayName?.trim() ||
      user.email?.split('@')[0]?.trim() ||
      'Relief Operator'
    ).slice(0, 80);
    const email = (user.email?.trim() || `${user.uid}@reliefmesh.local`).slice(0, 160);
    const safeRegion = safeRuleId(activeRegionId, 'REG-HYDERABAD');
    const isBootstrap = user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    const initialRole: FirebaseUserProfile['role'] = isBootstrap ? 'PLATFORM_ADMIN' : 'DISPATCHER';

    let profile: FirebaseUserProfile;
    try {
      // Atomic check-or-create avoids setDoc collisions against allow update immutable createdAt rules
      profile = await runTransaction(firestore, async (tx) => {
        const snap = await tx.get(profileRef);
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          return {
            uid: user.uid,
            displayName: String(data.displayName || displayName),
            email,
            role: (data.role as FirebaseUserProfile['role']) || initialRole,
            organisationId: String(data.organisationId || DEFAULT_ORGANISATION_ID),
            assignedVehicleId: data.assignedVehicleId ? String(data.assignedVehicleId) : undefined,
            activeRegionId: String(data.activeRegionId || safeRegion),
          };
        }

        tx.set(profileRef, {
          uid: user.uid,
          displayName,
          role: initialRole,
          organisationId: DEFAULT_ORGANISATION_ID,
          activeRegionId: safeRegion,
          schemaVersion: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        return {
          uid: user.uid,
          displayName,
          email,
          role: initialRole,
          organisationId: DEFAULT_ORGANISATION_ID,
          activeRegionId: safeRegion,
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      throw err;
    }

    // Ensure isolated PII document exists without blocking primary sign-in
    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email,
          notificationsEnabled: true,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (privErr) {
      handleFirestoreError(privErr, OperationType.WRITE, `users/${user.uid}/private/info`);
    }

    return profile;
  })();

  inFlightProfileEnsures.set(user.uid, run);
  try {
    return await run;
  } finally {
    inFlightProfileEnsures.delete(user.uid);
  }
}

export async function updateUserProfilePrefs(
  uid: string,
  patch: { activeRegionId?: string; organisationId?: string; assignedVehicleId?: string },
): Promise<void> {
  if (!db) return;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.activeRegionId) {
    payload.activeRegionId = safeRuleId(patch.activeRegionId, 'REG-HYDERABAD');
  }
  if (patch.organisationId) {
    payload.organisationId = safeRuleId(patch.organisationId, DEFAULT_ORGANISATION_ID);
  }
  if (patch.assignedVehicleId) {
    payload.assignedVehicleId = patch.assignedVehicleId.trim().slice(0, 64);
  }

  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth) {
    throw new Error('Firebase Auth is not configured.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}
