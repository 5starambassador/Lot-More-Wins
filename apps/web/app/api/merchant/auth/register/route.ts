import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { merchantRegisterSchema } from '@lotmorewins/validation';
import prisma from '@/lib/prisma';
import { consumeMerchantOtp, hashMerchantPassword, merchantSession, newMerchantCode } from '@/lib/merchants';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/**
 * POST /api/merchant/auth/register — create a merchant partner account after the registration code
 * is confirmed. The account is PENDING until the Super Admin approves it; it can sign in meanwhile.
 */
export async function POST(req: NextRequest) {
  try {
    const parsed = merchantRegisterSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    if (await prisma.merchantPartner.findUnique({ where: { mobile: d.mobile } })) {
      return fail(409, 'This mobile number is already registered. Please sign in.', 'MERCHANT_EXISTS');
    }
    if (d.email && (await prisma.merchantPartner.findUnique({ where: { email: d.email } }))) {
      return fail(409, 'This email is already used by another merchant account.', 'EMAIL_EXISTS');
    }
    await consumeMerchantOtp('register', d.mobile, d.otp);

    try {
      const merchant = await prisma.merchantPartner.create({
        data: {
          merchantCode: await newMerchantCode(d.name),
          name: d.name,
          contactName: d.contactName,
          mobile: d.mobile,
          email: d.email,
          passwordHash: await hashMerchantPassword(d.password),
          businessType: d.businessType,
          address: d.address,
          city: d.city,
          pincode: d.pincode,
          upiId: d.upiId,
          referredByText: d.referredBy || null,
          status: 'PENDING',
        },
      });
      return ok(merchantSession(merchant), 201, 'Registered');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return fail(409, 'This mobile number or email is already registered.', 'MERCHANT_EXISTS');
      }
      throw error;
    }
  } catch (error) {
    return handleRouteError(error, 'POST /api/merchant/auth/register');
  }
}
