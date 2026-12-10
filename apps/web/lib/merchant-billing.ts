import crypto from 'crypto';
import { Prisma, type MerchantPartner, type Outlet } from '@prisma/client';
import type {
  MerchantBillCharges,
  MerchantBillCreated,
  MerchantBillPreview,
  MerchantOutletBill,
  MerchantOutletBillList,
  MerchantRateSource,
  MerchantScanResult,
  OutletHistoryFilter,
  OutletHistoryPage,
  OutletHistoryRow,
} from '@lotmorewins/types';
import prisma from './prisma';
import { HttpError } from './auth';
import { SETTINGS_ID } from './settings';
import { billInclude, isBelowMinimum, serializeBill, serviceChargeOn, startOfTodayIst } from './billing';
import { checkOtherProgramme, lockPersonAtOutlet, mergedPage } from './cross-programme';

/**
 * Merchant referral bills, recorded by the Outlet Admin app: the cashier scans the merchant
 * partner's QR (or types the code), enters the guest and the bill amount; the guest gets the
 * discount and the partner earns the commission into their ₹ wallet. These bills are separate
 * from LMW bills: no LMW points, discounts or partner bills.
 *
 * Rates, checked separately for commission and discount: the partner's own rate → the outlet's →
 * the programme default. The rates used are stored on the bill. Commission is on the gross bill,
 * never on the service charge or GST.
 *
 * The rest of the calculation is the LMW one (calculateBill in billing.ts): the discounted amount in
 * whole rupees, the outlet's service charge, GST on both, and the payable rounded to whole rupees.
 * Under the outlet's minimum bill the guest gets no discount; the commission is still earned.
 */

const D = Prisma.Decimal;
type Db = Prisma.TransactionClient | typeof prisma;

/** Two bills for the same outlet, partner, guest and amount this close together are a double submission. */
const DUPLICATE_WINDOW_MS = 60_000;

/**
 * The merchant code in a scanned value: the share link (https://lotmorewins.com/m/<code>), an
 * "LMW-MP:<code>" payload, or the code itself.
 */
export function extractMerchantCode(raw: string): string {
  let value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    value = value.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
    try {
      value = decodeURIComponent(value);
    } catch {
      /* keep as is */
    }
  }
  value = value.replace(/^LMW-MP:/i, '').trim();
  if (!value || value.length > 64) throw new HttpError(422, 'This is not a merchant partner QR', 'MERCHANT_QR_INVALID');
  return value;
}

async function findMerchantByCode(db: Db, raw: string): Promise<MerchantPartner> {
  const code = extractMerchantCode(raw);
  // HOPE codes were kept as they were, so the match ignores case.
  const merchant = await db.merchantPartner.findFirst({ where: { merchantCode: { equals: code, mode: 'insensitive' } } });
  if (!merchant) throw new HttpError(404, 'No merchant partner has this code', 'MERCHANT_NOT_FOUND');
  if (merchant.status === 'PENDING') {
    throw new HttpError(422, `${merchant.name} is waiting for approval and cannot earn commission yet`, 'MERCHANT_PENDING');
  }
  if (merchant.status !== 'ACTIVE') {
    throw new HttpError(422, `${merchant.name} is not active in the Merchant Partner programme`, 'MERCHANT_INACTIVE');
  }
  return merchant;
}

function assertOutletTakesMerchants(outlet: Pick<Outlet, 'status' | 'merchantProgramEnabled'>) {
  if (outlet.status !== 'ACTIVE') {
    throw new HttpError(403, 'This outlet is inactive and cannot process transactions', 'OUTLET_INACTIVE');
  }
  if (!outlet.merchantProgramEnabled) {
    throw new HttpError(403, 'This outlet is not part of the Merchant Partner programme', 'MERCHANT_PROGRAM_OFF');
  }
}

interface Rates {
  commissionPercentage: Prisma.Decimal;
  discountPercentage: Prisma.Decimal;
  rateSource: MerchantRateSource;
}

