import { NextRequest } from 'next/server';
import { merchantScanSchema } from '@lotmorewins/validation';
import { requireOutletAdmin } from '@/lib/auth';
import { scanMerchant } from '@/lib/merchant-billing';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/outlet/merchant/scan — a scanned merchant partner QR (or a typed code): the partner,
 * and the commission / guest discount they get at this outlet. Refused when the outlet is not in
 * the Merchant Partner programme or the partner is not active.
 */
export async function POST(req: NextRequest) {
  try {
    const { outlet } = await requireOutletAdmin(req);
    const parsed = merchantScanSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await scanMerchant(outlet, parsed.data.code));
  } catch (error) {
    return handleRouteError(error, 'POST /api/outlet/merchant/scan');
  }
}
