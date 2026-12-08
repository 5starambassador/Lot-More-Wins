import { NextRequest } from 'next/server';
import { adminMerchantUpdateSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { getMerchantDetail, updateMerchant } from '@/lib/merchant-admin';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/admin/merchants/:id — profile, rates, wallet ledger, bills, guests and payouts. */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await requireAdmin(req, 'merchants');
    return ok(await getMerchantDetail((await params).id));
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/[id]');
  }
}

/**
 * PATCH /api/admin/merchants/:id — edit details, approve / suspend / reject (status), and the
 * partner's own commission / discount % (null = outlet rate, then the programme default).
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await updateMerchant((await params).id, parsed.data), 200, 'Merchant partner updated');
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/admin/merchants/[id]');
  }
}
