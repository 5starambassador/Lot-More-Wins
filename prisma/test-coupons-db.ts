/**
 * LOT MORE WINS — OUTLET COUPONS DB INTEGRATION TEST (runs against TEST_DATABASE_URL only)
 * Verifies:
 *  - Creating/editing/deleting SINGLE, UNIQUE_SERIAL (LMW-HEL-001..005), and UNIQUE_RANDOM (LMW-VIP-<6>) coupons
 *  - Duplicate code collision rejection
 *  - Validation: active, expired, min bill, already redeemed
 *  - Completing direct & referral bills with coupons:
 *    * discount replaces regular partner/referral discount
 *    * ZERO purchasePoints, ZERO referralPoints, ZERO cashRewardPurchase, ZERO cashRewardReferral
 *    * ZERO PointsEntry and CashRewardEntry rows created
 *    * Unique code marked redeemed and rejected on second use
 *    * Non-unique single code reusable multiple times
 *    * Deleting the bill releases the unique coupon code cleanly
 *
 *   pnpm exec tsx prisma/test-coupons-db.ts
 */
import 'dotenv/config';
import crypto from 'crypto';
import prisma from '../apps/web/lib/prisma';
import {
  createOutletCoupon,
  deleteOutletCoupon,
  getOutletCouponDetail,
  listOutletCoupons,
  updateOutletCoupon,
  validateCoupon,
} from '../apps/web/lib/coupons';
import { createBill, previewBill } from '../apps/web/lib/billing';
import { deleteBill } from '../apps/web/lib/admin-deletions';

// Safety guard: never run against LIVE_DATABASE_URL.
if (process.env.LIVE_DATABASE_URL && process.env.DATABASE_URL === process.env.LIVE_DATABASE_URL) {
  console.error('REFUSING TO RUN: DATABASE_URL matches LIVE_DATABASE_URL!');
  process.exit(1);
}

let failed = 0;
function assert(condition: boolean, name: string, details?: unknown) {
  if (condition) console.log(`  PASS: ${name}`);
  else {
    failed++;
    console.error(`  FAIL: ${name}`, details ?? '');
  }
}

async function expectThrows(fn: () => Promise<unknown>, expectedCode: string, name: string) {
  try {
    await fn();
    failed++;
    console.error(`  FAIL: ${name} (expected ${expectedCode} but succeeded)`);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === expectedCode) console.log(`  PASS: ${name} (${code})`);
    else {
      failed++;
      console.error(`  FAIL: ${name} (expected ${expectedCode}, got ${code ?? String(err)})`);
    }
  }
}

