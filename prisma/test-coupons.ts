/**
 * LOT MORE WINS — OUTLET COUPONS (pure validation & billing calculation tests, no DB needed)
 *
 *   pnpm exec tsx prisma/test-coupons.ts
 */
import { couponCreateSchema, couponUpdateSchema, couponValidateSchema } from '../packages/validation/src';
import type { ConfiguredProgramSettings } from '../apps/web/lib/settings';
import {
  calculateBill,
  programmeBillTerms,
  type AppliedCouponTerms,
  type BillContext,
  type OutletBillTerms,
} from '../apps/web/lib/billing';
import { formatSerialCode, isCouponExpired, parseDateOnly } from '../apps/web/lib/coupons';

let failed = 0;
function assert(condition: boolean, name: string, details?: unknown) {
  if (condition) console.log(`  PASS: ${name}`);
  else {
    failed++;
    console.error(`  FAIL: ${name}`, details ?? '');
  }
}

console.log('\n1. Coupon creation & update validation');

const validSingle = couponCreateSchema.safeParse({
  name: 'Welcome Offer',
  type: 'SINGLE',
  code: 'lmw-welcome10',
  discountType: 'PERCENTAGE',
  discountValue: 15,
  minBillAmount: 500,
  validTill: '2026-12-31',
});
assert(validSingle.success && validSingle.data.code === 'LMW-WELCOME10', 'single coupon normalizes code to uppercase', validSingle);

const validSerial = couponCreateSchema.safeParse({
  name: 'Health Camp Batch',
  type: 'UNIQUE_SERIAL',
  tag: 'hel',
  serialStart: 1,
  serialEnd: 150,
  serialWidth: 3,
  discountType: 'FIXED',
  discountValue: 200,
  minBillAmount: 1000,
  validTill: '2026-12-31',
});
assert(validSerial.success && validSerial.data.tag === 'HEL', 'unique serial range validates cleanly', validSerial);
assert(formatSerialCode('HEL', 1, 3) === 'LMW-HEL-001', 'formats LMW-HEL-001');
assert(formatSerialCode('HEL', 150, 3) === 'LMW-HEL-150', 'formats LMW-HEL-150');

const invalidSerialOrder = couponCreateSchema.safeParse({
  name: 'Bad Range',
  type: 'UNIQUE_SERIAL',
  tag: 'HEL',
  serialStart: 150,
  serialEnd: 10,
  discountType: 'PERCENTAGE',
  discountValue: 10,
  validTill: '2026-12-31',
});
assert(!invalidSerialOrder.success, 'rejects serialEnd < serialStart');

for (const len of [4, 5, 6, 7, 8]) {
  const res = couponCreateSchema.safeParse({
    name: `Random ${len}`,
    type: 'UNIQUE_RANDOM',
    tag: 'VIP',
    randomLength: len,
    quantity: 25,
    discountType: 'PERCENTAGE',
    discountValue: 20,
    validTill: '2026-12-31',
  });
  assert(res.success, `accepts random length ${len}`);
}

for (const badLen of [3, 9]) {
  const res = couponCreateSchema.safeParse({
    name: `Bad Random ${badLen}`,
    type: 'UNIQUE_RANDOM',
    tag: 'VIP',
    randomLength: badLen,
    quantity: 10,
    discountType: 'PERCENTAGE',
    discountValue: 20,
    validTill: '2026-12-31',
  });
  assert(!res.success, `rejects random length ${badLen}`);
}

const pctOver100 = couponCreateSchema.safeParse({
  name: 'Too Big',
  type: 'SINGLE',
  code: 'BIG150',
  discountType: 'PERCENTAGE',
  discountValue: 150,
  validTill: '2026-12-31',
});
assert(!pctOver100.success, 'rejects percentage discount > 100%');

const validUpdate = couponUpdateSchema.safeParse({
  name: 'Renamed',
  discountType: 'FIXED',
  discountValue: 250,
  minBillAmount: 800,
  validTill: '2027-01-15',
  isActive: false,
});
assert(validUpdate.success, 'accepts valid partial update');

const validValidate = couponValidateSchema.safeParse({ code: '  lmw-hel-001 ', billAmount: 1200 });
assert(validValidate.success && validValidate.data.code === 'LMW-HEL-001', 'normalizes validate input');

console.log('\n2. Date expiry checks (IST)');
assert(!isCouponExpired(parseDateOnly('2099-12-31')), 'future validTill is not expired');
assert(isCouponExpired(parseDateOnly('2020-01-01')), 'past validTill is expired');

console.log('\n3. Billing calculation with applied coupon (replaces discount, zeroes all rewards)');

const settings = {
  messagingMode: 'email',
  firstTimeDiscount: 20,
  firstTimeValidityDays: 0,
  repeatDiscount: 10,
  birthdayBonusDiscount: 5,
  referralDiscount: 10,
  referralRewardGoal: 10,
  referralRewardDiscount: 25,
  pointsToRupees: { points: 10, rupees: 1 },
  referralPointsPercentage: 5,
  purchasePointsPercentage: 3,
  purchasePointsValidityDays: 0,
  referralPointsValidityDays: 0,
  pointsBasis: 'PAYABLE_AMOUNT',
  appDownloadUrl: null,
  inviteImageUrl: null,
  homePopupEnabled: false,
  latestAppVersion: null,
  walletDisplay: 'POINTS',
  androidAppUrl: null,
  androidAppLinkType: 'DIRECT',
  iosAppUrl: null,
  iosAppLinkType: 'DIRECT',
  achariyaFirstTimeDiscount: 25,
  achariyaReferralPointsPercentage: 7,
  cashRewardPurchasePercentage: 4,
  cashRewardReferralPercentage: 6,
  weeklyPayoutEnabled: true,
  payoutMinimumAmount: 100,
  payoutWeekday: 1,
  redeemQrEnabled: false,
  walletEnabled: true,
  isPersisted: true,
  updatedAt: new Date().toISOString(),
} satisfies ConfiguredProgramSettings;

