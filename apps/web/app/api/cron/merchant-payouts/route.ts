import type { NextRequest } from 'next/server';
import { runMerchantWeeklyPayouts } from '@/lib/merchant-payouts';
import { fail, handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * GET /api/cron/merchant-payouts — the merchant weekly payout run. Called daily with
 * "Authorization: Bearer $CRON_SECRET"; it creates payouts only on the payout weekday (IST, Super
 * Admin → merchant settings) and only once per IST week, so extra calls change nothing.
 */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) return fail(503, 'CRON_SECRET is not set', 'CRON_SECRET_MISSING');
    if (req.headers.get('authorization') !== `Bearer ${secret}`) return fail(401, 'Unauthorized', 'UNAUTHORIZED');
    return ok(await runMerchantWeeklyPayouts());
  } catch (error) {
    return handleRouteError(error, 'GET /api/cron/merchant-payouts');
  }
}
