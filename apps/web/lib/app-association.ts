import { INVITE_APPS, INVITE_PATH, type InviteApp } from '@lotmorewins/invite';

/**
 * The domain association files behind invite links (served under /.well-known).
 *
 * Android: a build opens the links only when the certificate it is signed with is listed here.
 * The upload keys below cover APKs built here. An app installed from Google Play carries Google's
 * own signing certificate instead: copy its SHA-256 from Play Console (App integrity → App signing)
 * into ANDROID_APP_LINK_SHA256_PARTNER / _MERCHANT, comma separated.
 * Certificate fingerprints and the Apple team ID are public information.
 */
const UPLOAD_KEY_SHA256: Record<InviteApp, string> = {
  partner: 'B4:2E:30:38:F0:4F:8C:68:82:6C:7A:11:D9:1B:C0:C9:51:36:AE:86:16:3A:F9:DE:4A:B1:F3:06:35:88:BA:D7',
  merchant: 'AA:2C:85:FB:79:BE:62:63:D5:0E:7A:B9:44:7D:37:C2:D4:1F:F8:9C:C9:57:10:15:E6:66:BB:AE:56:99:B6:61',
};

const APPS = Object.keys(INVITE_APPS) as InviteApp[];

function fingerprints(app: InviteApp): string[] {
  const extra = app === 'partner' ? process.env.ANDROID_APP_LINK_SHA256_PARTNER : process.env.ANDROID_APP_LINK_SHA256_MERCHANT;
  const valid = (extra ?? '')
    .split(',')
    .map((f) => f.replace(/["'\s]/g, '').toUpperCase())
    .filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));
  return [...new Set([UPLOAD_KEY_SHA256[app], ...valid])];
}

export const androidAssetLinks = () =>
  APPS.map((app) => ({
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: INVITE_APPS[app].androidPackage, sha256_cert_fingerprints: fingerprints(app) },
  }));

/** The Apple Developer team that signs the iOS apps. */
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID?.trim() || '9GCQ6PAB5S';

export const appleAppSiteAssociation = () => ({
  applinks: {
    details: APPS.map((app) => ({
      appIDs: [`${APPLE_TEAM_ID}.${INVITE_APPS[app].iosBundleId}`],
      components: [{ '/': `${INVITE_PATH}${INVITE_APPS[app].codePrefix}*`, comment: `Invites to ${INVITE_APPS[app].name}` }],
    })),
  },
});
