import { Platform, Share, TurboModuleRegistry } from 'react-native';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { createSharing } from '@lotmorewins/invite';
import apiClient from './api';

const LOGO = require('../assets/brand/logo.png');

/** Picture + message sharing (see @lotmorewins/invite), with this app's native modules. */
export const { shareImage, loadInviteImage, shareInvite } = createSharing({
  os: Platform.OS,
  nativeShare: Share,
  // react-native-share throws while loading in a build made without its native module, and Metro
  // reports that as a fatal error before any catch runs. Ask for the module first.
  loadRNShare: () =>
    TurboModuleRegistry.get('RNShare') ? (require('react-native-share') as typeof import('react-native-share')).default : null,
  fileSystem: FileSystem,
  logoUri: async () => {
    const asset = Asset.fromModule(LOGO);
    await asset.downloadAsync();
    return asset.localUri ?? asset.uri;
  },
  resolveUrl: (url) => apiClient.resolveAssetUrl(url),
});
