import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import type { Outlet as OutletRow, Partner, QRCode } from '@prisma/client';
import type {
  BillCalculation,
  BillRecord,
  BillTransactionType,
  CustomerLookup,
  PurchasePointsRecipient,
  ReferredCustomerInput,
  ScanResult,
} from '@lotmorewins/types';
import type {
  DiscountType,
  OutletEffectiveDiscounts,
  OutletEffectiveRewards,
  OutletFlatValues,
  OutletSlabTypes,
  PartnerCategory,
  ServiceChargeType,
} from '@lotmorewins/types';
import { DEFAULT_WALLET_REDEEM_CAP_PERCENT, MAX_BILL_REDUCTION_PERCENT } from '@lotmorewins/validation';
import prisma from './prisma';
import { HttpError } from './auth';
import { requireConfiguredSettings, type ConfiguredProgramSettings } from './settings';
import { birthdayBonusFor } from './partners';
import { billNotificationRows, referralRewardNotificationRow } from './partner-notifications';
import { referralProgress } from './referral-rewards';
import {
  effectiveDiscounts,
  effectiveRewards,
  flatValues,
  NO_FLAT_VALUES,
  PERCENT_SLAB_TYPES,
  programmeDiscounts,
  programmeRewards,
  slabTypes,
} from './outlet-offers';
import { rupeeValueOf } from './points';
import { resolveCouponForBill, type ResolvedCoupon } from './coupons';
import { checkOtherProgramme, lockPersonAtOutlet } from './cross-programme';

/**
 * Billing engine. Everything that affects money, points or eligibility is decided here,
 * from persisted data only: QR validity/type, partner identity/status, first-time
 * status, the partner's birthday, and every percentage/ratio from the saved Super Admin settings (the single
 * source; nothing is hardcoded and billing is refused until settings are saved).
 * Callers pass only the raw scanned value, the bill amount and (for referrals) the
 * referred customer's details.
 */

type Db = Prisma.TransactionClient | typeof prisma;
const Decimal = Prisma.Decimal;

const QR_CODE_PATTERN = /^LMW-(DISC|REF)-[0-9A-F]{16}$/;

/** Accepts the bare permanent token or a URL whose last path segment is the token. */
export function extractQrToken(raw: string): string {
  let value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    value = value.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  }
  return value.toUpperCase();
}

function transactionTypeFor(qr: Pick<QRCode, 'type'>): BillTransactionType {
  return qr.type === 'DEFAULT_DISCOUNT' ? 'DIRECT_PARTNER' : 'REFERRAL';
}

export function assertOutletCanTransact(outlet: Pick<OutletRow, 'status'>) {
  if (outlet.status !== 'ACTIVE') {
    throw new HttpError(403, 'This outlet is inactive and cannot process transactions', 'OUTLET_INACTIVE');
  }
}

/** Validates the QR against the database: exists, active, well-typed, owned by an active partner. */
export async function resolveQr(db: Db, rawValue: string) {
  const token = extractQrToken(rawValue);
  const match = QR_CODE_PATTERN.exec(token);
  if (!match) {
    throw new HttpError(404, 'This is not a Lot More Wins partner QR code', 'INVALID_QR');
  }

  const qr = await db.qRCode.findUnique({
    where: { code: token },
    include: { partner: true },
  });
  if (!qr) {
    throw new HttpError(404, 'QR code not recognised', 'INVALID_QR');
  }

  const expectedType = match[1] === 'DISC' ? 'DEFAULT_DISCOUNT' : 'REFERRAL';
  if (qr.type !== expectedType) {
    throw new HttpError(422, 'QR code type is invalid', 'INVALID_QR_TYPE');
  }
  if (qr.status !== 'ACTIVE') {
    throw new HttpError(422, 'This QR code is no longer active', 'QR_INACTIVE');
  }
  if (!qr.partner || qr.partner.status !== 'ACTIVE') {
    throw new HttpError(422, 'The partner linked to this QR code is not active', 'PARTNER_INACTIVE');
  }
  return qr;
}

type ResolvedQr = Awaited<ReturnType<typeof resolveQr>>;

/** The register bonus lapses settings.firstTimeValidityDays after the partner registered (0 = never). */
export function firstTimeWindowOpen(partner: Pick<Partner, 'createdAt'>, validityDays: number, now = Date.now()) {
  return validityDays <= 0 || now <= partner.createdAt.getTime() + validityDays * 86_400_000;
}

/**
 * First-time status is per outlet: each outlet gives its first-time discount on the first bill
 * there and its repeat discount after that.
 * - A direct partner is first-time at an outlet until they have a DIRECT_PARTNER bill there (this
 *   is the register bonus, and also applies to a customer who later registers as a partner), and
 *   only while the register bonus window is open; after it their first bill is a repeat sale.
 * - A referred customer is first-time at an outlet until their mobile has a bill there.
 */
export async function isFirstTimeDirect(
  db: Db,
  partner: Pick<Partner, 'id' | 'createdAt'>,
  validityDays: number,
  outletId: string
) {
  if (!firstTimeWindowOpen(partner, validityDays)) return false;
  return (
    (await db.bill.count({
      // A bill under the outlet's minimum or using a coupon got no first-time discount, so it does not use up first-time status.
      where: { partnerId: partner.id, outletId, transactionType: 'DIRECT_PARTNER', belowMinimumBill: false, couponCode: null },
    })) === 0
  );
}

/** Expiry stamped on points when they are earned; null when the validity setting is 0 (never). */
function pointsExpiry(validityDays: number): Date | null {
  return validityDays > 0 ? new Date(Date.now() + validityDays * 86_400_000) : null;
}

async function isFirstTimeCustomer(db: Db, mobile: string, outletId: string) {
  return (await db.bill.count({ where: { outletId, customer: { mobile }, belowMinimumBill: false, couponCode: null } })) === 0;
}

// ============================================================================
// Settings -> money and points (the only place this mapping happens)
// ============================================================================

/** What the bill's outlet contributes: its discounts and rewards (overrides resolved), service charge, GST and cash reward. */
export interface OutletBillTerms {
  /** Each slab's type: PERCENTAGE uses discounts / rewards, FIXED uses its ₹ amount in `flat`. */
  types: OutletSlabTypes;
  discounts: OutletEffectiveDiscounts;
  flat: OutletFlatValues;
  /** Bills below this get no discount; 0 = no minimum. */
  minBillAmount: number;
  rewards: OutletEffectiveRewards;
  gstPercentage: number;
  /** PERCENTAGE: serviceChargeValue % of the discounted amount. FIXED: serviceChargeValue ₹ per bill. */
  serviceChargeType: ServiceChargeType;
  serviceChargeValue: number;
  givesCashReward: boolean;
  /** Maximum wallet redemption on a redeem bill: a % of the bill, or a flat ₹ (never more than the bill). */
  walletRedeemCap: { type: DiscountType; value: number };
  /** First referral bonus (₹ amount + % of the bill) on a partner's first referral bill here; both 0 = off. */
  firstReferralBonus: { amount: number; percentage: number };
  /** The outlet's offer settings version (offersUpdatedAt). */
  version: string;
}

/** The original rule, for bills without outlet terms: the wallet pays at most half the bill. */
export const DEFAULT_WALLET_REDEEM_CAP = { type: 'PERCENTAGE', value: DEFAULT_WALLET_REDEEM_CAP_PERCENT } as const;
const NO_FIRST_REFERRAL_BONUS = { amount: 0, percentage: 0 } as const;

