import { NextRequest } from 'next/server';
import { adminMerchantAdjustmentSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { adjustMerchantWallet } from '@/lib/merchant-admin';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/admin/merchants/:id/adjustments — wallet correction (+ credit / − debit) with a reason. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req, 'merchants');
    const parsed = adminMerchantAdjustmentSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await adjustMerchantWallet((await params).id, parsed.data, admin.id), 201, 'Wallet corrected');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/[id]/adjustments');
  }
}
