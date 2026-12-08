import { NextRequest } from 'next/server';
import { merchantResetPasswordSchema } from '@lotmorewins/validation';
import prisma from '@/lib/prisma';
import { assertCanSignIn, consumeMerchantOtp, hashMerchantPassword, merchantSession } from '@/lib/merchants';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/merchant/auth/reset-password — set a new password with a code. Also how imported HOPE
 * accounts that never set a password get one. Signs the merchant in.
 */
export async function POST(req: NextRequest) {
  try {
    const parsed = merchantResetPasswordSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { mobile, otp, password } = parsed.data;

    const merchant = await prisma.merchantPartner.findUnique({ where: { mobile } });
    if (!merchant) return fail(404, 'No merchant account uses this mobile number.', 'MERCHANT_NOT_FOUND');
    assertCanSignIn(merchant);
    await consumeMerchantOtp('reset', mobile, otp);

    const updated = await prisma.merchantPartner.update({
      where: { id: merchant.id },
      data: { passwordHash: await hashMerchantPassword(password), legacyPasswordHash: null },
    });
    return ok(merchantSession(updated), 200, 'Password updated');
  } catch (error) {
    return handleRouteError(error, 'POST /api/merchant/auth/reset-password');
  }
}
