import { NextRequest } from 'next/server';
import { requireOutletAdmin } from '@/lib/auth';
import { getOutletMerchantBill } from '@/lib/merchant-billing';
import { handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/outlet/merchant/bills/:id — one merchant referral bill of the authenticated outlet. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    return ok(await getOutletMerchantBill(outlet.id, (await params).id));
  } catch (error) {
    return handleRouteError(error, 'GET /api/outlet/merchant/bills/[id]');
  }
}
