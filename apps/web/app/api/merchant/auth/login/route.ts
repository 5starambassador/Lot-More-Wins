import { NextRequest } from 'next/server';
import { merchantLoginSchema } from '@lotmorewins/validation';
import prisma from '@/lib/prisma';
import { HttpError } from '@/lib/auth';
import { assertCanSignIn, merchantSession, verifyMerchantPassword } from '@/lib/merchants';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';
import { RATE_LIMIT_RETRY_AFTER_SEC, assertLoginAllowed, clearLoginFailures, clientIp, recordLoginFailure } from '@/lib/login-rate-limit';

export const dynamic = 'force-dynamic';

/** POST /api/merchant/auth/login — mobile number + password. Returns a session that never expires. */
export async function POST(req: NextRequest) {
  try {
    const parsed = merchantLoginSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { mobile, password } = parsed.data;
    const ip = clientIp(req);
    await assertLoginAllowed('merchant', mobile, ip);

    const merchant = await prisma.merchantPartner.findUnique({ where: { mobile } });
    if (merchant && !merchant.passwordHash && !merchant.legacyPasswordHash) {
      return fail(400, 'No password is set for this account yet. Tap "Forgot password" to set one with a code.', 'PASSWORD_NOT_SET');
    }
    if (!(await verifyMerchantPassword(merchant, password)) || !merchant) {
      await recordLoginFailure('merchant', mobile, ip);
      return fail(401, 'Incorrect mobile number or password', 'INVALID_CREDENTIALS');
    }
    await clearLoginFailures('merchant', mobile, ip);
    assertCanSignIn(merchant);

    const fresh = await prisma.merchantPartner.findUniqueOrThrow({ where: { id: merchant.id } });
    return ok(merchantSession(fresh), 200, 'Signed in');
  } catch (error) {
    if (error instanceof HttpError && error.code === 'RATE_LIMITED') {
      const res = fail(429, error.message, error.code);
      res.headers.set('Retry-After', String(RATE_LIMIT_RETRY_AFTER_SEC));
      return res;
    }
    return handleRouteError(error, 'POST /api/merchant/auth/login');
  }
}
