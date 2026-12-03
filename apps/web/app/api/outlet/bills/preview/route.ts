import { NextRequest } from 'next/server';
import { billPreviewSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { previewBill } from '@/lib/billing';
import { isRedeemInput, previewRedeemBill } from '@/lib/redemptions';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/outlet/bills/preview — server-calculated discount (or, for a redeem QR, the wallet part)
 * and final amount; persists nothing.
 */
export async function POST(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const parsed = billPreviewSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const isRedeem = isRedeemInput(parsed.data.qrCode);
    if (isRedeem && parsed.data.couponCode) {
      return fail(400, 'Coupons cannot be applied on wallet redemption bills', 'COUPON_NOT_ALLOWED_ON_REDEEM');
    }
    const preview = isRedeem ? previewRedeemBill : previewBill;
    return ok(await preview(outlet, parsed.data));
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/bills/preview');
  }
}
