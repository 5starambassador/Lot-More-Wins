import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { NextRequest } from 'next/server';
import { Prisma, type MerchantPartner } from '@prisma/client';
import type {
  MerchantBillItem,
  MerchantDisplaySettings,
  MerchantGuestItem,
  MerchantHome,
  MerchantOtpPurpose,
  MerchantOtpSent,
  MerchantOutletRate,
  MerchantPayouts,
  MerchantProfile,
  MerchantQr,
  MerchantReferrals,
  MerchantSession,
  MerchantWallet,
} from '@lotmorewins/types';
import prisma from './prisma';
import messagingService from './messaging';
import { HttpError, signToken, verifyToken } from './auth';
import { SETTINGS_ID } from './settings';
import { maskEmail } from './partner-otp';

/**
 * Merchant Partner programme (HOPE Hub moved into LMW). Merchant partners are their own accounts:
 * they sign in with mobile + password (a code by WhatsApp/email sets or resets it), refer guests to
 * outlets and earn a ₹ commission on each guest's bill into a ₹ wallet that is paid out weekly by
 * UPI. Imported HOPE accounts keep their HOPE password (unsalted SHA-256) until the first sign-in,
 * which replaces it with bcrypt.
 */

const D = Prisma.Decimal;
const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : Number(v));

/** Public link outlets and guests use for a merchant partner; outlets read the code from it. */
export const MERCHANT_LINK_BASE = 'https://lotmorewins.com/m/';

// ============================================================================
// Session
// ============================================================================

export function merchantToken(merchant: Pick<MerchantPartner, 'id' | 'sessionVersion'>): string {
  // Like Partner sessions, never expires: it lasts until the merchant signs out on that device, or
  // the password is changed or reset anywhere (which raises sessionVersion).
  return signToken({ typ: 'merchant', sub: merchant.id, ver: merchant.sessionVersion });
}

/** The verified merchant partner behind the request. Suspended / rejected accounts are refused. */
export async function requireMerchant(req: NextRequest): Promise<MerchantPartner> {
  const header = req.headers.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const payload = token ? verifyToken(token, { ignoreExpiry: true }) : null;
  if (!payload || payload.typ !== 'merchant' || typeof payload.sub !== 'string') {
    throw new HttpError(401, 'Please sign in again', 'UNAUTHENTICATED');
  }
  const merchant = await prisma.merchantPartner.findUnique({ where: { id: payload.sub } });
  // Tokens from before session versions carry none and count as 0.
  if (!merchant || merchant.deletedAt || (payload.ver ?? 0) !== merchant.sessionVersion) {
    throw new HttpError(401, 'Please sign in again', 'UNAUTHENTICATED');
  }
  assertCanSignIn(merchant);
  return merchant;
}

export function assertCanSignIn(merchant: Pick<MerchantPartner, 'status'>) {
  if (merchant.status === 'SUSPENDED') {
    throw new HttpError(403, 'Your account is suspended. Please contact the Lot More Wins team.', 'MERCHANT_SUSPENDED');
  }
  if (merchant.status === 'REJECTED') {
    throw new HttpError(403, 'Your registration was not approved. Please contact the Lot More Wins team.', 'MERCHANT_REJECTED');
  }
}

export function toMerchantProfile(m: MerchantPartner): MerchantProfile {
  return {
    id: m.id,
    merchantCode: m.merchantCode,
    name: m.name,
    contactName: m.contactName,
    mobile: m.mobile,
    email: m.email,
    businessType: m.businessType,
    address: m.address,
    city: m.city,
    pincode: m.pincode,
    upiId: m.upiId,
    status: m.status,
    createdAt: m.createdAt.toISOString(),
  };
}

export function merchantSession(m: MerchantPartner): MerchantSession {
  return { token: merchantToken(m), merchant: toMerchantProfile(m) };
}

// ============================================================================
// Passwords
// ============================================================================

const DUMMY_HASH = bcrypt.hashSync('lmw-merchant-timing-equalizer', 10);

export const hashMerchantPassword = (password: string) => bcrypt.hash(password, 10);

/**
 * Checks a password. A HOPE account's legacy SHA-256 hash is accepted once and replaced by bcrypt.
 * An account with no password at all never matches: it must set one with a code first.
 */
