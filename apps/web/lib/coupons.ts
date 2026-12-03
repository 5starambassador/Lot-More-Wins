import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import type { CouponCode, OfferChangeActor, OutletCoupon } from '@prisma/client';
import type {
  CouponCodeItem,
  CreateOutletCouponPayload,
  OutletCouponDetail,
  OutletCouponRecord,
  UpdateOutletCouponPayload,
  ValidatedCoupon,
} from '@lotmorewins/types';
import prisma from './prisma';
import { HttpError } from './auth';

type Db = Prisma.TransactionClient | typeof prisma;

/** Unambiguous uppercase characters (no 0/O or 1/I/L) for random coupon codes. */
const RANDOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Today's calendar date in IST as YYYY-MM-DD. */
export function todayIstDateString(now = Date.now()): string {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now + istOffsetMs);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses YYYY-MM-DD into a UTC midnight Date suitable for Prisma `@db.Date` columns. */
export function parseDateOnly(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isCouponExpired(validTill: Date, now = Date.now()): boolean {
  return todayIstDateString(now) > formatDateOnly(validTill);
}

export function formatSerialCode(tag: string, value: number, width: number): string {
  return `LMW-${tag}-${String(value).padStart(width, '0')}`;
}

function randomSuffix(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += RANDOM_ALPHABET[bytes[i] % RANDOM_ALPHABET.length];
  }
  return out;
}

function codeSummaryOf(row: OutletCoupon, totalCodes: number): string {
  if (row.type === 'SINGLE') return row.code ?? '';
  if (row.type === 'UNIQUE_SERIAL' && row.tag && row.serialStart !== null && row.serialEnd !== null) {
    const width = Math.max(row.serialWidth ?? 0, String(row.serialEnd).length);
    const first = formatSerialCode(row.tag, row.serialStart, width);
    const last = formatSerialCode(row.tag, row.serialEnd, width);
    return row.serialStart === row.serialEnd ? first : `${first} – ${last}`;
  }
  const stars = '*'.repeat(row.randomLength ?? 6);
  return `LMW-${row.tag ?? ''}-${stars} (${totalCodes})`;
}

