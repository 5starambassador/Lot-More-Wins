import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../apps/web/lib/prisma';
import { signToken } from '../apps/web/lib/auth';
import { merchantToken } from '../apps/web/lib/merchants';
import {
  PENDING_REFERRAL_TTL_MS,
  asJpeg,
  createReferralStore,
  createSharing,
  guestQrMessage,
  inviteMessage,
  inviteUrl,
  merchantReferralCode,
  outletReferralCode,
  parseInstallReferrer,
  parseInviteUrl,
  parseReferralCode,
  playStoreUrl,
  type ReferralCheck,
} from '../packages/invite/src';

/**
 * Invite links end to end: codes and links, the phone-side referral store, and the server over HTTP.
 *
 *   BASE_URL=http://localhost:3105 npx tsx prisma/test-invites.ts
 *
 * Writes to the TEST database and removes everything it adds.
 */
if (!process.env.DATABASE_URL || process.env.DATABASE_URL === process.env.LIVE_DATABASE_URL) {
  console.error('Refusing to run: DATABASE_URL must be the TEST database.');
  process.exit(1);
}
const BASE = process.env.BASE_URL ?? 'http://localhost:3001';

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failures.push(`${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  console.log(`${ok ? '✓' : '✗'} ${name}`);
}
const same = (name: string, got: unknown, want: unknown) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

// ============================================================================
// Shared module
// ============================================================================

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (k: string) => data.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void data.set(k, v),
    deleteItemAsync: async (k: string) => void data.delete(k),
  };
}
const referral = (code: string): ReferralCheck => ({ code, type: 'PARTNER', app: 'partner', referrerName: 'Asha', outletId: null });
const refuse = async (): Promise<ReferralCheck> => {
  throw Object.assign(new Error('no'), { status: 404, code: 'REFERRAL_INVALID' });
};

async function moduleTests() {
  same('partner code', parseReferralCode(' lmw-p-1a2b3c ')?.code, 'LMW-P-1A2B3C');
  same('outlet code', parseReferralCode('LMW-O-4DD61BCA')?.type, 'OUTLET');
  same('plain merchant code', parseReferralCode('sam3122'), { type: 'MERCHANT', code: 'M-SAM3122', app: 'merchant' });
  same('names are not codes', [parseReferralCode('Ravi'), parseReferralCode('Ravi Kumar 123'), parseReferralCode(''), parseReferralCode(null)], [null, null, null, null]);
  same('Partner ID typed without dashes', parseReferralCode('lmwp1a2b3c', 'partner')?.code, 'LMW-P-1A2B3C');
  same('Partner ID typed short', parseReferralCode('A12345', 'partner')?.code, 'LMW-P-A12345');

  same('invite link', inviteUrl('LMW-P-1A2B3C'), 'https://superadmin.lotmorewins.com/invite/LMW-P-1A2B3C');
  same('link is read back', parseInviteUrl(`${inviteUrl('M-SAM3122')}?x=1`)?.code, 'M-SAM3122');
  same('own scheme is read', parseInviteUrl('lotmorewins-partner://invite/LMW-P-1A2B3C')?.code, 'LMW-P-1A2B3C');
  same('other hosts are ignored', parseInviteUrl('https://evil.example/invite/LMW-P-1A2B3C'), null);

  const play = playStoreUrl('partner', 'LMW-P-1A2B3C');
  same('Play link', play, 'https://play.google.com/store/apps/details?id=com.lotmorewins.partner&referrer=referral_code%3DLMW-P-1A2B3C');
  same('Play hands the code back', parseInstallReferrer(new URL(play).searchParams.get('referrer'))?.code, 'LMW-P-1A2B3C');
  same('still encoded referrer', parseInstallReferrer('referral_code%3DM-SAM3122')?.code, 'M-SAM3122');
  same('with other values', parseInstallReferrer('utm_source=x&referral_code=LMW-P-1A2B3C')?.code, 'LMW-P-1A2B3C');
  same('organic install, none, junk', ['utm_source=google-play&utm_medium=organic', 'null', '', '%', 'referral_code=<script>'].map(parseInstallReferrer), [null, null, null, null, null]);

  const text = inviteMessage({ type: 'PARTNER', inviterName: 'Asha', code: 'LMW-P-1A2B3C', url: inviteUrl('LMW-P-1A2B3C') });
  check('invitation holds the link and the code to type', text.includes(inviteUrl('LMW-P-1A2B3C')) && text.includes('code: LMW-P-1A2B3C'));
  const qr = guestQrMessage({ name: 'Sea Breeze', fallbackName: 'x', discount: '7.5%', code: 'SAM3122' });
  check('merchant QR message: code, discount, no link', qr.includes('SAM3122') && qr.includes('7.5%') && !qr.includes('http'));
  same('WhatsApp gets a JPEG', asJpeg('https://res.cloudinary.com/x/image/upload/v1/a.webp').mimeType, 'image/jpeg');

  // --- the store on the phone
  const storage = memory();
  let reads = 0;
  const make = (over: Partial<Parameters<typeof createReferralStore>[0]> = {}) =>
    createReferralStore({
      app: 'partner',
      storage,
      check: async (code) => referral(code),
      getInstallReferrer: async () => (reads++, 'referral_code=LMW-P-AAAAAA'),
      ...over,
    });

  await make().start();
  same('install referrer is kept', (await make().pending())?.code, 'LMW-P-AAAAAA');
  await make().start();
  same('and read once', reads, 1);
  same('it survives a restart and fills the form', await make().resolve(), { status: 'valid', referral: referral('LMW-P-AAAAAA') });
  same('offline keeps it', await make({ check: async () => Promise.reject(Object.assign(new Error(), { status: 0, code: 'NETWORK_ERROR' })) }).resolve(), { status: 'unchecked', code: 'LMW-P-AAAAAA' });
  same('an older server (404 without a referral code) keeps it', (await make({ check: async () => Promise.reject(Object.assign(new Error(), { status: 404 })) }).resolve()).status, 'unchecked');
  await make().capture(inviteUrl('LMW-P-BBBBBB'));
  same('a newer link wins', (await make().pending())?.code, 'LMW-P-BBBBBB');
  same("another app's link is ignored", await make().capture(inviteUrl('M-SAM3122')), null);
  same('a refused code is forgotten', [(await make({ check: refuse }).resolve()).status, await make().pending()], ['invalid', null]);

  await make().capture('LMW-P-BBBBBB');
  await make().finish();
  await make().start();
  same('nothing is applied again after registration', [await make().pending(), reads], [null, 1]);

  const signedIn = memory();
  await make({ storage: signedIn }).finish();
  await make({ storage: signedIn }).start();
  same('signed-in users: the install referrer is used up', await make({ storage: signedIn }).pending(), null);

  const busy = memory();
  await make({ storage: busy, getInstallReferrer: async () => Promise.reject(new Error('SERVICE_UNAVAILABLE')) }).start();
  await make({ storage: busy }).start();
  same('Google Play busy: tried again next launch', (await make({ storage: busy }).pending())?.code, 'LMW-P-AAAAAA');

  const both = memory();
  const store = make({ storage: both });
  await Promise.all([store.start(), store.capture('LMW-P-CCCCCC')]);
  same('link and install referrer together: the link wins', (await store.pending())?.code, 'LMW-P-CCCCCC');
  same('an old invite expires', await make({ storage: both, now: () => Date.now() + PENDING_REFERRAL_TTL_MS + 1000 }).pending(), null);

  // --- sharing
  const opened: Record<string, unknown>[] = [];
  let plain = 0;
  const deps = {
    os: 'android',
    nativeShare: { share: async () => (plain++, { action: 'sharedAction' }), dismissedAction: 'dismissedAction' },
    loadRNShare: () => ({ open: async (o: Record<string, unknown>) => (opened.push(o), {}) }),
    fileSystem: {
      cacheDirectory: 'file:///cache/',
      downloadAsync: async (_: string, uri: string) => ({ status: 200, uri }),
      readAsStringAsync: async (uri: string) => `b64:${uri}`,
    },
    logoUri: async () => 'file:///logo.png',
  };
  await createSharing(deps).shareInvite({ message: 'hi', imageUrl: 'https://res.cloudinary.com/x/image/upload/v1/a.webp' });
  check('share sheet gets picture and message', opened[0]?.message === 'hi' && String(opened[0]?.url).startsWith('data:image/jpeg;base64,'), opened[0]);
  same('logo when the picture fails', (await createSharing({ ...deps, fileSystem: { ...deps.fileSystem, downloadAsync: async () => ({ status: 500, uri: '' }) } }).loadInviteImage('https://x/a.png')).base64, 'b64:file:///logo.png');
  await createSharing({ ...deps, loadRNShare: () => null }).shareInvite({ message: 'hi' });
  same('message alone without the native module', plain, 1);
}

// ============================================================================
// Server
// ============================================================================

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 6) Chrome/140 Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140';

const visit = (path: string, agent: string) => fetch(`${BASE}${path}`, { redirect: 'manual', headers: { 'User-Agent': agent } });
async function call(path: string, init: { token?: string; body?: unknown } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method: init.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const json = (await res.json()) as { data?: any; code?: string; message?: string };
  return { status: res.status, ...json };
}

async function serverTests() {
  const id = crypto.randomBytes(3).toString('hex').toUpperCase();
  const mail = (who: string) => `inv-${who}-${id.toLowerCase()}@test.local`;
  const mobile = () => `9${crypto.randomInt(100000000, 999999999)}`;
  const emails: string[] = [];
  const outletIds: string[] = [];
  const otpIds: string[] = [];
  const register = (who: string) => {
    const email = mail(who);
    emails.push(email);
    return { email, mobile: mobile() };
  };

  try {
    const host = await prisma.partner.create({ data: { partnerCode: `LMW-P-${id}`, name: `Asha Host ${id}`, passwordHash: 'x', status: 'ACTIVE', ...register('host') } });
    const outletRow = { mobile: mobile(), email: mail('outlet') };
    const outlet = await prisma.outlet.create({ data: { name: `Invite Outlet <${id}>`, ...outletRow, admins: { create: { email: mail('admin'), passwordHash: 'x' } } }, include: { admins: true } });
    outletIds.push(outlet.id);
    const shop = await prisma.merchantPartner.create({ data: { merchantCode: `INV${crypto.randomInt(100000, 999999)}`, name: `Invite Shop ${id}`, status: 'ACTIVE', ...register('shop') } });
    const pending = await prisma.merchantPartner.create({ data: { merchantCode: `INP${crypto.randomInt(100000, 999999)}`, name: `Pending Shop ${id}`, status: 'PENDING', ...register('pend') } });
    const codes = { partner: host.partnerCode, outlet: outletReferralCode(outlet.id), shop: merchantReferralCode(shop.merchantCode) };
    const tokens = {
      partner: signToken({ typ: 'partner', partnerId: host.id }),
      outlet: signToken({ typ: 'outlet_admin', sub: outlet.admins[0]!.id }),
      shop: merchantToken(shop),
      pending: merchantToken(pending),
    };

    // --- own invites
    const own = {
      partner: await call('/partner/invite', { token: tokens.partner }),
      outlet: await call('/outlet/invite', { token: tokens.outlet }),
      shop: await call('/merchant/invite', { token: tokens.shop }),
    };
    same('partner invite', [own.partner.data?.url, own.partner.data?.app, own.partner.data?.eligible], [inviteUrl(codes.partner), 'partner', true]);
    same('outlet invite', [own.outlet.data?.url, own.outlet.data?.app, own.outlet.data?.eligible], [inviteUrl(codes.outlet), 'partner', true]);
    same('merchant invite', [own.shop.data?.url, own.shop.data?.app, own.shop.data?.eligible], [inviteUrl(codes.shop), 'merchant', true]);
    same('the link never changes', (await call('/partner/invite', { token: tokens.partner })).data?.url, own.partner.data?.url);
    same('merchant awaiting approval cannot invite', (await call('/merchant/invite', { token: tokens.pending })).data?.eligible, false);
    same('invites need a session', [(await call('/partner/invite')).status, (await call('/merchant/invite')).status, (await call('/outlet/invite', { token: tokens.partner })).status], [401, 401, 401]);

    // --- merchant QR picture
    const card = await call('/merchant/qr-card', { token: tokens.shop });
    check('merchant QR card is a PNG', Buffer.from(card.data?.base64 ?? '', 'base64').subarray(1, 4).toString() === 'PNG', card.status);
    if (process.env.CARD_OUT) (await import('fs')).writeFileSync(process.env.CARD_OUT, Buffer.from(card.data.base64, 'base64'));
    same('no QR card before approval', (await call('/merchant/qr-card', { token: tokens.pending })).code, 'MERCHANT_NOT_ACTIVE');

    // --- checking a code
    same('check: partner shows a first name only', (await call(`/invite/${codes.partner.toLowerCase()}?app=partner`)).data, { code: codes.partner, type: 'PARTNER', app: 'partner', referrerName: 'Asha', outletId: null });
    same('check: outlet gives its id', (await call(`/invite/${codes.outlet}?app=partner`)).data?.outletId, outlet.id);
    same('check: plain merchant code', (await call(`/invite/${shop.merchantCode}?app=merchant`)).data?.code, codes.shop);
    same('check: unknown code', (await call('/invite/LMW-P-ZZZZZZ?app=partner')).code, 'REFERRAL_INVALID');
    same('check: wrong app', [(await call(`/invite/${codes.shop}?app=partner`)).code, (await call(`/invite/${codes.partner}?app=merchant`)).code], ['REFERRAL_WRONG_APP', 'REFERRAL_WRONG_APP']);
    same('check: merchant not approved', (await call(`/invite/${pending.merchantCode}?app=merchant`)).code, 'REFERRAL_INVALID');

    // --- the link itself
    const android = await visit(`/invite/${codes.partner}`, ANDROID);
    same('Android goes to Play with the code', [android.status, android.headers.get('location')], [302, playStoreUrl('partner', codes.partner)]);
    same('merchant link goes to the Merchant App', (await visit(`/invite/${codes.shop}`, ANDROID)).headers.get('location'), playStoreUrl('merchant', codes.shop));
    same('outlet link goes to the Partner App', (await visit(`/invite/${codes.outlet}`, ANDROID)).headers.get('location'), playStoreUrl('partner', codes.outlet));
    const iphone = await visit(`/invite/${codes.partner}`, IPHONE);
    const setting = await prisma.programSetting.findFirst();
    same('iPhone goes to the App Store, or the web app until there is one', iphone.headers.get('location'), setting?.iosAppLinkType === 'STORE' && setting.iosAppUrl ? setting.iosAppUrl : `https://partner.lotmorewins.com/invite/${codes.partner}`);
    const merchantIphone = setting?.merchantIosAppLinkType === 'STORE' && setting.merchantIosAppUrl ? setting.merchantIosAppUrl : `https://merchant.lotmorewins.com/invite/${codes.shop}`;
    same('merchant link on iPhone: App Store, or the merchant web app', (await visit(`/invite/${codes.shop}`, IPHONE)).headers.get('location'), merchantIphone);
    const page = await visit(`/invite/${codes.outlet}`, DESKTOP);
    const html = await page.text();
    check('computers get a page with the code, names escaped', page.status === 200 && html.includes(codes.outlet) && html.includes('&lt;') && !html.includes(`<${id}>`));
    same('dead and broken links', [(await visit('/invite/LMW-P-ZZZZZZ', ANDROID)).status, (await visit('/invite/%3Cscript%3E', ANDROID)).status], [404, 404]);

    // --- association files
    const links = (await (await fetch(`${BASE}/.well-known/assetlinks.json`, { redirect: 'error' })).json()) as any[];
    same('assetlinks lists both apps', links.map((l) => l.target.package_name), ['com.lotmorewins.partner', 'com.lotmorewins.merchant']);
    const aasa = await fetch(`${BASE}/.well-known/apple-app-site-association`, { redirect: 'error' });
    const details = ((await aasa.json()) as any).applinks.details;
    check('apple-app-site-association is JSON', !!aasa.headers.get('content-type')?.includes('application/json'));
    same('each iOS app claims its own links', details.map((d: any) => d.components[0]['/']), ['/invite/LMW-*', '/invite/M-*']);

    // --- partner registration
    const partnerBody = async (who: string, extra: object, contact: Partial<{ email: string; mobile: string }> = {}) => {
      const c = { ...register(who), ...contact };
      emails.push(c.email);
      otpIds.push(c.mobile);
      await prisma.otpVerification.create({ data: { identifier: c.mobile, channel: 'EMAIL', codeHash: 'x', verified: true, expiresAt: new Date(Date.now() + 600000) } });
      return { name: `Joined ${who}`, ...c, city: 'Puducherry', state: 'Puducherry', pincode: '605001', otp: '123456', ...extra };
    };
    const refBy = (email: string) => prisma.partner.findUnique({ where: { email }, select: { referredByType: true, referredByPartnerId: true, referredByOutletId: true, referredByText: true } });

    const b1 = await partnerBody('p1', { referralCode: codes.partner });
    const r1 = await call('/partner/onboarding', { body: b1 });
    same('registers with a partner invite', [r1.status, (await refBy(b1.email))?.referredByPartnerId], [201, host.id]);
    same('sent twice: one account, one referral', [(await call('/partner/onboarding', { body: b1 })).code, (await call('/partner/invite', { token: tokens.partner })).data?.joined], ['ACCOUNT_EXISTS', 1]);

    const b2 = await partnerBody('p2', { referralCode: codes.outlet });
    await call('/partner/onboarding', { body: b2 });
    same('registers with an outlet invite', await refBy(b2.email), { referredByType: 'OUTLET', referredByPartnerId: null, referredByOutletId: outlet.id, referredByText: outlet.name });
    same('outlet count', (await call('/outlet/invite', { token: tokens.outlet })).data?.joined, 1);

    const b3 = await partnerBody('p3', { referralCode: 'LMW-P-ZZZZZZ' });
    const r3 = await call('/partner/onboarding', { body: b3 });
    same('an invalid code is refused', [r3.status, r3.code, await refBy(b3.email)], [404, 'REFERRAL_INVALID', null]);
    same('then registers without it, same OTP', (await call('/partner/onboarding', { body: { ...b3, referralCode: undefined } })).status, 201);
    same('a merchant code is refused in the Partner App', (await call('/partner/onboarding', { body: await partnerBody('p4', { referralCode: codes.shop }) })).code, 'REFERRAL_WRONG_APP');
    same('outlet cannot refer its own number', (await call('/partner/onboarding', { body: await partnerBody('p5', { referralCode: codes.outlet }, { mobile: outletRow.mobile }) })).code, 'REFERRAL_SELF');

    // --- older app versions: "Referred by" as typed
    const b6 = await partnerBody('p6', { referredBy: { type: 'PARTNER', partnerCode: 'TYPO-99' } });
    same('older app: a mistyped ID still registers', [(await call('/partner/onboarding', { body: b6 })).status, (await refBy(b6.email))?.referredByText], [201, 'TYPO-99']);
    const b7 = await partnerBody('p7', { referredBy: { type: 'PARTNER', partnerCode: codes.partner.toLowerCase() } });
    await call('/partner/onboarding', { body: b7 });
    same('older app: a typed Partner ID is linked', (await refBy(b7.email))?.referredByPartnerId, host.id);
    const b8 = await partnerBody('p8', { referredBy: { type: 'PARTNER', partnerCode: codes.outlet } });
    await call('/partner/onboarding', { body: b8 });
    same('older app: an outlet code is linked to the outlet', (await refBy(b8.email))?.referredByOutletId, outlet.id);

    // --- an existing partner's referral stays as it is
    const before = await refBy(b1.email);
    const joinedToken = r1.data.token as string;
    await fetch(`${BASE}/api/partner/me`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${joinedToken}` }, body: JSON.stringify({ city: 'Chennai', referralCode: codes.outlet, referredByPartnerId: null }) });
    same('profile changes never touch the referrer', await refBy(b1.email), before);

    // --- suspended referrer
    await prisma.partner.update({ where: { id: host.id }, data: { status: 'SUSPENDED' } });
    same('suspended partner: link, code and invite stop', [(await visit(`/invite/${codes.partner}`, ANDROID)).status, (await call(`/invite/${codes.partner}`)).code, (await call('/partner/invite', { token: tokens.partner })).data?.eligible ?? false], [404, 'REFERRAL_INVALID', false]);

    // --- merchant registration
    const codeHash = await bcrypt.hash('654321', 4);
    const merchantBody = async (who: string, extra: object, contact: object = {}) => {
      const c = { ...register(who), ...contact };
      await prisma.otpVerification.create({ data: { identifier: `merchant-register:${c.email}`, channel: 'EMAIL', codeHash, expiresAt: new Date(Date.now() + 600000) } });
      return { name: `Merchant ${who}`, contactName: 'Test', businessType: 'Shop', address: '1 Test Street', city: 'Puducherry', pincode: '605001', upiId: 'test@okbank', otp: '654321', password: 'testing-123', ...c, ...extra };
    };
    const merchantRef = (email: string) => prisma.merchantPartner.findUnique({ where: { email }, select: { referredByMerchantId: true, referredByText: true } });

    const m1 = await merchantBody('m1', { referralCode: codes.shop });
    same('merchant registers with an invite', [(await call('/merchant/auth/register', { body: m1 })).status, await merchantRef(m1.email)], [201, { referredByMerchantId: shop.id, referredByText: `${shop.name} (${shop.merchantCode})` }]);
    const m2 = await merchantBody('m2', { referralCode: merchantReferralCode(pending.merchantCode) });
    same('an unapproved referrer is refused', (await call('/merchant/auth/register', { body: m2 })).code, 'REFERRAL_INVALID');
    same('then registers without it, same OTP', (await call('/merchant/auth/register', { body: { ...m2, referralCode: null, referredBy: 'Ravi' } })).status, 201);
    same('a typed name is kept as text', await merchantRef(m2.email), { referredByMerchantId: null, referredByText: 'Ravi' });
    const m3 = await merchantBody('m3', { referredBy: shop.merchantCode.toLowerCase() });
    await call('/merchant/auth/register', { body: m3 });
    same('a typed merchant code is linked', (await merchantRef(m3.email))?.referredByMerchantId, shop.id);
    same('merchant count', (await call('/merchant/invite', { token: tokens.shop })).data?.joined, 2);
  } finally {
    await prisma.partner.deleteMany({ where: { email: { in: emails } } });
    await prisma.merchantPartner.deleteMany({ where: { email: { in: emails } } });
    await prisma.outlet.deleteMany({ where: { id: { in: outletIds } } });
    await prisma.otpVerification.deleteMany({ where: { OR: [{ identifier: { in: otpIds } }, { identifier: { endsWith: `${id.toLowerCase()}@test.local` } }] } });
  }
}

moduleTests()
  .then(serverTests)
  .catch((error) => failures.push(String(error?.stack ?? error)))
  .finally(async () => {
    await prisma.$disconnect();
    console.log(`\n${passed} passed, ${failures.length} failed`);
    for (const f of failures) console.log(`FAILED: ${f}`);
    process.exit(failures.length ? 1 : 0);
  });