export async function verifyMerchantPassword(merchant: MerchantPartner | null, password: string): Promise<boolean> {
  if (merchant?.passwordHash) return bcrypt.compare(password, merchant.passwordHash);
  if (merchant?.legacyPasswordHash) {
    const sha = crypto.createHash('sha256').update(password).digest('hex');
    const a = Buffer.from(sha);
    const b = Buffer.from(merchant.legacyPasswordHash);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      await prisma.merchantPartner.update({
        where: { id: merchant.id },
        data: { passwordHash: await hashMerchantPassword(password), legacyPasswordHash: null },
      });
      return true;
    }
    return false;
  }
  await bcrypt.compare(password, DUMMY_HASH);
  return false;
}

// ============================================================================
// One-time codes (registration and password reset)
// ============================================================================

const OTP_VALIDITY_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

/** Codes are keyed by the (lower-case) email they were sent to. */
const otpKey = (purpose: MerchantOtpPurpose, email: string) => `merchant-${purpose}:${email.trim().toLowerCase()}`;

/** The merchant account that signs in with this email (emails are stored lower-case). */
export const findMerchantByEmail = (email: string) => prisma.merchantPartner.findUnique({ where: { email: email.trim().toLowerCase() } });

/**
 * Emails a code for registration or a password reset. Email is the only channel for now, whatever
 * the Super Admin's messaging mode. Registration also checks the mobile number is still free.
 */
export async function sendMerchantOtp(
  purpose: MerchantOtpPurpose,
  email: string,
  opts: { mobile?: string | null; name?: string | null } = {}
): Promise<MerchantOtpSent> {
  const to = email.trim().toLowerCase();
  const existing = await findMerchantByEmail(to);
  if (purpose === 'register') {
    if (existing) throw new HttpError(409, 'This email is already registered. Please sign in.', 'EMAIL_EXISTS');
    if (opts.mobile && (await prisma.merchantPartner.findUnique({ where: { mobile: opts.mobile } }))) {
      throw new HttpError(409, 'This mobile number is already registered to another merchant account.', 'MERCHANT_EXISTS');
    }
  }
  if (purpose === 'reset' && !existing) {
    throw new HttpError(404, 'No merchant account uses this email address.', 'MERCHANT_NOT_FOUND');
  }
  if (existing) assertCanSignIn(existing);

  const channel = 'email' as const;
  const key = otpKey(purpose, to);
  const recent = await prisma.otpVerification.count({
    where: { identifier: key, createdAt: { gte: new Date(Date.now() - OTP_VALIDITY_MS) } },
  });
  if (recent >= MAX_REQUESTS_PER_WINDOW) {
    throw new HttpError(429, 'Too many code requests. Please wait a few minutes before trying again.', 'RATE_LIMITED');
  }

  const rawOtp = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + OTP_VALIDITY_MS);
  const record = await prisma.otpVerification.create({
    data: { identifier: key, channel: channel.toUpperCase(), codeHash: await bcrypt.hash(rawOtp, 10), expiresAt },
  });
  const result = await messagingService.sendRegistrationOtp(
    { to, name: opts.name ?? existing?.contactName ?? existing?.name ?? 'Partner', otp: rawOtp, purpose: purpose === 'register' ? 'registration' : 'login' },
    channel
  );
  if (!result.success) {
    await prisma.otpVerification.delete({ where: { id: record.id } }).catch(() => undefined);
    throw new HttpError(502, 'Could not deliver the code. Please try again.', 'OTP_SEND_FAILED');
  }

  return {
    channel,
    destination: maskEmail(to),
    expiresAt: expiresAt.toISOString(),
    devOtp: process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEV_OTP === 'true' ? rawOtp : undefined,
  };
}

