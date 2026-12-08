import { NextRequest } from 'next/server';
import { getMerchantWallet, requireMerchant } from '@/lib/merchants';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/wallet?cursor= — ₹ wallet balance and ledger, newest first, 30 per page. */
export async function GET(req: NextRequest) {
  try {
    const merchant = await requireMerchant(req);
    return ok(await getMerchantWallet(merchant, req.nextUrl.searchParams.get('cursor')));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/wallet');
  }
}
