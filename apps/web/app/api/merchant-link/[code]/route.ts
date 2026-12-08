import { NextRequest, NextResponse } from 'next/server';
import { HttpError } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/api-response';
import { prisma } from '@/lib/prisma';
import { merchantSettings, outletRates } from '@/lib/merchants';

export const dynamic = 'force-dynamic';

/**
 * Public and read-only: the guest page behind a merchant partner's link (lotmorewins.com/m/<code>).
 * Only what a guest needs: the partner's name and city, and the outlets where their link gives a
 * discount. Commission, contact details and balances are never returned.
 */
function withPublicCors(res: NextResponse) {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Cache-Control', 'public, max-age=30, s-maxage=60');
  return res;
}

/** GET /api/merchant-link/<code> */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const code = decodeURIComponent((await params).code).trim();
    if (!/^[A-Za-z0-9_-]{2,64}$/.test(code)) throw new HttpError(404, 'This merchant partner link is not valid', 'MERCHANT_NOT_FOUND');
    // HOPE codes were kept as they were, so the match ignores case.
    const merchant = await prisma.merchantPartner.findFirst({ where: { merchantCode: { equals: code, mode: 'insensitive' } } });
    if (!merchant || merchant.status !== 'ACTIVE') {
      throw new HttpError(404, 'This merchant partner link is not active', 'MERCHANT_NOT_FOUND');
    }
    const outlets = await outletRates(merchant, await merchantSettings());
    return withPublicCors(
      ok({
        merchant: { merchantCode: merchant.merchantCode, name: merchant.name, city: merchant.city },
        outlets: outlets.map((o) => ({ name: o.name, address: o.address, logoUrl: o.logoUrl, discountPercentage: o.discountPercentage })),
      })
    );
  } catch (error) {
    return withPublicCors(handleRouteError(error, 'GET /api/merchant-link/[code]'));
  }
}
