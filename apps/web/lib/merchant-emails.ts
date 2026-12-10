import { after } from 'next/server';
import prisma from './prisma';
import messagingService from './messaging';
import type { NoticeEmail } from './messaging/types';
import { SETTINGS_ID } from './settings';

/**
 * Emails to merchant partners about their account and their money. They are sent after the response,
 * and a failed email is only logged: it never undoes or blocks what was done. Bills are not emailed
 * one by one (the mail account has a daily limit).
 */

type Recipient = { email: string | null; name: string; contactName: string | null };

const rupees = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function sendLater(build: () => Promise<NoticeEmail[]> | NoticeEmail[]) {
  const task = async () => {
    try {
      for (const email of await build()) await messagingService.sendNotice(email);
    } catch (error) {
      console.error('[merchant-emails] not sent:', error instanceof Error ? error.message : error);
    }
  };
  try {
    after(task);
  } catch {
    // Outside a request (a script): send it now, without waiting.
    void task();
  }
}

function notify(m: Recipient, email: Omit<NoticeEmail, 'to' | 'name'>) {
  if (!m.email) return;
  const to = m.email;
  sendLater(() => [{ to, name: m.contactName ?? m.name, ...email }]);
}

async function appLinkLines(): Promise<string[]> {
  const s = await prisma.programSetting.findUnique({
    where: { id: SETTINGS_ID },
    select: { merchantAndroidAppUrl: true, merchantIosAppUrl: true },
  });
  return [
    ...(s?.merchantAndroidAppUrl ? [`Android app: ${s.merchantAndroidAppUrl}`] : []),
    ...(s?.merchantIosAppUrl ? [`iPhone app: ${s.merchantIosAppUrl}`] : []),
  ];
}

/** Added by the Super Admin: the account has no password yet. */
export function emailMerchantAdded(m: Recipient & { merchantCode: string }) {
  if (!m.email) return;
  const to = m.email;
  sendLater(async () => [
    {
      to,
      name: m.contactName ?? m.name,
      subject: 'Your Lot More Wins Merchant Partner account: set your password',
      heading: 'Welcome, Merchant Partner',
      lines: [
        `${m.name} has been added to the Lot More Wins Merchant Partner programme. Your merchant code is ${m.merchantCode}.`,
        `To sign in, open the Lot More Wins Merchant app, tap "Forgot password", and enter this email address (${to}). We will email you a code to set your password.`,
        ...(await appLinkLines()),
      ],
    },
  ]);
}

export function emailMerchantApproved(m: Recipient & { merchantCode: string }) {
  notify(m, {
    subject: 'Your Merchant Partner account is approved',
    heading: 'You are approved',
    lines: [
      `${m.name} is now an active Lot More Wins Merchant Partner. Your merchant code is ${m.merchantCode}.`,
      'Open the app and share your QR with your guests: they get a discount, and you earn commission on their bills.',
      'Add your UPI ID in the app so your weekly payout can reach you.',
    ],
  });
}

export function emailMerchantRejected(m: Recipient) {
  notify(m, {
    subject: 'Your Merchant Partner registration',
    heading: 'Registration not approved',
    lines: [
      `We could not approve the Merchant Partner registration of ${m.name}.`,
      'If you think this is a mistake, please contact the Lot More Wins team.',
    ],
  });
}

export function emailUpiChanged(m: Recipient, upiId: string, byAdmin: boolean) {
  // The full UPI ID is not repeated in the email.
  const [name, handle] = upiId.split('@');
  const masked = `${name.slice(0, 2)}****@${handle ?? ''}`;
  notify(m, {
    subject: 'Your payout UPI ID was changed',
    heading: 'UPI ID changed',
    lines: [
      byAdmin
        ? `The Lot More Wins team changed the UPI ID of your Merchant Partner account to ${masked}.`
        : `The UPI ID of your Merchant Partner account was changed to ${masked}. For your safety, payouts are on hold for 24 hours.`,
      'If this was not you, contact the Lot More Wins team right away and change your password in the app.',
    ],
  });
}

/** One email per payout settled by a payout sheet; call it once the sheet is saved. */
export function emailPayoutsSettled(payoutIds: string[]) {
  if (!payoutIds.length) return;
  sendLater(async () => {
    const payouts = await prisma.merchantPayout.findMany({
      where: { id: { in: payoutIds } },
      include: { merchantPartner: { select: { email: true, name: true, contactName: true } } },
    });
    return payouts.flatMap((p): NoticeEmail[] => {
      const m = p.merchantPartner;
      if (!m.email) return [];
      const base = { to: m.email, name: m.contactName ?? m.name };
      const amount = p.amount.toNumber();
      if (p.status === 'PAID') {
        const paid = (p.paidAmount ?? p.amount).toNumber();
        return [
          {
            ...base,
            subject: `${rupees(paid)} paid to your UPI ID`,
            heading: 'Payout paid',
            lines: [
              `We paid ${rupees(paid)} to ${p.upiId}.`,
              `Payout number: ${p.payoutNumber}`,
              ...(p.upiTxnRef ? [`UPI reference: ${p.upiTxnRef}`] : []),
              ...(paid < amount ? [`The other ${rupees(amount - paid)} of this payout is back in your wallet.`] : []),
            ],
          },
        ];
      }
      if (p.status === 'FAILED') {
        return [
          {
            ...base,
            subject: 'Your payout could not be paid',
            heading: 'Payout failed',
            lines: [
              `We could not pay ${rupees(amount)} to ${p.upiId}. The money is back in your wallet.`,
              'Please check the UPI ID in your profile. It will be paid with the next weekly payout.',
              `Payout number: ${p.payoutNumber}`,
            ],
          },
        ];
      }
      return [];
    });
  });
}