async function main() {
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdBillIds: string[] = [];
  let testOutletId: string | null = null;
  let testPartnerId: string | null = null;
  let testCustomerMobile: string | null = null;

  try {
    // Create isolated test outlet, outlet admin, and partner (with permanent QRs)
    const outlet = await prisma.outlet.create({
      data: {
        name: `Coupon Test Outlet ${suffix}`,
        email: `coupon-outlet-${suffix.toLowerCase()}@test.local`,
        mobile: '9999999991',
        status: 'ACTIVE',
        firstTimeDiscount: 20,
        repeatDiscount: 10,
        referralDiscount: 10,
        gstPercentage: 5,
        givesCashReward: true,
        purchasePointsPercentage: 5,
        referralPointsPercentage: 5,
        cashRewardPurchasePercentage: 5,
        cashRewardReferralPercentage: 5,
        firstReferralBonusAmount: 100,
        firstReferralBonusPercentage: 5,
      },
    });
    testOutletId = outlet.id;

    const outletAdmin = await prisma.outletAdmin.create({
      data: {
        outletId: outlet.id,
        email: `coupon-admin-${suffix.toLowerCase()}@test.local`,
        passwordHash: 'not-used-in-test',
      },
    });

    const discCode = `LMW-DISC-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const refCode = `LMW-REF-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const partnerMobile = `9${String(Math.floor(100000000 + Math.random() * 899999999))}`;
    testCustomerMobile = `8${String(Math.floor(100000000 + Math.random() * 899999999))}`;

    const partner = await prisma.partner.create({
      data: {
        partnerCode: `TST-${suffix}`,
        name: `Coupon Test Partner ${suffix}`,
        mobile: partnerMobile,
        email: `coupon-partner-${suffix.toLowerCase()}@test.local`,
        passwordHash: 'not-used',
        status: 'ACTIVE',
        qrCodes: {
          create: [
            { code: discCode, type: 'DEFAULT_DISCOUNT', status: 'ACTIVE' },
            { code: refCode, type: 'REFERRAL', status: 'ACTIVE' },
          ],
        },
      },
    });
    testPartnerId = partner.id;

    console.log('\n1. Create SINGLE, UNIQUE_SERIAL, and UNIQUE_RANDOM coupons');
    const single = await createOutletCoupon(
      outlet.id,
      {
        name: 'Reusable Welcome',
        type: 'SINGLE',
        code: `LMW-WEL-${suffix}`,
        discountType: 'PERCENTAGE',
        discountValue: 15,
        minBillAmount: 500,
        validTill: '2027-12-31',
      },
      { type: 'SUPER_ADMIN', email: 'super@test.local' }
    );
    assert(single.code === `LMW-WEL-${suffix}` && single.totalCodes === 1, 'created SINGLE coupon');

    await expectThrows(
      () =>
        createOutletCoupon(
          outlet.id,
          {
            name: 'Duplicate',
            type: 'SINGLE',
            code: `LMW-WEL-${suffix}`,
            discountType: 'PERCENTAGE',
            discountValue: 10,
            validTill: '2027-12-31',
          },
          { type: 'SUPER_ADMIN', email: 'super@test.local' }
        ),
      'COUPON_CODE_EXISTS',
      'rejects duplicate single code for same outlet'
    );

    const serial = await createOutletCoupon(
      outlet.id,
      {
        name: 'Health Camp Serial',
        type: 'UNIQUE_SERIAL',
        tag: 'HEL',
        serialStart: 1,
        serialEnd: 5,
        serialWidth: 3,
        discountType: 'FIXED',
        discountValue: 200,
        minBillAmount: 800,
        validTill: '2027-12-31',
      },
      { type: 'OUTLET_ADMIN', email: outletAdmin.email }
    );
    assert(serial.totalCodes === 5 && serial.codeSummary === 'LMW-HEL-001 – LMW-HEL-005', 'created UNIQUE_SERIAL batch', serial);

    const serialDetail = await getOutletCouponDetail(outlet.id, serial.id);
    assert(
      serialDetail.codes.map((c) => c.code).join(',') === 'LMW-HEL-001,LMW-HEL-002,LMW-HEL-003,LMW-HEL-004,LMW-HEL-005',
      'generated exact serial codes LMW-HEL-001..005'
    );

    const rand = await createOutletCoupon(
      outlet.id,
      {
        name: 'Random VIP 6',
        type: 'UNIQUE_RANDOM',
        tag: 'VIP',
        randomLength: 6,
        quantity: 10,
        discountType: 'PERCENTAGE',
        discountValue: 25,
        minBillAmount: 0,
        validTill: '2027-12-31',
      },
      { type: 'SUPER_ADMIN', email: 'super@test.local' }
    );
    const randDetail = await getOutletCouponDetail(outlet.id, rand.id);
    assert(
      randDetail.codes.length === 10 && randDetail.codes.every((c) => /^LMW-VIP-[A-Z0-9]{6}$/.test(c.code)),
      'generated 10 unique random codes matching LMW-VIP-<6 chars>'
    );

    console.log('\n2. Edit, validate, min bill, and expiry');
    const updatedSingle = await updateOutletCoupon(outlet.id, single.id, { discountValue: 20, minBillAmount: 600 });
    assert(updatedSingle.discountValue === 20 && updatedSingle.minBillAmount === 600, 'edited single coupon');

    await expectThrows(
      () => validateCoupon(outlet.id, single.code!, 500),
      'COUPON_MIN_BILL',
      'rejects bill below coupon minimum'
    );

    const validated = await validateCoupon(outlet.id, 'lmw-hel-001', 1000);
    assert(validated.code === 'LMW-HEL-001' && validated.discountValue === 200, 'validates serial code case-insensitively');

    const expired = await createOutletCoupon(
      outlet.id,
      {
        name: 'Expired Offer',
        type: 'SINGLE',
        code: `EXP-${suffix}`,
        discountType: 'FIXED',
        discountValue: 50,
        minBillAmount: 0,
        validTill: '2020-01-01',
      },
      { type: 'SUPER_ADMIN', email: 'super@test.local' }
    );
    await expectThrows(() => validateCoupon(outlet.id, expired.code!, 1000), 'COUPON_EXPIRED', 'rejects expired coupon');

    console.log('\n3. Billing with unique & single coupons (zero points/cashback/referral rewards)');
    const preview = await previewBill(outlet, {
      qrCode: discCode,
      billAmount: 1000,
      couponCode: 'LMW-HEL-001',
    });
    assert(
      preview.couponCode === 'LMW-HEL-001' &&
        preview.discountAmount === 200 &&
        preview.taxableAmount === 800 &&
        preview.gstAmount === 40 &&
        preview.finalAmount === 840 &&
        preview.purchasePoints === 0 &&
        preview.cashRewardPurchaseAmount === 0,
      'previewBill applies flat coupon and zeroes rewards',
      preview
    );

    // Direct Partner bill with unique serial code LMW-HEL-001
    const directRes = await createBill(outlet, outletAdmin.id, {
      qrCode: discCode,
      billAmount: 1000,
      idempotencyKey: `idem-direct-${suffix}`,
      couponCode: 'LMW-HEL-001',
    });
    createdBillIds.push(directRes.bill.id);
    assert(directRes.bill.couponCode === 'LMW-HEL-001' && directRes.bill.finalAmount === 840, 'completed direct coupon bill');
    const directEntries = await prisma.pointsEntry.count({ where: { billId: directRes.bill.id } });
    const directCash = await prisma.cashRewardEntry.count({ where: { billId: directRes.bill.id } });
    assert(directEntries === 0 && directCash === 0, 'zero points/cashback rows created for direct coupon bill');

    // Second redemption of same unique code must fail!
    await expectThrows(
      () =>
        createBill(outlet, outletAdmin.id, {
          qrCode: discCode,
          billAmount: 1000,
          idempotencyKey: `idem-direct2-${suffix}`,
          couponCode: 'LMW-HEL-001',
        }),
      'COUPON_ALREADY_USED',
      'blocks reusing already-redeemed unique code'
    );

    // Referral bill with random unique code (must credit ZERO referral points, ZERO referral cashback, ZERO first-referral bonus)
    const randCode = randDetail.codes[0].code;
    const refRes = await createBill(outlet, outletAdmin.id, {
      qrCode: refCode,
      billAmount: 1000,
      customer: { name: 'Guest One', mobile: testCustomerMobile },
      idempotencyKey: `idem-ref-${suffix}`,
      couponCode: randCode,
    });
    createdBillIds.push(refRes.bill.id);
    assert(
      refRes.bill.couponCode === randCode &&
        refRes.bill.discountAmount === 250 &&
        refRes.bill.purchasePoints === 0 &&
        refRes.bill.referralPoints === 0 &&
        refRes.bill.cashRewardPurchaseAmount === 0 &&
        refRes.bill.cashRewardReferralAmount === 0 &&
        !refRes.bill.firstReferralBonus,
      'referral coupon bill credits ZERO points, cashback, and first referral bonus',
      refRes.bill
    );
    const refEntries = await prisma.pointsEntry.count({ where: { billId: refRes.bill.id } });
    assert(refEntries === 0, 'zero points entries written for referral coupon bill');

    // Single (non-unique) coupon can be redeemed multiple times!
    const singleBill1 = await createBill(outlet, outletAdmin.id, {
      qrCode: discCode,
      billAmount: 1000,
      idempotencyKey: `idem-s1-${suffix}`,
      couponCode: single.code!,
    });
    createdBillIds.push(singleBill1.bill.id);
    const singleBill2 = await createBill(outlet, outletAdmin.id, {
      qrCode: discCode,
      billAmount: 1200,
      idempotencyKey: `idem-s2-${suffix}`,
      couponCode: single.code!,
    });
    createdBillIds.push(singleBill2.bill.id);
    assert(singleBill1.bill.couponCode === single.code && singleBill2.bill.couponCode === single.code, 'reusable single coupon works multiple times');

    const listed = await listOutletCoupons(outlet.id);
    const singleListed = listed.find((c) => c.id === single.id);
    const serialListed = listed.find((c) => c.id === serial.id);
    assert(singleListed?.redeemedCount === 2, 'single coupon tracks redemption count (2)', singleListed);
    assert(serialListed?.redeemedCount === 1 && serialListed.totalCodes === 5, 'serial coupon tracks 1/5 redeemed', serialListed);

    console.log('\n4. Deleting bill releases unique code; deleting coupon preserves historical bill snapshot');
    await deleteBill(directRes.bill.id);
    createdBillIds.splice(createdBillIds.indexOf(directRes.bill.id), 1);
    const reValidated = await validateCoupon(outlet.id, 'LMW-HEL-001', 1000);
    assert(reValidated.code === 'LMW-HEL-001', 'deleting bill released unique code LMW-HEL-001');

    await deleteOutletCoupon(outlet.id, rand.id);
    const savedRefBill = await prisma.bill.findUnique({ where: { id: refRes.bill.id }, select: { couponId: true, couponCode: true } });
    assert(savedRefBill?.couponId === null && savedRefBill?.couponCode === randCode, 'deleting coupon preserves couponCode snapshot on past bill');
  } finally {
    // Cleanup all test data
    for (const id of createdBillIds) {
      await prisma.bill.delete({ where: { id } }).catch(() => {});
    }
    if (testCustomerMobile) {
      await prisma.customer.deleteMany({ where: { mobile: testCustomerMobile } }).catch(() => {});
    }
    if (testOutletId) {
      await prisma.outlet.delete({ where: { id: testOutletId } }).catch(() => {});
    }
    if (testPartnerId) {
      await prisma.partner.delete({ where: { id: testPartnerId } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  if (failed > 0) {
    console.error(`\n${failed} DB test(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll DB integration tests passed cleanly!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
