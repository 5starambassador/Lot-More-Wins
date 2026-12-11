import type { ReferrerType } from './codes';

/** Everything the apps say when inviting or sharing, in one place. */

/** The invitation sent with the invite link. The code is always in it: iPhones need it typed. */
export function inviteMessage(invite: { type: ReferrerType; inviterName: string | null; code: string; url: string }): string {
  const { type, inviterName, code, url } = invite;
  if (type === 'MERCHANT') {
    return [
      `${inviterName ? `${inviterName} invites you` : 'You are invited'} to join Lot More Wins as a merchant partner!`,
      'Refer guests to our outlets with your own QR code: they get a discount on their bill and you earn a commission on every bill, paid to your UPI ID each week.',
      `Join here: ${url}`,
      `If "Referred by" is empty when you register, enter my referral code: ${code}`,
    ].join('\n\n');
  }
  return [
    `${inviterName ? `${inviterName} invites you` : 'You are invited'} to Lot More Wins!`,
    'Welcome to the Lot More Partner app: get a special discount on your first purchase, save on every visit to our outlets, and earn reward points whenever you shop or refer family and friends.',
    `Download the app and join now: ${url}`,
    `If "Referred by" is empty when you register, select "Partner" and enter ${type === 'OUTLET' ? 'our' : 'my'} referral code: ${code}`,
  ].join('\n\n');
}

/** The message sent with a guest referral QR picture (Partner App and Merchant App). */
export function guestQrMessage(options: {
  name: string | null | undefined;
  fallbackName: string;
  /** e.g. "15%"; null when there is no fixed figure. */
  discount: string | null;
  /** Printed for the cashier to type when the QR cannot be scanned. */
  code?: string | null;
  downloadUrl?: string | null;
}): string {
  return [
    `${options.name || options.fallbackName} has shared a Lot More Wins referral QR with you.`,
    `Show this QR code at the billing counter of any participating Lot More outlet to get ${options.discount ? `up to ${options.discount} off your bill` : 'your discount'}.`,
    options.code ? `If it cannot be scanned, give this code: ${options.code}` : null,
    options.downloadUrl ? `Download the Lot More Partner app to earn rewards of your own: ${options.downloadUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const GUEST_QR_TITLE = 'Lot More Wins — Referral QR';
export const INVITE_TITLE = 'Join Lot More Wins';

export interface InviteCopy {
  cardTitle: string;
  cardBody: string;
  joined: (count: number) => string;
  pageTitle: string;
  codeLabel: string;
  intro: string;
  shareLabel: string;
  steps: { title: string; body: string }[];
  countLabel: string;
  notEligible: string;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** Wording of the Home card and the invite page, per inviting role. */
export function inviteCopy(type: ReferrerType, code: string): InviteCopy {
  const stepInstall = {
    title: 'They open it and install the app',
    body: 'The link opens the app if they already have it, or its store page if they do not.',
  };
  if (type === 'MERCHANT') {
    return {
      cardTitle: 'Invite other merchants',
      cardBody: 'Share your link with drivers, hotels and shops who could refer guests too.',
      joined: (n) => `${count(n, 'merchant', 'merchants')} joined with your invite. Tap to share.`,
      pageTitle: 'Invite merchants',
      codeLabel: 'Your referral code',
      intro: 'Invite other businesses to join the Lot More Wins Merchant app with your own link.',
      shareLabel: 'Share invite',
      steps: [
        { title: 'Share your invite', body: 'Send your personal link on WhatsApp or any other app.' },
        stepInstall,
        { title: 'They register', body: `"Referred by" is filled in from your link on Android. If it is empty, they enter ${code}.` },
      ],
      countLabel: 'Merchants joined',
      notEligible: 'You can invite others once your account is approved.',
    };
  }
  const outlet = type === 'OUTLET';
  return {
    cardTitle: outlet ? 'Invite your customers' : 'Invite family & friends',
    cardBody: outlet
      ? 'Share the Lot More Partner app with your customers from this outlet.'
      : 'Share the Lot More Partner app and track friends who register with your Partner ID.',
    joined: (n) =>
      outlet
        ? `${count(n, 'partner', 'partners')} joined through this outlet. Tap to share.`
        : `${count(n, 'partner', 'partners')} joined with your Partner ID. Tap to view & share.`,
    pageTitle: outlet ? 'Invite customers' : 'Invite & referrals',
    codeLabel: outlet ? 'Your outlet’s referral code' : 'Your Partner ID (Profile Code)',
    intro: outlet
      ? 'Invite customers to the Lot More Partner app. Those who join with your link are recorded as referred by this outlet.'
      : 'Invite family and friends to the Lot More Partner app with your own link.',
    shareLabel: outlet ? 'Share invite' : 'Share Lot More Wins app',
    steps: [
      { title: 'Share your invite', body: 'Send your personal link on WhatsApp or any other app.' },
      stepInstall,
      {
        title: 'They register',
        body: `"Referred by" is filled in from your link on Android. If it is empty, they select "Partner" and enter ${code}.`,
      },
    ],
    countLabel: outlet ? 'Partners joined' : 'Total partner registrations',
    notEligible: outlet ? 'You can invite customers once this outlet is active.' : 'You can invite others once your account is active.',
  };
}
