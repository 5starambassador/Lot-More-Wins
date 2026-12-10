import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { Prisma, type MerchantPayout } from '@prisma/client';
import type {
  AdminMerchantPayout,
  AdminMerchantPayoutList,
  PayoutSheetRowResult,
  PayoutUploadRecord,
  PayoutUploadResult,
  SuperAdminProfile,
  WeeklyPayoutRunResult,
} from '@lotmorewins/types';
import { MERCHANT_PAYOUT_SHEET_COLUMNS } from '@lotmorewins/validation';
import prisma from './prisma';
import { HttpError } from './auth';
import { csvDateTime } from './admin-csv';
import { istWeekday, istWeekKey } from './cash-wallet';
import { parsePaidOn, readSheet, type SheetRow } from './finance';
import { merchantSettings, payoutHoldUntil } from './merchants';
import { emailPayoutsSettled } from './merchant-emails';

/**
 * Merchant payouts: LMW's weekly UPI payout engine, run on the merchant wallet.
 *
 * The merchant wallet is a ledger in ₹ (balance = sum of entries). Unlike the old LMW cash wallet,
 * a payout takes its amount out of the wallet when it is created (a PAYOUT entry of −amount), so
 * the balance the partner sees is what is still theirs to be paid. If Finance marks the payout
 * Failed, or it is cancelled, a +amount PAYOUT entry returns it; if Finance paid less than the
 * payout, the unpaid part is returned the same way. HOPE payouts were imported the same way.
 *
 * 1. Weekly run (cron, on the payout weekday in IST, or "Run now"): every ACTIVE partner with a UPI
 *    ID and a balance at or above the minimum gets one Pending payout for the whole balance. One
 *    weekly payout per partner per IST week, so a re-run adds nothing. A partner who changed the UPI
 *    ID less than 24 hours ago is skipped, and paid by the run of the next day or the day after.
 * 2. Finance downloads the Excel sheet of payouts, pays by UPI outside the system, fills in
 *    upi_txn_ref, paid_on and status (PAID / FAILED), and uploads it.
 * 3. The upload is checked row by row first; one bad row rejects the whole file. Applying runs in
 *    one transaction under the wallet locks, settles each payout at most once (uploading the same
 *    sheet again changes nothing) and logs who uploaded which file.
 *
 * Every write to a merchant wallet holds the same advisory lock as billing ("merchant:wallet:<id>").
 */

const D = Prisma.Decimal;
const ZERO = new D(0);
const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : Number(v));
const DAY_MS = 24 * 60 * 60 * 1000;
type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

async function lockMerchantWallet(tx: Tx, merchantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`merchant:wallet:${merchantId}`}))`;
}

async function balanceOf(db: Db, merchantId: string): Promise<Prisma.Decimal> {
  const sum = await db.merchantWalletEntry.aggregate({ where: { merchantPartnerId: merchantId }, _sum: { amount: true } });
  return sum._sum.amount ?? ZERO;
}

function newPayoutNumber(now = new Date()) {
  const ymd = new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  return `LMW-MPO-${ymd}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

type CreateOutcome =
  | { payout: MerchantPayout; reason: null }
  | { payout: null; reason: 'NOT_ACTIVE' | 'NOTE_REQUIRED' | 'NO_UPI' | 'UPI_HOLD' | 'BELOW_MINIMUM' | 'WEEK_EXISTS' | 'AMOUNT_TOO_HIGH' };

/**
 * Creates a Pending payout and takes its amount out of the wallet. Weekly: the whole balance, if at
 * or above the minimum and no weekly payout exists for this week. Manual: `amount`, or the whole
 * balance; a SUSPENDED partner can be paid what they earned, with a note saying why.
 */