/** Consumes a matching code (every pending code of that purpose is then cleared). */
export async function consumeMerchantOtp(purpose: MerchantOtpPurpose, email: string, otp: string): Promise<void> {
  const key = otpKey(purpose, email);
  const records = await prisma.otpVerification.findMany({
    where: { identifier: key, verified: false, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    take: MAX_REQUESTS_PER_WINDOW,
  });
  if (records.length === 0) throw new HttpError(400, 'Your code has expired. Please request a new one.', 'OTP_EXPIRED');
  if (records[0].attempts >= MAX_ATTEMPTS) {
    throw new HttpError(400, 'Too many incorrect attempts. Please request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
  }
  for (const r of records) {
    if (r.attempts < MAX_ATTEMPTS && (await bcrypt.compare(otp, r.codeHash))) {
      await prisma.otpVerification.deleteMany({ where: { identifier: key } });
      return;
    }
  }
  await prisma.otpVerification.updateMany({ where: { id: { in: records.map((r) => r.id) } }, data: { attempts: { increment: 1 } } });
  throw new HttpError(400, 'Incorrect code. Please check it and try again.', 'OTP_INVALID');
}

/** Payouts wait this long after the partner changes the UPI ID, so a stolen phone cannot redirect the money. */
export const UPI_HOLD_MS = 24 * 60 * 60 * 1000;

/** When the payout hold after a UPI change ends; null when there is none now. */
export function payoutHoldUntil(m: Pick<MerchantPartner, 'upiChangedAt'>, now = Date.now()): Date | null {
  const until = m.upiChangedAt ? m.upiChangedAt.getTime() + UPI_HOLD_MS : 0;
  return until > now ? new Date(until) : null;
}

/** Really paid to partners: what Finance recorded, or the payout amount on old payouts without a record. */
export async function paidOutTotal(where: Prisma.MerchantPayoutWhereInput = {}): Promise<number> {
  const [recorded, unrecorded] = await Promise.all([
    prisma.merchantPayout.aggregate({ where: { ...where, status: 'PAID' }, _sum: { paidAmount: true } }),
    prisma.merchantPayout.aggregate({ where: { ...where, status: 'PAID', paidAmount: null }, _sum: { amount: true } }),
  ]);
  return Number(new D(recorded._sum.paidAmount ?? 0).plus(unrecorded._sum.amount ?? 0));
}

/**
 * New merchant code: up to 6 letters of the business name + 4 random digits, e.g. SAMRES4821. It
 * never starts with LMW (those are LMW partner codes) and starts with MP when the name has no letters.
 */
export async function newMerchantCode(name: string): Promise<string> {
  const slug =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.slice(0, 3))
      .join('')
      .slice(0, 6);
  const prefix = /[A-Z]/.test(slug) && !slug.startsWith('LMW') ? slug : 'MP';
  for (let i = 0; i < 10; i++) {
    const code = `${prefix}${crypto.randomInt(1000, 10000)}`;
    if (!(await prisma.merchantPartner.findUnique({ where: { merchantCode: code } }))) return code;
  }
  return `${prefix}${Date.now().toString().slice(-6)}`;
}

// ============================================================================
// Settings, rates and display
// ============================================================================

export async function merchantSettings() {
  const s = await prisma.programSetting.findUnique({ where: { id: SETTINGS_ID } });
  return {
    commission: num(s?.merchantCommissionPercentage ?? 7.5),
    discount: num(s?.merchantDiscountPercentage ?? 7.5),
    display: {
      walletDisplay: s?.merchantWalletDisplay ?? 'RUPEES',
      pointsPerRupee: s && num(s.pointsRatioRupees) > 0 ? num(s.pointsRatioPoints) / num(s.pointsRatioRupees) : 10,
    } as MerchantDisplaySettings,
    payout: {
      enabled: s?.merchantPayoutEnabled ?? true,
      minimum: num(s?.merchantPayoutMinimum ?? 100),
      weekday: s?.merchantPayoutWeekday ?? 1,
    },
  };
}

/** Outlets taking merchant referrals, with the commission / discount this partner gets there. */
export async function outletRates(merchant: MerchantPartner, defaults: { commission: number; discount: number }): Promise<MerchantOutletRate[]> {
  const outlets = await prisma.outlet.findMany({
    where: { status: 'ACTIVE', merchantProgramEnabled: true },
    select: { id: true, name: true, address: true, logoUrl: true, merchantCommissionPercentage: true, merchantDiscountPercentage: true },
    orderBy: { name: 'asc' },
  });
  return outlets.map((o) => ({
    id: o.id,
    name: o.name,
    address: o.address,
    logoUrl: o.logoUrl,
    commissionPercentage: num(merchant.commissionOverride ?? o.merchantCommissionPercentage ?? defaults.commission),
    discountPercentage: num(merchant.discountOverride ?? o.merchantDiscountPercentage ?? defaults.discount),
  }));
}

export function merchantQr(m: Pick<MerchantPartner, 'merchantCode'>): MerchantQr {
  const url = `${MERCHANT_LINK_BASE}${encodeURIComponent(m.merchantCode)}`;
  return { payload: url, shareUrl: url };
}

/** Start of the current week (Monday 00:00 IST). */
function istWeekStart(now = new Date()): Date {
  const IST = 5.5 * 3600 * 1000;
  const ist = new Date(now.getTime() + IST);
  const day = (ist.getUTCDay() + 6) % 7; // Monday = 0
  const monday = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - day);
  return new Date(monday - IST);
}

