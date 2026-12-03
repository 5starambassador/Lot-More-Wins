import { NextRequest } from 'next/server';
import { couponUpdateSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { deleteOutletCoupon, getOutletCouponDetail, updateOutletCoupon } from '@/lib/coupons';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ couponId: string }> };

/** GET /api/outlet/coupons/:couponId — coupon details and generated codes for this outlet. */
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const { couponId } = await params;
    return ok(await getOutletCouponDetail(outlet.id, couponId));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/coupons/:couponId');
  }
}

/** PATCH /api/outlet/coupons/:couponId — edit coupon attributes. */
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const { couponId } = await params;
    const parsed = couponUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await updateOutletCoupon(outlet.id, couponId, parsed.data), 200, 'Coupon updated');
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/outlet/coupons/:couponId');
  }
}

/** DELETE /api/outlet/coupons/:couponId — delete coupon. */
export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const { couponId } = await params;
    return ok(await deleteOutletCoupon(outlet.id, couponId), 200, 'Coupon deleted');
  } catch (error) {
    return handleRouteError(error, 'DELETE /api/outlet/coupons/:couponId');
  }
}
