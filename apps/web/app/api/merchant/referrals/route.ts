import { NextRequest } from 'next/server';
import { getMerchantReferrals, requireMerchant } from '@/lib/merchants';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/referrals — guests this merchant referred and their bills. */
export async function GET(req: NextRequest) {
  try {
    return ok(await getMerchantReferrals(await requireMerchant(req)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/referrals');
  }
}
