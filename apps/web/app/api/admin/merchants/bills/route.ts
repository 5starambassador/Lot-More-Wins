import { NextRequest, NextResponse } from 'next/server';
import { adminMerchantBillListQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { listMerchantBills, merchantBillsCsv } from '@/lib/merchant-admin';
import { csvResponse } from '@/lib/admin-csv';
import { handleRouteError, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants/bills?page&limit&merchantId&outletId&search&from&to&format=csv — every merchant referral bill. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantBillListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.format === 'csv') return csvResponse('merchant-bills', await merchantBillsCsv(parsed.data));

    const { page, limit } = parsed.data;
    const { total, bills, totals } = await listMerchantBills(parsed.data);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return NextResponse.json({
      success: true,
      data: bills,
      totals,
      meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/bills');
  }
}
