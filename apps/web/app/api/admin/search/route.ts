import { NextRequest } from 'next/server';
import { adminSearchQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { adminSearch } from '@/lib/admin-insights';
import { handleRouteError, ok, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/search?q — partners, outlets and merchant partners (those the admin may open) matching one query, for the dashboard search bar. */
export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdmin(req);
    const parsed = adminSearchQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    return ok(
      await adminSearch(parsed.data.q, {
        partners: admin.pages.includes('partners'),
        outlets: admin.pages.includes('outlets'),
        merchants: admin.pages.includes('merchants'),
      })
    );
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/search');
  }
}
