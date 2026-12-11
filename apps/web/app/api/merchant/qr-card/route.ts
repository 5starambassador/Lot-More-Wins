import { NextRequest } from 'next/server';
import type { PartnerQrCardResponse } from '@lotmorewins/types';
import { merchantQr, requireMerchant } from '@/lib/merchants';
import { renderQrCard } from '@/lib/qr-card';
import { fail, handleRouteError, ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/qr-card — the signed-in merchant's guest QR as a branded PNG card, for sharing. */
export async function GET(req: NextRequest) {
  try {
    const merchant = await requireMerchant(req);
    if (merchant.status !== 'ACTIVE') {
      return fail(409, 'Your referral QR works once your account is approved.', 'MERCHANT_NOT_ACTIVE');
    }
    const png = await renderQrCard({
      code: merchantQr(merchant).payload,
      caption: merchant.merchantCode,
      label: 'Merchant Referral QR',
      theme: 'merchant',
    });
    const data: PartnerQrCardResponse = { mimeType: 'image/png', base64: png.toString('base64') };
    return ok(data);
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/qr-card');
  }
}
