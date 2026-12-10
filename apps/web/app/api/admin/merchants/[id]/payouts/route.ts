import { NextRequest } from 'next/server';
import { adminMerchantManualPayoutSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { createManualMerchantPayout } from '@/lib/merchant-payouts';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/merchants/:id/payouts { amount?, note? } — a Pending payout outside the weekly run, for
 * the amount given or the whole wallet balance. It goes on the next payout sheet. A suspended partner needs a note.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req, 'merchant-payouts');
    const parsed = adminMerchantManualPayoutSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await createManualMerchantPayout((await params).id, parsed.data, admin.id), 201, 'Payout created');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/[id]/payouts');
  }
}
