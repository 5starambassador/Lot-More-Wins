import { NextRequest } from 'next/server';
import { couponValidateSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { assertOutletCanTransact } from '@/lib/billing';
import { validateCoupon } from '@/lib/coupons';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/outlet/coupons/validate — validate a coupon code for this outlet during billing. */
export async function POST(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    assertOutletCanTransact(outlet);
    const parsed = couponValidateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await validateCoupon(outlet.id, parsed.data.code, parsed.data.billAmount));
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/coupons/validate');
  }
}
