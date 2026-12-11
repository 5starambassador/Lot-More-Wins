import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { createReferralStore, type ReferralCheck } from '@lotmorewins/invite';
import { api } from './api';
import { secureStorage } from './secure-storage';

/**
 * The invite this phone arrived with, kept until registration. On Android, expo-application reads
 * it from Google Play's Install Referrer API after an install that started at an invite link.
 * iPhones have no such service: there the link opened again after the install, or the typed code, is used.
 */
export const referrals = createReferralStore({
  app: 'merchant',
  storage: secureStorage,
  check: (code, app) => api<ReferralCheck>(`/invite/${encodeURIComponent(code)}?app=${app}`, { auth: false }),
  getInstallReferrer: Platform.OS === 'android' ? () => Application.getInstallReferrerAsync() : null,
});
