import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { createReferralStore } from '@lotmorewins/invite';
import apiClient from './api';
import { secureStorage } from './secure-storage';

/**
 * The invite this phone arrived with, kept until registration. On Android, expo-application reads
 * it from Google Play's Install Referrer API after an install that started at an invite link.
 * iPhones have no such service: there the link opened again after the install, or the typed code, is used.
 */
export const referrals = createReferralStore({
  app: 'partner',
  storage: secureStorage,
  check: async (code, app) => (await apiClient.checkReferral(code, app)).data,
  getInstallReferrer: Platform.OS === 'android' ? () => Application.getInstallReferrerAsync() : null,
});