export function serializeCoupon(
  row: OutletCoupon,
  stats: { totalCodes: number; redeemedCount: number }
): OutletCouponRecord {
  const validTill = formatDateOnly(row.validTill);
  return {
    id: row.id,
    outletId: row.outletId,
    name: row.name,
    type: row.type,
    code: row.code,
    tag: row.tag,
    serialStart: row.serialStart,
    serialEnd: row.serialEnd,
    serialWidth: row.serialWidth,
    randomLength: row.randomLength,
    quantity: row.quantity,
    discountType: row.discountType,
    discountValue: row.discountValue.toNumber(),
    minBillAmount: row.minBillAmount.toNumber(),
    validTill,
    isActive: row.isActive,
    isExpired: todayIstDateString() > validTill,
    totalCodes: stats.totalCodes,
    redeemedCount: stats.redeemedCount,
    codeSummary: codeSummaryOf(row, stats.totalCodes),
    createdByType: row.createdByType,
    createdByEmail: row.createdByEmail,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function couponStatsMap(db: Db, coupons: OutletCoupon[]) {
  const singleIds = coupons.filter((c) => c.type === 'SINGLE').map((c) => c.id);
  const uniqueIds = coupons.filter((c) => c.type !== 'SINGLE').map((c) => c.id);

  const [singleCounts, uniqueTotals, uniqueRedeemed] = await Promise.all([
    singleIds.length
      ? db.bill.groupBy({
          by: ['couponId'],
          where: { couponId: { in: singleIds } },
          _count: { _all: true },
        })
      : [],
    uniqueIds.length
      ? db.couponCode.groupBy({
          by: ['couponId'],
          where: { couponId: { in: uniqueIds } },
          _count: { _all: true },
        })
      : [],
    uniqueIds.length
      ? db.couponCode.groupBy({
          by: ['couponId'],
          where: { couponId: { in: uniqueIds }, redeemedAt: { not: null } },
          _count: { _all: true },
        })
      : [],
  ]);

  const singleMap = new Map(singleCounts.map((r) => [r.couponId!, r._count._all]));
  const totalMap = new Map(uniqueTotals.map((r) => [r.couponId, r._count._all]));
  const redeemedMap = new Map(uniqueRedeemed.map((r) => [r.couponId, r._count._all]));

  return (c: OutletCoupon) =>
    c.type === 'SINGLE'
      ? { totalCodes: 1, redeemedCount: singleMap.get(c.id) ?? 0 }
      : { totalCodes: totalMap.get(c.id) ?? 0, redeemedCount: redeemedMap.get(c.id) ?? 0 };
}

export async function listOutletCoupons(outletId: string): Promise<OutletCouponRecord[]> {
  const coupons = await prisma.outletCoupon.findMany({
    where: { outletId },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
  });
  const statsOf = await couponStatsMap(prisma, coupons);
  return coupons.map((c) => serializeCoupon(c, statsOf(c)));
}

export async function getOutletCouponDetail(outletId: string, couponId: string): Promise<OutletCouponDetail> {
  const coupon = await prisma.outletCoupon.findFirst({
    where: { id: couponId, outletId },
  });
  if (!coupon) throw new HttpError(404, 'Coupon not found', 'COUPON_NOT_FOUND');

  const statsOf = await couponStatsMap(prisma, [coupon]);
  const codeRows =
    coupon.type === 'SINGLE'
      ? []
      : await prisma.couponCode.findMany({
          where: { couponId: coupon.id },
          orderBy: { code: 'asc' },
          include: { bill: { select: { billNumber: true } } },
        });

  const codes: CouponCodeItem[] = codeRows.map((r) => ({
    id: r.id,
    code: r.code,
    redeemedAt: r.redeemedAt?.toISOString() ?? null,
    billId: r.billId,
    billNumber: r.bill?.billNumber ?? null,
  }));

  return {
    ...serializeCoupon(coupon, statsOf(coupon)),
    codes,
  };
}

/** Checks whether any of `codes` already exist for this outlet (either as a SINGLE coupon or a unique code). */
async function assertCodesAvailable(tx: Prisma.TransactionClient, outletId: string, codes: string[], excludeCouponId?: string) {
  if (!codes.length) return;
  const [singleHits, uniqueHits] = await Promise.all([
    tx.outletCoupon.findMany({
      where: {
        outletId,
        code: { in: codes },
        ...(excludeCouponId ? { id: { not: excludeCouponId } } : {}),
      },
      select: { code: true },
      take: 5,
    }),
    tx.couponCode.findMany({
      where: {
        outletId,
        code: { in: codes },
        ...(excludeCouponId ? { couponId: { not: excludeCouponId } } : {}),
      },
      select: { code: true },
      take: 5,
    }),
  ]);
  const taken = [...singleHits.map((r) => r.code!), ...uniqueHits.map((r) => r.code)];
  if (taken.length) {
    const sample = taken.slice(0, 3).join(', ');
    throw new HttpError(
      409,
      taken.length === 1
        ? `Coupon code ${sample} already exists for this outlet`
        : `Some coupon codes already exist for this outlet (e.g. ${sample})`,
      'COUPON_CODE_EXISTS'
    );
  }
}

export async function createOutletCoupon(
  outletId: string,
  input: CreateOutletCouponPayload,
  actor: { type: OfferChangeActor; email: string }
): Promise<OutletCouponRecord> {
  const validTill = parseDateOnly(input.validTill);
  const minBillAmount = input.minBillAmount ?? 0;

  return prisma.$transaction(
    async (tx) => {
      // Serialize coupon creation per outlet to prevent overlapping code races.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon:outlet:${outletId}`}))`;

      const outlet = await tx.outlet.findUnique({ where: { id: outletId }, select: { id: true } });
      if (!outlet) throw new HttpError(404, 'Outlet not found', 'NOT_FOUND');

      if (input.type === 'SINGLE') {
        const code = input.code!.trim().toUpperCase();
        await assertCodesAvailable(tx, outletId, [code]);
        const created = await tx.outletCoupon.create({
          data: {
            outletId,
            name: input.name.trim(),
            type: 'SINGLE',
            code,
            discountType: input.discountType,
            discountValue: input.discountValue,
            minBillAmount,
            validTill,
            isActive: input.isActive ?? true,
            createdByType: actor.type,
            createdByEmail: actor.email,
          },
        });
        return serializeCoupon(created, { totalCodes: 1, redeemedCount: 0 });
      }

      if (input.type === 'UNIQUE_SERIAL') {
        const tag = input.tag!.trim().toUpperCase();
        const serialStart = input.serialStart!;
        const serialEnd = input.serialEnd!;
        const serialWidth = Math.max(input.serialWidth ?? 0, String(serialEnd).length);
        const generated: string[] = [];
        for (let n = serialStart; n <= serialEnd; n++) {
          generated.push(formatSerialCode(tag, n, serialWidth));
        }
        await assertCodesAvailable(tx, outletId, generated);

        const created = await tx.outletCoupon.create({
          data: {
            outletId,
            name: input.name.trim(),
            type: 'UNIQUE_SERIAL',
            tag,
            serialStart,
            serialEnd,
            serialWidth,
            quantity: generated.length,
            discountType: input.discountType,
            discountValue: input.discountValue,
            minBillAmount,
            validTill,
            isActive: input.isActive ?? true,
            createdByType: actor.type,
            createdByEmail: actor.email,
          },
        });
        await tx.couponCode.createMany({
          data: generated.map((code) => ({ couponId: created.id, outletId, code })),
        });
        return serializeCoupon(created, { totalCodes: generated.length, redeemedCount: 0 });
      }

      // UNIQUE_RANDOM
      const tag = input.tag!.trim().toUpperCase();
      const randomLength = input.randomLength!;
      const quantity = input.quantity!;
      const prefix = `LMW-${tag}-`;

      const [existingSingles, existingUniques] = await Promise.all([
        tx.outletCoupon.findMany({
          where: { outletId, code: { startsWith: prefix } },
          select: { code: true },
        }),
        tx.couponCode.findMany({
          where: { outletId, code: { startsWith: prefix } },
          select: { code: true },
        }),
      ]);
      const taken = new Set<string>([
        ...existingSingles.map((r) => r.code!).filter(Boolean),
        ...existingUniques.map((r) => r.code),
      ]);

      const generated: string[] = [];
      let attempts = 0;
      const maxAttempts = quantity * 20 + 500;
      while (generated.length < quantity && attempts < maxAttempts) {
        attempts++;
        const candidate = `${prefix}${randomSuffix(randomLength)}`;
        if (taken.has(candidate)) continue;
        taken.add(candidate);
        generated.push(candidate);
      }
      if (generated.length < quantity) {
        throw new HttpError(
          409,
          'Could not generate enough unique codes with this tag and length. Try a longer random length or a different tag.',
          'COUPON_GENERATION_EXHAUSTED'
        );
      }

      const created = await tx.outletCoupon.create({
        data: {
          outletId,
          name: input.name.trim(),
          type: 'UNIQUE_RANDOM',
          tag,
          randomLength,
          quantity: generated.length,
          discountType: input.discountType,
          discountValue: input.discountValue,
          minBillAmount,
          validTill,
          isActive: input.isActive ?? true,
          createdByType: actor.type,
          createdByEmail: actor.email,
        },
      });
      await tx.couponCode.createMany({
        data: generated.map((code) => ({ couponId: created.id, outletId, code })),
      });
      return serializeCoupon(created, { totalCodes: generated.length, redeemedCount: 0 });
    },
    { maxWait: 10_000, timeout: 30_000 }
  );
}

export async function updateOutletCoupon(
  outletId: string,
  couponId: string,
  input: UpdateOutletCouponPayload
): Promise<OutletCouponRecord> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon:outlet:${outletId}`}))`;

      const existing = await tx.outletCoupon.findFirst({ where: { id: couponId, outletId } });
      if (!existing) throw new HttpError(404, 'Coupon not found', 'COUPON_NOT_FOUND');

      if (input.code !== undefined && existing.type !== 'SINGLE') {
        throw new HttpError(400, 'Generated unique coupon codes cannot be renamed', 'COUPON_CODE_IMMUTABLE');
      }

      const nextDiscountType = input.discountType ?? existing.discountType;
      const nextDiscountValue = input.discountValue ?? existing.discountValue.toNumber();
      if (nextDiscountType === 'PERCENTAGE' && nextDiscountValue > 100) {
        throw new HttpError(400, 'Percentage discount cannot exceed 100%', 'VALIDATION_ERROR');
      }

      let nextCode: string | undefined;
      if (input.code !== undefined) {
        nextCode = input.code.trim().toUpperCase();
        if (nextCode !== existing.code) {
          await assertCodesAvailable(tx, outletId, [nextCode], existing.id);
        }
      }

      const updated = await tx.outletCoupon.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(nextCode !== undefined ? { code: nextCode } : {}),
          ...(input.discountType !== undefined ? { discountType: input.discountType } : {}),
          ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
          ...(input.minBillAmount !== undefined ? { minBillAmount: input.minBillAmount } : {}),
          ...(input.validTill !== undefined ? { validTill: parseDateOnly(input.validTill) } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      const statsOf = await couponStatsMap(tx, [updated]);
      return serializeCoupon(updated, statsOf(updated));
    },
    { maxWait: 10_000, timeout: 20_000 }
  );
}

