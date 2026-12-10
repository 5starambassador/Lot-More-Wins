import { NextRequest } from 'next/server';
import { merchantChangePasswordSchema } from '@lotmorewins/validation';
import prisma from '@/lib/prisma';
import { hashMerchantPassword, merchantSession, requireMerchant, verifyMerchantPassword } from '@/lib/merchants';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** POST /api/merchant/me/password — change the password (current one required). Other phones are signed out; this one gets a new session. */
export async function POST(req: NextRequest) {
  try {
    const merchant = await requireMerchant(req);
    const parsed = merchantChangePasswordSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    if (!(await verifyMerchantPassword(merchant, parsed.data.currentPassword))) {
      return fail(400, 'Your current password is incorrect.', 'INVALID_CREDENTIALS');
    }
    const updated = await prisma.merchantPartner.update({
      where: { id: merchant.id },
      data: { passwordHash: await hashMerchantPassword(parsed.data.newPassword), legacyPasswordHash: null, sessionVersion: { increment: 1 } },
    });
    return ok(merchantSession(updated), 200, 'Password changed');
  } catch (error) {
    return handleRouteError(error, 'POST /api/merchant/me/password');
  }
}
