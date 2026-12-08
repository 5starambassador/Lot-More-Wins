import { NextRequest } from 'next/server';
import { adminMerchantPayoutCancelSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { cancelMerchantPayout } from '@/lib/merchant-payouts';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/admin/merchants/payouts/:payoutId/cancel { note } — cancel a Pending payout; its amount goes back into the wallet. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ payoutId: string }> }) {
  try {
    await requireAdmin(req, 'merchant-payouts');
    const parsed = adminMerchantPayoutCancelSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await cancelMerchantPayout((await params).payoutId, parsed.data.note), 200, 'Payout cancelled');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/payouts/[payoutId]/cancel');
  }
}
