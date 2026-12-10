import { Prisma, type MerchantPartner } from '@prisma/client';
import type {
  AdminMerchantBill,
  AdminMerchantDetail,
  AdminMerchantListItem,
  AdminMerchantOutlet,
  AdminMerchantReport,
  MerchantProgramSettings,
  MerchantRateSource,
} from '@lotmorewins/types';
import type { z } from 'zod';
import type {
  adminMerchantBillListQuerySchema,
  adminMerchantCreateSchema,
  adminMerchantListQuerySchema,
  adminMerchantOutletUpdateSchema,
  adminMerchantUpdateSchema,
  merchantSettingsUpdateSchema,
} from '@lotmorewins/validation';
import prisma from './prisma';
import { HttpError } from './auth';
import { SETTINGS_ID } from './settings';
import { CSV_MAX_ROWS, csvDateTime, toCsv, type CsvColumn } from './admin-csv';
import { merchantQr, merchantSettings, newMerchantCode, outletRates, paidOutTotal, payoutHoldUntil } from './merchants';
import { emailMerchantAdded, emailMerchantApproved, emailMerchantRejected, emailUpiChanged } from './merchant-emails';

/**
 * Super Admin side of the Merchant Partner programme: partners (list, detail, onboard, edit,
 * approve / suspend, rates, wallet corrections), all merchant bills, programme settings, outlet
 * switches and rates, and a summary report. Every route checks requireAdmin(req, 'merchants').
 * Cancelled bills stay in the bill lists, marked as cancelled, and count in no total.
 */

const D = Prisma.Decimal;
const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : Number(v));
const numOrNull = (v: Prisma.Decimal | null | undefined) => (v == null ? null : Number(v));

/** 'YYYY-MM-DD' (IST) → the instant the IST day starts. */
const istDayStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
const nextIstDay = (day: string) => new Date(istDayStart(day).getTime() + 24 * 3600 * 1000);

function createdAtRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: istDayStart(from) } : {}), ...(to ? { lt: nextIstDay(to) } : {}) };
}

// ============================================================================
// Partners
// ============================================================================

type ListQuery = z.output<typeof adminMerchantListQuerySchema>;

