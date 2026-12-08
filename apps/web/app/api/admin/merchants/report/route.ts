import { NextRequest } from 'next/server';
import { adminMerchantReportQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { merchantReport } from '@/lib/merchant-admin';
import { handleRouteError, ok, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants/report?from&to — programme totals, money owed, by outlet and top partners (IST dates). */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantReportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await merchantReport(parsed.data.from, parsed.data.to));
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/report');
  }
}
