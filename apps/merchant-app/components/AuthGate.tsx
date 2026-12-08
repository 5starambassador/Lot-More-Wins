import { useEffect } from 'react';
import { useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useAuthStore } from '../store/auth-store';

/** Routes that work without a session; everything else needs a signed-in merchant. */
const PUBLIC_SEGMENTS = new Set(['(auth)']);

/** Keeps signed-out users off merchant pages: a stale screen or deep link lands on the welcome page. */
export function AuthGate() {
  const router = useRouter();
  const segments = useSegments() as string[];
  const navigationReady = !!useRootNavigationState()?.key;
  const { merchant, isLoading, loadStoredSession } = useAuthStore();
  const isPublic = segments.length === 0 || PUBLIC_SEGMENTS.has(segments[0]);

  useEffect(() => {
    if (!merchant) loadStoredSession();
    // Only on start-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (navigationReady && !isLoading && !merchant && !isPublic) router.replace('/');
  }, [navigationReady, isLoading, merchant, isPublic, router]);

  return null;
}
