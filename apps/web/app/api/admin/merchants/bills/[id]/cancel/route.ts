import { NextRequest } from 'next/server';
import { adminMerchantBillCancelSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { cancelMerchantBill } from '@/lib/merchant-admin';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/admin/merchants/bills/:id/cancel { reason } — cancel a merchant bill and take its commission back. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req, 'merchants');
    const parsed = adminMerchantBillCancelSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await cancelMerchantBill((await params).id, parsed.data.reason, admin.id), 200, 'Bill cancelled');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/bills/[id]/cancel');
  }
}
