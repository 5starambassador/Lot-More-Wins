import type { Outlet, Prisma } from '@prisma/client';
import {
  inviteUrl,
  merchantReferralCode,
  outletReferralCode,
  parseReferralCode,
  type InviteApp,
  type InviteInfo,
  type ReferralCheck,
  type ReferrerType,
} from '@lotmorewins/invite';
import prisma from './prisma';
import { HttpError } from './auth';
import { getProgramSettings } from './settings';
import { countPartnerRegistrationReferrals } from './registration-referrals';

/**
 * Invite links and the referral behind them. Codes are the accounts' existing identifiers (see
 * @lotmorewins/invite); the referrer is looked up here every time, so a suspended account stops
 * referring at once. The referrer is stored with the new account when it is created and no route
 * changes it afterwards. Registering itself earns no reward: rewards still come from bills only.
 */

const INVALID = 'This referral code is not valid or is no longer active.';

export interface Referrer {
  type: ReferrerType;
  id: string;
  code: string;
  app: InviteApp;
  /** Full name, for records. Public answers use publicName. */
  name: string;
  publicName: string;
  /** Contact details that belong to the referrer, to refuse self-referrals. Never returned. */
  mobiles: string[];
  emails: string[];
}

/** The account behind a code, if it may refer people now. null for unknown or inactive accounts. */
export async function findReferrer(input: string, app: InviteApp): Promise<Referrer | null> {
  const parsed = parseReferralCode(input, app);
  if (!parsed) return null;
  const { type, code } = parsed;

  if (type === 'PARTNER') {
    const partner = await prisma.partner.findUnique({
      where: { partnerCode: code },
      select: { id: true, name: true, mobile: true, email: true, status: true },
    });
    if (partner?.status !== 'ACTIVE') return null;
    return {
      type,
      id: partner.id,
      code,
      app: 'partner',
      name: partner.name,
      // Partner IDs are short enough to guess, so strangers see the first name only.
      publicName: partner.name.trim().split(/\s+/)[0] || 'A partner',
      mobiles: [partner.mobile],
      emails: [partner.email],
    };
  }

  if (type === 'OUTLET') {
    // Two outlets sharing a start of the id would be ambiguous: refuse rather than credit the wrong one.
    const outlets = await prisma.outlet.findMany({
      where: { id: { startsWith: code.slice('LMW-O-'.length).toLowerCase() } },
      select: { id: true, name: true, mobile: true, email: true, status: true, admins: { select: { email: true } } },
      take: 2,
    });
    const outlet = outlets.length === 1 ? outlets[0] : null;
    if (outlet?.status !== 'ACTIVE') return null;
    return {
      type,
      id: outlet.id,
      code,
      app: 'partner',
      name: outlet.name,
      publicName: outlet.name,
      mobiles: [outlet.mobile],
      emails: [outlet.email, ...outlet.admins.map((a) => a.email)],
    };
  }

  const merchant = await prisma.merchantPartner.findFirst({
    where: { merchantCode: { equals: code.slice(2), mode: 'insensitive' }, status: 'ACTIVE', deletedAt: null },
    select: { id: true, name: true, mobile: true, email: true },
  });
  if (!merchant) return null;
  return {
    type,
    id: merchant.id,
    code,
    app: 'merchant',
    name: merchant.name,
    publicName: merchant.name,
    mobiles: [merchant.mobile],
    emails: merchant.email ? [merchant.email] : [],
  };
}

/** The referrer, or the error the apps show: unknown code, inactive account, or a code of the other app. */
export async function requireReferrer(input: string, app: InviteApp): Promise<Referrer> {
  const parsed = parseReferralCode(input, app);
  if (parsed && parsed.app !== app) {
    throw new HttpError(
      409,
      parsed.app === 'merchant' ? 'This code is for the Lot More Wins Merchant app.' : 'This code is for the Lot More Wins Partner app.',
      'REFERRAL_WRONG_APP'
    );
  }
  const referrer = await findReferrer(input, app);
  if (!referrer) throw new HttpError(404, INVALID, 'REFERRAL_INVALID');
  return referrer;
}

