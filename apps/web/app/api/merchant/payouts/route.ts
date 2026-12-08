import { NextRequest } from 'next/server';
import { getMerchantPayouts, requireMerchant } from '@/lib/merchants';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/payouts — payout history and schedule. */
export async function GET(req: NextRequest) {
  try {
    return ok(await getMerchantPayouts(await requireMerchant(req)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/payouts');
  }
}