async function createPendingPayout(
  tx: Tx,
  merchantId: string,
  opts: { source: 'WEEKLY'; minimum: Prisma.Decimal; weekKey: string } | { source: 'MANUAL'; amount?: Prisma.Decimal; note?: string; adminId: string }
): Promise<CreateOutcome> {
  await lockMerchantWallet(tx, merchantId);
  const merchant = await tx.merchantPartner.findUniqueOrThrow({ where: { id: merchantId } });
  if (merchant.status !== 'ACTIVE') {
    if (opts.source === 'WEEKLY' || merchant.status !== 'SUSPENDED') return { payout: null, reason: 'NOT_ACTIVE' };
    if (!opts.note) return { payout: null, reason: 'NOTE_REQUIRED' };
  }
  if (!merchant.upiId) return { payout: null, reason: 'NO_UPI' };
  if (payoutHoldUntil(merchant)) return { payout: null, reason: 'UPI_HOLD' };

  const balance = await balanceOf(tx, merchantId);
  let amount: Prisma.Decimal;
  if (opts.source === 'WEEKLY') {
    if (balance.lt(opts.minimum) || balance.lte(0)) return { payout: null, reason: 'BELOW_MINIMUM' };
    const existing = await tx.merchantPayout.findUnique({
      where: { merchantPartnerId_weekKey: { merchantPartnerId: merchantId, weekKey: opts.weekKey } },
      select: { id: true },
    });
    if (existing) return { payout: null, reason: 'WEEK_EXISTS' };
    amount = balance;
  } else {
    amount = opts.amount ?? balance;
    if (amount.lte(0)) return { payout: null, reason: 'BELOW_MINIMUM' };
    if (amount.gt(balance)) return { payout: null, reason: 'AMOUNT_TOO_HIGH' };
  }

  const payout = await tx.merchantPayout.create({
    data: {
      payoutNumber: newPayoutNumber(),
      merchantPartnerId: merchantId,
      amount,
      status: 'PENDING',
      source: opts.source,
      upiId: merchant.upiId,
      weekKey: opts.source === 'WEEKLY' ? opts.weekKey : null,
      ...(opts.source === 'MANUAL' ? { note: opts.note ?? null, createdById: opts.adminId } : {}),
    },
  });
  await tx.merchantWalletEntry.create({
    data: {
      merchantPartnerId: merchantId,
      type: 'PAYOUT',
      amount: amount.neg(),
      payoutId: payout.id,
      note: `Payout ${payout.payoutNumber} to ${merchant.upiId}`,
    },
  });
  return { payout, reason: null };
}

/**
 * This week's Pending payouts. Runs only on the configured IST weekday with the weekly payout on,
 * unless forced ("Run now"); running again in the same IST week adds nothing.
 */
export async function runMerchantWeeklyPayouts(options: { now?: Date; force?: boolean } = {}): Promise<WeeklyPayoutRunResult> {
  const now = options.now ?? new Date();
  const { payout: settings } = await merchantSettings();
  // The two days after the payout day finish that run for partners whose UPI change held it back.
  const daysLate = options.force ? 0 : (istWeekday(now) - settings.weekday + 7) % 7;
  const catchUp = daysLate === 1 || daysLate === 2;
  const weekKey = istWeekKey(new Date(now.getTime() - (catchUp ? daysLate * DAY_MS : 0)));
  const result: WeeklyPayoutRunResult = { weekKey, ran: false, reason: null, created: 0, createdAmount: 0, skippedNoUpi: 0, skippedExisting: 0, skippedUpiHold: 0 };
  if (!settings.enabled && !options.force) return { ...result, reason: 'Merchant weekly payout is turned off' };
  if (daysLate > 2) {
    return { ...result, reason: `Today is not the merchant payout day (weekday ${settings.weekday})` };
  }
  result.ran = true;
  const minimum = new D(settings.minimum);

  // Candidates from the ledger totals; each is checked again exactly under its wallet lock.
  const totals = await prisma.merchantWalletEntry.groupBy({
    by: ['merchantPartnerId'],
    where: {
      merchantPartner: {
        status: 'ACTIVE',
        ...(catchUp ? { upiChangedAt: { gte: new Date(now.getTime() - (daysLate + 2) * DAY_MS) } } : {}),
      },
    },
    _sum: { amount: true },
  });
  const candidates = totals.filter((t) => (t._sum.amount ?? ZERO).gte(minimum) && (t._sum.amount ?? ZERO).gt(0)).map((t) => t.merchantPartnerId);

  let created = ZERO;
  for (const merchantId of candidates) {
    const outcome = await prisma.$transaction((tx) => createPendingPayout(tx, merchantId, { source: 'WEEKLY', minimum, weekKey }), {
      maxWait: 10_000,
      timeout: 20_000,
    });
    if (outcome.payout) {
      result.created++;
      created = created.add(outcome.payout.amount);
    } else if (outcome.reason === 'NO_UPI') result.skippedNoUpi++;
    else if (outcome.reason === 'UPI_HOLD') result.skippedUpiHold!++;
    else if (outcome.reason === 'WEEK_EXISTS') result.skippedExisting++;
  }
  result.createdAmount = created.toNumber();
  return result;
}

