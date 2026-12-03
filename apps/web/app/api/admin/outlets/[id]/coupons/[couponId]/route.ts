import { NextRequest } from 'next/server';
import { couponUpdateSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { deleteOutletCoupon, getOutletCouponDetail, updateOutletCoupon } from '@/lib/coupons';
import { csvDateTime, csvResponse, toCsv } from '@/lib/admin-csv';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; couponId: string }> };

/** GET /api/admin/outlets/:id/coupons/:couponId — coupon details and generated codes (or CSV). */
export async function GET(req: NextRequest, { params }: Params) {
  try {
    await requireAdmin(req, 'outlets');
    const { id, couponId } = await params;
    const detail = await getOutletCouponDetail(id, couponId);
    if (req.nextUrl.searchParams.get('format') === 'csv') {
      const rows =
        detail.type === 'SINGLE'
          ? [
              {
                code: detail.code ?? '',
                status: detail.isExpired ? 'Expired' : detail.isActive ? 'Active (reusable)' : 'Inactive',
                redeemedAt: '',
                billNumber: '',
              },
            ]
          : detail.codes.map((c) => ({
              code: c.code,
              status: c.redeemedAt ? 'Redeemed' : detail.isExpired ? 'Expired' : detail.isActive ? 'Available' : 'Inactive',
              redeemedAt: c.redeemedAt ? csvDateTime(c.redeemedAt) : '',
              billNumber: c.billNumber ?? '',
            }));
      const csv = toCsv(
        [
          { header: 'Coupon Code', value: (r) => r.code },
          { header: 'Status', value: (r) => r.status },
          { header: 'Discount', value: () => (detail.discountType === 'FIXED' ? `₹${detail.discountValue}` : `${detail.discountValue}%`) },
          { header: 'Minimum Bill', value: () => detail.minBillAmount },
          { header: 'Valid Till', value: () => detail.validTill },
          { header: 'Redeemed At (IST)', value: (r) => r.redeemedAt },
          { header: 'Bill Number', value: (r) => r.billNumber },
        ],
        rows
      );
      return csvResponse(`coupons-${detail.name}`, csv);
    }
    return ok(detail);
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/outlets/:id/coupons/:couponId');
  }
}

/** PATCH /api/admin/outlets/:id/coupons/:couponId — edit coupon attributes. */
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    await requireAdmin(req, 'outlets');
    const { id, couponId } = await params;
    const parsed = couponUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await updateOutletCoupon(id, couponId, parsed.data), 200, 'Coupon updated');
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/admin/outlets/:id/coupons/:couponId');
  }
}

/** DELETE /api/admin/outlets/:id/coupons/:couponId — delete coupon and its unused codes. */
export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    await requireAdmin(req, 'outlets');
    const { id, couponId } = await params;
    return ok(await deleteOutletCoupon(id, couponId), 200, 'Coupon deleted');
  } catch (error) {
    return handleRouteError(error, 'DELETE /api/admin/outlets/:id/coupons/:couponId');
  }
}
