import { NextRequest } from 'next/server';
import { merchantBillPreviewSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { previewMerchantBill } from '@/lib/merchant-billing';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/outlet/merchant/bills/preview — discount, amount the guest pays and commission, without saving. */
export async function POST(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const parsed = merchantBillPreviewSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await previewMerchantBill(outlet, parsed.data.code, parsed.data.billAmount, parsed.data.guestMobile));
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/merchant/bills/preview');
  }
}