const outlet: OutletBillTerms = {
  ...programmeBillTerms(settings),
  gstPercentage: 5,
  givesCashReward: true,
  firstReferralBonus: { amount: 100, percentage: 5 },
};

const ctx = (over: Partial<BillContext> = {}): BillContext => ({
  qrType: 'DEFAULT_DISCOUNT',
  isFirstTime: false,
  birthdayBonus: 5,
  referralReward: 25,
  customerIsPartner: false,
  partnerCategory: 'ACHARIYA',
  firstReferralAtOutlet: false,
  ...over,
});

// Control: without coupon, repeat bill earns purchase points & cash reward, plus birthday + referral reward.
const regularDirect = calculateBill(settings, ctx(), 1000, outlet);
assert(regularDirect.purchasePoints > 0 && regularDirect.cashRewardPurchaseAmount > 0, 'regular direct bill earns points and cashback');

// With percentage coupon on Direct Partner bill (even on birthday with referral reward waiting):
const pctCoupon: AppliedCouponTerms = {
  code: 'LMW-HEL-001',
  name: 'Health Camp 15%',
  discountType: 'PERCENTAGE',
  discountValue: 15,
  updatedAt: new Date().toISOString(),
};
const couponDirect = calculateBill(settings, ctx({ isFirstTime: true, birthdayBonus: 5, referralReward: 25 }), 1000, outlet, undefined, pctCoupon);
assert(couponDirect.couponCode === 'LMW-HEL-001', 'stores couponCode on calculation');
assert(couponDirect.discountType === 'PERCENTAGE' && couponDirect.discountPercentage === 15, 'uses coupon percentage discount', couponDirect);
assert(couponDirect.discountAmount === 150 && couponDirect.taxableAmount === 850, 'computes discount and taxable amount', couponDirect);
assert(couponDirect.gstAmount === 42.5 && couponDirect.finalAmount === 893, 'applies GST and round-off after coupon discount', couponDirect);
assert(couponDirect.birthdayBonusPercentage === 0 && couponDirect.referralRewardPercentage === 0, 'replaces birthday bonus & referral reward');
assert(couponDirect.isFirstTime === false, 'does not mark first-time used on coupon bill');
assert(
  couponDirect.purchasePoints === 0 &&
    couponDirect.purchasePointsPercentage === 0 &&
    couponDirect.referralPoints === 0 &&
    couponDirect.referralPointsPercentage === 0 &&
    couponDirect.cashRewardPurchaseAmount === 0 &&
    couponDirect.cashRewardPurchasePercentage === 0 &&
    couponDirect.cashRewardReferralAmount === 0 &&
    couponDirect.cashRewardReferralPercentage === 0 &&
    couponDirect.firstReferralBonus === false &&
    couponDirect.pointsBaseAmount === 0,
  'zeroes ALL purchase points, referral points, cashback, and referral bonus on direct coupon bill',
  couponDirect
);

// With flat ₹ coupon on Referral bill (even with firstReferralAtOutlet=true and givesCashReward=true):
const flatCoupon: AppliedCouponTerms = {
  code: 'LMW-VIP-A7K9M2',
  name: 'VIP ₹300 Off',
  discountType: 'FIXED',
  discountValue: 300,
  updatedAt: new Date().toISOString(),
};
const couponReferral = calculateBill(
  settings,
  ctx({ qrType: 'REFERRAL', isFirstTime: true, firstReferralAtOutlet: true, customerIsPartner: true }),
  1000,
  outlet,
  undefined,
  flatCoupon
);
assert(couponReferral.transactionType === 'REFERRAL', 'keeps REFERRAL transaction type');
assert(couponReferral.discountType === 'FIXED' && couponReferral.discountAmount === 300 && couponReferral.taxableAmount === 700, 'applies flat ₹300 coupon', couponReferral);
assert(couponReferral.gstAmount === 35 && couponReferral.finalAmount === 735, 'applies GST on ₹700 taxable', couponReferral);
assert(
  couponReferral.purchasePoints === 0 &&
    couponReferral.referralPoints === 0 &&
    couponReferral.cashRewardPurchaseAmount === 0 &&
    couponReferral.cashRewardReferralAmount === 0 &&
    couponReferral.firstReferralBonus === false &&
    couponReferral.firstReferralBonusAmount === 0,
  'zeroes ALL points, purchase cashback, referral cashback, and first referral bonus on referral coupon bill',
  couponReferral
);

// Flat coupon exceeding bill amount clamps cleanly at 0 (never negative payable):
const hugeFlatCoupon: AppliedCouponTerms = {
  code: 'FREE500',
  name: '₹500 Off',
  discountType: 'FIXED',
  discountValue: 500,
  updatedAt: new Date().toISOString(),
};
const clampedBill = calculateBill(settings, ctx(), 300, outlet, undefined, hugeFlatCoupon);
assert(clampedBill.discountAmount === 300 && clampedBill.taxableAmount === 0 && clampedBill.finalAmount === 0, 'clamps flat coupon at bill amount (never negative)', clampedBill);

if (failed > 0) {
  console.error(`\n${failed} test(s) failed.`);
  process.exit(1);
}
console.log('\nAll coupon tests passed!');
