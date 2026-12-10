import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { merchantDeleteAccountSchema, merchantProfileUpdateSchema } from '@lotmorewins/validation';
import prisma from '@/lib/prisma';
import { deleteMerchantAccount, requireMerchant, toMerchantProfile, verifyMerchantPassword } from '@/lib/merchants';
import { emailUpiChanged } from '@/lib/merchant-emails';
import { assertLoginAllowed, clientIp, recordLoginFailure } from '@/lib/login-rate-limit';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/merchant/me — the signed-in merchant's profile. */
export async function GET(req: NextRequest) {
  try {
    return ok(toMerchantProfile(await requireMerchant(req)));
  } catch (error) {
    return handleRouteError(error, 'GET /api/merchant/me');
  }
}

/** PATCH /api/merchant/me — update contact details and the payout UPI ID (business name, mobile and sign-in email stay fixed). */
export async function PATCH(req: NextRequest) {
  try {
    const merchant = await requireMerchant(req);
    const parsed = merchantProfileUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { currentPassword, ...changes } = parsed.data;
    // Payouts go to the UPI ID, so changing it needs the password, tells the owner and holds payouts for 24 hours.
    const upiChanged = changes.upiId !== undefined && changes.upiId !== merchant.upiId;
    if (upiChanged) {
      if (!currentPassword) return fail(422, 'Enter your password to change the UPI ID.', 'PASSWORD_REQUIRED');
      const ip = clientIp(req);
      await assertLoginAllowed('merchant', merchant.email ?? merchant.id, ip);
      if (!(await verifyMerchantPassword(merchant, currentPassword))) {
        await recordLoginFailure('merchant', merchant.email ?? merchant.id, ip);
        return fail(422, 'That password is not correct.', 'INVALID_PASSWORD');
      }
    }
    try {
      const updated = await prisma.merchantPartner.update({
        where: { id: merchant.id },
        data: { ...changes, ...(upiChanged ? { upiChangedAt: new Date() } : {}) },
      });
      if (upiChanged && updated.upiId) emailUpiChanged(updated, updated.upiId, false);
      return ok(toMerchantProfile(updated), 200, 'Profile updated');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return fail(409, 'This email is already used by another merchant account.', 'EMAIL_EXISTS');
      }
      throw error;
    }
  } catch (error) {
    return handleRouteError(error, 'PATCH /api/merchant/me');
  }
}

/**
 * DELETE /api/merchant/me { password } — the partner deletes their own account. Refused while
 * money is in the wallet or a payout is Pending; otherwise personal details are erased.
 */
export async function DELETE(req: NextRequest) {
  try {
    const merchant = await requireMerchant(req);
    const parsed = merchantDeleteAccountSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    await deleteMerchantAccount(merchant, parsed.data.password);
    return ok({ deleted: true }, 200, 'Your account has been deleted');
  } catch (error) {
    return handleRouteError(error, 'DELETE /api/merchant/me');
  }
}
