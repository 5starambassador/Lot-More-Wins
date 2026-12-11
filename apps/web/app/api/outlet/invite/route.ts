import { NextRequest } from 'next/server';
import { requireOutletAdmin } from '@/lib/auth';
import { outletInvite } from '@/lib/invites';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/outlet/invite — the outlet's own permanent link, inviting customers to the Partner App. */
export async function GET(req: NextRequest) {
  try {
    return ok(await outletInvite((await requireOutletAdmin(req)).outlet));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/invite');
  }
}