export async function deleteOutletCoupon(outletId: string, couponId: string): Promise<{ deleted: boolean }> {
  const existing = await prisma.outletCoupon.findFirst({
    where: { id: couponId, outletId },
    select: { id: true },
  });
  if (!existing) throw new HttpError(404, 'Coupon not found', 'COUPON_NOT_FOUND');
  await prisma.outletCoupon.delete({ where: { id: existing.id } });
  return { deleted: true };
}

export interface ResolvedCoupon {
  coupon: OutletCoupon;
  couponCodeRow: CouponCode | null;
  code: string;
}

/**
 * Looks up and validates a coupon code for this outlet. Used by `/outlet/coupons/validate`,
 * `previewBill`, and `createBill` (inside the billing transaction).
 */
export async function resolveCouponForBill(
  db: Db,
  outletId: string,
  rawCode: string,
  billAmount?: number
): Promise<ResolvedCoupon> {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    throw new HttpError(400, 'Enter a coupon code', 'COUPON_REQUIRED');
  }

  const [single, unique] = await Promise.all([
    db.outletCoupon.findUnique({ where: { outletId_code: { outletId, code } } }),
    db.couponCode.findUnique({ where: { outletId_code: { outletId, code } }, include: { coupon: true } }),
  ]);

  const coupon = single ?? unique?.coupon ?? null;
  const couponCodeRow = unique ?? null;

  if (!coupon) {
    throw new HttpError(404, 'Coupon code not found for this outlet', 'COUPON_NOT_FOUND');
  }
  if (!coupon.isActive) {
    throw new HttpError(422, 'This coupon is currently inactive', 'COUPON_INACTIVE');
  }
  if (isCouponExpired(coupon.validTill)) {
    throw new HttpError(422, `This coupon expired on ${formatDateOnly(coupon.validTill)}`, 'COUPON_EXPIRED');
  }
  if (couponCodeRow && couponCodeRow.redeemedAt) {
    throw new HttpError(422, 'This coupon code has already been redeemed', 'COUPON_ALREADY_USED');
  }
  const minBill = coupon.minBillAmount.toNumber();
  if (billAmount !== undefined && minBill > 0 && billAmount < minBill) {
    throw new HttpError(
      422,
      `Minimum bill of ₹${minBill.toLocaleString('en-IN', { maximumFractionDigits: 2 })} is required for this coupon`,
      'COUPON_MIN_BILL',
      { minBillAmount: minBill }
    );
  }

  return { coupon, couponCodeRow, code };
}

export async function validateCoupon(outletId: string, rawCode: string, billAmount?: number): Promise<ValidatedCoupon> {
  const { coupon, code } = await resolveCouponForBill(prisma, outletId, rawCode, billAmount);
  return {
    couponId: coupon.id,
    code,
    name: coupon.name,
    type: coupon.type,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue.toNumber(),
    minBillAmount: coupon.minBillAmount.toNumber(),
    validTill: formatDateOnly(coupon.validTill),
  };
}
