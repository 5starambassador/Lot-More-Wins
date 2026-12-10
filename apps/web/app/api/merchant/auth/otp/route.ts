import { NextRequest } from 'next/server';
import { merchantOtpRequestSchema } from '@lotmorewins/validation';
import { sendMerchantOtp } from '@/lib/merchants';
import { handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** POST /api/merchant/auth/otp — email a code to register a merchant account or reset its password. */
export async function POST(req: NextRequest) {
  try {
    const parsed = merchantOtpRequestSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { purpose, email, mobile, name } = parsed.data;
    return ok(await sendMerchantOtp(purpose, email, { mobile, name }), 200, 'Code sent');
  } catch (error) {
    return handleRouteError(error, 'POST /api/merchant/auth/otp');
  }
}