async function ratesFor(
  db: Db,
  merchant: Pick<MerchantPartner, 'commissionOverride' | 'discountOverride'>,
  outlet: Pick<Outlet, 'merchantCommissionPercentage' | 'merchantDiscountPercentage'>
): Promise<Rates> {
  const settings = await db.programSetting.findUnique({
    where: { id: SETTINGS_ID },
    select: { merchantCommissionPercentage: true, merchantDiscountPercentage: true },
  });
  const globalCommission = settings?.merchantCommissionPercentage ?? new D(7.5);
  const globalDiscount = settings?.merchantDiscountPercentage ?? new D(7.5);

  const commissionPercentage = merchant.commissionOverride ?? outlet.merchantCommissionPercentage ?? globalCommission;
  const discountPercentage = merchant.discountOverride ?? outlet.merchantDiscountPercentage ?? globalDiscount;
  // One source per bill: the one the commission came from (it is what the partner is paid on).
  const rateSource: MerchantRateSource =
    merchant.commissionOverride != null ? 'PARTNER' : outlet.merchantCommissionPercentage != null ? 'OUTLET' : 'GLOBAL';
  return { commissionPercentage, discountPercentage, rateSource };
}

/** Percent of an amount, to the paisa (half up). */
const percentOf = (amount: Prisma.Decimal, pct: Prisma.Decimal) =>
  amount.mul(pct).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

type OutletCharges = Pick<Outlet, 'minBillAmount' | 'gstPercentage' | 'serviceChargeType' | 'serviceChargeValue'>;

function calculate(billAmount: number, rates: Rates, outlet: OutletCharges) {
  const amount = new D(billAmount).toDecimalPlaces(2);
  const belowMinimumBill = isBelowMinimum(amount, outlet.minBillAmount.toNumber());
  const discountPercentage = belowMinimumBill ? new D(0) : rates.discountPercentage;
  const taxableAmount = amount.minus(amount.mul(discountPercentage).div(100)).toDecimalPlaces(0, D.ROUND_HALF_UP);
  const serviceChargeAmount = serviceChargeOn(taxableAmount, {
    serviceChargeType: outlet.serviceChargeType,
    serviceChargeValue: outlet.serviceChargeValue.toNumber(),
  });
  const gstAmount = percentOf(taxableAmount.plus(serviceChargeAmount), outlet.gstPercentage);
  return {
    amount,
    belowMinimumBill,
    discountPercentage,
    discountAmount: amount.minus(taxableAmount),
    taxableAmount,
    serviceChargeAmount,
    gstPercentage: outlet.gstPercentage,
    gstAmount,
    finalAmount: taxableAmount.plus(serviceChargeAmount).plus(gstAmount).toDecimalPlaces(0, D.ROUND_HALF_UP),
    commissionAmount: percentOf(amount, rates.commissionPercentage),
  };
}

type ChargeColumns = {
  taxableAmount: Prisma.Decimal;
  serviceChargeAmount: Prisma.Decimal;
  gstPercentage: Prisma.Decimal;
  gstAmount: Prisma.Decimal;
  finalAmount: Prisma.Decimal;
  belowMinimumBill: boolean;
};

const chargesOf = (b: ChargeColumns): MerchantBillCharges => ({
  taxableAmount: Number(b.taxableAmount),
  serviceChargeAmount: Number(b.serviceChargeAmount),
  gstPercentage: Number(b.gstPercentage),
  gstAmount: Number(b.gstAmount),
  roundOffAmount: Number(b.finalAmount.minus(b.taxableAmount).minus(b.serviceChargeAmount).minus(b.gstAmount)),
  belowMinimumBill: b.belowMinimumBill,
});

function scanResultOf(merchant: MerchantPartner, outlet: Pick<Outlet, 'id' | 'name'>, rates: Rates): MerchantScanResult {
  return {
    merchant: {
      id: merchant.id,
      merchantCode: merchant.merchantCode,
      name: merchant.name,
      contactName: merchant.contactName,
      city: merchant.city,
    },
    outlet: { id: outlet.id, name: outlet.name },
    commissionPercentage: Number(rates.commissionPercentage),
    discountPercentage: Number(rates.discountPercentage),
    rateSource: rates.rateSource,
  };
}

