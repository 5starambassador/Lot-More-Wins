import { NextRequest } from 'next/server';
import { couponCreateSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { createOutletCoupon, listOutletCoupons } from '@/lib/coupons';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** GET /api/admin/outlets/:id/coupons — list every coupon configured for this outlet. */
export async function GET(req: NextRequest, { params }: Params) {
  try {
    await requireAdmin(req, 'outlets');
    const { id } = await params;
    return ok(await listOutletCoupons(id));
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/outlets/:id/coupons');
  }
}

/** POST /api/admin/outlets/:id/coupons — create a single reusable or unique batch coupon. */
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const admin = await requireAdmin(req, 'outlets');
    const { id } = await params;
    const parsed = couponCreateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const created = await createOutletCoupon(id, parsed.data, { type: 'SUPER_ADMIN', email: admin.email });
    return ok(created, 201, 'Coupon created');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/outlets/:id/coupons');
  }
}
