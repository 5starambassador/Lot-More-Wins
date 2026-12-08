import { NextRequest } from 'next/server';
import { merchantSettingsUpdateSchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { getMerchantProgramSettings, updateMerchantProgramSettings } from '@/lib/merchant-admin';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants/settings — programme default rates, wallet display, weekly payout and app links. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    return ok(await getMerchantProgramSettings());
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants/settings');
  }
}

/** PATCH /api/admin/merchants/settings — change any of them; fields left out stay as they are. */
export async function PATCH(req: NextRequest) {
  try {
    const admin = await requireAdmin(req, 'merchants');
    const parsed = merchantSettingsUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const current = await getMerchantProgramSettings();
    const next = { ...current, ...parsed.data };
    // A store choice opens its link from the download page, so it cannot be saved without one.
    if (next.androidAppLinkType === 'STORE' && parsed.data.androidAppLinkType && !next.androidAppUrl) {
      return fail(422, 'Add the Google Play link, or choose a direct download for Android.', 'STORE_LINK_REQUIRED');
    }
    if (next.iosAppLinkType === 'STORE' && parsed.data.iosAppLinkType && !next.iosAppUrl) {
      return fail(422, 'Add the App Store link, or choose a direct link for iPhone.', 'STORE_LINK_REQUIRED');
    }
    return ok(await updateMerchantProgramSettings(parsed.data, admin.id), 200, 'Merchant settings saved');
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/admin/merchants/settings');
  }
}
