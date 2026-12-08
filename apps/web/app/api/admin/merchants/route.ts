import { NextRequest, NextResponse } from 'next/server';
import { adminMerchantCreateSchema, adminMerchantListQuerySchema } from '@lotmorewins/validation';
import { requireAdmin } from '@/lib/auth';
import { createMerchant, listMerchants, merchantsCsv } from '@/lib/merchant-admin';
import { csvResponse } from '@/lib/admin-csv';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/admin/merchants?page&limit&search&status&format=csv — merchant partner directory. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.format === 'csv') return csvResponse('merchant-partners', await merchantsCsv(parsed.data));

    const { page, limit } = parsed.data;
    const { total, merchants } = await listMerchants(parsed.data);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return NextResponse.json({
      success: true,
      data: merchants,
      meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return handleRouteError(error, 'GET /api/admin/merchants');
  }
}

/** POST /api/admin/merchants — onboard a merchant partner (ACTIVE unless a status is given). */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req, 'merchants');
    const parsed = adminMerchantCreateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    return ok(await createMerchant(parsed.data), 201, 'Merchant partner added');
  } catch (error) {
    return handleRouteError(error, 'POST /api/admin/merchants');
  }
}