/** POST /api/outlet/merchant/scan: the partner behind a scanned QR and the rates at this outlet. */
export async function scanMerchant(outlet: Outlet, raw: string): Promise<MerchantScanResult> {
  const current = await prisma.outlet.findUniqueOrThrow({ where: { id: outlet.id } });
  assertOutletTakesMerchants(current);
  const merchant = await findMerchantByCode(prisma, raw);
  return scanResultOf(merchant, current, await ratesFor(prisma, merchant, current));
}

/** With the guest's mobile it also checks today's LMW bills: the same amount is refused, another one is returned as a warning. */
export async function previewMerchantBill(
  outlet: Outlet,
  raw: string,
  billAmount: number,
  guestMobile?: string
): Promise<MerchantBillPreview> {
  const current = await prisma.outlet.findUniqueOrThrow({ where: { id: outlet.id } });
  assertOutletTakesMerchants(current);
  const merchant = await findMerchantByCode(prisma, raw);
  const rates = await ratesFor(prisma, merchant, current);
  const c = calculate(billAmount, rates, current);
  return {
    ...scanResultOf(merchant, current, rates),
    ...chargesOf(c),
    minBillAmount: Number(current.minBillAmount),
    otherProgrammeBill: guestMobile ? await checkOtherProgramme(prisma, 'MERCHANT', outlet.id, guestMobile, billAmount) : null,
    billAmount: Number(c.amount),
    discountAmount: Number(c.discountAmount),
    finalAmount: Number(c.finalAmount),
    commissionAmount: Number(c.commissionAmount),
  };
}

const outletBillInclude = {
  merchantPartner: { select: { merchantCode: true, name: true } },
  guest: { select: { name: true, mobile: true } },
} satisfies Prisma.MerchantBillInclude;

type OutletBillRow = Prisma.MerchantBillGetPayload<{ include: typeof outletBillInclude }>;

function toOutletBill(b: OutletBillRow): MerchantOutletBill {
  return {
    id: b.id,
    billNumber: b.billNumber,
    merchantCode: b.merchantPartner.merchantCode,
    merchantName: b.merchantPartner.name,
    guestName: b.guest.name,
    // The outlet entered the number itself, so it sees it in full.
    guestMobile: b.guest.mobile,
    billAmount: Number(b.billAmount),
    discountPercentage: Number(b.discountPercentage),
    discountAmount: Number(b.discountAmount),
    ...chargesOf(b),
    finalAmount: Number(b.finalAmount),
    commissionPercentage: Number(b.commissionPercentage),
    commissionAmount: Number(b.commissionAmount),
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason,
    createdAt: b.createdAt.toISOString(),
  };
}