export const toReferralCheck = (r: Referrer): ReferralCheck => ({
  code: r.code,
  type: r.type,
  app: r.app,
  referrerName: r.publicName,
  outletId: r.type === 'OUTLET' ? r.id : null,
});

interface Registrant {
  mobile: string;
  email: string;
}

function assertNotSelf(referrer: Referrer, registrant: Registrant) {
  const mobile = (m: string) => m.replace(/\D/g, '').slice(-10);
  const email = (e: string) => e.trim().toLowerCase();
  if (
    referrer.mobiles.some((m) => mobile(m) === mobile(registrant.mobile)) ||
    referrer.emails.some((e) => email(e) === email(registrant.email))
  ) {
    throw new HttpError(409, 'You cannot use your own referral code.', 'REFERRAL_SELF');
  }
}

/** Columns for a partner registering with an invite's code. Throws when the code may not be used. */
export async function partnerReferralFields(
  code: string,
  registrant: Registrant
): Promise<Pick<Prisma.PartnerUncheckedCreateInput, 'referredByType' | 'referredByText' | 'referredByPartnerId' | 'referredByOutletId'>> {
  const referrer = await requireReferrer(code, 'partner');
  assertNotSelf(referrer, registrant);
  return referrer.type === 'OUTLET'
    ? { referredByType: 'OUTLET', referredByText: referrer.name, referredByOutletId: referrer.id }
    : { referredByType: 'PARTNER', referredByText: referrer.code, referredByPartnerId: referrer.id };
}

/**
 * Columns for a merchant registering. An invite's code must be usable. Free text (the field has
 * always taken a name) is kept as typed, and linked when it happens to be an active merchant's code.
 */
export async function merchantReferralFields(
  code: string | null | undefined,
  text: string | null | undefined,
  registrant: Registrant
): Promise<{ referredByText: string | null; referredByMerchantId: string | null }> {
  if (code) {
    const referrer = await requireReferrer(code, 'merchant');
    assertNotSelf(referrer, registrant);
    return linked(referrer);
  }
  const referrer = text ? await findReferrer(text, 'merchant') : null;
  return referrer?.type === 'MERCHANT' ? linked(referrer) : { referredByText: text || null, referredByMerchantId: null };
}

const linked = (r: Referrer) => ({ referredByText: `${r.name} (${r.code.slice(2)})`, referredByMerchantId: r.id });

// ============================================================================
// The signed-in user's own invite
// ============================================================================

async function inviteInfo(app: InviteApp, code: string, inviterName: string, eligible: boolean, joined: number): Promise<InviteInfo> {
  // The Super Admin's picture advertises the Partner App.
  const imageUrl = app === 'partner' ? (await getProgramSettings()).inviteImageUrl : null;
  return { code, url: inviteUrl(code), app, eligible, inviterName, imageUrl, joined };
}

export async function partnerInvite(partnerId: string): Promise<InviteInfo> {
  const partner = await prisma.partner.findUnique({ where: { id: partnerId }, select: { partnerCode: true, name: true, status: true } });
  if (!partner) throw new HttpError(404, 'Partner not found', 'PARTNER_NOT_FOUND');
  const joined = await countPartnerRegistrationReferrals(partnerId);
  return inviteInfo('partner', partner.partnerCode, partner.name, partner.status === 'ACTIVE', joined);
}

export async function outletInvite(outlet: Pick<Outlet, 'id' | 'name' | 'status'>): Promise<InviteInfo> {
  const joined = await prisma.partner.count({ where: { referredByOutletId: outlet.id, status: 'ACTIVE' } });
  return inviteInfo('partner', outletReferralCode(outlet.id), outlet.name, outlet.status === 'ACTIVE', joined);
}

export async function merchantInvite(merchant: { id: string; merchantCode: string; name: string; status: string }): Promise<InviteInfo> {
  const joined = await prisma.merchantPartner.count({ where: { referredByMerchantId: merchant.id, deletedAt: null, status: { not: 'REJECTED' } } });
  return inviteInfo('merchant', merchantReferralCode(merchant.merchantCode), merchant.name, merchant.status === 'ACTIVE', joined);
}