/** The outlet gives a first referral bonus. */
export function hasFirstReferralBonus(terms: Pick<OutletBillTerms, 'firstReferralBonus'>): boolean {
  return terms.firstReferralBonus.amount > 0 || terms.firstReferralBonus.percentage > 0;
}

type OutletOfferRow = Parameters<typeof effectiveDiscounts>[1];

export function outletBillTerms(settings: ConfiguredProgramSettings, outlet: OutletOfferRow): OutletBillTerms {
  return {
    types: slabTypes(outlet),
    discounts: effectiveDiscounts(settings, outlet),
    flat: flatValues(outlet),
    minBillAmount: outlet.minBillAmount.toNumber(),
    rewards: effectiveRewards(settings, outlet),
    gstPercentage: outlet.gstPercentage.toNumber(),
    serviceChargeType: outlet.serviceChargeType,
    serviceChargeValue: outlet.serviceChargeValue.toNumber(),
    givesCashReward: outlet.givesCashReward,
    walletRedeemCap: { type: outlet.walletRedeemCapType, value: outlet.walletRedeemCapValue.toNumber() },
    firstReferralBonus: {
      amount: outlet.firstReferralBonusAmount.toNumber(),
      percentage: outlet.firstReferralBonusPercentage.toNumber(),
    },
    version: outlet.offersUpdatedAt.toISOString(),
  };
}

/** Programme discounts only, no service charge, GST or cash reward: how every bill was calculated before outlet offers. */
export function programmeBillTerms(settings: ConfiguredProgramSettings): OutletBillTerms {
  return {
    types: PERCENT_SLAB_TYPES,
    discounts: programmeDiscounts(settings),
    flat: NO_FLAT_VALUES,
    minBillAmount: 0,
    rewards: programmeRewards(settings),
    gstPercentage: 0,
    serviceChargeType: 'PERCENTAGE',
    serviceChargeValue: 0,
    givesCashReward: false,
    walletRedeemCap: { ...DEFAULT_WALLET_REDEEM_CAP },
    firstReferralBonus: { ...NO_FIRST_REFERRAL_BONUS },
    version: settings.updatedAt,
  };
}

/**
 * The version a preview is confirmed against: the later of the programme settings and the outlet's
 * offer settings, so a change to either between preview and confirm is caught. Older Outlet Admin
 * apps send back whatever version they were given, so they get the same protection.
 */
export function pricingVersion(settingsVersion: string, outletVersion: string): string {
  return new Date(outletVersion) > new Date(settingsVersion) ? outletVersion : settingsVersion;
}

/** Discount before any birthday bonus. The first-time discount follows the partner's classification. */
export function discountPercentageFor(
  discounts: OutletEffectiveDiscounts,
  qrType: QRCode['type'],
  isFirstTime: boolean,
  category: PartnerCategory = 'NON_ACHARIYA'
): number {
  if (qrType === 'REFERRAL') return discounts.referralDiscount;
  if (!isFirstTime) return discounts.repeatDiscount;
  return category === 'ACHARIYA' ? discounts.achariyaFirstTimeDiscount : discounts.firstTimeDiscount;
}

/** The discount slab a bill uses: the referred guest's, the first bill's or the repeat bill's. */
export function discountSlabFor(
  qrType: QRCode['type'],
  isFirstTime: boolean
): 'referralDiscount' | 'firstTimeDiscount' | 'repeatDiscount' {
  if (qrType === 'REFERRAL') return 'referralDiscount';
  return isFirstTime ? 'firstTimeDiscount' : 'repeatDiscount';
}

/** A FIXED discount slab: the most ₹ off this kind of bill (one amount for every partner category). */
export function flatDiscountCapFor(flat: OutletFlatValues, qrType: QRCode['type'], isFirstTime: boolean): number {
  return flat[discountSlabFor(qrType, isFirstTime)];
}

/** The outlet's minimum bill applies: this bill gets no discount. */
export function isBelowMinimum(amount: Prisma.Decimal, minBillAmount: number): boolean {
  return minBillAmount > 0 && amount.lt(minBillAmount);
}

/** Referral points % (at this outlet) of the referring partner's classification. */
export function referralPointsPercentageFor(rewards: OutletEffectiveRewards, category: PartnerCategory): number {
  return category === 'ACHARIYA' ? rewards.achariyaReferralPointsPercentage : rewards.referralPointsPercentage;
}

const MAX_REDUCTION = new Decimal(MAX_BILL_REDUCTION_PERCENT);

/**
 * Total discount on a bill and what it is made of. Both extras apply only to the partner's
 * own (direct QR) bill:
 * - a waiting referral reward replaces the usual discount when it is the larger of the two
 *   (so it is never spent on a bill where it would not help);
 * - the birthday bonus is added on top.
 * The total never exceeds half the bill (MAX_BILL_REDUCTION_PERCENT), whatever the settings say,
 * so no bill comes to ₹0.
 */
export function discountWithBonus(
  discounts: OutletEffectiveDiscounts,
  qrType: QRCode['type'],
  isFirstTime: boolean,
  birthdayBonus: number,
  referralReward = 0,
  category: PartnerCategory = 'NON_ACHARIYA'
) {
  const isDirect = qrType === 'DEFAULT_DISCOUNT';
  const usual = new Decimal(discountPercentageFor(discounts, qrType, isFirstTime, category));
  const useReward = isDirect && usual.lt(referralReward);
  const base = Decimal.min(useReward ? new Decimal(referralReward) : usual, MAX_REDUCTION);
  const bonus = isDirect ? Decimal.max(0, Decimal.min(new Decimal(birthdayBonus), MAX_REDUCTION.minus(base))) : new Decimal(0);
  return {
    discountPercentage: base.plus(bonus).toNumber(),
    birthdayBonusPercentage: bonus.toNumber(),
    referralRewardPercentage: useReward ? base.toNumber() : 0,
  };
}

interface FlatDiscountResult {
  discountPercentage: number;
  birthdayBonusPercentage: number;
  referralRewardPercentage: number;
  /** The picked ₹ discount after the slab and half-bill caps (0 when the referral reward replaced it). */
  flatAmount: number;
  /** Total ₹ off the bill before the discounted amount is rounded to whole rupees. */
  discountRupees: Prisma.Decimal;
}

/**
 * The FIXED-outlet version of discountWithBonus, in rupees. The picked amount is held to the slab
 * (the full slab when none was picked) and to half the bill. The programme extras stay percentages
 * of the bill, on the partner's own (direct QR) bill only: a waiting referral reward replaces the
 * picked amount when it is worth more, and the birthday bonus is added on top. The total never
 * exceeds half the bill. The percentages returned are of the bill.
 */
export function flatDiscountWithBonus(
  amount: Prisma.Decimal,
  cap: number,
  picked: number | undefined,
  ctx: Pick<BillContext, 'qrType' | 'birthdayBonus' | 'referralReward'>
): FlatDiscountResult {
  const isDirect = ctx.qrType === 'DEFAULT_DISCOUNT';
  const half = amount.mul(MAX_REDUCTION).div(100);
  const pct = (rupees: Prisma.Decimal) =>
    amount.gt(0) ? rupees.div(amount).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber() : 0;
  const usual = Decimal.min(new Decimal(Math.max(0, picked ?? cap)), new Decimal(cap), half);
  const reward = amount.mul(ctx.referralReward).div(100);
  const useReward = isDirect && usual.lt(reward);
  const base = Decimal.min(useReward ? reward : usual, half);
  const bonus = isDirect
    ? Decimal.max(0, Decimal.min(amount.mul(ctx.birthdayBonus).div(100), half.minus(base)))
    : new Decimal(0);
  const total = base.plus(bonus);
  return {
    discountPercentage: pct(total),
    birthdayBonusPercentage: pct(bonus),
    referralRewardPercentage: useReward ? Decimal.min(new Decimal(ctx.referralReward), MAX_REDUCTION).toNumber() : 0,
    flatAmount: useReward ? 0 : usual.toNumber(),
    discountRupees: total,
  };
}

