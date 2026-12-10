import { NextRequest } from 'next/server';
import { adminMerchantReportQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { merchantReport, merchantReportCsv } from '@/lib/merchant-admin';
import { csvResponse } from '@/lib/admin-csv';
import { handleRouteError, ok, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants/report?from&to&format=csv — programme totals, money owed, by outlet and top partners (IST dates). */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantReportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.format === 'csv') return csvResponse('merchant-outlet-statement', await merchantReportCsv(parsed.data.from, parsed.data.to));
    return ok(await merchantReport(parsed.data.from, parsed.data.to));
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/report');
  }
}
