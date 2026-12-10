import { create } from 'zustand';
import type { MerchantProfile, MerchantSession } from '@lotmorewins/types';
import { secureStorage } from '../lib/secure-storage';
import { TOKEN_KEY, setAccountBlockedHandler, setUnauthorizedHandler } from '../lib/api';

const PROFILE_KEY = 'lmw_merchant_profile';

interface AuthState {
  merchant: MerchantProfile | null;
  isLoading: boolean;
  setSession: (session: MerchantSession) => Promise<void>;
  updateMerchant: (merchant: MerchantProfile) => void;
  loadStoredSession: () => Promise<boolean>;
  /** Why the app signed the merchant out by itself (account rejected or suspended); shown on the login page. */
  signOutNotice: string | null;
  logout: (notice?: string) => Promise<void>;
  clearSignOutNotice: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  merchant: null,
  isLoading: true,

  setSession: async ({ token, merchant }) => {
    try {
      await secureStorage.setItemAsync(TOKEN_KEY, token);
      await secureStorage.setItemAsync(PROFILE_KEY, JSON.stringify(merchant));
    } catch (err) {
      console.warn('SecureStore save error:', err);
    }
    set({ merchant, isLoading: false });
  },

  updateMerchant: (merchant) => {
    // A request that finishes after sign-out must not sign the merchant back in.
    if (!get().merchant) return;
    set({ merchant });
    secureStorage.setItemAsync(PROFILE_KEY, JSON.stringify(merchant)).catch(() => {});
  },

  loadStoredSession: async () => {
    if (get().merchant) {
      set({ isLoading: false });
      return true;
    }
    try {
      const [token, profile] = await Promise.all([secureStorage.getItemAsync(TOKEN_KEY), secureStorage.getItemAsync(PROFILE_KEY)]);
      if (token && profile) {
        set({ merchant: JSON.parse(profile) as MerchantProfile, isLoading: false });
        return true;
      }
    } catch {
      // Fall through to signed out.
    }
    set({ merchant: null, isLoading: false });
    return false;
  },

  signOutNotice: null,

  logout: async (notice) => {
    await Promise.all([secureStorage.deleteItemAsync(TOKEN_KEY), secureStorage.deleteItemAsync(PROFILE_KEY)]).catch(() => {});
    set({ merchant: null, isLoading: false, signOutNotice: notice ?? null });
  },

  clearSignOutNotice: () => set({ signOutNotice: null }),
}));

// A 401 from the server (account removed, token revoked) signs the app out.
setUnauthorizedHandler(() => {
  void useAuthStore.getState().logout();
});

// A rejected or suspended account is signed out too, with the server's reason for the login page.
setAccountBlockedHandler((message) => {
  if (useAuthStore.getState().merchant) void useAuthStore.getState().logout(message);
});
