import { NextRequest } from 'next/server';
import { merchantInvite } from '@/lib/invites';
import { requireMerchant } from '@/lib/merchants';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/invite — the merchant's own permanent link, inviting other merchants. */
export async function GET(req: NextRequest) {
  try {
    return ok(await merchantInvite(await requireMerchant(req)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/invite');
  }
}
