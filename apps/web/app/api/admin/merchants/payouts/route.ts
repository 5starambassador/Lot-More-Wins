import { NextRequest, NextResponse } from 'next/server';
import { adminMerchantPayoutListQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { listMerchantPayouts, merchantPayoutWorkbook } from '@/lib/merchant-payouts';
import { csvDateTime } from '@/lib/admin-csv';
import { handleRouteError, ok, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/merchants/payouts?status&search&merchantId&from&to&page&limit — merchant payouts
 * (requested in the date range). `format=xlsx` downloads the payout sheet for the same filter.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchant-payouts');
    const parsed = adminMerchantPayoutListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.format === 'xlsx') {
      const file = await merchantPayoutWorkbook(parsed.data);
      return new NextResponse(new Uint8Array(file), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="merchant-payouts-${csvDateTime(new Date()).slice(0, 10)}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return ok(await listMerchantPayouts(parsed.data));
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/payouts');
  }
}
