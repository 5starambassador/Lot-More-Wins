import { NextRequest } from 'next/server';
import { requireReferrer, toReferralCheck } from '@/lib/invites';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/invite/<code>?app=partner|merchant — public. Whether a referral code can be used to
 * register in that app now, and who it belongs to (a partner's first name, or a business name).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const app = req.nextUrl.searchParams.get('app') === 'merchant' ? 'merchant' : 'partner';
    return ok(toReferralCheck(await requireReferrer((await params).code, app)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/invite/[code]');
  }
}