export interface BillContext {
  qrType: QRCode['type'];
  isFirstTime: boolean;
  /** Direct QR only: bonus the partner is entitled to today (0 when it is not their birthday). */
  birthdayBonus: number;
  /** Direct QR only: special discount of a referral reward the partner has waiting (0 when none). */
  referralReward: number;
  /** Referral only: the customer's mobile belongs to a registered partner. */
  customerIsPartner: boolean;
  /** Classification of the partner whose QR was scanned; Non-Achariya when omitted. */
  partnerCategory?: PartnerCategory;
  /** Referral only: the referring partner has no earlier referral bill at this outlet (first referral bonus). */
  firstReferralAtOutlet?: boolean;
}

const roundMoney = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Payable rounded off to whole rupees, half up (₹166.50 → ₹167, ₹166.49 → ₹166). */
const roundOffRupees = (d: Prisma.Decimal) => d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

/**
 * The outlet's service charge on an amount (the discounted amount; the bill on a redeem bill), to
 * the paisa: a % of it, or the fixed ₹ amount on every bill. 0 when the outlet has none.
 */
export function serviceChargeOn(
  amount: Prisma.Decimal,
  outlet: Pick<OutletBillTerms, 'serviceChargeType' | 'serviceChargeValue'>
): Prisma.Decimal {
  if (!(outlet.serviceChargeValue > 0)) return new Decimal(0);
  return outlet.serviceChargeType === 'FIXED'
    ? roundMoney(new Decimal(outlet.serviceChargeValue))
    : roundMoney(amount.mul(outlet.serviceChargeValue).div(100));
}

export interface AppliedCouponTerms {
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: number;
  updatedAt: string;
}

/**
 * Pure calculation of a bill from the saved settings and the outlet's terms (programme values,
 * no GST and no cash reward when no outlet is given).
 * taxable = bill − discount, in whole rupees; service charge = taxable × outlet % (or the outlet's
 * fixed ₹), to the paisa; GST = (taxable + service charge) × outlet GST %, to the paisa;
 * payable = taxable + service charge + GST, rounded off to whole rupees (the difference is the round-off).
 * points = base × percentage ÷ 100 × (ratio points ÷ ratio rupees), cash reward = base × percentage ÷ 100,
 * where base is the bill or the taxable amount according to settings.pointsBasis (never service charge or GST).
 * A partner's own first bill at an outlet (direct QR, first-time discount) earns no cashback: no
 * purchase points and no purchase cash reward, whatever the outlet's cashback. Repeat bills earn it.
 * When `appliedCoupon` is given, the coupon replaces the regular discount and zeroes all points and cashback.
 */
