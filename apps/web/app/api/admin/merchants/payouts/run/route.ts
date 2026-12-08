import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { runMerchantWeeklyPayouts } from '@/lib/merchant-payouts';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST /api/admin/merchants/payouts/run — "Run now": this IST week's payouts, whatever the weekday
 * and even with the weekly run off. Partners who already have this week's payout are skipped.
 */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchant-payouts');
    return ok(await runMerchantWeeklyPayouts({ force: true }), 200, 'Weekly payout run finished');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/payouts/run');
  }
}