/** Super Admin: a payout outside the weekly run (the whole balance, or a part of it). */
export async function createManualMerchantPayout(
  merchantId: string,
  input: { amount?: number; note?: string },
  adminId: string
): Promise<AdminMerchantPayout> {
  const exists = await prisma.merchantPartner.findUnique({ where: { id: merchantId }, select: { id: true } });
  if (!exists) throw new HttpError(404, 'Merchant partner not found', 'NOT_FOUND');
  const outcome = await prisma.$transaction(
    (tx) =>
      createPendingPayout(tx, merchantId, {
        source: 'MANUAL',
        amount: input.amount != null ? new D(input.amount).toDecimalPlaces(2) : undefined,
        note: input.note,
        adminId,
      }),
    { maxWait: 10_000, timeout: 20_000 }
  );
  if (!outcome.payout) {
    const messages = {
      NOT_ACTIVE: 'Only an active or suspended merchant partner can be paid out',
      NOTE_REQUIRED: 'This merchant partner is suspended. Add a note saying why they are being paid.',
      UPI_HOLD: 'The UPI ID was changed less than 24 hours ago. Payouts are on hold until then.',
      NO_UPI: 'This merchant partner has no UPI ID yet',
      BELOW_MINIMUM: 'There is no money in the wallet to pay out',
      AMOUNT_TOO_HIGH: 'The amount is more than the wallet balance',
      WEEK_EXISTS: 'This week’s payout already exists',
    } as const;
    throw new HttpError(422, messages[outcome.reason], `PAYOUT_${outcome.reason}`);
  }
  return getAdminPayout(outcome.payout.id);
}

/** Super Admin: cancel a Pending payout; its amount goes back into the wallet. */
export async function cancelMerchantPayout(payoutId: string, note: string): Promise<AdminMerchantPayout> {
  await prisma.$transaction(async (tx) => {
    const payout = await tx.merchantPayout.findUnique({ where: { id: payoutId } });
    if (!payout) throw new HttpError(404, 'Payout not found', 'NOT_FOUND');
    await lockMerchantWallet(tx, payout.merchantPartnerId);
    const updated = await tx.merchantPayout.updateMany({
      where: { id: payoutId, status: 'PENDING' },
      data: { status: 'CANCELLED', failureNote: note, settledAt: new Date() },
    });
    if (updated.count !== 1) throw new HttpError(409, 'Only a Pending payout can be cancelled', 'PAYOUT_NOT_PENDING');
    await tx.merchantWalletEntry.create({
      data: {
        merchantPartnerId: payout.merchantPartnerId,
        type: 'PAYOUT',
        amount: payout.amount,
        payoutId,
        note: `Payout ${payout.payoutNumber} cancelled; amount returned (${note})`,
      },
    });
  });
  return getAdminPayout(payoutId);
}

// ============================================================================
// List and Excel sheet
// ============================================================================

type ListQuery = {
  page: number;
  limit: number;
  search?: string;
  merchantId?: string;
  status?: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
  from?: string;
  to?: string;
};

const istDayStart = (day: string) => new Date(`${day}T00:00:00+05:30`);

function payoutWhere(q: ListQuery): Prisma.MerchantPayoutWhereInput {
  const s = q.search?.trim();
  const requestedAt =
    q.from || q.to
      ? { ...(q.from ? { gte: istDayStart(q.from) } : {}), ...(q.to ? { lt: new Date(istDayStart(q.to).getTime() + 86_400_000) } : {}) }
      : undefined;
  return {
    ...(q.status ? { status: q.status } : {}),
    ...(q.merchantId ? { merchantPartnerId: q.merchantId } : {}),
    ...(requestedAt ? { requestedAt } : {}),
    ...(s
      ? {
          OR: [
            { payoutNumber: { contains: s, mode: 'insensitive' } },
            { upiId: { contains: s, mode: 'insensitive' } },
            { upiTxnRef: { contains: s, mode: 'insensitive' } },
            { merchantPartner: { name: { contains: s, mode: 'insensitive' } } },
            { merchantPartner: { merchantCode: { contains: s, mode: 'insensitive' } } },
            { merchantPartner: { mobile: { contains: s } } },
          ],
        }
      : {}),
  };
}