const billInclude = {
  outlet: { select: { name: true } },
  guest: { select: { name: true, mobile: true } },
} satisfies Prisma.MerchantBillInclude;

type BillWithRefs = Prisma.MerchantBillGetPayload<{ include: typeof billInclude }>;

/** Guest mobile shown as 98****3210. */
const maskGuestMobile = (mobile: string) => `${mobile.slice(0, 2)}****${mobile.slice(-4)}`;

function toBillItem(b: BillWithRefs): MerchantBillItem {
  return {
    id: b.id,
    billNumber: b.billNumber,
    outletName: b.outlet?.name ?? null,
    guestName: b.guest.name,
    guestMobile: maskGuestMobile(b.guest.mobile),
    billAmount: num(b.billAmount),
    discountAmount: num(b.discountAmount),
    commissionPercentage: num(b.commissionPercentage),
    commissionAmount: num(b.commissionAmount),
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    createdAt: b.createdAt.toISOString(),
  };
}

async function balanceOf(merchantId: string): Promise<number> {
  const sum = await prisma.merchantWalletEntry.aggregate({ where: { merchantPartnerId: merchantId }, _sum: { amount: true } });
  return num(sum._sum.amount ?? new D(0));
}

/**
 * Deletes a merchant account at the partner's own request (store rules require this in the app).
 * Money first: refused while the wallet holds money or a payout is Pending, so nothing is lost.
 * Then every personal detail is erased and the account closed (SUSPENDED, no password, a placeholder
 * mobile, so the mobile can register again). Bills, wallet entries and payouts stay for the accounts,
 * linked only to the merchant code. The QR link stops working because the account is not ACTIVE.
 */
export async function deleteMerchantAccount(merchant: MerchantPartner, password: string): Promise<void> {
  if (!(await verifyMerchantPassword(merchant, password))) {
    throw new HttpError(422, 'That password is not correct', 'INVALID_PASSWORD');
  }
  await prisma.$transaction(async (tx) => {
    // The same lock as every wallet write, so no bill or payout lands while the account closes.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`merchant:wallet:${merchant.id}`}))`;
    const [sum, pending] = await Promise.all([
      tx.merchantWalletEntry.aggregate({ where: { merchantPartnerId: merchant.id }, _sum: { amount: true } }),
      tx.merchantPayout.count({ where: { merchantPartnerId: merchant.id, status: 'PENDING' } }),
    ]);
    const balance = num(sum._sum.amount ?? new D(0));
    if (pending > 0) {
      throw new HttpError(409, 'A payout to you is still being processed. You can delete your account once it is paid.', 'PAYOUT_PENDING');
    }
    if (balance > 0) {
      throw new HttpError(
        409,
        `Your wallet still has ₹${balance.toFixed(2)}. Please contact the Lot More Wins team to have it paid out before you delete your account.`,
        'BALANCE_REMAINING'
      );
    }
    await tx.merchantPartner.update({
      where: { id: merchant.id },
      data: {
        name: 'Deleted account',
        contactName: null,
        mobile: `deleted-${merchant.id}`,
        email: null,
        passwordHash: null,
        legacyPasswordHash: null,
        businessType: null,
        address: null,
        city: null,
        pincode: null,
        upiId: null,
        referredByText: null,
        status: 'SUSPENDED',
        deletedAt: new Date(),
        sessionVersion: { increment: 1 },
      },
    });
  });
}

// ============================================================================
// App screens
// ============================================================================

