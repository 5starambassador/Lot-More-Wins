/**
 * Invite links and referral codes, shared by the server and the apps. Nothing here touches React
 * Native: the parts that need the phone are passed in by each app (see referral-store and sharing),
 * so one implementation serves Expo SDK 54 and 58, the web version and the tests.
 *
 *   https://superadmin.lotmorewins.com/invite/<code>
 *
 *   LMW-P-1A2B3C    a partner's Partner ID        → Partner App
 *   LMW-O-4DD61BCA  an outlet (from its id)       → Partner App
 *   M-SAM3122       a merchant's code with "M-"   → Merchant App
 *
 * The prefix tells the phone which app a link belongs to: each app claims only its own prefix
 * (app.json intentFilters and the apple-app-site-association file), so a phone with both apps
 * opens the right one.
 */

/** The backend domain that serves invite links and the app association files, without redirects. */
export const INVITE_HOST = 'superadmin.lotmorewins.com';
export const INVITE_PATH = '/invite/';

/** Apps a new user can register in. The Outlet Admin App has no sign-up, so no link leads there. */
export type InviteApp = 'partner' | 'merchant';
export type ReferrerType = 'PARTNER' | 'OUTLET' | 'MERCHANT';

export interface InviteAppConfig {
  name: string;
  androidPackage: string;
  iosBundleId: string;
  scheme: string;
  /** Invite codes of this app start with this; used by the link claims on both platforms. */
  codePrefix: string;
}

export const INVITE_APPS: Record<InviteApp, InviteAppConfig> = {
  partner: {
    name: 'Lot More Wins Partner',
    androidPackage: 'com.lotmorewins.partner',
    iosBundleId: 'com.lotmorewins.partner',
    scheme: 'lotmorewins-partner',
    codePrefix: 'LMW-',
  },
  merchant: {
    name: 'Lot More Wins Merchant',
    androidPackage: 'com.lotmorewins.merchant',
    iosBundleId: 'com.lotmorewins.merchant',
    scheme: 'lotmorewins-merchant',
    codePrefix: 'M-',
  },
};

export interface ReferralCode {
  type: ReferrerType;
  /** The form used in links, always upper case. */
  code: string;
  /** The app the invited person registers in. */
  app: InviteApp;
}

/** Outlets have no code of their own: theirs is the start of their permanent id. */
export const outletReferralCode = (outletId: string) => `LMW-O-${outletId.slice(0, 8).toUpperCase()}`;
export const merchantReferralCode = (merchantCode: string) => `M-${merchantCode.toUpperCase()}`;

/**
 * Reads a referral code typed by a person or taken from a link. null when it is not one.
 * A merchant's plain code (SAM3122) is accepted too, since that is what merchants read out.
 * Give the app where it is known: in the Partner App a Partner ID may be typed without its dashes
 * or its LMW-P start, which registration has always credited.
 */
export function parseReferralCode(input: string | null | undefined, app?: InviteApp): ReferralCode | null {
  const code = (input ?? '').trim().toUpperCase();
  if (app === 'partner') {
    const typed = /^(?:LMWP)?([0-9A-F]{6})$/.exec(code.replace(/[^A-Z0-9]/g, ''))?.[1];
    if (typed) return { type: 'PARTNER', code: `LMW-P-${typed}`, app: 'partner' };
  }
  if (/^LMW-P-[0-9A-Z]{4,16}$/.test(code)) return { type: 'PARTNER', code, app: 'partner' };
  if (/^LMW-O-[0-9A-F]{8}$/.test(code)) return { type: 'OUTLET', code, app: 'partner' };
  const merchant = /^(?:M-)?([A-Z0-9]{3,24})$/.exec(code)?.[1];
  if (merchant && !merchant.startsWith('LMW') && /\d{3,}$/.test(merchant)) {
    return { type: 'MERCHANT', code: merchantReferralCode(merchant), app: 'merchant' };
  }
  return null;
}

export const inviteUrl = (code: string) => `https://${INVITE_HOST}${INVITE_PATH}${encodeURIComponent(code)}`;

/** The code in an invite link (https or an app's own scheme), or null for any other link. */
export function parseInviteUrl(url: string | null | undefined): ReferralCode | null {
  const match = /^(?:https:\/\/([^/]+)|[a-z][a-z0-9.+-]*:\/\/)\/?invite\/([^/?#]+)/i.exec((url ?? '').trim());
  if (!match) return null;
  if (match[1] && match[1].toLowerCase() !== INVITE_HOST) return null;
  return parseReferralCode(safeDecode(match[2]!));
}

const REFERRER_KEY = 'referral_code';

/** Play Store listing that hands the code to the app after the install (Play Install Referrer). */
export const playStoreUrl = (app: InviteApp, code: string) =>
  `https://play.google.com/store/apps/details?id=${INVITE_APPS[app].androidPackage}&referrer=${encodeURIComponent(`${REFERRER_KEY}=${code}`)}`;

/**
 * The code in what Google Play returns, e.g. "referral_code=LMW-P-1A2B3C". Installs that did not
 * come from an invite link ("utm_source=google-play&utm_medium=organic") give null.
 */
export function parseInstallReferrer(referrer: string | null | undefined): ReferralCode | null {
  let text = referrer ?? '';
  // Some launchers pass it on still encoded.
  if (!text.includes('=')) text = safeDecode(text);
  for (const pair of text.split('&')) {
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at) === REFERRER_KEY) return parseReferralCode(safeDecode(pair.slice(at + 1)));
  }
  return null;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** GET /api/{partner,outlet,merchant}/invite — the signed-in user's own permanent invite. */
export interface InviteInfo {
  code: string;
  url: string;
  app: InviteApp;
  /** False while the account may not refer anyone (not approved yet, suspended, outlet inactive). */
  eligible: boolean;
  inviterName: string;
  /** The Super Admin's invite picture; null = the app logo. */
  imageUrl: string | null;
  /** People who registered with this invite. */
  joined: number;
}

/** GET /api/invite/<code> — public check of a code before registration. Never contact details. */
export interface ReferralCheck {
  code: string;
  type: ReferrerType;
  app: InviteApp;
  referrerName: string;
  /** Set for an outlet, so the Partner App can select it in its list. */
  outletId: string | null;
}

/** Error codes of the check and of registration with a referral code. */
export const REFERRAL_ERROR_CODES = ['REFERRAL_INVALID', 'REFERRAL_WRONG_APP', 'REFERRAL_SELF'] as const;
export type ReferralErrorCode = (typeof REFERRAL_ERROR_CODES)[number];
export const isReferralErrorCode = (code: string | undefined): code is ReferralErrorCode =>
  REFERRAL_ERROR_CODES.includes(code as ReferralErrorCode);
