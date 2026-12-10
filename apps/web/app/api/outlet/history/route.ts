import { NextRequest } from 'next/server';
import { outletHistoryQuerySchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { listOutletHistory } from '@/lib/merchant-billing';
import { handleRouteError, ok, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * GET /api/outlet/history?page&limit&range=today|all&programme=all|lmw|merchant — the outlet's LMW
 * and merchant bills in one list, newest first. Installed apps keep using /outlet/transactions
 * (LMW only) and /outlet/merchant/bills.
 */
export async function GET(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const parsed = outletHistoryQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await listOutletHistory(outlet.id, parsed.data));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/history');
  }
}
