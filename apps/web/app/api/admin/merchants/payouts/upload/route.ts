import { NextRequest } from 'next/server';
import { payoutUploadSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { listMerchantPayoutUploads, uploadMerchantPayoutSheet } from '@/lib/merchant-payouts';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** GET /api/admin/merchants/payouts/upload — merchant payout sheets applied so far: who uploaded which file and what it changed. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchant-payouts');
    return ok(await listMerchantPayoutUploads());
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/payouts/upload');
  }
}

/**
 * POST /api/admin/merchants/payouts/upload { fileName, base64, apply } — check the filled-in payout
 * sheet (.xlsx or .csv); with apply: true and no errors, apply it. One bad row rejects the file.
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdmin(req, 'merchant-payouts');
    const parsed = payoutUploadSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const result = await uploadMerchantPayoutSheet(parsed.data, admin);
    const message = result.applied
      ? 'Payout sheet applied'
      : result.errorCount > 0
        ? `The sheet has ${result.errorCount} row(s) with errors; nothing was changed`
        : 'Sheet checked; nothing changed yet';
    return ok(result, 200, message);
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants/payouts/upload');
  }
}
