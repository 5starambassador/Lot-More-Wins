import 'dotenv/config';
import crypto from 'crypto';
import prisma from '../apps/web/lib/prisma';
import {
  countPartnerRegistrationReferrals,
  getPartnerRegistrationReferrals,
} from '../apps/web/lib/registration-referrals';

if (process.env.LIVE_DATABASE_URL && process.env.DATABASE_URL === process.env.LIVE_DATABASE_URL) {
  console.error('Refusing to run against LIVE_DATABASE_URL!');
  process.exit(1);
}

async function main() {
  const sfx = crypto.randomBytes(4).toString('hex').toUpperCase();
  const ids: string[] = [];
  const randMobile = () => `9${String(Math.floor(100000000 + Math.random() * 899999999))}`;

  try {
    const referrer = await prisma.partner.create({
      data: {
        partnerCode: `LMW-P-${sfx}`,
        name: `Ref Host ${sfx}`,
        mobile: randMobile(),
        email: `ref-host-${sfx.toLowerCase()}@test.local`,
        passwordHash: 'x',
        status: 'ACTIVE',
      },
    });
    ids.push(referrer.id);

    const joined1 = await prisma.partner.create({
      data: {
        partnerCode: `LMW-P-A${sfx.slice(0, 5)}`,
        name: `Joined Direct ${sfx}`,
        mobile: randMobile(),
        email: `joined1-${sfx.toLowerCase()}@test.local`,
        passwordHash: 'x',
        city: 'Puducherry',
        state: 'Puducherry',
        status: 'ACTIVE',
        referredByType: 'PARTNER',
        referredByText: referrer.partnerCode,
        referredByPartnerId: referrer.id,
      },
    });
    ids.push(joined1.id);

    const joined2 = await prisma.partner.create({
      data: {
        partnerCode: `LMW-P-B${sfx.slice(0, 5)}`,
        name: `Joined Text ${sfx}`,
        mobile: randMobile(),
        email: `joined2-${sfx.toLowerCase()}@test.local`,
        passwordHash: 'x',
        status: 'ACTIVE',
        referredByType: 'PARTNER',
        referredByText: `  ${referrer.partnerCode.toLowerCase()}  `,
        referredByPartnerId: null,
      },
    });
    ids.push(joined2.id);

    const count = await countPartnerRegistrationReferrals(referrer.id);
    const page = await getPartnerRegistrationReferrals(referrer.id, 1, 20);

    if (count !== 2) throw new Error(`Expected count 2, got ${count}`);
    if (page.summary.totalRegistrations !== 2 || page.summary.thisMonthRegistrations !== 2) {
      throw new Error(`Unexpected summary: ${JSON.stringify(page.summary)}`);
    }
    if (page.registrations.length !== 2) throw new Error(`Expected 2 rows, got ${page.registrations.length}`);
    console.log('PASS: countPartnerRegistrationReferrals =', count);
    console.log('PASS: getPartnerRegistrationReferrals =', JSON.stringify(page, null, 2));
  } finally {
    if (ids.length) {
      await prisma.partner.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
