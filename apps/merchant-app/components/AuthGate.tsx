import { useEffect } from 'react';
import { useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { referrals } from '../lib/referral';
import { useAuthStore } from '../store/auth-store';

/** Routes that work without a session; everything else needs a signed-in merchant. */
const PUBLIC_SEGMENTS = new Set(['(auth)', 'invite']);

/** Keeps signed-out users off merchant pages: a stale screen or deep link lands on the welcome page. */
export function AuthGate() {
  const router = useRouter();
  const segments = useSegments() as string[];
  const navigationReady = !!useRootNavigationState()?.key;
  const queryClient = useQueryClient();
  const { merchant, isLoading, loadStoredSession, signOutNotice } = useAuthStore();
  const isPublic = segments.length === 0 || PUBLIC_SEGMENTS.has(segments[0]);
  const onLogin = segments[0] === '(auth)' && segments[1] === 'login';

  useEffect(() => {
    if (!merchant) loadStoredSession();
    // Only on start-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signed out: pick up the invite the app was installed from. Registered or signed in: it is used up.
  const signedIn = !!merchant;
  useEffect(() => {
    if (!isLoading) void (signedIn ? referrals.finish() : referrals.start());
  }, [isLoading, signedIn]);

  useEffect(() => {
    if (!navigationReady || isLoading || merchant) return;
    // Signed out because the team rejected or suspended the account: straight to the login page,
    // which shows the reason, with nothing of the old session left in the cache.
    if (signOutNotice) {
      queryClient.clear();
      if (!onLogin) {
        if (router.canDismiss()) router.dismissAll();
        router.replace('/login');
      }
      return;
    }
    if (!isPublic) router.replace('/');
  }, [navigationReady, isLoading, merchant, isPublic, signOutNotice, onLogin, router, queryClient]);

  return null;
}
