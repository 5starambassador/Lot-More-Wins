import { NextRequest } from 'next/server';
import { adminMerchantOutletUpdateSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { updateMerchantOutlet } from '@/lib/merchant-admin';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** PATCH /api/admin/merchants/outlets/:id — switch the outlet into / out of the programme, set its own rates (null = default). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantOutletUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await updateMerchantOutlet((await params).id, parsed.data), 200, 'Outlet updated');
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/admin/merchants/outlets/[id]');
  }
}
