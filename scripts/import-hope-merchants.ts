/**
 * One-off import of HOPE Hub (hope-master) partners into the LMW Merchant Partner programme.
 *
 *   npx tsx scripts/import-hope-merchants.ts --hope-env <path to hope-master/.env> --target-env <path to LMW .env> [--apply] [--report <file.csv>]
 *
 * Without --apply it is a dry run: everything is written inside a transaction that is rolled back,
 * so the report shows exactly what an apply would do. HOPE is only read (SELECT).
 *
 * Moves over, unchanged: partners (code, details, UPI, status, own commission/discount %, password
 * hash), guests, settled bills (as merchant bills + commission), welcome/tier bonuses and payouts.
 * Each wallet is rebuilt from those entries and checked against HOPE's walletBalance; any difference
 * is recorded as an ADJUSTMENT "HOPE balance reconciliation" so balances move over exactly.
 * Re-runnable: every row keeps its HOPE id, and rows already imported are skipped.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Prisma, PrismaClient, type PartnerStatus } from '@prisma/client';

const D = Prisma.Decimal;
const money = (n: number | string | null | undefined) => new D(Number(n ?? 0)).toDecimalPlaces(2);

/** HOPE outlet logins → LMW outlets (same ids on the test and live databases). */
const OUTLET_BY_HOPE_ADMIN_EMAIL: Record<string, string> = {
  'whitetown@hopecafe.com': 'd76f2a64-3323-4658-a5fc-d16ebe701070', // White Town - Hope Cafe
  'auroville@hopecafe.com': '2886f751-84d4-4396-b101-300454aae6ef', // Auroville - Hope cafe
};

