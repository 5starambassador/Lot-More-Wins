import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { MerchantHome, MerchantPayouts, MerchantReferrals, MerchantWallet } from '@lotmorewins/types';
import { api } from './api';
import { useAuthStore } from '../store/auth-store';

/** Server data for the signed-in merchant. Keys are shared so a pull-to-refresh anywhere stays in sync. */
export function useHome() {
  const updateMerchant = useAuthStore((s) => s.updateMerchant);
  return useQuery({
    queryKey: ['home'],
    queryFn: async () => {
      const home = await api<MerchantHome>('/merchant/home');
      updateMerchant(home.merchant);
      return home;
    },
    // While awaiting approval, check every minute so an approval shows (or a rejection signs out) without a manual refresh.
    refetchInterval: (query) => (query.state.data?.merchant.status === 'PENDING' ? 60_000 : false),
  });
}

export function useWallet() {
  return useInfiniteQuery({
    queryKey: ['wallet'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<MerchantWallet>(`/merchant/wallet${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export const useReferrals = () => useQuery({ queryKey: ['referrals'], queryFn: () => api<MerchantReferrals>('/merchant/referrals') });
export const usePayouts = () => useQuery({ queryKey: ['payouts'], queryFn: () => api<MerchantPayouts>('/merchant/payouts') });