const payoutInclude = { merchantPartner: { select: { id: true, merchantCode: true, name: true, mobile: true } } } satisfies Prisma.MerchantPayoutInclude;
type PayoutRow = Prisma.MerchantPayoutGetPayload<{ include: typeof payoutInclude }>;

function toAdminPayout(p: PayoutRow): AdminMerchantPayout {
  return {
    id: p.id,
    payoutNumber: p.payoutNumber,
    amount: num(p.amount),
    status: p.status,
    source: p.source,
    weekKey: p.weekKey,
    upiId: p.upiId,
    requestedAt: p.requestedAt.toISOString(),
    paidAmount: p.paidAmount == null ? null : num(p.paidAmount),
    paidOn: p.paidOn ? p.paidOn.toISOString().slice(0, 10) : null,
    upiTxnRef: p.upiTxnRef,
    failureNote: p.failureNote,
    note: p.note,
    settledAt: p.settledAt?.toISOString() ?? null,
    imported: p.hopePayoutId != null,
    merchant: p.merchantPartner,
  };
}

async function getAdminPayout(id: string): Promise<AdminMerchantPayout> {
  return toAdminPayout(await prisma.merchantPayout.findUniqueOrThrow({ where: { id }, include: payoutInclude }));
}

export async function listMerchantPayouts(q: ListQuery): Promise<AdminMerchantPayoutList> {
  const where = payoutWhere(q);
  const [total, rows, sums, pending] = await Promise.all([
    prisma.merchantPayout.count({ where }),
    prisma.merchantPayout.findMany({ where, include: payoutInclude, orderBy: { requestedAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
    prisma.merchantPayout.aggregate({ where, _sum: { amount: true, paidAmount: true } }),
    prisma.merchantPayout.aggregate({ where: { status: 'PENDING' }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / q.limit));
  return {
    payouts: rows.map(toAdminPayout),
    totals: {
      pendingCount: pending._count._all,
      pendingAmount: num(pending._sum.amount),
      count: total,
      amount: num(sums._sum.amount),
      paidAmount: num(sums._sum.paidAmount),
    },
    meta: { page: q.page, limit: q.limit, total, totalPages, hasNextPage: q.page < totalPages, hasPrevPage: q.page > 1 },
  };
}

const EXPORT_MAX_ROWS = 20_000;
const istDate = (d: Date) => csvDateTime(d).slice(0, 10);

/** "Payouts" (the sheet Finance fills in and uploads) and "Wallets" (every non-zero merchant balance). */
export async function merchantPayoutWorkbook(q: ListQuery): Promise<Buffer> {
  const [payouts, balances] = await Promise.all([
    prisma.merchantPayout.findMany({ where: payoutWhere(q), include: payoutInclude, orderBy: { requestedAt: 'asc' }, take: EXPORT_MAX_ROWS }),
    prisma.merchantWalletEntry.groupBy({ by: ['merchantPartnerId'], _sum: { amount: true } }),
  ]);

  const book = new ExcelJS.Workbook();
  book.created = new Date();
  const sheet = book.addWorksheet('Payouts');
  sheet.columns = MERCHANT_PAYOUT_SHEET_COLUMNS.map((key) => ({ header: key, key, width: key === 'merchant_name' ? 28 : 20 }));
  for (const p of payouts) {
    sheet.addRow({
      payout_id: p.payoutNumber,
      merchant_code: p.merchantPartner.merchantCode,
      merchant_name: p.merchantPartner.name,
      mobile: p.merchantPartner.mobile,
      upi_id: p.upiId,
      amount: num(p.amount),
      requested_on: istDate(p.requestedAt),
      source: p.source,
      // Finance fills these in after paying; settled payouts show what was recorded.
      upi_txn_ref: p.upiTxnRef ?? '',
      paid_on: p.paidOn ? p.paidOn.toISOString().slice(0, 10) : '',
      status: p.status,
    });
  }
  sheet.getRow(1).font = { bold: true };
  sheet.getColumn('amount').numFmt = '0.00';
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const nonZero = balances.filter((b) => !(b._sum.amount ?? ZERO).isZero());
  const merchants = await prisma.merchantPartner.findMany({
    where: { id: { in: nonZero.map((b) => b.merchantPartnerId) } },
    select: { id: true, merchantCode: true, name: true, mobile: true, upiId: true, status: true },
  });
  const balanceOfId = new Map(nonZero.map((b) => [b.merchantPartnerId, num(b._sum.amount)]));
  const wallets = book.addWorksheet('Wallets');
  wallets.columns = [
    { header: 'merchant_code', key: 'code', width: 16 },
    { header: 'merchant_name', key: 'name', width: 28 },
    { header: 'mobile', key: 'mobile', width: 14 },
    { header: 'upi_id', key: 'upi', width: 28 },
    { header: 'status', key: 'status', width: 12 },
    { header: 'balance', key: 'balance', width: 12 },
  ];
  for (const m of merchants.sort((a, b) => (balanceOfId.get(b.id) ?? 0) - (balanceOfId.get(a.id) ?? 0))) {
    wallets.addRow({ code: m.merchantCode, name: m.name, mobile: m.mobile, upi: m.upiId ?? '', status: m.status, balance: balanceOfId.get(m.id) ?? 0 });
  }
  wallets.getRow(1).font = { bold: true };
  wallets.getColumn('balance').numFmt = '0.00';
  return Buffer.from(await book.xlsx.writeBuffer());
}

// ============================================================================
// Sheet upload
// ============================================================================

const TXN_REF = /^[A-Za-z0-9][A-Za-z0-9/_-]{3,63}$/;
const AMOUNT = /^\d+(\.\d{1,2})?$/;

interface PlannedRow {
  result: PayoutSheetRowResult;
  payout?: MerchantPayout;
  paidAmount?: Prisma.Decimal;
  paidOn?: Date;
  upiTxnRef?: string;
}

/** Checks every row against the database; changes nothing. */
async function planSheet(db: Db, rows: SheetRow[]): Promise<PlannedRow[]> {
  const numbers = [...new Set(rows.map((r) => r.cells.payout_id?.toUpperCase()).filter(Boolean))];
  const refs = [...new Set(rows.map((r) => r.cells.upi_txn_ref).filter(Boolean))];
  const [payouts, refOwners] = await Promise.all([
    db.merchantPayout.findMany({ where: { payoutNumber: { in: numbers } }, include: { merchantPartner: { select: { name: true } } } }),
    db.merchantPayout.findMany({ where: { upiTxnRef: { in: refs } }, select: { payoutNumber: true, upiTxnRef: true } }),
  ]);
  const byNumber = new Map(payouts.map((p) => [p.payoutNumber, p]));
  const refOwner = new Map(refOwners.map((p) => [p.upiTxnRef!, p.payoutNumber]));
  const seenIds = new Map<string, number>();
  const seenRefs = new Map<string, number>();
  const todayIst = istDate(new Date());

  return rows.map(({ row, cells }) => {
    const errors: string[] = [];
    const number = (cells.payout_id ?? '').toUpperCase();
    const status = (cells.status || 'PENDING').toUpperCase();
    const ref = cells.upi_txn_ref ?? '';
    const payout = number ? byNumber.get(number) : undefined;
    const result: PayoutSheetRowResult = {
      row,
      payoutNumber: number || null,
      partnerName: payout?.merchantPartner.name ?? (cells.merchant_name || null),
      amount: AMOUNT.test(cells.amount ?? '') ? Number(cells.amount) : null,
      action: 'ERROR',
      note: null,
      errors,
    };

    if (!number) errors.push('payout_id is empty');
    else if (!payout) errors.push(`Payout ${number} does not exist`);
    if (number && seenIds.has(number)) errors.push(`Payout ${number} is also on row ${seenIds.get(number)}`);
    else if (number) seenIds.set(number, row);
    if (!['PAID', 'PENDING', 'FAILED'].includes(status)) errors.push('status must be PAID, PENDING or FAILED');
    if (payout && (cells.upi_id ?? '').toLowerCase() !== payout.upiId.toLowerCase()) {
      errors.push(`upi_id does not match the payout (${payout.upiId}); download the sheet again`);
    }

    const planned: PlannedRow = { result, payout };
    const settledAs = payout && payout.status !== 'PENDING' ? payout.status : null;
    if (status === 'PAID') {
      const paidAmount = AMOUNT.test(cells.amount ?? '') ? new D(cells.amount) : null;
      if (!paidAmount) errors.push('amount must be a number with at most 2 decimals');
      else if (paidAmount.lte(0)) errors.push('amount must be greater than 0');
      else if (payout && paidAmount.gt(payout.amount)) errors.push(`amount is more than the payout amount (₹${payout.amount.toFixed(2)})`);
      if (!ref) errors.push('upi_txn_ref is required for a PAID row');
      else if (!TXN_REF.test(ref)) errors.push('upi_txn_ref must be 4–64 letters, digits, / _ or -');
      else if (seenRefs.has(ref)) errors.push(`upi_txn_ref is also used on row ${seenRefs.get(ref)}`);
      else {
        seenRefs.set(ref, row);
        const owner = refOwner.get(ref);
        if (owner && owner !== number) errors.push(`upi_txn_ref is already recorded for payout ${owner}`);
      }
      const paidOn = cells.paid_on ? parsePaidOn(cells.paid_on) : null;
      if (!cells.paid_on) errors.push('paid_on is required for a PAID row');
      else if (!paidOn) errors.push('paid_on must be a date (YYYY-MM-DD or DD-MM-YYYY)');
      else if (paidOn.toISOString().slice(0, 10) > todayIst) errors.push('paid_on is in the future');
      else if (payout && paidOn.toISOString().slice(0, 10) < istDate(payout.requestedAt)) errors.push('paid_on is before the payout was requested');

      if (payout && errors.length === 0) {
        if (settledAs === 'PAID') {
          if (payout.upiTxnRef === ref && payout.paidAmount?.equals(paidAmount!)) {
            result.action = 'UNCHANGED';
            result.note = 'Already paid by an earlier upload';
          } else errors.push(`Already paid earlier with UPI ref ${payout.upiTxnRef} for ₹${payout.paidAmount?.toFixed(2)}`);
        } else if (settledAs) {
          errors.push(`This payout was ${settledAs.toLowerCase()} earlier and cannot be paid; its amount is back in the wallet`);
        } else {
          result.action = 'PAID';
          Object.assign(planned, { paidAmount: paidAmount!, paidOn: paidOn!, upiTxnRef: ref });
        }
      }
    } else if (payout && errors.length === 0) {
      if (status === 'FAILED') {
        if (!settledAs) result.action = 'FAILED';
        else if (settledAs === 'FAILED') ((result.action = 'UNCHANGED'), (result.note = 'Already marked failed'));
        else errors.push(`This payout is already ${settledAs.toLowerCase()} and cannot be marked failed`);
      } else {
        result.action = 'UNCHANGED';
        result.note = settledAs ? `Already ${settledAs.toLowerCase()}; PENDING on the sheet changes nothing` : 'Still pending';
      }
    }
    if (errors.length) result.action = 'ERROR';
    return planned;
  });
}

function summarize(fileName: string, planned: PlannedRow[], applied: boolean, uploadId: string | null): PayoutUploadResult {
  const rows = planned.map((p) => p.result);
  const count = (a: string) => rows.filter((r) => r.action === a).length;
  return {
    applied,
    uploadId,
    fileName,
    rowCount: rows.length,
    paidCount: count('PAID'),
    failedCount: count('FAILED'),
    unchangedCount: count('UNCHANGED'),
    errorCount: count('ERROR'),
    paidAmount: planned.reduce((s, p) => (p.result.action === 'PAID' ? s.plus(p.paidAmount!) : s), ZERO).toNumber(),
    rows,
  };
}

/**
 * Checks the sheet and, with apply, applies it in one transaction: every row is checked again under
 * the wallet locks, then each PAID row marks its payout Paid (returning any unpaid part to the
 * wallet) and each FAILED row marks it Failed and returns its amount. Any error rejects the file.
 */
export async function uploadMerchantPayoutSheet(
  input: { fileName: string; base64: string; apply: boolean },
  admin: SuperAdminProfile
): Promise<PayoutUploadResult> {
  const data = Buffer.from(input.base64, 'base64');
  if (data.length === 0) throw new HttpError(422, 'The file is empty', 'SHEET_EMPTY');
  const rows = await readSheet(input.fileName, data, MERCHANT_PAYOUT_SHEET_COLUMNS);
  if (rows.length === 0) throw new HttpError(422, 'The sheet has no payout rows', 'SHEET_EMPTY');
  if (rows.length > EXPORT_MAX_ROWS) throw new HttpError(422, `A sheet can have at most ${EXPORT_MAX_ROWS} rows`, 'SHEET_TOO_LARGE');

  const preview = await planSheet(prisma, rows);
  const previewResult = summarize(input.fileName, preview, false, null);
  if (!input.apply || previewResult.errorCount > 0) return previewResult;

  const fileHash = crypto.createHash('sha256').update(data).digest('hex');
  const settledIds: string[] = [];
  const applied = await prisma.$transaction(
    async (tx) => {
      // Lock every affected wallet (sorted, so concurrent uploads cannot deadlock), then check again.
      const ids = [...new Set(preview.filter((p) => p.payout).map((p) => p.payout!.merchantPartnerId))].sort();
      for (const id of ids) await lockMerchantWallet(tx, id);
      const planned = await planSheet(tx, rows);
      const checked = summarize(input.fileName, planned, false, null);
      if (checked.errorCount > 0) {
        throw new HttpError(409, 'The payouts changed while the sheet was being applied. Nothing was changed; please upload again.', 'SHEET_STALE', checked);
      }

      const upload = await tx.merchantPayoutUpload.create({
        data: {
          fileName: input.fileName,
          fileHash,
          uploadedById: admin.id,
          uploadedByEmail: admin.email,
          rowCount: checked.rowCount,
          paidCount: checked.paidCount,
          failedCount: checked.failedCount,
          unchangedCount: checked.unchangedCount,
          paidAmount: checked.paidAmount,
        },
      });

      const settledAt = new Date();
      for (const p of planned) {
        if (p.result.action !== 'PAID' && p.result.action !== 'FAILED') continue;
        const payout = p.payout!;
        const paid = p.result.action === 'PAID';
        // Guarded on PENDING so a payout is settled at most once.
        const updated = await tx.merchantPayout.updateMany({
          where: { id: payout.id, status: 'PENDING' },
          data: paid
            ? { status: 'PAID', paidAmount: p.paidAmount, paidOn: p.paidOn, upiTxnRef: p.upiTxnRef, settledAt, uploadId: upload.id }
            : { status: 'FAILED', failureNote: 'Marked failed on the payout sheet', settledAt, uploadId: upload.id },
        });
        if (updated.count !== 1) {
          throw new HttpError(409, `Row ${p.result.row}: payout ${payout.payoutNumber} was settled meanwhile. Nothing was changed.`, 'SHEET_STALE');
        }
        settledIds.push(payout.id);
        const returned = paid ? payout.amount.minus(p.paidAmount!) : payout.amount;
        if (returned.gt(0)) {
          await tx.merchantWalletEntry.create({
            data: {
              merchantPartnerId: payout.merchantPartnerId,
              type: 'PAYOUT',
              amount: returned,
              payoutId: payout.id,
              note: paid
                ? `Unpaid part of payout ${payout.payoutNumber} returned to the wallet`
                : `Payout ${payout.payoutNumber} failed; amount returned to the wallet`,
            },
          });
        }
      }
      return summarize(input.fileName, planned, true, upload.id);
    },
    { maxWait: 15_000, timeout: 120_000 }
  );
  emailPayoutsSettled(settledIds);
  return applied;
}

export async function listMerchantPayoutUploads(limit = 50): Promise<PayoutUploadRecord[]> {
  const rows = await prisma.merchantPayoutUpload.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  return rows.map((u) => ({
    id: u.id,
    fileName: u.fileName,
    uploadedByEmail: u.uploadedByEmail,
    rowCount: u.rowCount,
    paidCount: u.paidCount,
    failedCount: u.failedCount,
    unchangedCount: u.unchangedCount,
    paidAmount: num(u.paidAmount),
    createdAt: u.createdAt.toISOString(),
  }));
}
