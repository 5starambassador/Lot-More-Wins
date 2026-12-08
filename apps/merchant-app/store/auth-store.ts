import { create } from 'zustand';
import type { MerchantProfile, MerchantSession } from '@lotmorewins/types';
import { secureStorage } from '../lib/secure-storage';
import { TOKEN_KEY, setUnauthorizedHandler } from '../lib/api';

const PROFILE_KEY = 'lmw_merchant_profile';

interface AuthState {
  merchant: MerchantProfile | null;
  isLoading: boolean;
  setSession: (session: MerchantSession) => Promise<void>;
  updateMerchant: (merchant: MerchantProfile) => void;
  loadStoredSession: () => Promise<boolean>;
  logout: () => Promise<void>;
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

  logout: async () => {
    await Promise.all([secureStorage.deleteItemAsync(TOKEN_KEY), secureStorage.deleteItemAsync(PROFILE_KEY)]).catch(() => {});
    set({ merchant: null, isLoading: false });
  },
}));

// A 401 from the server (account removed, token revoked) signs the app out.
setUnauthorizedHandler(() => {
  void useAuthStore.getState().logout();
});