const STATUS: Record<string, PartnerStatus> = {
  ACTIVE: 'ACTIVE',
  PENDING: 'PENDING',
  RESTRICTED: 'SUSPENDED',
  REJECTED: 'REJECTED',
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function dbUrlFrom(envFile: string, direct: boolean): string {
  const m = fs.readFileSync(envFile, 'utf8').match(/^DATABASE_URL=(.*)$/m);
  if (!m) throw new Error(`No DATABASE_URL in ${envFile}`);
  const url = m[1].trim().replace(/^["']|["']$/g, '');
  return direct ? url.replace('-pooler', '') : url;
}

const last10 = (mobile: string) => mobile.replace(/\D/g, '').slice(-10);

function yyyymmdd(d: Date) {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10).replace(/-/g, '');
}
const shortId = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();

interface HopePartner {
  id: string; partnerCode: string; name: string; contactName: string | null; mobile: string;
  email: string | null; password: string | null; commissionSlab: number; guestDiscountSlab: number;
  status: string; businessType: string | null; address: string | null; city: string | null;
  pincode: string | null; walletBalance: number; bonusCommission: number; upiId: string | null;
  referredBy: string | null; createdAt: Date;
}

interface ReportRow {
  hopeCode: string; name: string; mobile: string; hopeStatus: string; lmwStatus: string;
  hopeBalance: string; rebuiltBalance: string; adjustment: string; lmwBalance: string;
  guests: number; bills: number; bonuses: number; payouts: number; droppedRetentionPct: number; result: string;
}

class Rollback extends Error {}

async function main() {
  const hopeEnv = arg('--hope-env');
  const targetEnv = arg('--target-env');
  const apply = process.argv.includes('--apply');
  const reportFile = arg('--report') ?? `hope-import-report-${Date.now()}.csv`;
  if (!hopeEnv || !targetEnv) throw new Error('Pass --hope-env and --target-env');

  const hope = new PrismaClient({ datasources: { db: { url: dbUrlFrom(hopeEnv, false) } } });
  const lmw = new PrismaClient({ datasources: { db: { url: dbUrlFrom(targetEnv, true) } } });
  const target = dbUrlFrom(targetEnv, true).match(/@([^/.:]+)/)?.[1];
  console.log(`${apply ? 'APPLY' : 'DRY RUN'} → target ${target}`);

  // ── Read HOPE (SELECT only) ──
  const partners = await hope.$queryRawUnsafe<HopePartner[]>(`SELECT * FROM "Partner" ORDER BY "createdAt"`);
  const guests = await hope.$queryRawUnsafe<{ id: string; name: string; mobileNumber: string; partnerId: string; createdAt: Date }[]>(
    `SELECT id, name, "mobileNumber", "partnerId", "createdAt" FROM "Guest"`);
  const scans = await hope.$queryRawUnsafe<{ id: string; guestId: string; adminEmail: string | null; billAmount: number; guestDiscountAmount: number; discountAmount: number; partnerCommissionAmount: number; status: string; createdAt: Date }[]>(
    `SELECT s.id, s."guestId", a.email AS "adminEmail", s."billAmount", s."guestDiscountAmount", s."discountAmount",
            s."partnerCommissionAmount", s.status, s."createdAt"
       FROM "ScanLog" s LEFT JOIN "Admin" a ON a.id = s."adminId" ORDER BY s."createdAt"`);
  const incomes = await hope.$queryRawUnsafe<{ id: string; partnerId: string; amount: number; type: string; description: string | null; createdAt: Date }[]>(
    `SELECT id, "partnerId", amount, type, description, "createdAt" FROM "IncomeLog" ORDER BY "createdAt"`);
  const payouts = await hope.$queryRawUnsafe<{ id: string; partnerId: string; amount: number; status: string; method: string; settledAt: Date | null; createdAt: Date }[]>(
    `SELECT id, "partnerId", amount, status, method, "settledAt", "createdAt" FROM "Payout" ORDER BY "createdAt"`);
  console.log(`HOPE: ${partners.length} partners, ${guests.length} guests, ${scans.length} bills, ${incomes.length} bonuses, ${payouts.length} payouts`);

  const guestById = new Map(guests.map((g) => [g.id, g]));
  const rows: ReportRow[] = [];
  const problems: string[] = [];

  try {
    await lmw.$transaction(
      async (tx) => {
        for (const p of partners) {
          const mobile = last10(p.mobile);
          const row: ReportRow = {
            hopeCode: p.partnerCode, name: p.name, mobile, hopeStatus: p.status, lmwStatus: STATUS[p.status] ?? 'PENDING',
            hopeBalance: money(p.walletBalance).toFixed(2), rebuiltBalance: '', adjustment: '0.00', lmwBalance: '',
            guests: 0, bills: 0, bonuses: 0, payouts: 0, droppedRetentionPct: Number(p.bonusCommission ?? 0), result: '',
          };
          rows.push(row);

          if (p.partnerCode === 'demo' || mobile === '0000000000') { row.result = 'skipped: demo partner'; continue; }

          let mp = await tx.merchantPartner.findUnique({ where: { hopePartnerId: p.id } });
          if (mp) {
            row.result = 'already imported (skipped)';
          } else {
            const clash = await tx.merchantPartner.findFirst({
              where: { OR: [{ mobile }, { merchantCode: p.partnerCode }, ...(p.email ? [{ email: p.email.toLowerCase() }] : [])] },
            });
            if (clash) { row.result = `conflict with merchant ${clash.merchantCode} (mobile/code/email) — not imported`; problems.push(`${p.partnerCode}: ${row.result}`); continue; }

            mp = await tx.merchantPartner.create({
              data: {
                merchantCode: p.partnerCode,
                name: p.name.trim(),
                contactName: p.contactName?.trim() || null,
                mobile,
                email: p.email ? p.email.trim().toLowerCase() : null,
                legacyPasswordHash: p.password || null,
                businessType: p.businessType,
                address: p.address,
                city: p.city,
                pincode: p.pincode,
                upiId: p.upiId?.trim() || null,
                status: STATUS[p.status] ?? 'PENDING',
                commissionOverride: money(p.commissionSlab),
                discountOverride: money(p.guestDiscountSlab),
                referredByText: p.referredBy,
                hopePartnerId: p.id,
                createdAt: p.createdAt,
              },
            });
            row.result = 'imported';
          }

          // Guests
          for (const g of guests.filter((x) => x.partnerId === p.id)) {
            const exists = await tx.merchantGuest.findUnique({ where: { hopeGuestId: g.id } });
            if (exists) continue;
            const mobileClash = await tx.merchantGuest.findUnique({ where: { mobile: last10(g.mobileNumber) } });
            if (mobileClash) { problems.push(`guest ${g.mobileNumber} already exists — reused`); continue; }
            await tx.merchantGuest.create({
              data: { mobile: last10(g.mobileNumber), name: g.name, merchantPartnerId: mp.id, hopeGuestId: g.id, createdAt: g.createdAt },
            });
            row.guests++;
          }

          // Bills + commission
          for (const s of scans.filter((x) => guestById.get(x.guestId)?.partnerId === p.id)) {
            if (await tx.merchantBill.findUnique({ where: { hopeScanLogId: s.id } })) continue;
            const hopeGuest = guestById.get(s.guestId)!;
            const guest = await tx.merchantGuest.findUnique({ where: { mobile: last10(hopeGuest.mobileNumber) } });
            if (!guest) { problems.push(`bill ${s.id}: guest missing — not imported`); continue; }
            const outletId = s.adminEmail ? OUTLET_BY_HOPE_ADMIN_EMAIL[s.adminEmail] ?? null : null;
            if (!outletId) problems.push(`bill ${s.id}: outlet login ${s.adminEmail ?? 'unknown'} not mapped — imported without outlet`);
            const bill = money(s.billAmount);
            const discount = money(s.guestDiscountAmount || s.discountAmount);
            const commission = money(s.partnerCommissionAmount);
            const pct = (x: Prisma.Decimal) => (bill.isZero() ? new D(0) : x.div(bill).mul(100).toDecimalPlaces(2));
            const created = await tx.merchantBill.create({
              data: {
                billNumber: `LMW-MB-${yyyymmdd(s.createdAt)}-${shortId(s.id)}`,
                outletId,
                merchantPartnerId: mp.id,
                guestId: guest.id,
                billAmount: bill,
                discountPercentage: pct(discount),
                discountAmount: discount,
                taxableAmount: bill.minus(discount),
                finalAmount: bill.minus(discount),
                commissionPercentage: pct(commission),
                commissionAmount: commission,
                rateSource: 'HOPE_IMPORT',
                idempotencyKey: `hope:${s.id}`,
                hopeScanLogId: s.id,
                createdAt: s.createdAt,
              },
            });
            await tx.merchantWalletEntry.create({
              data: { merchantPartnerId: mp.id, type: 'COMMISSION', amount: commission, billId: created.id, note: 'Imported from HOPE Hub', createdAt: s.createdAt },
            });
            row.bills++;
          }

          // Welcome / tier bonuses
          for (const inc of incomes.filter((x) => x.partnerId === p.id)) {
            if (await tx.merchantWalletEntry.findUnique({ where: { hopeSourceId: inc.id } })) continue;
            await tx.merchantWalletEntry.create({
              data: {
                merchantPartnerId: mp.id,
                type: inc.type === 'WELCOME_BONUS' ? 'LEGACY_WELCOME_BONUS' : 'LEGACY_TIER_REWARD',
                amount: money(inc.amount),
                note: inc.description ?? `HOPE ${inc.type}`,
                hopeSourceId: inc.id,
                createdAt: inc.createdAt,
              },
            });
            row.bonuses++;
          }

          // Payouts (completed ones moved money out of the wallet)
          for (const po of payouts.filter((x) => x.partnerId === p.id)) {
            if (await tx.merchantPayout.findUnique({ where: { hopePayoutId: po.id } })) continue;
            const paid = po.status === 'COMPLETED';
            const payout = await tx.merchantPayout.create({
              data: {
                payoutNumber: `LMW-MPO-${yyyymmdd(po.createdAt)}-${shortId(po.id)}`,
                merchantPartnerId: mp.id,
                amount: money(po.amount),
                status: paid ? 'PAID' : 'FAILED',
                source: 'MANUAL',
                upiId: p.upiId?.trim() || '',
                requestedAt: po.createdAt,
                paidAmount: paid ? money(po.amount) : null,
                paidOn: paid ? (po.settledAt ?? po.createdAt) : null,
                failureNote: paid ? null : `HOPE status ${po.status}`,
                settledAt: po.settledAt ?? po.createdAt,
                hopePayoutId: po.id,
                createdAt: po.createdAt,
              },
            });
            if (paid) {
              await tx.merchantWalletEntry.create({
                data: { merchantPartnerId: mp.id, type: 'PAYOUT', amount: money(po.amount).neg(), payoutId: payout.id, note: 'Imported from HOPE Hub', hopeSourceId: po.id, createdAt: po.createdAt },
              });
            }
            row.payouts++;
          }

          // Reconcile with HOPE's balance
          // (A NOT filter on hopeSourceId would also drop the rows where it is null, so subtract instead.)
          const existingAdj = await tx.merchantWalletEntry.findUnique({ where: { hopeSourceId: `reconcile:${p.id}` } });
          const sum = await tx.merchantWalletEntry.aggregate({ where: { merchantPartnerId: mp.id }, _sum: { amount: true } });
          const rebuilt = money(sum._sum.amount?.toString() ?? 0).minus(existingAdj ? money(existingAdj.amount.toString()) : 0);
          row.rebuiltBalance = rebuilt.toFixed(2);
          const diff = money(p.walletBalance).minus(rebuilt);
          if (!diff.isZero() && !existingAdj) {
            await tx.merchantWalletEntry.create({
              data: { merchantPartnerId: mp.id, type: 'ADJUSTMENT', amount: diff, note: 'HOPE balance reconciliation (import)', hopeSourceId: `reconcile:${p.id}` },
            });
            row.adjustment = diff.toFixed(2);
          } else if (existingAdj) {
            row.adjustment = new D(existingAdj.amount.toString()).toFixed(2);
          }
          const final = await tx.merchantWalletEntry.aggregate({ where: { merchantPartnerId: mp.id }, _sum: { amount: true } });
          row.lmwBalance = money(final._sum.amount?.toString() ?? 0).toFixed(2);
          if (row.lmwBalance !== row.hopeBalance) problems.push(`${p.partnerCode}: LMW balance ${row.lmwBalance} ≠ HOPE ${row.hopeBalance}`);
        }

        if (!apply) throw new Rollback();
      },
      { timeout: 300_000, maxWait: 30_000 }
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }

  // ── Report ──
  const headers = Object.keys(rows[0] ?? {}) as (keyof ReportRow)[];
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => `"${String(r[h]).replace(/"/g, '""')}"`).join(','))].join('\n');
  fs.writeFileSync(path.resolve(reportFile), csv);

  const imported = rows.filter((r) => r.result === 'imported').length;
  const sum = (k: 'hopeBalance' | 'lmwBalance' | 'adjustment') => rows.reduce((a, r) => a.plus(r[k] || 0), new D(0)).toFixed(2);
  console.log(`Partners imported: ${imported}, skipped/already: ${rows.length - imported}`);
  console.log(`Guests ${rows.reduce((a, r) => a + r.guests, 0)}, bills ${rows.reduce((a, r) => a + r.bills, 0)}, bonuses ${rows.reduce((a, r) => a + r.bonuses, 0)}, payouts ${rows.reduce((a, r) => a + r.payouts, 0)}`);
  console.log(`Balances: HOPE ₹${sum('hopeBalance')} → LMW ₹${sum('lmwBalance')} (reconciliation adjustments ₹${sum('adjustment')})`);
  console.log(`Retention % dropped on ${rows.filter((r) => r.droppedRetentionPct > 0).length} partners`);
  if (problems.length) console.log('Problems:\n  ' + problems.join('\n  '));
  console.log(`Report: ${path.resolve(reportFile)}${apply ? '' : '  (dry run: nothing was saved)'}`);
  console.log(`checksum ${crypto.createHash('sha256').update(csv).digest('hex').slice(0, 12)}`);

  await hope.$disconnect();
  await lmw.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
