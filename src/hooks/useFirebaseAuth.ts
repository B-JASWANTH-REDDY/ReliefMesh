import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  ensureUserProfile,
  isFirebaseConfigured,
  signInWithGoogle,
  signOutFirebase,
  testFirestoreConnection,
  updateUserProfilePrefs,
} from '../lib/firebase.ts';
import type { FirebaseUserProfile } from '../types/live.ts';

export function useFirebaseAuth(activeRegionId: string) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<FirebaseUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firestoreReachable, setFirestoreReachable] = useState<boolean>(isFirebaseConfigured);
  const activeRegionRef = useRef(activeRegionId);
  activeRegionRef.current = activeRegionId;

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    void testFirestoreConnection().then((res) => {
      setFirestoreReachable(res.reachable);
    });
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (nextUser) {
        try {
          const ensured = await ensureUserProfile(nextUser, activeRegionRef.current);
          setProfile(ensured);
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'Unable to sync operator profile with Firestore.',
          );
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });

    return () => unsub();
  }, []);

  const signIn = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const signedInUser = await signInWithGoogle();
      // Shares the single in-flight deduped transaction with onAuthStateChanged
      const ensured = await ensureUserProfile(signedInUser, activeRegionRef.current);
      setProfile(ensured);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or blocked.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await signOutFirebase();
    setProfile(null);
  }, []);

  const persistRegionPref = useCallback(
    async (regionId: string) => {
      if (!user) return;
      await updateUserProfilePrefs(user.uid, { activeRegionId: regionId });
      setProfile((prev) => (prev ? { ...prev, activeRegionId: regionId } : prev));
    },
    [user],
  );

  const persistOrgPref = useCallback(
    async (organisationId: string) => {
      if (!user) return;
      await updateUserProfilePrefs(user.uid, { organisationId });
      setProfile((prev) => (prev ? { ...prev, organisationId } : prev));
    },
    [user],
  );

  return {
    user,
    profile,
    authReady,
    signingIn,
    authError,
    firestoreReachable,
    isFirebaseConfigured,
    signIn,
    signOut,
    persistRegionPref,
    persistOrgPref,
  };
}
