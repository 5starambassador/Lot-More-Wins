import { NextRequest } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/prisma';
import { claimPendingPoints } from '@/lib/points';
import { activeQrInclude, duplicatePartnerField, parseDateOnly, partnerSession, referredByData } from '@/lib/partners';
import { partnerReferralFields } from '@/lib/invites';
import { claimedNotificationRow } from '@/lib/partner-notifications';
import { fail, handleRouteError, ok, readJson, validationError } from '@/lib/api-response';
import { partnerOnboardingSchema } from '@lotmorewins/validation';
import type { PartnerOnboardingResponse } from '@lotmorewins/types';

export const dynamic = 'force-dynamic';

/**
 * POST /api/partner/onboarding — register a partner. Every partner registers the same way
 * (contact, optional "Referred by", address, optional date of birth, verified OTP) and receives
 * the two permanent QR codes. The current app sends no password: those partners sign in with a
 * one-time code. App versions from before code sign-in (v1.0.0) still send one, and sign in with it.
 */
export async function POST(req: NextRequest) {
  try {
    const parsed = partnerOnboardingSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { name, mobile, email, city, state, pincode, dateOfBirth, referredBy, referralCode, upiId, password, confirmPassword, otp } =
      parsed.data;
    if (password !== undefined) {
      if (password.length < 6) return fail(400, 'Password must be at least 6 characters', 'VALIDATION_ERROR');
      if (confirmPassword !== undefined && confirmPassword !== password) {
        return fail(400, 'Passwords do not match', 'VALIDATION_ERROR');
      }
    }

    // 1. Check for duplicate account
    const existingPartner = await prisma.partner.findFirst({
      where: { OR: [{ mobile }, { email }] },
    });
    if (existingPartner) {
      const field = existingPartner.mobile === mobile ? 'mobile number' : 'email address';
      return fail(409, `An account with this ${field} already exists. Please sign in instead.`, 'ACCOUNT_EXISTS');
    }

    // An invite's code is checked before the OTP is used up, so a refused one can be dropped and
    // the same code sent again. Without one, "Referred by" is recorded as typed, as before.
    const referredByFields = referralCode
      ? await partnerReferralFields(referralCode, { mobile, email })
      : await referredByData(referredBy);

    // 2. Authoritative OTP verification check: a verified record for the mobile or email, or
    // the submitted OTP matching one of the pending records. A code is valid for 10 minutes from
    // when it was requested, so this window leaves at least 20 minutes to finish registering.
    const verifiedSince = new Date(Date.now() - 30 * 60 * 1000);
    const verifiedOtpRecord = await prisma.otpVerification.findFirst({
      where: {
        identifier: { in: [mobile, email] },
        verified: true,
        createdAt: { gte: verifiedSince },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!verifiedOtpRecord) {
      const pendingRecords = await prisma.otpVerification.findMany({
        where: {
          identifier: { in: [mobile, email] },
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });
      let pendingRecord: (typeof pendingRecords)[number] | null = null;
      for (const record of pendingRecords) {
        if (await bcrypt.compare(otp, record.codeHash)) {
          pendingRecord = record;
          break;
        }
      }
      if (!pendingRecord) {
        return fail(400, 'OTP verification failed or expired. Please verify your OTP before proceeding.', 'OTP_INVALID');
      }
      await prisma.otpVerification.update({
        where: { id: pendingRecord.id },
        data: { verified: true },
      });
    }

    // 3. Partner code and EXACTLY TWO permanent unique QR tokens. Without a password (the current
    // app) the required column holds the hash of a random secret nobody knows: unusable.
    const passwordHash = await bcrypt.hash(password ?? crypto.randomBytes(32).toString('hex'), 10);
    const partnerCode = `LMW-P-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const defaultDiscountQrToken = `LMW-DISC-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const referralQrToken = `LMW-REF-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

    // 4. Atomic creation in database
    const { partner, claimedPoints } = await prisma.$transaction(
      async (tx) => {
        const created = await tx.partner.create({
          data: {
            partnerCode,
            name,
            mobile,
            email,
            passwordHash,
            city,
            state,
            pincode,
            dateOfBirth: dateOfBirth ? parseDateOnly(dateOfBirth) : null,
            // Not asked at registration any more (added in Profile); older app versions still send it.
            upiId: upiId ?? null,
            ...referredByFields,
            status: 'ACTIVE',
            qrCodes: {
              create: [
                {
                  code: defaultDiscountQrToken,
                  type: 'DEFAULT_DISCOUNT',
                  status: 'ACTIVE',
                },
                { code: referralQrToken, type: 'REFERRAL', status: 'ACTIVE' },
              ],
            },
          },
          include: activeQrInclude,
        });

        // Consume the OTP so the verification cannot be replayed for another registration.
        await tx.otpVerification.deleteMany({
          where: { identifier: { in: [mobile, email] } },
        });

        // A referred customer registering with the same mobile: their purchase points move
        // into this wallet. Their first direct bill then gets the first-time (register bonus)
        // discount from the Super Admin settings, since they have no direct bill yet.
        const pendingClaim = await claimPendingPoints(tx, created.id, mobile);
        if (pendingClaim.claimedPoints > 0) {
          await tx.notification.create({
            data: claimedNotificationRow(created.id, pendingClaim.claimedPoints),
          });
        }

        return { partner: created, claimedPoints: pendingClaim.claimedPoints };
      },
      { maxWait: 10_000, timeout: 20_000 }
    );

    const session: PartnerOnboardingResponse = {
      ...partnerSession(partner),
      claimedPoints,
    };
    return ok(session, 201, 'Partner registered successfully. Permanent QR codes generated.');
  } catch (error) {
    const field = duplicatePartnerField(error);
    if (field) return fail(409, `An account with this ${field} already exists. Please sign in instead.`, 'ACCOUNT_EXISTS');
    return handleRouteError(error, 'POST /api/partner/onboarding');
  }
}
