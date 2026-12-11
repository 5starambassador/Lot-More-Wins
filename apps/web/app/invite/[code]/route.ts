import { NextRequest, NextResponse } from 'next/server';
import { INVITE_APPS, inviteUrl, parseReferralCode, playStoreUrl, type InviteApp } from '@lotmorewins/invite';
import prisma from '@/lib/prisma';
import { findReferrer } from '@/lib/invites';
import { invitePage } from '@/lib/invite-page';
import { SETTINGS_ID } from '@/lib/settings';

export const dynamic = 'force-dynamic';

/** The apps' web versions, which read the code from the address. */
const WEB_APPS: Record<InviteApp, string> = {
  partner: 'https://partner.lotmorewins.com',
  merchant: 'https://merchant.lotmorewins.com',
};

interface Stores {
  android: string;
  ios: string;
}

/**
 * GET /invite/<code> — where an invite link leads when the app does not open it itself.
 *
 *   Android  → Google Play, which hands the code to the app after the install (Install Referrer)
 *   iPhone   → the App Store listing once the Super Admin has set it. Until then the app's web version
 *   Others   → a page with the code and the store links (also what WhatsApp reads for its preview)
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const parsed = parseReferralCode((await params).code);
  if (!parsed) return html(invitePage({ kind: 'invalid' }), 404);

  let stores: Stores;
  let referrerName: string | undefined;
  try {
    const [referrer, links] = await Promise.all([findReferrer(parsed.code, parsed.app), storeLinks(parsed.app, parsed.code)]);
    referrerName = referrer?.publicName;
    stores = links;
  } catch (error) {
    console.error('Error in GET /invite/[code]:', error);
    return html(invitePage({ kind: 'error' }), 503);
  }
  if (!referrerName) return html(invitePage({ kind: 'invalid' }), 404);

  const agent = req.headers.get('user-agent') ?? '';
  const target = /android/i.test(agent) ? stores.android : /iphone|ipad|ipod/i.test(agent) ? stores.ios : null;
  if (target) {
    // Depends on the phone and on the account, so it must never be cached for someone else.
    return NextResponse.redirect(target, { status: 302, headers: { 'Cache-Control': 'no-store' } });
  }
  return html(
    invitePage({
      kind: 'valid',
      app: parsed.app,
      type: parsed.type,
      code: parsed.code,
      url: inviteUrl(parsed.code),
      appUrl: `${INVITE_APPS[parsed.app].scheme}://invite/${parsed.code}`,
      referrerName,
      androidUrl: stores.android,
      iosUrl: stores.ios,
    }),
    200
  );
}

/** Google Play with the code in the referrer; the App Store link from the Super Admin's settings. */
async function storeLinks(app: InviteApp, code: string): Promise<Stores> {
  const s = await prisma.programSetting.findUnique({
    where: { id: SETTINGS_ID },
    select: { iosAppUrl: true, iosAppLinkType: true, merchantIosAppUrl: true, merchantIosAppLinkType: true },
  });
  const ios = app === 'partner' ? { url: s?.iosAppUrl, type: s?.iosAppLinkType } : { url: s?.merchantIosAppUrl, type: s?.merchantIosAppLinkType };
  return {
    android: playStoreUrl(app, code),
    ios: ios.type === 'STORE' && ios.url ? ios.url : `${WEB_APPS[app]}/invite/${code}`,
  };
}

const html = (body: string, status: number) =>
  new NextResponse(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' },
  });
