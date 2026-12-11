import { Prisma, type Partner, type QRCode } from '@prisma/client';
import type {
  AdminPartnerReferredBy,
  PartnerHome,
  PartnerOnboardingResponse,
  PartnerProfile,
  PartnerReferredByPayload,
  PermanentQRItem,
  ProgramSettings,
} from '@lotmorewins/types';
import prisma from './prisma';
import { HttpError, signToken } from './auth';
import { appDownloadLinks, getProgramSettings } from './settings';
import { firstTimeWindowOpen } from './billing';
import { referralProgress } from './referral-rewards';
import { countPartnerRegistrationReferrals } from './registration-referrals';
import { serializeOutlet } from './outlets';
import { parseReferralCode } from '@lotmorewins/invite';
import { findReferrer } from './invites';

/**
 * Partner profile helpers. There is a single partner role: every partner gets the same
 * discounts and points from the Super Admin settings.
 */

/** A date of birth added or changed after registration must age this long before it earns the bonus. */
const DOB_CHANGE_COOLDOWN_MS = 30 * 86_400_000;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** @db.Date columns come back as UTC midnight; the API speaks YYYY-MM-DD. */
export function toDateOnly(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Whether `now` falls on the birthday, by the IST calendar. 29 Feb is observed on 28 Feb in common years. */
export function isBirthday(dateOfBirth: Date | null, now = new Date()): boolean {
  if (!dateOfBirth) return false;
  const today = new Date(now.getTime() + IST_OFFSET_MS);
  const year = today.getUTCFullYear();
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  let month = dateOfBirth.getUTCMonth();
  let day = dateOfBirth.getUTCDate();
  if (month === 1 && day === 29 && !isLeapYear) day = 28;
  return today.getUTCMonth() === month && today.getUTCDate() === day;
}

/**
 * The calendar days (month 1-12, day) whose birthdays fall today by the IST calendar: today, plus
 * 29 Feb on 28 Feb of a common year (matches isBirthday).
 */
export function birthdayDaysToday(now = new Date()): { month: number; day: number }[] {
  const today = new Date(now.getTime() + IST_OFFSET_MS);
  const year = today.getUTCFullYear();
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const month = today.getUTCMonth() + 1;
  const day = today.getUTCDate();
  return month === 2 && day === 28 && !isLeapYear ? [{ month, day }, { month: 2, day: 29 }] : [{ month, day }];
}

/** The birthday was changed within the last 30 days, so it earns no birthday bonus yet. */
export function dobChangedRecently(dobChangedAt: Date | null, now = new Date()): boolean {
  return dobChangedAt !== null && now.getTime() - dobChangedAt.getTime() < DOB_CHANGE_COOLDOWN_MS;
}

/**
 * Birthday bonus discount the partner is entitled to right now (0 when it is not their birthday).
 * A date of birth edited in the profile only counts after a cooldown, so the bonus cannot be
 * claimed by moving the birthday to today.
 */
export function birthdayBonusFor(
  settings: Pick<ProgramSettings, 'birthdayBonusDiscount'>,
  partner: Pick<Partner, 'dateOfBirth' | 'dobChangedAt'>,
  now = new Date()
): number {
  if (!isBirthday(partner.dateOfBirth, now)) return 0;
  if (dobChangedRecently(partner.dobChangedAt, now)) return 0;
  return settings.birthdayBonusDiscount;
}

export function serializePartner(partner: Partner): PartnerProfile {
  return {
    id: partner.id,
    partnerCode: partner.partnerCode,
    name: partner.name,
    mobile: partner.mobile,
    email: partner.email,
    city: partner.city,
    state: partner.state,
    pincode: partner.pincode,
    dateOfBirth: toDateOnly(partner.dateOfBirth),
    photoUrl: partner.photoUrl,
    status: partner.status,
    upiId: partner.upiId,
    category: partner.category,
    createdAt: partner.createdAt.toISOString(),
  };
}

export function serializeQrCodes(qrCodes: QRCode[]): PermanentQRItem[] {
  return qrCodes.map((qr) => ({
    id: qr.id,
    code: qr.code,
    type: qr.type,
    title: qr.type === 'DEFAULT_DISCOUNT' ? 'Personal Discount QR' : 'Referral QR',
    description:
      qr.type === 'DEFAULT_DISCOUNT'
        ? 'Show at checkout to redeem your partner discount.'
        : 'Share with friends & family to earn points whenever they shop.',
    status: qr.status,
    createdAt: qr.createdAt.toISOString(),
  }));
}

/**
 * The sign-in identifier a partner write collided on, when the error is the unique constraint on
 * partners.mobile / partners.email. Routes check for a taken identifier first; this covers two
 * requests racing past that check, where the database rejects the second one.
 */
export function duplicatePartnerField(error: unknown): 'mobile number' | 'email address' | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return null;
  if (error.meta?.modelName !== 'Partner') return null;
  const target = String(error.meta?.target ?? '');
  if (target.includes('mobile')) return 'mobile number';
  if (target.includes('email')) return 'email address';
  return null;
}

/**
 * Partner columns for the "Referred by" answer given at registration. A typed partner ID is kept
 * as entered and linked to the partner it matches (by partner code or mobile), if any: a mistyped
 * ID never blocks registration. The outlet's name is stored too, so it outlives the outlet.
 */
