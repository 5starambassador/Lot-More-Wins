import { NextRequest } from 'next/server';
import { getMerchantHome, requireMerchant } from '@/lib/merchants';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/home — the Home screen: balance, totals, QR, rates and recent bills. */
export async function GET(req: NextRequest) {
  try {
    return ok(await getMerchantHome(await requireMerchant(req)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/home');
  }
}
