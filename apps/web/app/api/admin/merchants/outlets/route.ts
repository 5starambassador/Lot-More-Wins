import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { listMerchantOutlets } from '@/lib/merchant-admin';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants/outlets — every outlet: in the programme or not, its rates and merchant bill totals. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    return ok(await listMerchantOutlets());
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/outlets');
  }
}