function newBillNumber() {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const ymd = ist.toISOString().slice(0, 10).replace(/-/g, '');
  return `LMW-MB-${ymd}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Records a merchant referral bill and credits the commission, in one transaction. Idempotent per
 * (outlet, idempotencyKey): a retry returns the original bill with `replayed: true`.
 *
 * Guest: found or created by mobile. A guest stays attributed to the first merchant partner who
 * referred them; the commission on this bill goes to the partner whose QR was scanned.
 */
export async function createMerchantBill(
  outlet: Outlet,
  adminId: string,
  input: { code: string; billAmount: number; guest: { mobile: string; name: string }; idempotencyKey: string }
): Promise<MerchantBillCreated> {
  const replayOf = async (db: Db) => {
    const existing = await db.merchantBill.findUnique({
      where: { outletId_idempotencyKey: { outletId: outlet.id, idempotencyKey: input.idempotencyKey } },
      include: outletBillInclude,
    });
    if (!existing) return null;
    const same =
      existing.billAmount.equals(new D(input.billAmount).toDecimalPlaces(2)) &&
      existing.guest.mobile === input.guest.mobile &&
      existing.merchantPartner.merchantCode.toLowerCase() === extractMerchantCode(input.code).toLowerCase();
    if (!same) throw new HttpError(409, 'This request key was already used for a different bill', 'IDEMPOTENCY_CONFLICT');
    return { bill: toOutletBill(existing), replayed: true };
  };

  try {
    return await prisma.$transaction(
      async (tx) => {
        // A retry of a completed bill returns it, even if the partner was suspended since.
        const earlier = await replayOf(tx);
        if (earlier) return earlier;

        const current = await tx.outlet.findUniqueOrThrow({ where: { id: outlet.id } });
        assertOutletTakesMerchants(current);
        const merchant = await findMerchantByCode(tx, input.code);
        if (merchant.mobile === input.guest.mobile) {
          throw new HttpError(422, 'A merchant partner cannot be billed as their own guest', 'MERCHANT_SELF_REFERRAL');
        }

        // Serialize bills for this guest and for this partner's wallet, so the duplicate check and
        // guest creation cannot race (a concurrent request with the same key fails on the unique key).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`mbill:guest:${input.guest.mobile}`}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`merchant:wallet:${merchant.id}`}))`;

        const amount = new D(input.billAmount).toDecimalPlaces(2);
        const duplicate = await tx.merchantBill.findFirst({
          where: {
            outletId: outlet.id,
            merchantPartnerId: merchant.id,
            billAmount: amount,
            guest: { mobile: input.guest.mobile },
            cancelledAt: null,
            createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
          },
          select: { billNumber: true },
        });
        if (duplicate) {
          throw new HttpError(409, `An identical bill (${duplicate.billNumber}) was completed moments ago`, 'DUPLICATE_BILL');
        }
        await lockPersonAtOutlet(tx, outlet.id, input.guest.mobile);
        await checkOtherProgramme(tx, 'MERCHANT', outlet.id, input.guest.mobile, input.billAmount);

        const guest =
          (await tx.merchantGuest.findUnique({ where: { mobile: input.guest.mobile } })) ??
          (await tx.merchantGuest.create({
            data: { mobile: input.guest.mobile, name: input.guest.name, merchantPartnerId: merchant.id },
          }));

        const rates = await ratesFor(tx, merchant, current);
        const c = calculate(input.billAmount, rates, current);
        const bill = await tx.merchantBill.create({
          data: {
            billNumber: newBillNumber(),
            outletId: outlet.id,
            merchantPartnerId: merchant.id,
            guestId: guest.id,
            billAmount: c.amount,
            discountPercentage: c.discountPercentage,
            discountAmount: c.discountAmount,
            taxableAmount: c.taxableAmount,
            serviceChargeAmount: c.serviceChargeAmount,
            gstPercentage: c.gstPercentage,
            gstAmount: c.gstAmount,
            belowMinimumBill: c.belowMinimumBill,
            finalAmount: c.finalAmount,
            commissionPercentage: rates.commissionPercentage,
            commissionAmount: c.commissionAmount,
            rateSource: rates.rateSource,
            idempotencyKey: input.idempotencyKey,
            createdByAdminId: adminId,
          },
          include: outletBillInclude,
        });
        if (c.commissionAmount.gt(0)) {
          await tx.merchantWalletEntry.create({
            data: {
              merchantPartnerId: merchant.id,
              type: 'COMMISSION',
              amount: c.commissionAmount,
              billId: bill.id,
              note: `Commission at ${current.name}`,
            },
          });
        }
        return { bill: toOutletBill(bill), replayed: false };
      },
      { maxWait: 10_000, timeout: 20_000 }
    );
  } catch (error) {
    // A concurrent request with the same key won the insert: return that bill.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const replay = await replayOf(prisma);
      if (replay) return replay;
    }
    throw error;
  }
}

export async function getOutletMerchantBill(outletId: string, id: string): Promise<MerchantOutletBill> {
  const bill = await prisma.merchantBill.findFirst({ where: { id, outletId }, include: outletBillInclude });
  if (!bill) throw new HttpError(404, 'Bill not found', 'BILL_NOT_FOUND');
  return toOutletBill(bill);
}