export function calculateBill(
  settings: ConfiguredProgramSettings,
  ctx: BillContext,
  billAmount: number,
  outlet: OutletBillTerms = programmeBillTerms(settings),
  /** FIXED outlets: the ₹ discount the Outlet Admin picked; undefined = the full slab. */
  flatDiscount?: number,
  /** Optional validated outlet coupon: replaces normal discounts and zeroes all rewards/points. */
  appliedCoupon?: AppliedCouponTerms
): BillCalculation {
  const category = ctx.partnerCategory ?? 'NON_ACHARIYA';
  const amount = new Decimal(billAmount).toDecimalPlaces(2);
  const isReferral = ctx.qrType === 'REFERRAL';
  const purchasePointsRecipient: PurchasePointsRecipient = !isReferral
    ? 'PARTNER'
    : ctx.customerIsPartner
      ? 'CUSTOMER_PARTNER'
      : 'CUSTOMER_PENDING';

  if (appliedCoupon) {
    const isCouponFixed = appliedCoupon.discountType === 'FIXED';
    const couponDiscountRupees = isCouponFixed
      ? Decimal.min(new Decimal(appliedCoupon.discountValue), amount)
      : amount.mul(appliedCoupon.discountValue).div(100);
    const taxableAmount = Decimal.max(0, amount.minus(couponDiscountRupees)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    const discountAmount = amount.minus(taxableAmount);
    const discountPercentage = isCouponFixed
      ? amount.gt(0)
        ? discountAmount.div(amount).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
        : 0
      : appliedCoupon.discountValue;
    const serviceChargeAmount = serviceChargeOn(taxableAmount, outlet);
    const gstAmount = roundMoney(taxableAmount.plus(serviceChargeAmount).mul(outlet.gstPercentage).div(100));
    const exactAmount = taxableAmount.plus(serviceChargeAmount).plus(gstAmount);
    const finalAmount = roundOffRupees(exactAmount);

    return {
      transactionType: isReferral ? 'REFERRAL' : 'DIRECT_PARTNER',
      isFirstTime: false,
      billAmount: amount.toNumber(),
      discountPercentage,
      discountType: appliedCoupon.discountType,
      flatDiscountCap: 0,
      flatDiscountAmount: isCouponFixed ? discountAmount.toNumber() : 0,
      belowMinimumBill: false,
      minBillAmount: 0,
      birthdayBonusPercentage: 0,
      referralRewardPercentage: 0,
      discountAmount: discountAmount.toNumber(),
      taxableAmount: taxableAmount.toNumber(),
      serviceChargeType: outlet.serviceChargeType,
      serviceChargeValue: outlet.serviceChargeValue,
      serviceChargeAmount: serviceChargeAmount.toNumber(),
      gstPercentage: outlet.gstPercentage,
      gstAmount: gstAmount.toNumber(),
      walletRedeemPoints: 0,
      walletRedeemAmount: 0,
      roundOffAmount: finalAmount.minus(exactAmount).toNumber(),
      finalAmount: finalAmount.toNumber(),
      partnerCategory: category,
      pointsBasis: settings.pointsBasis,
      pointsBaseAmount: 0,
      pointsRatio: { ...settings.pointsToRupees },
      purchasePointsPercentage: 0,
      purchasePoints: 0,
      purchasePointsRecipient,
      referralPointsPercentage: 0,
      referralPoints: 0,
      cashRewardPurchasePercentage: 0,
      cashRewardPurchaseAmount: 0,
      cashRewardReferralPercentage: 0,
      cashRewardReferralAmount: 0,
      firstReferralBonus: false,
      firstReferralBonusAmount: 0,
      couponCode: appliedCoupon.code,
      couponName: appliedCoupon.name,
      settingsVersion: pricingVersion(pricingVersion(settings.updatedAt, outlet.version), appliedCoupon.updatedAt),
      outletSettingsVersion: outlet.version,
    };
  }

  const discountType = outlet.types[discountSlabFor(ctx.qrType, ctx.isFirstTime)];
  // Under the outlet's minimum bill there is no discount at all (no birthday bonus, no referral reward used).
  const belowMinimumBill = isBelowMinimum(amount, outlet.minBillAmount);
  const isFixed = discountType === 'FIXED';
  const flatCap = isFixed ? flatDiscountCapFor(outlet.flat, ctx.qrType, ctx.isFirstTime) : 0;
  const flat = isFixed && !belowMinimumBill ? flatDiscountWithBonus(amount, flatCap, flatDiscount, ctx) : null;
  const { discountPercentage, birthdayBonusPercentage, referralRewardPercentage } = belowMinimumBill
    ? { discountPercentage: 0, birthdayBonusPercentage: 0, referralRewardPercentage: 0 }
    : (flat ??
      discountWithBonus(outlet.discounts, ctx.qrType, ctx.isFirstTime, ctx.birthdayBonus, ctx.referralReward, category));
  // The discounted amount is whole rupees, rounded half-up (₹330.70 → ₹331, ₹330.40 → ₹330);
  // the discount is what remains, so discount + taxable amount always equals the bill.
  const taxableAmount = (
    flat ? amount.minus(flat.discountRupees) : amount.minus(amount.mul(discountPercentage).div(100))
  ).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const discountAmount = amount.minus(taxableAmount);
  // The service charge is added to the discounted amount (a % of it, or the fixed ₹), then GST is
  // charged on both, to the paisa (₹90 + 10% service ₹9 = ₹99, 5% GST ₹4.95, payable ₹104).
  // With both 0 the payable is the whole-rupee discounted amount, exactly as before GST existed.
  const serviceChargeAmount = serviceChargeOn(taxableAmount, outlet);
  const gstAmount = roundMoney(taxableAmount.plus(serviceChargeAmount).mul(outlet.gstPercentage).div(100));
  // The payable is always rounded off to whole rupees (₹166.95 → ₹167, ₹166.40 → ₹166).
  const exactAmount = taxableAmount.plus(serviceChargeAmount).plus(gstAmount);
  const finalAmount = roundOffRupees(exactAmount);
  const rewards = outlet.rewards;

  const pointsBase = settings.pointsBasis === 'BILL_AMOUNT' ? amount : taxableAmount;
  const pointsPerRupee = new Decimal(settings.pointsToRupees.points).div(settings.pointsToRupees.rupees);
  /**
   * A reward slab on this bill, in rupees and as a % of the points base: a % of the base, or the
   * flat ₹ amount (never more than the base). The % of a flat reward is what the bill stores.
   */
  const reward = (given: boolean, type: DiscountType, percentage: number, flatRupees: number) => {
    if (!given) return { percentage: 0, rupees: new Decimal(0) };
    if (type !== 'FIXED') return { percentage, rupees: pointsBase.mul(percentage).div(100) };
    const rupees = Decimal.max(0, Decimal.min(new Decimal(flatRupees), pointsBase));
    const pct = pointsBase.gt(0) ? rupees.div(pointsBase).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber() : 0;
    return { percentage: pct, rupees };
  };
  const pointsOf = (r: { rupees: Prisma.Decimal }) => roundMoney(r.rupees.mul(pointsPerRupee));

  // The partner's own first bill here already gets the first-time discount: no cashback on it
  // (a first bill under the minimum gets no discount, so it does earn cashback).
  const cashbackAllowed = isReferral || !ctx.isFirstTime || belowMinimumBill;
  const types = outlet.types;
  const purchase = reward(cashbackAllowed, types.purchasePoints, rewards.purchasePointsPercentage, outlet.flat.purchasePoints);
  const referral = reward(isReferral, types.referralPoints, referralPointsPercentageFor(rewards, category), outlet.flat.referralPoints);
  const cashPurchase = reward(
    outlet.givesCashReward && cashbackAllowed,
    types.cashRewardPurchase,
    rewards.cashRewardPurchasePercentage,
    outlet.flat.cashRewardPurchase
  );
  // The referring partner's first referral bill here (not under the minimum bill) at an outlet with a
  // first referral bonus: their referral cash reward is the bonus ₹ plus the bonus % of the bill, in
  // place of the usual one, whether or not the outlet gives cash reward.
  const firstReferralBonus = isReferral && !!ctx.firstReferralAtOutlet && !belowMinimumBill && hasFirstReferralBonus(outlet);
  const cashReferral = firstReferralBonus
    ? {
        percentage: outlet.firstReferralBonus.percentage,
        rupees: new Decimal(outlet.firstReferralBonus.amount).plus(amount.mul(outlet.firstReferralBonus.percentage).div(100)),
      }
    : reward(
        outlet.givesCashReward && isReferral,
        types.cashRewardReferral,
        rewards.cashRewardReferralPercentage,
        outlet.flat.cashRewardReferral
      );

  return {
    transactionType: isReferral ? 'REFERRAL' : 'DIRECT_PARTNER',
    isFirstTime: ctx.isFirstTime,
    billAmount: amount.toNumber(),
    discountPercentage,
    discountType,
    flatDiscountCap: flatCap,
    flatDiscountAmount: flat?.flatAmount ?? 0,
    belowMinimumBill,
    minBillAmount: outlet.minBillAmount,
    birthdayBonusPercentage,
    referralRewardPercentage,
    discountAmount: discountAmount.toNumber(),
    taxableAmount: taxableAmount.toNumber(),
    serviceChargeType: outlet.serviceChargeType,
    serviceChargeValue: outlet.serviceChargeValue,
    serviceChargeAmount: serviceChargeAmount.toNumber(),
    gstPercentage: outlet.gstPercentage,
    gstAmount: gstAmount.toNumber(),
    walletRedeemPoints: 0,
    walletRedeemAmount: 0,
    roundOffAmount: finalAmount.minus(exactAmount).toNumber(),
    finalAmount: finalAmount.toNumber(),
    partnerCategory: category,
    pointsBasis: settings.pointsBasis,
    pointsBaseAmount: pointsBase.toNumber(),
    pointsRatio: { ...settings.pointsToRupees },
    purchasePointsPercentage: purchase.percentage,
    purchasePoints: pointsOf(purchase).toNumber(),
    purchasePointsRecipient,
    referralPointsPercentage: referral.percentage,
    referralPoints: pointsOf(referral).toNumber(),
    cashRewardPurchasePercentage: cashPurchase.percentage,
    cashRewardPurchaseAmount: roundMoney(cashPurchase.rupees).toNumber(),
    cashRewardReferralPercentage: cashReferral.percentage,
    cashRewardReferralAmount: roundMoney(cashReferral.rupees).toNumber(),
    firstReferralBonus,
    firstReferralBonusAmount: firstReferralBonus ? outlet.firstReferralBonus.amount : 0,
    couponCode: null,
    couponName: null,
    settingsVersion: pricingVersion(settings.updatedAt, outlet.version),
    outletSettingsVersion: outlet.version,
  };
}

/**
 * The most the wallet may pay of a bill at the outlet (its maximum wallet redemption), to the paisa:
 * a % of the bill, or the flat ₹ amount but never more than the bill.
 */
export function walletRedeemCapOn(amount: Prisma.Decimal, cap: OutletBillTerms['walletRedeemCap']): Prisma.Decimal {
  const value = Decimal.max(0, new Decimal(cap.value));
  const rupees = cap.type === 'FIXED' ? Decimal.min(value, amount) : amount.mul(Decimal.min(value, 100)).div(100);
  return Decimal.max(0, rupees).toDecimalPlaces(2, Decimal.ROUND_DOWN);
}

/**
 * Pure calculation of a redeem bill (WALLET_REDEEM): no discount and no rewards. The service charge
 * and GST are added to the bill as usual (GST on the bill plus the service charge); the wallet then
 * pays up to the outlet's maximum wallet redemption (a % of the bill, half by default, or a flat ₹),
 * never more than the redeem QR is worth or the live balance. The customer pays the rest.
 * Whatever the QR was worth beyond that is never taken, so it simply stays in the wallet.
 * `requestedRupees` (old Outlet Admin apps, which ask for an amount) caps the wallet part further.
 */
export function calculateRedeemBill(
  settings: ConfiguredProgramSettings,
  wallet: {
    qrMaxPoints: Prisma.Decimal;
    balancePoints: Prisma.Decimal;
    partnerCategory: PartnerCategory;
    requestedRupees?: Prisma.Decimal;
  },
  billAmount: number,
  outlet: OutletBillTerms
): BillCalculation {
  const ratio = settings.pointsToRupees;
  const amount = new Decimal(billAmount).toDecimalPlaces(2);
  const serviceChargeAmount = serviceChargeOn(amount, outlet);
  const gstAmount = roundMoney(amount.plus(serviceChargeAmount).mul(outlet.gstPercentage).div(100));
  const usablePoints = Decimal.max(0, Decimal.min(wallet.qrMaxPoints, wallet.balancePoints));
  const billCap = walletRedeemCapOn(amount, outlet.walletRedeemCap);
  const rupees = Decimal.min(rupeeValueOf(usablePoints, ratio), billCap, wallet.requestedRupees ?? billCap);
  // Rupees were rounded down from the points, so this never needs more points than are usable.
  const points = Decimal.min(
    rupees.mul(ratio.points).div(ratio.rupees).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    usablePoints
  );

  // The customer pays the rest, rounded off to whole rupees like every bill.
  const exactAmount = amount.plus(serviceChargeAmount).plus(gstAmount).minus(rupees);

  return {
    transactionType: 'WALLET_REDEEM',
    isFirstTime: false,
    billAmount: amount.toNumber(),
    discountPercentage: 0,
    discountType: 'PERCENTAGE',
    flatDiscountCap: 0,
    flatDiscountAmount: 0,
    belowMinimumBill: false,
    minBillAmount: 0,
    birthdayBonusPercentage: 0,
    referralRewardPercentage: 0,
    discountAmount: 0,
    taxableAmount: amount.toNumber(),
    serviceChargeType: outlet.serviceChargeType,
    serviceChargeValue: outlet.serviceChargeValue,
    serviceChargeAmount: serviceChargeAmount.toNumber(),
    gstPercentage: outlet.gstPercentage,
    gstAmount: gstAmount.toNumber(),
    walletRedeemPoints: points.toNumber(),
    walletRedeemAmount: rupees.toNumber(),
    roundOffAmount: roundOffRupees(exactAmount).minus(exactAmount).toNumber(),
    finalAmount: roundOffRupees(exactAmount).toNumber(),
    partnerCategory: wallet.partnerCategory,
    pointsBasis: settings.pointsBasis,
    pointsBaseAmount: 0,
    pointsRatio: { ...ratio },
    purchasePointsPercentage: 0,
    purchasePoints: 0,
    purchasePointsRecipient: 'PARTNER',
    referralPointsPercentage: 0,
    referralPoints: 0,
    cashRewardPurchasePercentage: 0,
    cashRewardPurchaseAmount: 0,
    cashRewardReferralPercentage: 0,
    cashRewardReferralAmount: 0,
    walletRedeemCapType: outlet.walletRedeemCap.type,
    walletRedeemCapValue: outlet.walletRedeemCap.value,
    settingsVersion: pricingVersion(settings.updatedAt, outlet.version),
    outletSettingsVersion: outlet.version,
  };
}

function assertCustomerMatchesQr(qr: ResolvedQr, customer: ReferredCustomerInput | undefined) {
  if (qr.type === 'REFERRAL') {
    if (!customer) {
      throw new HttpError(400, 'Referred customer details are required for a referral bill', 'CUSTOMER_REQUIRED');
    }
    if (customer.mobile === qr.partner.mobile) {
      throw new HttpError(422, 'A partner cannot use their own referral QR code', 'SELF_REFERRAL');
    }
  } else if (customer) {
    throw new HttpError(400, 'Customer details apply only to referral QR codes', 'CUSTOMER_NOT_ALLOWED');
  }
}

/** Partner registered with the referred customer's mobile, if any. */
async function partnerIdForMobile(db: Db, mobile: string): Promise<string | null> {
  const partner = await db.partner.findUnique({
    where: { mobile },
    select: { id: true },
  });
  return partner?.id ?? null;
}

/**
 * The referring partner has no earlier referral bill at this outlet (bills under the minimum bill
 * do not count): this bill can get the outlet's first referral bonus.
 */
async function isFirstReferralAtOutlet(db: Db, referrerPartnerId: string, outletId: string) {
  return (
    (await db.bill.count({
      where: { referrerPartnerId, outletId, transactionType: 'REFERRAL', belowMinimumBill: false, couponCode: null },
    })) === 0
  );
}

/** Special discount of the referral reward the partner has earned and not yet used; 0 when none. */
async function waitingReferralReward(db: Db, settings: ConfiguredProgramSettings, partnerId: string): Promise<number> {
  const { rewardAvailable } = await referralProgress(db, partnerId, settings.referralRewardGoal);
  return rewardAvailable ? settings.referralRewardDiscount : 0;
}

async function buildContext(
  db: Db,
  settings: ConfiguredProgramSettings,
  qr: ResolvedQr,
  customer: ReferredCustomerInput | undefined,
  outletId: string
) {
  const isDirect = qr.type === 'DEFAULT_DISCOUNT';
  const customerPartnerId = !isDirect && customer ? await partnerIdForMobile(db, customer.mobile) : null;
  const ctx: BillContext = {
    qrType: qr.type,
    partnerCategory: qr.partner.category,
    birthdayBonus: isDirect ? birthdayBonusFor(settings, qr.partner) : 0,
    referralReward: isDirect ? await waitingReferralReward(db, settings, qr.partner.id) : 0,
    isFirstTime: isDirect
      ? await isFirstTimeDirect(db, qr.partner, settings.firstTimeValidityDays, outletId)
      : await isFirstTimeCustomer(db, customer!.mobile, outletId),
    customerIsPartner: customerPartnerId !== null,
    firstReferralAtOutlet: isDirect ? false : await isFirstReferralAtOutlet(db, qr.partner.id, outletId),
  };
  return { ctx, customerPartnerId };
}

// ============================================================================
// Scan, lookup, preview and create
// ============================================================================

export async function scanQr(outlet: OutletRow, rawValue: string): Promise<ScanResult> {
  assertOutletCanTransact(outlet);
  const settings = await requireConfiguredSettings();
  const qr = await resolveQr(prisma, rawValue);
  const isDirect = qr.type === 'DEFAULT_DISCOUNT';
  const terms = outletBillTerms(settings, outlet);

  // The referral discount does not depend on first-time status; first-time status of a referred
  // customer is unknown until their mobile is entered.
  const isFirstTime = isDirect ? await isFirstTimeDirect(prisma, qr.partner, settings.firstTimeValidityDays, outlet.id) : null;
  const discountType = terms.types[discountSlabFor(qr.type, isFirstTime ?? false)];
  const isFixed = discountType === 'FIXED';
  const discount = discountWithBonus(
    terms.discounts,
    qr.type,
    isFirstTime ?? false,
    isDirect ? birthdayBonusFor(settings, qr.partner) : 0,
    isDirect ? await waitingReferralReward(prisma, settings, qr.partner.id) : 0,
    qr.partner.category
  );
  // A FIXED outlet's discount is the ₹ amount picked at billing: the % basis shows only the extras.
  const basis = isFixed
    ? {
        discountPercentage: discount.birthdayBonusPercentage + discount.referralRewardPercentage,
        birthdayBonusPercentage: discount.birthdayBonusPercentage,
        referralRewardPercentage: discount.referralRewardPercentage,
      }
    : discount;

  return {
    qrType: qr.type,
    transactionType: transactionTypeFor(qr),
    partner: {
      id: qr.partner.id,
      partnerCode: qr.partner.partnerCode,
      name: qr.partner.name,
      mobile: qr.partner.mobile,
      email: qr.partner.email,
    },
    discount: { isFirstTime, ...basis },
    gstPercentage: terms.gstPercentage,
    serviceChargeType: terms.serviceChargeType,
    serviceChargeValue: terms.serviceChargeValue,
    givesCashReward: terms.givesCashReward,
    discountType,
    flatDiscountCap: isFixed ? flatDiscountCapFor(terms.flat, qr.type, isFirstTime ?? false) : 0,
    minBillAmount: terms.minBillAmount,
    settingsVersion: pricingVersion(settings.updatedAt, terms.version),
  };
}

/** Prefill for the referral customer form: a known customer, or a registered partner with that mobile. */
export async function lookupCustomer(mobile: string): Promise<CustomerLookup | null> {
  const [customer, partner] = await Promise.all([
    prisma.customer.findUnique({
      where: { mobile },
      select: { name: true, email: true },
    }),
    prisma.partner.findUnique({
      where: { mobile },
      select: { name: true, email: true },
    }),
  ]);
  const source = customer ?? partner;
  if (!source) return null;
  return {
    mobile,
    name: source.name,
    email: source.email ?? partner?.email ?? null,
    isPartner: partner !== null,
  };
}

function appliedCouponTerms(resolved: ResolvedCoupon): AppliedCouponTerms {
  return {
    code: resolved.code,
    name: resolved.coupon.name,
    discountType: resolved.coupon.discountType,
    discountValue: resolved.coupon.discountValue.toNumber(),
    updatedAt: resolved.coupon.updatedAt.toISOString(),
  };
}

export async function previewBill(
  outlet: OutletRow,
  input: {
    qrCode: string;
    billAmount: number;
    customer?: ReferredCustomerInput;
    flatDiscount?: number;
    couponCode?: string;
  }
): Promise<BillCalculation> {
  assertOutletCanTransact(outlet);
  const settings = await requireConfiguredSettings();
  const qr = await resolveQr(prisma, input.qrCode);
  assertCustomerMatchesQr(qr, input.customer);
  const resolvedCoupon = input.couponCode
    ? await resolveCouponForBill(prisma, outlet.id, input.couponCode, input.billAmount)
    : undefined;
  const { ctx } = await buildContext(prisma, settings, qr, input.customer, outlet.id);
  const calc = calculateBill(
    settings,
    ctx,
    input.billAmount,
    outletBillTerms(settings, outlet),
    input.flatDiscount,
    resolvedCoupon ? appliedCouponTerms(resolvedCoupon) : undefined
  );
  const mobile = input.customer?.mobile ?? qr.partner!.mobile;
  return { ...calc, otherProgrammeBill: await checkOtherProgramme(prisma, 'LMW', outlet.id, mobile, input.billAmount) };
}

const partnerSelect = {
  id: true,
  name: true,
  mobile: true,
  email: true,
  partnerCode: true,
} as const;

export const billInclude = {
  outlet: { select: { id: true, name: true } },
  qrCode: { select: { type: true } },
  partner: { select: partnerSelect },
  referrerPartner: { select: partnerSelect },
  customer: {
    select: {
      id: true,
      name: true,
      mobile: true,
      email: true,
      partnerId: true,
    },
  },
  coupon: { select: { id: true, name: true } },
  pointEntries: { select: { type: true, partnerId: true } },
} satisfies Prisma.BillInclude;

export type BillWithRelations = Prisma.BillGetPayload<{
  include: typeof billInclude;
}>;

function purchaseRecipientOf(bill: BillWithRelations): PurchasePointsRecipient {
  if (bill.transactionType === 'DIRECT_PARTNER') return 'PARTNER';
  const entry = bill.pointEntries.find((e) => e.type === 'PURCHASE');
  const credited = entry ? entry.partnerId !== null : bill.customer?.partnerId != null;
  return credited ? 'CUSTOMER_PARTNER' : 'CUSTOMER_PENDING';
}

/** Amount after discount, before GST. Bills from before GST stored only the payable, which is the same amount. */
export function taxableAmountOf(bill: Pick<BillWithRelations, 'taxableAmount' | 'finalAmount'>): Prisma.Decimal {
  return bill.taxableAmount ?? bill.finalAmount;
}

/** What the bill's round-off added (or took off): payable − (taxable + service charge + GST − wallet). 0 on bills from before round-off. */
export function roundOffOf(
  bill: Pick<BillWithRelations, 'taxableAmount' | 'finalAmount' | 'serviceChargeAmount' | 'gstAmount' | 'walletRedeemAmount'>
): Prisma.Decimal {
  return bill.finalAmount.minus(
    taxableAmountOf(bill).plus(bill.serviceChargeAmount).plus(bill.gstAmount).minus(bill.walletRedeemAmount)
  );
}

/** A cash reward a bill credited (in rupees), for its notifications. */
export interface CashRewardCredit {
  type: 'PURCHASE' | 'REFERRAL';
  amount: number;
  partnerId: string | null;
}

export function serializeBill(bill: BillWithRelations): BillRecord {
  const person = (p: BillWithRelations['partner']) =>
    p ? { id: p.id, name: p.name, mobile: p.mobile, partnerCode: p.partnerCode } : null;
  return {
    id: bill.id,
    billNumber: bill.billNumber,
    qrType: bill.qrCode?.type ?? null,
    transactionType: bill.transactionType,
    isFirstTime: bill.isFirstTime,
    billAmount: bill.billAmount.toNumber(),
    discountPercentage: bill.discountPercentage.toNumber(),
    discountType: bill.discountType,
    birthdayBonusPercentage: bill.birthdayBonusPercentage.toNumber(),
    referralRewardPercentage: bill.referralRewardPercentage.toNumber(),
    discountAmount: bill.discountAmount.toNumber(),
    taxableAmount: taxableAmountOf(bill).toNumber(),
    serviceChargeType: bill.serviceChargeType,
    serviceChargeValue: bill.serviceChargeValue.toNumber(),
    serviceChargeAmount: bill.serviceChargeAmount.toNumber(),
    gstPercentage: bill.gstPercentage.toNumber(),
    gstAmount: bill.gstAmount.toNumber(),
    walletRedeemPoints: bill.walletRedeemPoints.toNumber(),
    walletRedeemAmount: bill.walletRedeemAmount.toNumber(),
    roundOffAmount: roundOffOf(bill).toNumber(),
    finalAmount: bill.finalAmount.toNumber(),
    partnerCategory: bill.partnerCategory,
    pointsBasis: bill.pointsBasis,
    pointsBaseAmount: (bill.pointsBasis === 'BILL_AMOUNT' ? bill.billAmount : taxableAmountOf(bill)).toNumber(),
    pointsRatio: {
      points: bill.pointsRatioPoints.toNumber(),
      rupees: bill.pointsRatioRupees.toNumber(),
    },
    purchasePointsPercentage: bill.purchasePointsPercentage.toNumber(),
    purchasePoints: bill.purchasePoints.toNumber(),
    purchasePointsRecipient: purchaseRecipientOf(bill),
    referralPointsPercentage: bill.referralPointsPercentage.toNumber(),
    referralPoints: bill.referralPoints.toNumber(),
    cashRewardPurchasePercentage: bill.cashRewardPurchasePercentage.toNumber(),
    cashRewardPurchaseAmount: bill.cashRewardPurchaseAmount.toNumber(),
    cashRewardReferralPercentage: bill.cashRewardReferralPercentage.toNumber(),
    cashRewardReferralAmount: bill.cashRewardReferralAmount.toNumber(),
    firstReferralBonus: bill.firstReferralBonus,
    firstReferralBonusAmount: bill.firstReferralBonusAmount.toNumber(),
    couponCode: bill.couponCode ?? null,
    couponName: bill.coupon?.name ?? null,
    settingsVersion: bill.settingsVersion?.toISOString() ?? null,
    outletSettingsVersion: bill.outletSettingsVersion?.toISOString() ?? null,
    createdAt: bill.createdAt.toISOString(),
    outlet: bill.outlet,
    partner: person(bill.partner),
    referrerPartner: person(bill.referrerPartner),
    customer: bill.customer
      ? {
          id: bill.customer.id,
          name: bill.customer.name,
          mobile: bill.customer.mobile,
          email: bill.customer.email,
        }
      : null,
    notification: {
      status: bill.notificationStatus,
      channel: bill.notificationChannel === 'WHATSAPP' ? 'whatsapp' : bill.notificationChannel === 'EMAIL' ? 'email' : null,
      recipient: bill.notificationRecipient,
      error: bill.notificationError,
      attempts: bill.notificationAttempts,
      sentAt: bill.notificationSentAt?.toISOString() ?? null,
    },
  };
}

/** Window in which an identical bill (same outlet, QR, amount, customer) is treated as a duplicate submission. */
const DUPLICATE_WINDOW_MS = 60_000;

function generateBillNumber() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `LMW-B-${ymd}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function createBill(
  outlet: OutletRow,
  adminId: string,
  input: {
    qrCode: string;
    billAmount: number;
    customer?: ReferredCustomerInput;
    idempotencyKey: string;
    settingsVersion?: string;
    flatDiscount?: number;
    couponCode?: string;
  }
): Promise<{ bill: BillRecord; replayed: boolean }> {
  const normalizedCoupon = input.couponCode?.trim().toUpperCase() || null;
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Re-read the outlet inside the transaction so a just-deactivated outlet cannot bill.
        const currentOutlet = await tx.outlet.findUniqueOrThrow({
          where: { id: outlet.id },
        });
        assertOutletCanTransact(currentOutlet);

        const qr = await resolveQr(tx, input.qrCode);
        assertCustomerMatchesQr(qr, input.customer);

        // Serialize concurrent bills for the same QR (and referred customer / coupon) so that
        // idempotency, duplicate detection, unique coupon redemption and first-time status cannot race.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bill:qr:${qr.id}`}))`;
        if (input.customer) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bill:cust:${input.customer.mobile}`}))`;
        }
        if (normalizedCoupon) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bill:coupon:${outlet.id}:${normalizedCoupon}`}))`;
        }

        const replay = await tx.bill.findUnique({
          where: {
            outletId_idempotencyKey: {
              outletId: outlet.id,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: billInclude,
        });
        if (replay) {
          const sameRequest =
            replay.qrCodeId === qr.id &&
            replay.billAmount.equals(new Decimal(input.billAmount).toDecimalPlaces(2)) &&
            (replay.customer?.mobile ?? null) === (input.customer?.mobile ?? null) &&
            (replay.couponCode ?? null) === normalizedCoupon;
          if (!sameRequest) {
            throw new HttpError(409, 'This request key was already used for a different bill', 'IDEMPOTENCY_CONFLICT');
          }
          return { bill: serializeBill(replay), replayed: true };
        }

        const resolvedCoupon = normalizedCoupon
          ? await resolveCouponForBill(tx, outlet.id, normalizedCoupon, input.billAmount)
          : undefined;

        const duplicate = await tx.bill.findFirst({
          where: {
            outletId: outlet.id,
            qrCodeId: qr.id,
            billAmount: new Decimal(input.billAmount).toDecimalPlaces(2),
            customer: input.customer ? { mobile: input.customer.mobile } : undefined,
            couponCode: normalizedCoupon,
            createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
          },
          select: { billNumber: true },
        });
        if (duplicate) {
          throw new HttpError(
            409,
            `An identical bill (${duplicate.billNumber}) was completed moments ago`,
            'DUPLICATE_BILL'
          );
        }
        // The same meal must not also be a merchant referral bill.
        const billedMobile = input.customer?.mobile ?? qr.partner!.mobile;
        await lockPersonAtOutlet(tx, outlet.id, billedMobile);
        await checkOtherProgramme(tx, 'LMW', outlet.id, billedMobile, input.billAmount);

        // Settings and the outlet's offers are read inside the transaction; this bill is calculated
        // and stored with exactly these values.
        const settings = await requireConfiguredSettings(tx);
        // Calculate before creating the customer so first-time status reflects prior bills only.
        const { ctx, customerPartnerId } = await buildContext(tx, settings, qr, input.customer, outlet.id);
        const calc = calculateBill(
          settings,
          ctx,
          input.billAmount,
          outletBillTerms(settings, currentOutlet),
          input.flatDiscount,
          resolvedCoupon ? appliedCouponTerms(resolvedCoupon) : undefined
        );

        if (input.settingsVersion && input.settingsVersion !== calc.settingsVersion) {
          throw new HttpError(
            409,
            "Programme settings or this outlet's offers were updated. Please review the updated amounts and confirm again.",
            'SETTINGS_CHANGED',
            { calculation: calc }
          );
        }

        let customerId: string | null = null;
        if (input.customer) {
          const customer = await tx.customer.upsert({
            where: { mobile: input.customer.mobile },
            create: {
              mobile: input.customer.mobile,
              name: input.customer.name,
              email: input.customer.email ?? null,
              partnerId: customerPartnerId,
            },
            update: {
              name: input.customer.name,
              ...(input.customer.email ? { email: input.customer.email } : {}),
              ...(customerPartnerId ? { partnerId: customerPartnerId } : {}),
            },
          });
          customerId = customer.id;
        }

        const isDirect = qr.type === 'DEFAULT_DISCOUNT';
        const created = await tx.bill.create({
          data: {
            billNumber: generateBillNumber(),
            outletId: outlet.id,
            qrCodeId: qr.id,
            transactionType: calc.transactionType,
            partnerId: isDirect ? qr.partner.id : null,
            referrerPartnerId: isDirect ? null : qr.partner.id,
            customerId,
            isFirstTime: calc.isFirstTime,
            billAmount: calc.billAmount,
            discountPercentage: calc.discountPercentage,
            discountType: calc.discountType,
            belowMinimumBill: calc.belowMinimumBill ?? false,
            birthdayBonusPercentage: calc.birthdayBonusPercentage,
            // Using the reward takes one goal's worth of referrals off the partner's progress.
            referralRewardPercentage: calc.referralRewardPercentage,
            referralRewardReferrals: calc.referralRewardPercentage > 0 ? settings.referralRewardGoal : 0,
            discountAmount: calc.discountAmount,
            taxableAmount: calc.taxableAmount,
            serviceChargeType: calc.serviceChargeType,
            serviceChargeValue: calc.serviceChargeValue,
            serviceChargeAmount: calc.serviceChargeAmount,
            gstPercentage: calc.gstPercentage,
            gstAmount: calc.gstAmount,
            finalAmount: calc.finalAmount,
            settingsVersion: new Date(settings.updatedAt),
            outletSettingsVersion: new Date(calc.outletSettingsVersion),
            partnerCategory: calc.partnerCategory,
            purchasePointsPercentage: calc.purchasePointsPercentage,
            referralPointsPercentage: calc.referralPointsPercentage,
            pointsRatioPoints: calc.pointsRatio.points,
            pointsRatioRupees: calc.pointsRatio.rupees,
            pointsBasis: calc.pointsBasis,
            purchasePoints: calc.purchasePoints,
            referralPoints: calc.referralPoints,
            cashRewardPurchasePercentage: calc.cashRewardPurchasePercentage,
            cashRewardPurchaseAmount: calc.cashRewardPurchaseAmount,
            cashRewardReferralPercentage: calc.cashRewardReferralPercentage,
            cashRewardReferralAmount: calc.cashRewardReferralAmount,
            firstReferralBonus: calc.firstReferralBonus ?? false,
            firstReferralBonusAmount: calc.firstReferralBonusAmount ?? 0,
            couponId: resolvedCoupon?.coupon.id ?? null,
            couponCode: resolvedCoupon?.code ?? null,
            notificationStatus: 'PENDING',
            idempotencyKey: input.idempotencyKey,
            createdByAdminId: adminId,
          },
        });

        // Mark a unique coupon code as redeemed atomically with the bill.
        if (resolvedCoupon?.couponCodeRow) {
          await tx.couponCode.update({
            where: { id: resolvedCoupon.couponCodeRow.id },
            data: { redeemedAt: new Date(), billId: created.id },
          });
        }

        // Points ledger: credited in the same transaction as the bill.
        const entries: Prisma.PointsEntryCreateManyInput[] = [];
        if (calc.purchasePoints > 0) {
          entries.push(
            isDirect
              ? {
                  type: 'PURCHASE',
                  points: calc.purchasePoints,
                  billId: created.id,
                  partnerId: qr.partner.id,
                  expiresAt: pointsExpiry(settings.purchasePointsValidityDays),
                }
              : {
                  type: 'PURCHASE',
                  points: calc.purchasePoints,
                  billId: created.id,
                  customerId,
                  partnerId: customerPartnerId,
                  expiresAt: pointsExpiry(settings.purchasePointsValidityDays),
                }
          );
        }
        if (calc.referralPoints > 0) {
          entries.push({
            type: 'REFERRAL',
            points: calc.referralPoints,
            billId: created.id,
            partnerId: qr.partner.id,
            expiresAt: pointsExpiry(settings.referralPointsValidityDays),
          });
        }
        if (entries.length) await tx.pointsEntry.createMany({ data: entries });

        // Cash reward, same transaction, into the same wallet: credited as points at the ratio
        // (the bill keeps the rupee amounts). The purchase reward follows the purchase points (held
        // for an unregistered customer), the referral reward goes to the referring partner.
        // It never expires, as the cash reward never did.
        const cashEntries: CashRewardCredit[] = [];
        const pointsPerRupee = new Decimal(calc.pointsRatio.points).div(calc.pointsRatio.rupees);
        const asPoints = (rupees: number) => roundMoney(new Decimal(rupees).mul(pointsPerRupee));
        const cashbackEntries: Prisma.PointsEntryCreateManyInput[] = [];
        if (calc.cashRewardPurchaseAmount > 0) {
          const partnerId = isDirect ? qr.partner.id : customerPartnerId;
          cashEntries.push({ type: 'PURCHASE', amount: calc.cashRewardPurchaseAmount, partnerId });
          cashbackEntries.push({
            type: 'CASHBACK_PURCHASE',
            points: asPoints(calc.cashRewardPurchaseAmount),
            billId: created.id,
            partnerId,
            customerId: isDirect ? null : customerId,
          });
        }
        if (calc.cashRewardReferralAmount > 0) {
          cashEntries.push({ type: 'REFERRAL', amount: calc.cashRewardReferralAmount, partnerId: qr.partner.id });
          cashbackEntries.push({
            type: 'CASHBACK_REFERRAL',
            points: asPoints(calc.cashRewardReferralAmount),
            billId: created.id,
            partnerId: qr.partner.id,
          });
        }
        if (cashbackEntries.length) await tx.pointsEntry.createMany({ data: cashbackEntries });

        // Activity feed (pushed after commit): the purchaser's receipt when they are a registered
        // partner, and what the bill credited to the referring partner.
        const notifications = billNotificationRows({
          billId: created.id,
          billNumber: created.billNumber,
          outletName: currentOutlet.name,
          customerName: input.customer?.name ?? null,
          purchaserPartnerId: isDirect ? qr.partner.id : customerPartnerId,
          calc,
          entries,
          cashEntries,
        });
        // This referral completed the goal: tell the partner their special discount is waiting.
        // (Referral bills of one QR are serialized above, so the goal is crossed exactly once.)
        // Coupon bills do not earn any referral rewards or count toward the referral goal.
        if (!isDirect && !resolvedCoupon) {
          const progress = await referralProgress(tx, qr.partner.id, settings.referralRewardGoal);
          if (progress.successful === settings.referralRewardGoal) {
            notifications.push(
              referralRewardNotificationRow({
                partnerId: qr.partner.id,
                billId: created.id,
                goal: settings.referralRewardGoal,
                discount: settings.referralRewardDiscount,
              })
            );
          }
        }
        if (notifications.length) await tx.notification.createMany({ data: notifications });

        const bill = await tx.bill.findUniqueOrThrow({
          where: { id: created.id },
          include: billInclude,
        });
        return { bill: serializeBill(bill), replayed: false };
      },
      { maxWait: 10_000, timeout: 20_000 }
    );
  } catch (error) {
    // A concurrent request with the same idempotency key won the insert: replay it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.bill.findUnique({
        where: {
          outletId_idempotencyKey: {
            outletId: outlet.id,
            idempotencyKey: input.idempotencyKey,
          },
        },
        include: billInclude,
      });
      if (existing) return { bill: serializeBill(existing), replayed: true };
    }
    throw error;
  }
}

export type BillHistoryRange = 'today' | 'all';

export function startOfTodayIst() {
  // Outlets operate in India; "today" is the IST calendar day.
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  return new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - istOffsetMs);
}

export async function listOutletBills(outletId: string, page: number, limit: number, range: BillHistoryRange = 'all') {
  const where: Prisma.BillWhereInput = {
    outletId,
    ...(range === 'today' ? { createdAt: { gte: startOfTodayIst() } } : {}),
  };
  const [total, bills, sums] = await prisma.$transaction([
    prisma.bill.count({ where }),
    prisma.bill.findMany({
      where,
      include: billInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.bill.aggregate({
      where,
      _sum: {
        billAmount: true,
        discountAmount: true,
        gstAmount: true,
        finalAmount: true,
        purchasePoints: true,
        referralPoints: true,
        cashRewardPurchaseAmount: true,
        cashRewardReferralAmount: true,
      },
    }),
  ]);
  const n = (d: Prisma.Decimal | null) => d?.toNumber() ?? 0;
  return {
    total,
    bills: bills.map(serializeBill),
    summary: {
      billCount: total,
      billAmount: n(sums._sum.billAmount),
      discountAmount: n(sums._sum.discountAmount),
      gstAmount: n(sums._sum.gstAmount),
      finalAmount: n(sums._sum.finalAmount),
      purchasePoints: n(sums._sum.purchasePoints),
      referralPoints: n(sums._sum.referralPoints),
      cashReward: new Decimal(sums._sum.cashRewardPurchaseAmount ?? 0).plus(sums._sum.cashRewardReferralAmount ?? 0).toNumber(),
    },
  };
}

export async function getOutletBill(outletId: string, billId: string) {
  const bill = await prisma.bill.findFirst({
    where: { id: billId, outletId },
    include: billInclude,
  });
  if (!bill) throw new HttpError(404, 'Bill not found', 'BILL_NOT_FOUND');
  return bill;
}
