import { NextRequest } from 'next/server';
import { merchantBillCreateSchema, merchantOutletBillListQuerySchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { createMerchantBill, listOutletMerchantBills } from '@/lib/merchant-billing';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/outlet/merchant/bills?page&limit&range=today|all — this outlet's merchant referral bills. */
export async function GET(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const parsed = merchantOutletBillListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    const { page, limit, range } = parsed.data;
    return ok(await listOutletMerchantBills(outlet.id, page, limit, range));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/merchant/bills');
  }
}

/**
 * POST /api/outlet/merchant/bills — record a merchant referral bill for this outlet and credit the
 * partner's commission. Idempotent per (outlet, idempotencyKey): a retry returns the original bill
 * with `replayed: true`. No LMW points are given on these bills.
 */
export async function POST(req: NextRequest) {
  try {
    const { outlet, adminId } = await requireOutletAdmin(req);
    const parsed = merchantBillCreateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const result = await createMerchantBill(outlet, adminId, parsed.data);
    return ok(result, result.replayed ? 200 : 201, result.replayed ? 'Bill already completed' : 'Bill completed');
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/merchant/bills');
  }
}
