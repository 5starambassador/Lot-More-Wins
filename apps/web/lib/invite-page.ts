import { INVITE_HOST, type InviteApp, type ReferrerType } from '@lotmorewins/invite';

/** The small page behind an invite link on computers, for link previews, and for dead links. */

type Page =
  | { kind: 'invalid' }
  | { kind: 'error' }
  | {
      kind: 'valid';
      app: InviteApp;
      type: ReferrerType;
      code: string;
      url: string;
      appUrl: string;
      referrerName: string;
      androidUrl: string;
      iosUrl: string;
    };

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const COLORS: Record<InviteApp, [string, string, string]> = {
  partner: ['#8C0A0A', '#750505', '#430202'],
  merchant: ['#0F4A42', '#0A3A33', '#04201C'],
};

export function invitePage(page: Page): string {
  if (page.kind !== 'valid') {
    const [title, text] =
      page.kind === 'invalid'
        ? ['This invite is no longer active', 'Please ask the person who sent it for a new link.']
        : ['This page could not be opened', 'Please try the link again in a moment.'];
    return shell('partner', title, text, null, `<h1>${title}</h1><p>${text}</p><a class="btn" href="https://www.lotmorewins.com/">About Lot More Wins</a>`);
  }
  const { app, type, code, url, referrerName } = page;
  const title = `${referrerName} invites you to Lot More Wins`;
  const text =
    app === 'merchant'
      ? 'Become a merchant partner: your guests get a discount and you earn a commission on every bill.'
      : 'Get a discount at our outlets, and earn rewards whenever you shop or refer friends.';
  const manual = app === 'merchant' ? 'enter this code' : type === 'OUTLET' ? 'choose “Partner” and enter this code' : 'choose “Partner” and enter this Partner ID';
  return shell(
    app,
    title,
    text,
    url,
    `<h1>${esc(title)}</h1><p>${text}</p>
<div class="code"><span>Referral code</span><strong>${esc(code)}</strong></div>
<a class="btn" href="${esc(page.androidUrl)}">Get it on Google Play</a>
<a class="btn alt" href="${esc(page.iosUrl)}">Open on iPhone</a>
<a class="link" href="${esc(page.appUrl)}">Already installed? Open the app</a>
<p class="small">If “Referred by” is empty when you register, ${manual}.</p>`
  );
}

function shell(app: InviteApp, title: string, description: string, url: string | null, body: string): string {
  const [top, middle, bottom] = COLORS[app];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:site_name" content="Lot More Wins"><meta property="og:image" content="https://${INVITE_HOST}/icon.png">${url ? `<meta property="og:url" content="${esc(url)}">` : ''}
<meta name="theme-color" content="${middle}">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#F5EDE0;background:linear-gradient(180deg,${top},${middle} 40%,${bottom}) fixed}
main{width:100%;max-width:420px;text-align:center}img{width:88px;height:88px;border-radius:50%;background:#fff;border:3px solid #F5C542}
h1{font-size:26px;line-height:1.25;margin:20px 0 10px;overflow-wrap:anywhere}p{margin:0 0 20px;line-height:1.5;opacity:.9}.small{font-size:14px;margin:16px 0 0}
.code{border:1px solid rgba(245,197,66,.4);border-radius:14px;padding:14px;margin-bottom:20px;background:rgba(0,0,0,.14)}.code span{display:block;font-size:13px;opacity:.8}.code strong{font-size:22px;letter-spacing:1px;color:#F5C542;overflow-wrap:anywhere}
.btn{display:block;padding:15px;border-radius:14px;background:#F5C542;color:#1A0A0D;font-weight:600;text-decoration:none;margin-top:12px}.alt{background:transparent;color:#F5C542;border:1px solid #F5C542}.link{display:inline-block;margin-top:18px;color:#FFDD75}
</style></head><body><main><img src="/icon.png" alt="Lot More Wins">${body}</main></body></html>`;
}