export async function referredByData(
  input: PartnerReferredByPayload | null | undefined
): Promise<Pick<Prisma.PartnerUncheckedCreateInput, 'referredByType' | 'referredByText' | 'referredByPartnerId' | 'referredByOutletId'>> {
  if (!input) return {};
  if (input.type === 'PARTNER') {
    const entered = (input.partnerCode ?? '').trim();
    // An outlet's invite code typed in the same box (the invitation asks for it there).
    if (parseReferralCode(entered)?.type === 'OUTLET') {
      const outlet = await findReferrer(entered, 'partner');
      if (outlet) return { referredByType: 'OUTLET', referredByText: outlet.name, referredByOutletId: outlet.id };
    }
    const match = await prisma.partner.findFirst({
      where: {
        OR: [{ partnerCode: { equals: entered, mode: 'insensitive' } }, { mobile: entered }],
      },
      select: { id: true },
    });
    return {
      referredByType: 'PARTNER',
      referredByText: entered,
      referredByPartnerId: match?.id ?? null,
    };
  }
  if (input.type === 'OUTLET') {
    const outlet = input.outletId
      ? await prisma.outlet.findUnique({
          where: { id: input.outletId },
          select: { id: true, name: true },
        })
      : null;
    return {
      referredByType: 'OUTLET',
      referredByText: outlet?.name ?? null,
      referredByOutletId: outlet?.id ?? null,
    };
  }
  if (input.type === 'OTHER')
    return {
      referredByType: 'OTHER',
      referredByText: (input.other ?? '').trim(),
    };
  return { referredByType: 'MARKETING_REP' };
}

export const referredBySelect = {
  referredByType: true,
  referredByText: true,
  referredByPartner: { select: { id: true, name: true, partnerCode: true } },
  referredByOutlet: { select: { id: true, name: true } },
} satisfies Prisma.PartnerSelect;

export function serializeReferredBy(
  partner: Prisma.PartnerGetPayload<{ select: typeof referredBySelect }>
): AdminPartnerReferredBy | null {
  if (!partner.referredByType) return null;
  return {
    type: partner.referredByType,
    detail: partner.referredByText,
    partner: partner.referredByPartner,
    outlet: partner.referredByOutlet,
  };
}

export const activeQrInclude = {
  qrCodes: { where: { status: 'ACTIVE' }, orderBy: { type: 'asc' } },
} as const;

/** Profile, permanent QR codes and a fresh token: the session payload of registration and sign-in. */
export function partnerSession(partner: Partner & { qrCodes: QRCode[] }): PartnerOnboardingResponse {
  return {
    partner: serializePartner(partner),
    qrCodes: serializeQrCodes(partner.qrCodes),
    // No expiry: the partner stays signed in on the device until they sign out.
    token: signToken({
      typ: 'partner',
      partnerId: partner.id,
      partnerCode: partner.partnerCode,
      mobile: partner.mobile,
    }),
  };
}

export async function getPartnerHome(partnerId: string): Promise<PartnerHome> {
  const partner = await prisma.partner.findUnique({ where: { id: partnerId } });
  if (!partner) throw new HttpError(404, 'Partner account not found', 'PARTNER_NOT_FOUND');

  const [settings, unreadNotifications, outlets, visited, registrationReferrals] = await Promise.all([
    getProgramSettings(),
    prisma.notification.count({ where: { partnerId, readAt: null } }),
    prisma.outlet.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
    }),
    // First-time status is per outlet: outlets this partner already has a bill at.
    prisma.bill.findMany({
      where: { partnerId, transactionType: 'DIRECT_PARTNER' },
      distinct: ['outletId'],
      select: { outletId: true },
    }),
    countPartnerRegistrationReferrals(partnerId),
  ]);
  const visitedOutletIds = new Set(visited.map((b) => b.outletId));
  const shownOutlets = outlets.map((o) => serializeOutlet(o, settings, partner.category));
  const validityDays = settings.firstTimeValidityDays;
  const referrals = await referralProgress(prisma, partnerId, settings.referralRewardGoal);

  return {
    referrals: {
      // The bar stays full while a reward is waiting, then starts again once it is used.
      successful: Math.min(referrals.successful, settings.referralRewardGoal),
      goal: settings.referralRewardGoal,
      total: referrals.total,
      rewardAvailable: referrals.rewardAvailable,
      rewardDiscount: settings.referralRewardDiscount,
    },
    offers: {
      firstTimeDiscount: partner.category === 'ACHARIYA' ? settings.achariyaFirstTimeDiscount : settings.firstTimeDiscount,
      // Still waiting at some active outlet the partner has not bought at yet.
      firstTimeAvailable: firstTimeWindowOpen(partner, validityDays) && outlets.some((o) => !visitedOutletIds.has(o.id)),
      firstTimeExpiresAt:
        validityDays > 0 ? new Date(partner.createdAt.getTime() + validityDays * 86_400_000).toISOString() : null,
      birthdayBonusDiscount: settings.birthdayBonusDiscount,
      repeatDiscount: settings.repeatDiscount,
      referralDiscount: settings.referralDiscount,
    },
    unreadNotifications,
    registrationReferrals,
    appDownloadUrl: settings.appDownloadUrl,
    inviteImageUrl: settings.inviteImageUrl,
    homePopupEnabled: settings.homePopupEnabled,
    latestAppVersion: settings.latestAppVersion,
    appLinks: appDownloadLinks(settings),
    walletDisplay: settings.walletDisplay,
    maxOutletDiscount: shownOutlets.length ? Math.max(...shownOutlets.map((o) => o.offer!.maxDiscount)) : null,
    outlets: shownOutlets,
    // The cash wallet merged into the one wallet and UPI payouts ended; kept for older apps.
    cashBalance: 0,
    upiMissing: false,
    redeemEnabled: settings.redeemQrEnabled,
    walletEnabled: settings.walletEnabled,
  };
}