function merchantWhere(q: Pick<ListQuery, 'search' | 'status'>): Prisma.MerchantPartnerWhereInput {
  const s = q.search?.trim();
  return {
    ...(q.status ? { status: q.status } : {}),
    ...(s
      ? {
          OR: [
            { name: { contains: s, mode: 'insensitive' } },
            { contactName: { contains: s, mode: 'insensitive' } },
            { merchantCode: { contains: s, mode: 'insensitive' } },
            { mobile: { contains: s.replace(/\D/g, '') || s } },
            { email: { contains: s, mode: 'insensitive' } },
            { city: { contains: s, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

/** Balance, bills and guests for a set of partners, in three grouped queries. */
async function statsFor(ids: string[]) {
  const [balances, bills, guests] = await Promise.all([
    prisma.merchantWalletEntry.groupBy({ by: ['merchantPartnerId'], where: { merchantPartnerId: { in: ids } }, _sum: { amount: true } }),
    prisma.merchantBill.groupBy({
      by: ['merchantPartnerId'],
      where: { merchantPartnerId: { in: ids }, cancelledAt: null },
      _count: { _all: true },
      _sum: { billAmount: true, commissionAmount: true },
    }),
    prisma.merchantGuest.groupBy({ by: ['merchantPartnerId'], where: { merchantPartnerId: { in: ids } }, _count: { _all: true } }),
  ]);
  const balance = new Map(balances.map((b) => [b.merchantPartnerId, num(b._sum.amount)]));
  const bill = new Map(bills.map((b) => [b.merchantPartnerId, b]));
  const guest = new Map(guests.map((g) => [g.merchantPartnerId, g._count._all]));
  return (id: string) => ({
    balance: balance.get(id) ?? 0,
    bills: bill.get(id)?._count._all ?? 0,
    sales: num(bill.get(id)?._sum.billAmount),
    commission: num(bill.get(id)?._sum.commissionAmount),
    guests: guest.get(id) ?? 0,
  });
}

function toListItem(m: MerchantPartner, stats: ReturnType<Awaited<ReturnType<typeof statsFor>>>): AdminMerchantListItem {
  return {
    id: m.id,
    merchantCode: m.merchantCode,
    name: m.name,
    contactName: m.contactName,
    mobile: m.mobile,
    email: m.email,
    city: m.city,
    businessType: m.businessType,
    upiId: m.upiId,
    status: m.status,
    commissionOverride: numOrNull(m.commissionOverride),
    discountOverride: numOrNull(m.discountOverride),
    ...stats,
    imported: m.hopePartnerId != null,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    hasPassword: m.passwordHash != null || m.legacyPasswordHash != null,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function listMerchants(q: ListQuery): Promise<{ total: number; merchants: AdminMerchantListItem[] }> {
  const where = merchantWhere(q);
  const [total, rows] = await Promise.all([
    prisma.merchantPartner.count({ where }),
    prisma.merchantPartner.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
  ]);
  const stats = await statsFor(rows.map((r) => r.id));
  return { total, merchants: rows.map((m) => toListItem(m, stats(m.id))) };
}

export async function merchantsCsv(q: ListQuery): Promise<string> {
  const rows = await prisma.merchantPartner.findMany({ where: merchantWhere(q), orderBy: { createdAt: 'desc' }, take: CSV_MAX_ROWS });
  const stats = await statsFor(rows.map((r) => r.id));
  const items = rows.map((m) => toListItem(m, stats(m.id)));
  const columns: CsvColumn<AdminMerchantListItem>[] = [
    { header: 'Merchant code', value: (r) => r.merchantCode },
    { header: 'Business', value: (r) => r.name },
    { header: 'Contact', value: (r) => r.contactName },
    { header: 'Mobile', value: (r) => r.mobile },
    { header: 'Email', value: (r) => r.email },
    { header: 'City', value: (r) => r.city },
    { header: 'Business type', value: (r) => r.businessType },
    { header: 'UPI ID', value: (r) => r.upiId },
    { header: 'Status', value: (r) => (r.deletedAt ? 'DELETED' : r.status) },
    { header: 'Commission % (own)', value: (r) => r.commissionOverride },
    { header: 'Discount % (own)', value: (r) => r.discountOverride },
    { header: 'Guests', value: (r) => r.guests },
    { header: 'Bills', value: (r) => r.bills },
    { header: 'Sales (₹)', value: (r) => r.sales },
    { header: 'Commission (₹)', value: (r) => r.commission },
    { header: 'Wallet balance (₹)', value: (r) => r.balance },
    { header: 'From HOPE', value: (r) => (r.imported ? 'Yes' : 'No') },
    { header: 'Registered', value: (r) => csvDateTime(r.createdAt) },
  ];
  return toCsv(columns, items);
}

export const adminBillInclude = {
  merchantPartner: { select: { merchantCode: true, name: true } },
  guest: { select: { name: true, mobile: true } },
  outlet: { select: { name: true } },
} satisfies Prisma.MerchantBillInclude;

type AdminBillRow = Prisma.MerchantBillGetPayload<{ include: typeof adminBillInclude }>;

export function toAdminBill(b: AdminBillRow): AdminMerchantBill {
  return {
    id: b.id,
    billNumber: b.billNumber,
    merchantId: b.merchantPartnerId,
    merchantCode: b.merchantPartner.merchantCode,
    merchantName: b.merchantPartner.name,
    outletId: b.outletId,
    outletName: b.outlet?.name ?? null,
    guestName: b.guest.name,
    guestMobile: b.guest.mobile,
    billAmount: num(b.billAmount),
    discountPercentage: num(b.discountPercentage),
    discountAmount: num(b.discountAmount),
    taxableAmount: num(b.taxableAmount),
    serviceChargeAmount: num(b.serviceChargeAmount),
    gstPercentage: num(b.gstPercentage),
    gstAmount: num(b.gstAmount),
    roundOffAmount: num(b.finalAmount.minus(b.taxableAmount).minus(b.serviceChargeAmount).minus(b.gstAmount)),
    belowMinimumBill: b.belowMinimumBill,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason,
    finalAmount: num(b.finalAmount),
    commissionPercentage: num(b.commissionPercentage),
    commissionAmount: num(b.commissionAmount),
    rateSource: b.rateSource as MerchantRateSource,
    imported: b.hopeScanLogId != null,
    createdAt: b.createdAt.toISOString(),
  };
}

export async function getMerchantDetail(id: string): Promise<AdminMerchantDetail> {
  const m = await prisma.merchantPartner.findUnique({ where: { id } });
  if (!m) throw new HttpError(404, 'Merchant partner not found', 'NOT_FOUND');
  const settings = await merchantSettings();
  const [stats, paid, pending, bills, entries, payouts, guests, outlets] = await Promise.all([
    statsFor([id]),
    paidOutTotal({ merchantPartnerId: id }),
    prisma.merchantPayout.aggregate({ where: { merchantPartnerId: id, status: 'PENDING' }, _sum: { amount: true } }),
    prisma.merchantBill.findMany({ where: { merchantPartnerId: id }, include: adminBillInclude, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.merchantWalletEntry.findMany({
      where: { merchantPartnerId: id },
      include: { bill: { include: { outlet: { select: { name: true } }, guest: { select: { name: true } } } }, payout: { select: { payoutNumber: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
    prisma.merchantPayout.findMany({ where: { merchantPartnerId: id }, orderBy: { requestedAt: 'desc' }, take: 100 }),
    prisma.merchantGuest.findMany({
      where: { merchantPartnerId: id },
      // Only bills made with this partner's own QR: the guest may also use another partner's.
      include: {
        bills: { where: { merchantPartnerId: id, cancelledAt: null }, select: { billAmount: true, commissionAmount: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    outletRates(m, settings),
  ]);

  return {
    ...toListItem(m, stats(id)),
    address: m.address,
    pincode: m.pincode,
    referredByText: m.referredByText,
    paidOut: paid,
    pendingPayout: num(pending._sum.amount),
    payoutHoldUntil: payoutHoldUntil(m)?.toISOString() ?? null,
    qr: merchantQr(m),
    outlets,
    recentBills: bills.map(toAdminBill),
    entries: entries.map((e) => ({
      id: e.id,
      type: e.type,
      amount: num(e.amount),
      note: e.note,
      billNumber: e.bill?.billNumber ?? null,
      outletName: e.bill?.outlet?.name ?? null,
      guestName: e.bill?.guest.name ?? null,
      payoutNumber: e.payout?.payoutNumber ?? null,
      createdById: e.createdById,
      createdAt: e.createdAt.toISOString(),
    })),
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
    guestList: guests.map((g) => ({
      id: g.id,
      name: g.name,
      mobile: g.mobile,
      bills: g.bills.length,
      totalSpent: g.bills.reduce((s, b) => s + num(b.billAmount), 0),
      commission: g.bills.reduce((s, b) => s + num(b.commissionAmount), 0),
      lastVisitAt: g.bills.length ? new Date(Math.max(...g.bills.map((b) => b.createdAt.getTime()))).toISOString() : null,
      createdAt: g.createdAt.toISOString(),
    })),
  };
}

/** Unique mobile / email clash → a readable 409. */
function uniqueClash(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const target = String((error.meta as { target?: unknown } | undefined)?.target ?? '');
    if (target.includes('email')) throw new HttpError(409, 'Another merchant partner already uses this email', 'EMAIL_EXISTS');
    if (target.includes('mobile')) throw new HttpError(409, 'Another merchant partner already uses this mobile number', 'MOBILE_EXISTS');
    throw new HttpError(409, 'This merchant partner already exists', 'MERCHANT_EXISTS');
  }
  throw error;
}

/** Onboarded by Super Admin, ACTIVE by default. No password: the partner sets one with "Forgot password". */
export async function createMerchant(input: z.output<typeof adminMerchantCreateSchema>): Promise<AdminMerchantDetail> {
  try {
    const created = await prisma.merchantPartner.create({
      data: { ...input, merchantCode: await newMerchantCode(input.name) },
    });
    emailMerchantAdded(created);
    return getMerchantDetail(created.id);
  } catch (error) {
    uniqueClash(error);
  }
}

export async function updateMerchant(id: string, input: z.output<typeof adminMerchantUpdateSchema>): Promise<AdminMerchantDetail> {
  const existing = await prisma.merchantPartner.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, 'Merchant partner not found', 'NOT_FOUND');
  if (existing.deletedAt) {
    throw new HttpError(409, 'This partner deleted the account, so it cannot be changed. They can register again as a new partner.', 'MERCHANT_DELETED');
  }
  const upiChanged = input.upiId !== undefined && (input.upiId ?? null) !== existing.upiId;
  try {
    // A UPI ID set by the Super Admin is trusted: any payout hold ends.
    const updated = await prisma.merchantPartner.update({ where: { id }, data: { ...input, ...(upiChanged ? { upiChangedAt: null } : {}) } });
    if (updated.status !== existing.status) {
      if (updated.status === 'ACTIVE' && existing.status !== 'SUSPENDED') emailMerchantApproved(updated);
      if (updated.status === 'REJECTED') emailMerchantRejected(updated);
    }
    if (upiChanged && updated.upiId) emailUpiChanged(updated, updated.upiId, true);
  } catch (error) {
    uniqueClash(error);
  }
  return getMerchantDetail(id);
}

/** Same correction submitted twice this close together is refused as a double click. */
const ADJUSTMENT_DUPLICATE_MS = 60_000;

/** A Super Admin wallet correction (ADJUSTMENT entry). A debit may not take the balance below zero. */
export async function adjustMerchantWallet(
  id: string,
  input: { amount: number; note: string },
  adminId: string
): Promise<{ balance: number; entryId: string }> {
  const amount = new D(input.amount).toDecimalPlaces(2);
  return prisma.$transaction(async (tx) => {
    const merchant = await tx.merchantPartner.findUnique({ where: { id }, select: { id: true } });
    if (!merchant) throw new HttpError(404, 'Merchant partner not found', 'NOT_FOUND');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`merchant:wallet:${id}`}))`;

    const duplicate = await tx.merchantWalletEntry.findFirst({
      where: {
        merchantPartnerId: id,
        type: 'ADJUSTMENT',
        amount,
        note: input.note,
        createdById: adminId,
        createdAt: { gte: new Date(Date.now() - ADJUSTMENT_DUPLICATE_MS) },
      },
      select: { id: true },
    });
    if (duplicate) throw new HttpError(409, 'This same correction was saved moments ago', 'DUPLICATE_ADJUSTMENT');

    const sum = await tx.merchantWalletEntry.aggregate({ where: { merchantPartnerId: id }, _sum: { amount: true } });
    const balance = (sum._sum.amount ?? new D(0)).add(amount);
    // A cancelled bill can leave the wallet below zero; a credit is always welcome then.
    if (amount.lt(0) && balance.lt(0)) {
      throw new HttpError(422, `This would take the wallet below zero (balance ₹${num(sum._sum.amount)})`, 'BALANCE_TOO_LOW');
    }
    const entry = await tx.merchantWalletEntry.create({
      data: { merchantPartnerId: id, type: 'ADJUSTMENT', amount, note: input.note, createdById: adminId },
    });
    return { balance: num(balance), entryId: entry.id };
  });
}

// ============================================================================
// Bills
// ============================================================================

type BillQuery = z.output<typeof adminMerchantBillListQuerySchema>;

function billWhere(q: BillQuery): Prisma.MerchantBillWhereInput {
  const s = q.search?.trim();
  return {
    ...(q.merchantId ? { merchantPartnerId: q.merchantId } : {}),
    ...(q.outletId ? { outletId: q.outletId } : {}),
    ...(createdAtRange(q.from, q.to) ? { createdAt: createdAtRange(q.from, q.to) } : {}),
    ...(s
      ? {
          OR: [
            { billNumber: { contains: s, mode: 'insensitive' } },
            { guest: { name: { contains: s, mode: 'insensitive' } } },
            { guest: { mobile: { contains: s } } },
            { merchantPartner: { name: { contains: s, mode: 'insensitive' } } },
            { merchantPartner: { merchantCode: { contains: s, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

export async function listMerchantBills(q: BillQuery) {
  const where = billWhere(q);
  const counted: Prisma.MerchantBillWhereInput = { AND: [where, { cancelledAt: null }] };
  const [total, countedTotal, rows, sums] = await Promise.all([
    prisma.merchantBill.count({ where }),
    prisma.merchantBill.count({ where: counted }),
    prisma.merchantBill.findMany({ where, include: adminBillInclude, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
    prisma.merchantBill.aggregate({ where: counted, _sum: { billAmount: true, discountAmount: true, commissionAmount: true } }),
  ]);
  return {
    total,
    bills: rows.map(toAdminBill),
    totals: {
      bills: countedTotal,
      sales: num(sums._sum.billAmount),
      discount: num(sums._sum.discountAmount),
      commission: num(sums._sum.commissionAmount),
    },
  };
}

/**
 * Cancels a merchant bill (wrong amount, wrong person, a test). The bill stays on record as
 * Cancelled and leaves every total; its commission is taken back from the partner's wallet. If it
 * was already paid out the wallet goes below zero and the next commissions make it up.
 */
export async function cancelMerchantBill(id: string, reason: string, adminId: string): Promise<AdminMerchantBill> {
  const found = await prisma.merchantBill.findUnique({ where: { id }, select: { merchantPartnerId: true, billNumber: true } });
  if (!found) throw new HttpError(404, 'Bill not found', 'NOT_FOUND');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`merchant:wallet:${found.merchantPartnerId}`}))`;
    const updated = await tx.merchantBill.updateMany({
      where: { id, cancelledAt: null },
      data: { cancelledAt: new Date(), cancelReason: reason, cancelledById: adminId },
    });
    if (updated.count !== 1) throw new HttpError(409, 'This bill is already cancelled', 'BILL_ALREADY_CANCELLED');
    // Take back exactly what this bill put in the wallet.
    const credited = await tx.merchantWalletEntry.aggregate({ where: { billId: id }, _sum: { amount: true } });
    const amount = credited._sum.amount ?? new D(0);
    if (amount.gt(0)) {
      await tx.merchantWalletEntry.create({
        data: {
          merchantPartnerId: found.merchantPartnerId,
          type: 'COMMISSION_REVERSAL',
          amount: amount.neg(),
          billId: id,
          note: `Bill ${found.billNumber} cancelled: ${reason}`,
          createdById: adminId,
        },
      });
    }
  });
  return toAdminBill(await prisma.merchantBill.findUniqueOrThrow({ where: { id }, include: adminBillInclude }));
}

export async function merchantBillsCsv(q: BillQuery): Promise<string> {
  const rows = await prisma.merchantBill.findMany({ where: billWhere(q), include: adminBillInclude, orderBy: { createdAt: 'desc' }, take: CSV_MAX_ROWS });
  const columns: CsvColumn<AdminMerchantBill>[] = [
    { header: 'Bill number', value: (r) => r.billNumber },
    { header: 'Date', value: (r) => csvDateTime(r.createdAt) },
    { header: 'Outlet', value: (r) => r.outletName },
    { header: 'Merchant code', value: (r) => r.merchantCode },
    { header: 'Merchant', value: (r) => r.merchantName },
    { header: 'Guest', value: (r) => r.guestName },
    { header: 'Guest mobile', value: (r) => r.guestMobile },
    { header: 'Bill (₹)', value: (r) => r.billAmount },
    { header: 'Discount %', value: (r) => r.discountPercentage },
    { header: 'Discount (₹)', value: (r) => r.discountAmount },
    { header: 'After discount (₹)', value: (r) => r.taxableAmount },
    { header: 'Service charge (₹)', value: (r) => r.serviceChargeAmount },
    { header: 'GST %', value: (r) => r.gstPercentage },
    { header: 'GST (₹)', value: (r) => r.gstAmount },
    { header: 'Paid by guest (₹)', value: (r) => r.finalAmount },
    { header: 'Commission %', value: (r) => r.commissionPercentage },
    { header: 'Commission (₹)', value: (r) => r.commissionAmount },
    { header: 'Rate from', value: (r) => r.rateSource },
    { header: 'Status', value: (r) => (r.cancelledAt ? 'Cancelled' : 'Completed') },
    { header: 'Cancel reason', value: (r) => r.cancelReason },
  ];
  return toCsv(columns, rows.map(toAdminBill));
}

// ============================================================================
// Settings and outlets
// ============================================================================

export async function getMerchantProgramSettings(): Promise<MerchantProgramSettings> {
  const s = await prisma.programSetting.findUnique({ where: { id: SETTINGS_ID } });
  const base = await merchantSettings();
  return {
    commissionPercentage: base.commission,
    discountPercentage: base.discount,
    walletDisplay: base.display.walletDisplay,
    pointsPerRupee: base.display.pointsPerRupee,
    payoutEnabled: base.payout.enabled,
    payoutMinimum: base.payout.minimum,
    payoutWeekday: base.payout.weekday,
    androidAppUrl: s?.merchantAndroidAppUrl ?? null,
    androidAppLinkType: s?.merchantAndroidAppLinkType ?? 'STORE',
    iosAppUrl: s?.merchantIosAppUrl ?? null,
    iosAppLinkType: s?.merchantIosAppLinkType ?? 'STORE',
  };
}

export async function updateMerchantProgramSettings(
  input: z.output<typeof merchantSettingsUpdateSchema>,
  adminId: string
): Promise<MerchantProgramSettings> {
  const exists = await prisma.programSetting.findUnique({ where: { id: SETTINGS_ID }, select: { id: true } });
  if (!exists) throw new HttpError(409, 'Save the Programme settings once before the merchant settings', 'SETTINGS_MISSING');
  const data: Prisma.ProgramSettingUpdateInput = { updatedBy: adminId };
  if (input.commissionPercentage !== undefined) data.merchantCommissionPercentage = input.commissionPercentage;
  if (input.discountPercentage !== undefined) data.merchantDiscountPercentage = input.discountPercentage;
  if (input.walletDisplay !== undefined) data.merchantWalletDisplay = input.walletDisplay;
  if (input.payoutEnabled !== undefined) data.merchantPayoutEnabled = input.payoutEnabled;
  if (input.payoutMinimum !== undefined) data.merchantPayoutMinimum = input.payoutMinimum;
  if (input.payoutWeekday !== undefined) data.merchantPayoutWeekday = input.payoutWeekday;
  if (input.androidAppUrl !== undefined) data.merchantAndroidAppUrl = input.androidAppUrl;
  if (input.androidAppLinkType !== undefined) data.merchantAndroidAppLinkType = input.androidAppLinkType;
  if (input.iosAppUrl !== undefined) data.merchantIosAppUrl = input.iosAppUrl;
  if (input.iosAppLinkType !== undefined) data.merchantIosAppLinkType = input.iosAppLinkType;
  await prisma.programSetting.update({ where: { id: SETTINGS_ID }, data });
  return getMerchantProgramSettings();
}

export async function listMerchantOutlets(): Promise<AdminMerchantOutlet[]> {
  const settings = await merchantSettings();
  const [outlets, stats] = await Promise.all([
    prisma.outlet.findMany({
      select: { id: true, name: true, status: true, merchantProgramEnabled: true, merchantCommissionPercentage: true, merchantDiscountPercentage: true },
      orderBy: { name: 'asc' },
    }),
    prisma.merchantBill.groupBy({ by: ['outletId'], where: { cancelledAt: null }, _count: { _all: true }, _sum: { billAmount: true, commissionAmount: true } }),
  ]);
  const byOutlet = new Map(stats.map((s) => [s.outletId, s]));
  return outlets.map((o) => ({
    id: o.id,
    name: o.name,
    status: o.status,
    merchantProgramEnabled: o.merchantProgramEnabled,
    merchantCommissionPercentage: numOrNull(o.merchantCommissionPercentage),
    merchantDiscountPercentage: numOrNull(o.merchantDiscountPercentage),
    effectiveCommissionPercentage: num(o.merchantCommissionPercentage ?? settings.commission),
    effectiveDiscountPercentage: num(o.merchantDiscountPercentage ?? settings.discount),
    bills: byOutlet.get(o.id)?._count._all ?? 0,
    sales: num(byOutlet.get(o.id)?._sum.billAmount),
    commission: num(byOutlet.get(o.id)?._sum.commissionAmount),
  }));
}

export async function updateMerchantOutlet(id: string, input: z.output<typeof adminMerchantOutletUpdateSchema>): Promise<AdminMerchantOutlet> {
  const outlet = await prisma.outlet.findUnique({ where: { id }, select: { id: true } });
  if (!outlet) throw new HttpError(404, 'Outlet not found', 'NOT_FOUND');
  await prisma.outlet.update({ where: { id }, data: input });
  const row = (await listMerchantOutlets()).find((o) => o.id === id);
  if (!row) throw new HttpError(404, 'Outlet not found', 'NOT_FOUND');
  return row;
}

// ============================================================================
// Report
// ============================================================================

export async function merchantReport(from?: string, to?: string): Promise<AdminMerchantReport> {
  const range = createdAtRange(from, to);
  const billFilter: Prisma.MerchantBillWhereInput = { cancelledAt: null, ...(range ? { createdAt: range } : {}) };
  const [statuses, bills, guests, balance, pending, paid, byOutlet, importedNoOutlet, top] = await Promise.all([
    prisma.merchantPartner.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.merchantBill.aggregate({ where: billFilter, _count: { _all: true }, _sum: { billAmount: true, discountAmount: true, commissionAmount: true } }),
    prisma.merchantBill.findMany({ where: billFilter, distinct: ['guestId'], select: { guestId: true } }),
    prisma.merchantWalletEntry.aggregate({ _sum: { amount: true } }),
    prisma.merchantPayout.aggregate({ where: { status: 'PENDING' }, _sum: { amount: true } }),
    paidOutTotal(),
    prisma.merchantBill.groupBy({
      by: ['outletId'],
      where: billFilter,
      _count: { _all: true },
      _sum: { billAmount: true, discountAmount: true, finalAmount: true, commissionAmount: true },
    }),
    // Bills without an outlet: HOPE imports never had one; on any other bill the outlet was deleted.
    prisma.merchantBill.aggregate({
      where: { ...billFilter, outletId: null, hopeScanLogId: { not: null } },
      _count: { _all: true },
      _sum: { billAmount: true, discountAmount: true, finalAmount: true, commissionAmount: true },
    }),
    prisma.merchantBill.groupBy({
      by: ['merchantPartnerId'],
      where: billFilter,
      _count: { _all: true },
      _sum: { billAmount: true, commissionAmount: true },
      orderBy: { _sum: { commissionAmount: 'desc' } },
      take: 10,
    }),
  ]);

  const count = (s: string) => statuses.find((r) => r.status === s)?._count._all ?? 0;
  const [outletNames, merchants] = await Promise.all([
    prisma.outlet.findMany({ where: { id: { in: byOutlet.map((o) => o.outletId).filter((v): v is string => !!v) } }, select: { id: true, name: true } }),
    prisma.merchantPartner.findMany({ where: { id: { in: top.map((t) => t.merchantPartnerId) } }, select: { id: true, merchantCode: true, name: true } }),
  ]);
  const outletName = new Map(outletNames.map((o) => [o.id, o.name]));
  const merchant = new Map(merchants.map((m) => [m.id, m]));

  return {
    range: { from: from ?? null, to: to ?? null },
    merchants: {
      total: statuses.reduce((s, r) => s + r._count._all, 0),
      active: count('ACTIVE'),
      pending: count('PENDING'),
      suspended: count('SUSPENDED'),
      rejected: count('REJECTED'),
    },
    bills: {
      count: bills._count._all,
      sales: num(bills._sum.billAmount),
      discount: num(bills._sum.discountAmount),
      commission: num(bills._sum.commissionAmount),
      guests: guests.length,
    },
    liability: { walletBalance: num(balance._sum.amount), pendingPayouts: num(pending._sum.amount) },
    paidOut: paid,
    byOutlet: byOutlet
      .flatMap((o) => {
        const row = (name: string, bills: number, sum: typeof o._sum) => ({
          outletId: o.outletId,
          outletName: name,
          bills,
          sales: num(sum.billAmount),
          discount: num(sum.discountAmount),
          paidByGuests: num(sum.finalAmount),
          commission: num(sum.commissionAmount),
        });
        if (o.outletId) return [row(outletName.get(o.outletId) ?? 'Unknown outlet', o._count._all, o._sum)];
        const hope = importedNoOutlet;
        const less = (k: keyof typeof o._sum) => new D(o._sum[k] ?? 0).minus(hope._sum[k] ?? 0);
        const deleted = o._count._all - hope._count._all;
        return [
          ...(hope._count._all ? [row('No outlet (imported from HOPE)', hope._count._all, hope._sum)] : []),
          ...(deleted
            ? [
                row('Deleted outlet', deleted, {
                  billAmount: less('billAmount'),
                  discountAmount: less('discountAmount'),
                  finalAmount: less('finalAmount'),
                  commissionAmount: less('commissionAmount'),
                }),
              ]
            : []),
        ];
      })
      .sort((a, b) => b.sales - a.sales),
    topMerchants: top.map((t) => ({
      id: t.merchantPartnerId,
      merchantCode: merchant.get(t.merchantPartnerId)?.merchantCode ?? '',
      name: merchant.get(t.merchantPartnerId)?.name ?? '',
      bills: t._count._all,
      sales: num(t._sum.billAmount),
      commission: num(t._sum.commissionAmount),
    })),
  };
}

/** The outlet statement: what each outlet sold to merchant guests and the commission it cost, for the dates. */
export async function merchantReportCsv(from?: string, to?: string): Promise<string> {
  const { byOutlet } = await merchantReport(from, to);
  const period = `${from ?? 'start'} to ${to ?? 'today'}`;
  return toCsv<AdminMerchantReport['byOutlet'][number]>(
    [
      { header: 'Period', value: () => period },
      { header: 'Outlet', value: (r) => r.outletName },
      { header: 'Bills', value: (r) => r.bills },
      { header: 'Sales (₹)', value: (r) => r.sales },
      { header: 'Guest discount (₹)', value: (r) => r.discount },
      { header: 'Paid by guests (₹)', value: (r) => r.paidByGuests },
      { header: 'Merchant commission (₹)', value: (r) => r.commission },
    ],
    byOutlet
  );
}