export async function getMerchantHome(merchant: MerchantPartner): Promise<MerchantHome> {
  const settings = await merchantSettings();
  const weekStart = istWeekStart();
  // Cancelled bills stay in the lists but count in no total.
  const counted = { merchantPartnerId: merchant.id, cancelledAt: null };
  const [balance, guests, billAgg, weekAgg, paidOut, pendingAgg, recent, outlets] = await Promise.all([
    balanceOf(merchant.id),
    prisma.merchantGuest.count({ where: { merchantPartnerId: merchant.id } }),
    prisma.merchantBill.aggregate({ where: counted, _count: true, _sum: { billAmount: true, commissionAmount: true } }),
    prisma.merchantBill.aggregate({ where: { ...counted, createdAt: { gte: weekStart } }, _sum: { commissionAmount: true } }),
    paidOutTotal({ merchantPartnerId: merchant.id }),
    prisma.merchantPayout.aggregate({ where: { merchantPartnerId: merchant.id, status: 'PENDING' }, _sum: { amount: true } }),
    prisma.merchantBill.findMany({ where: { merchantPartnerId: merchant.id }, include: billInclude, orderBy: { createdAt: 'desc' }, take: 5 }),
    outletRates(merchant, settings),
  ]);

  return {
    merchant: toMerchantProfile(merchant),
    display: settings.display,
    qr: merchantQr(merchant),
    balance,
    pendingPayout: num(pendingAgg._sum.amount),
    payoutHoldUntil: payoutHoldUntil(merchant)?.toISOString() ?? null,
    totals: {
      guests,
      bills: billAgg._count,
      sales: num(billAgg._sum.billAmount),
      commission: num(billAgg._sum.commissionAmount),
      commissionThisWeek: num(weekAgg._sum.commissionAmount),
      paidOut,
    },
    defaultRates: { commissionPercentage: settings.commission, discountPercentage: settings.discount },
    payout: settings.payout,
    recentBills: recent.map(toBillItem),
    outlets,
  };
}

const PAGE = 30;

export async function getMerchantWallet(merchant: MerchantPartner, cursor?: string | null): Promise<MerchantWallet> {
  const settings = await merchantSettings();
  const [balance, entries] = await Promise.all([
    balanceOf(merchant.id),
    prisma.merchantWalletEntry.findMany({
      where: { merchantPartnerId: merchant.id },
      include: { bill: { include: billInclude }, payout: { select: { payoutNumber: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
  ]);
  const page = entries.slice(0, PAGE);
  return {
    display: settings.display,
    balance,
    entries: page.map((e) => ({
      id: e.id,
      type: e.type,
      amount: num(e.amount),
      note: e.note,
      billNumber: e.bill?.billNumber ?? null,
      outletName: e.bill?.outlet?.name ?? null,
      guestName: e.bill?.guest.name ?? null,
      payoutNumber: e.payout?.payoutNumber ?? null,
      createdAt: e.createdAt.toISOString(),
    })),
    nextCursor: entries.length > PAGE ? page[page.length - 1].id : null,
  };
}

export async function getMerchantReferrals(merchant: MerchantPartner): Promise<MerchantReferrals> {
  const [guests, bills] = await Promise.all([
    prisma.merchantGuest.findMany({
      where: { merchantPartnerId: merchant.id },
      // Only bills made with this partner's own QR: the guest may also use another partner's.
      include: {
        bills: {
          where: { merchantPartnerId: merchant.id, cancelledAt: null },
          select: { billAmount: true, commissionAmount: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.merchantBill.findMany({ where: { merchantPartnerId: merchant.id }, include: billInclude, orderBy: { createdAt: 'desc' }, take: 100 }),
  ]);
  return {
    guests: guests.map(
      (g): MerchantGuestItem => ({
        id: g.id,
        name: g.name,
        mobile: maskGuestMobile(g.mobile),
        bills: g.bills.length,
        totalSpent: g.bills.reduce((s, b) => s + num(b.billAmount), 0),
        commission: g.bills.reduce((s, b) => s + num(b.commissionAmount), 0),
        lastVisitAt: g.bills.length ? new Date(Math.max(...g.bills.map((b) => b.createdAt.getTime()))).toISOString() : null,
        createdAt: g.createdAt.toISOString(),
      })
    ),
    bills: bills.map(toBillItem),
  };
}

export async function getMerchantPayouts(merchant: MerchantPartner): Promise<MerchantPayouts> {
  const settings = await merchantSettings();
  const payouts = await prisma.merchantPayout.findMany({
    where: { merchantPartnerId: merchant.id },
    orderBy: { requestedAt: 'desc' },
    take: 100,
  });
  return {
    display: settings.display,
    payout: settings.payout,
    payoutHoldUntil: payoutHoldUntil(merchant)?.toISOString() ?? null,
    payouts: payouts.map((p) => ({
      id: p.id,
      payoutNumber: p.payoutNumber,
      amount: num(p.amount),
      paidAmount: p.paidAmount == null ? null : num(p.paidAmount),
      status: p.status,
      upiId: p.upiId,
      requestedAt: p.requestedAt.toISOString(),
      paidOn: p.paidOn ? p.paidOn.toISOString().slice(0, 10) : null,
      upiTxnRef: p.upiTxnRef,
      failureNote: p.failureNote,
    })),
  };
}
