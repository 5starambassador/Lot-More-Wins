import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FullScreenLoader } from '../../components/ui';
import { referrals } from '../../lib/referral';
import { useAuthStore } from '../../store/auth-store';

/**
 * /invite/<code> — the app was opened with an invite link. The code is kept for registration and the
 * welcome page opens. Someone already signed in goes on as they were: who referred them never changes.
 */
export default function InviteLinkScreen() {
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { partner, isLoading } = useAuthStore();
  const signedIn = !!partner;

  useEffect(() => {
    if (isLoading) return;
    let active = true;
    const leave = () => {
      if (!active) return;
      if (signedIn && router.canGoBack()) router.back();
      else router.replace(signedIn ? '/dashboard' : '/');
    };
    if (signedIn || !code) leave();
    else referrals.capture(code).catch(() => {}).then(leave);
    return () => {
      active = false;
    };
  }, [isLoading, signedIn, code, router]);

  return <FullScreenLoader />;
}