/** The outlet's LMW and merchant bills as one list, newest first, with the totals of the whole filter. */
export async function listOutletHistory(
  outletId: string,
  q: { page: number; limit: number; range: 'today' | 'all'; programme: OutletHistoryFilter }
): Promise<OutletHistoryPage> {
  const where = { outletId, ...(q.range === 'today' ? { createdAt: { gte: startOfTodayIst() } } : {}) };
  const ref = { where, select: { id: true, createdAt: true }, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }] };
  const sum = { billAmount: true, discountAmount: true, gstAmount: true, finalAmount: true } as const;
  const withLmw = q.programme !== 'merchant';
  const withMerchant = q.programme !== 'lmw';

  const [refs, lmw, merchantRows, merchant] = await Promise.all([
    mergedPage(
      q,
      withLmw ? (take) => prisma.bill.findMany({ ...ref, take }) : null,
      withMerchant ? (take) => prisma.merchantBill.findMany({ ...ref, take }) : null
    ),
    withLmw ? prisma.bill.aggregate({ where, _count: { _all: true }, _sum: sum }) : null,
    withMerchant ? prisma.merchantBill.count({ where }) : 0,
    withMerchant ? prisma.merchantBill.aggregate({ where: { ...where, cancelledAt: null }, _count: { _all: true }, _sum: sum }) : null,
  ]);
  const ids = (programme: 'LMW' | 'MERCHANT') => refs.filter((r) => r.programme === programme).map((r) => r.id);
  const [bills, merchantBills] = await Promise.all([
    prisma.bill.findMany({ where: { id: { in: ids('LMW') } }, include: billInclude }),
    prisma.merchantBill.findMany({ where: { id: { in: ids('MERCHANT') } }, include: outletBillInclude }),
  ]);
  const rowOf = new Map<string, OutletHistoryRow>([
    ...bills.map((b) => [b.id, { kind: 'LMW', bill: serializeBill(b) }] as [string, OutletHistoryRow]),
    ...merchantBills.map((b) => [b.id, { kind: 'MERCHANT', bill: toOutletBill(b) }] as [string, OutletHistoryRow]),
  ]);

  const add = (key: keyof typeof sum) => Number(new D(lmw?._sum[key] ?? 0).plus(merchant?._sum[key] ?? 0));
  const total = (lmw?._count._all ?? 0) + merchantRows;
  const totalPages = Math.max(1, Math.ceil(total / q.limit));
  return {
    rows: refs.flatMap((r) => rowOf.get(r.id) ?? []),
    summary: {
      billCount: (lmw?._count._all ?? 0) + (merchant?._count._all ?? 0),
      billAmount: add('billAmount'),
      discountAmount: add('discountAmount'),
      gstAmount: add('gstAmount'),
      finalAmount: add('finalAmount'),
    },
    meta: { page: q.page, limit: q.limit, total, totalPages, hasNextPage: q.page < totalPages, hasPrevPage: q.page > 1 },
  };
}

/** This outlet's merchant referral bills, newest first. Cancelled bills are listed but not counted in the totals. */
export async function listOutletMerchantBills(
  outletId: string,
  page: number,
  limit: number,
  range: 'today' | 'all'
): Promise<MerchantOutletBillList> {
  const where: Prisma.MerchantBillWhereInput = {
    outletId,
    ...(range === 'today' ? { createdAt: { gte: startOfTodayIst() } } : {}),
  };
  const counted = { ...where, cancelledAt: null };
  const [total, countedTotal, bills, sums] = await prisma.$transaction([
    prisma.merchantBill.count({ where }),
    prisma.merchantBill.count({ where: counted }),
    prisma.merchantBill.findMany({
      where,
      include: outletBillInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.merchantBill.aggregate({ where: counted, _sum: { billAmount: true, discountAmount: true, finalAmount: true } }),
  ]);
  return {
    bills: bills.map(toOutletBill),
    totals: {
      bills: countedTotal,
      billAmount: Number(sums._sum.billAmount ?? 0),
      discountAmount: Number(sums._sum.discountAmount ?? 0),
      finalAmount: Number(sums._sum.finalAmount ?? 0),
    },
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}
