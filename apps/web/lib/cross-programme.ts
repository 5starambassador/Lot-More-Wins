import { Prisma } from '@prisma/client';
import type { OtherProgrammeBill } from '@lotmorewins/types';
import prisma from './prisma';
import { HttpError } from './auth';

/**
 * LMW bills and merchant referral bills live in two tables but belong to the same till. What needs
 * both is here: refusing the same meal billed in both programmes, and paging both as one list.
 */

type Db = Prisma.TransactionClient | typeof prisma;
type Programme = OtherProgrammeBill['programme'];

/** Outlets operate in India; "today" is the IST calendar day. */
function startOfTodayIst() {
  const offset = 5.5 * 60 * 60 * 1000;
  const ist = new Date(Date.now() + offset);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - offset);
}

/**
 * Serializes LMW and merchant billing of one person at one outlet, so the check below cannot race.
 * Always the last lock a bill takes, in both programmes, so the two can never deadlock.
 */
export async function lockPersonAtOutlet(tx: Prisma.TransactionClient, outletId: string, mobile: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bill:person:${outletId}:${mobile}`}))`;
}

/**
 * Looks at today's bills of this person at this outlet in the OTHER programme. The same amount is
 * the same meal, so it is refused; another amount is returned so the cashier can be warned.
 */
export async function checkOtherProgramme(
  db: Db,
  billing: Programme,
  outletId: string,
  mobile: string,
  billAmount: number
): Promise<OtherProgrammeBill | null> {
  const select = { billNumber: true, billAmount: true, createdAt: true } as const;
  const today = { outletId, createdAt: { gte: startOfTodayIst() } };
  const programme: Programme = billing === 'LMW' ? 'MERCHANT' : 'LMW';
  const bills =
    programme === 'MERCHANT'
      ? await db.merchantBill.findMany({
          where: { ...today, cancelledAt: null, guest: { mobile } },
          select,
          orderBy: { createdAt: 'desc' },
        })
      : await db.bill.findMany({
          where: { ...today, OR: [{ customer: { mobile } }, { partner: { mobile } }] },
          select,
          orderBy: { createdAt: 'desc' },
        });

  const amount = new Prisma.Decimal(billAmount).toDecimalPlaces(2);
  const same = bills.find((b) => b.billAmount.equals(amount));
  if (same) {
    throw new HttpError(
      409,
      `This person was already billed ₹${amount.toFixed(2)} here today in ${
        programme === 'LMW' ? 'Lot More Wins' : 'the Merchant Partner programme'
      } (${same.billNumber}). One meal can be billed in only one programme.`,
      'BILLED_IN_OTHER_PROGRAMME'
    );
  }
  const latest = bills[0];
  return latest
    ? { programme, billNumber: latest.billNumber, billAmount: latest.billAmount.toNumber(), createdAt: latest.createdAt.toISOString() }
    : null;
}

type Ref = { id: string; createdAt: Date };

/**
 * The ids of one page of both tables read as a single list, newest first. `take` is how many of the
 * newest rows each side has to offer for the page to be exact.
 */
export async function mergedPage(
  paging: { page: number; limit: number },
  lmw: ((take: number) => Promise<Ref[]>) | null,
  merchant: ((take: number) => Promise<Ref[]>) | null
): Promise<{ programme: Programme; id: string }[]> {
  const skip = (paging.page - 1) * paging.limit;
  const take = skip + paging.limit;
  const [a, b] = await Promise.all([lmw ? lmw(take) : [], merchant ? merchant(take) : []]);
  return [...a.map((r) => ({ ...r, programme: 'LMW' as const })), ...b.map((r) => ({ ...r, programme: 'MERCHANT' as const }))]
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || (x.id < y.id ? 1 : -1))
    .slice(skip, take);
}
