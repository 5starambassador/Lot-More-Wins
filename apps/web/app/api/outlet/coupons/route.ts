import { NextRequest } from 'next/server';
import { couponCreateSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { createOutletCoupon, listOutletCoupons } from '@/lib/coupons';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/outlet/coupons — list every coupon for the authenticated outlet. */
export async function GET(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    return ok(await listOutletCoupons(outlet.id));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/coupons');
  }
}

/** POST /api/outlet/coupons — create a coupon from the Outlet Admin app settings page. */
export async function POST(req: NextRequest) {
  try {
    const { outlet, adminEmail } = await requireOutletAdmin(req);
    const parsed = couponCreateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const created = await createOutletCoupon(outlet.id, parsed.data, { type: 'OUTLET_ADMIN', email: adminEmail });
    return ok(created, 201, 'Coupon created');
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/coupons');
  }
}
