import type { PartnerRegistrationReferralsPage } from '@lotmorewins/types';
import prisma from './prisma';
import { maskEmail, maskMobile } from './partner-otp';

function startOfCurrentMonthIst(): Date {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  return new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), 1) - istOffsetMs);
}

/**
 * Finds active partners who registered naming `partnerId` in the "Referred by" field.
 * Matches direct `referred_by_partner_id` links as well as unlinked answers whose normalized text
 * matches this partner's profile code (with or without LMW-P), QR codes, or 10-digit mobile.
 */
async function matchedRegistrationReferralRows(partnerId: string) {
  const self = await prisma.partner.findUnique({
    where: { id: partnerId },
    select: { partnerCode: true, mobile: true, qrCodes: { select: { code: true } } },
  });
  if (!self) return [];

  const norm = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const normalizedCode = norm(self.partnerCode);
  const shortCode = normalizedCode.replace(/^lmwp/, '');
  const codes = [...new Set([normalizedCode, shortCode, ...self.qrCodes.map((q) => norm(q.code))].filter(Boolean))];
  const mobile10 = self.mobile.replace(/\D/g, '').slice(-10);

  return prisma.$queryRaw<
    {
      id: string;
      partnerCode: string;
      name: string;
      mobile: string;
      email: string;
      city: string | null;
      state: string | null;
      createdAt: Date;
    }[]
  >`
    SELECT p.id,
           p.partner_code AS "partnerCode",
           p.name,
           p.mobile,
           p.email,
           p.city,
           p.state,
           p.created_at AS "createdAt"
    FROM partners p
    WHERE p.status = 'ACTIVE'
      AND p.id <> ${partnerId}
      AND (
        p.referred_by_partner_id = ${partnerId}
        OR (
          p.referred_by_partner_id IS NULL
          AND p.referred_by_type IN ('PARTNER', 'OTHER')
          AND p.referred_by_text IS NOT NULL
          AND (
            (
              lower(regexp_replace(p.referred_by_text, '[^a-zA-Z0-9]', '', 'g')) ~ '^(0|91)?[0-9]{10}$'
              AND right(lower(regexp_replace(p.referred_by_text, '[^a-zA-Z0-9]', '', 'g')), 10) = ${mobile10}
            )
            OR (
              lower(regexp_replace(p.referred_by_text, '[^a-zA-Z0-9]', '', 'g')) !~ '^(0|91)?[0-9]{10}$'
              AND (
                lower(regexp_replace(p.referred_by_text, '[^a-zA-Z0-9]', '', 'g')) = ANY(${codes}::text[])
                OR substring(lower(regexp_replace(p.referred_by_text, '[^a-zA-Z0-9]', '', 'g')) from '.*(lmwp.*)$') = ANY(${codes}::text[])
              )
            )
          )
        )
      )
    ORDER BY p.created_at DESC, p.id DESC
  `;
}

/** Count of active partners who registered using this partner's code. */
export async function countPartnerRegistrationReferrals(partnerId: string): Promise<number> {
  return (await matchedRegistrationReferralRows(partnerId)).length;
}

/** Totals and paginated history of partners who registered using this partner's Partner ID. */
export async function getPartnerRegistrationReferrals(
  partnerId: string,
  page: number,
  limit: number
): Promise<PartnerRegistrationReferralsPage> {
  const all = await matchedRegistrationReferralRows(partnerId);
  const monthStart = startOfCurrentMonthIst();
  const thisMonthRegistrations = all.filter((r) => r.createdAt >= monthStart).length;
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const slice = all.slice((page - 1) * limit, page * limit);

  return {
    summary: {
      totalRegistrations: total,
      thisMonthRegistrations,
    },
    registrations: slice.map((r) => ({
      id: r.id,
      partnerCode: r.partnerCode,
      name: r.name,
      mobile: maskMobile(r.mobile),
      email: maskEmail(r.email),
      city: r.city,
      state: r.state,
      createdAt: r.createdAt.toISOString(),
    })),
    meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
  };
}
