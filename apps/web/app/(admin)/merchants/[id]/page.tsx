'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, Copy, Pencil, Receipt, Users, Wallet } from 'lucide-react';
import type { AdminMerchantBill, AdminMerchantDetail, MerchantStatus } from '@lotmorewins/types';
import { useAdminAccess } from '@/components/admin/admin-access';
import { MerchantBillDrawer } from '@/components/admin/merchant-bill-drawer';
import { ENTRY_TYPE, MERCHANT_STATUS, merchantBadge, MerchantFormDrawer, MerchantTabs, RATE_SOURCE } from '@/components/admin/merchants';
import { PAYOUT_STATUS } from '@/components/admin/revised-labels';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Alert, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { DetailList, Panel, PanelHeader } from '@/components/ui/panel';
import { TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { adminApi, errorMessage, isUnauthenticated, useAdminQuery } from '@/lib/admin-client';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

type Dialog =
  | { kind: 'status'; to: MerchantStatus; label: string; title: string; description: string; danger?: boolean }
  | { kind: 'adjust' }
  | { kind: 'payout' }
  | { kind: 'cancel'; payoutId: string; payoutNumber: string; amount: number }
  | null;

export default function MerchantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const { canOpen } = useAdminAccess();
  const canPay = canOpen('merchant-payouts');
  const { data: m, error, reload, setData } = useAdminQuery(() => adminApi.getAdminMerchant(id).then((r) => r.data), [id]);

  const [editing, setEditing] = useState(false);
  const [bill, setBill] = useState<AdminMerchantBill | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const open = (d: Dialog) => {
    setAmount('');
    setNote('');
    setFormError(null);
    setDialog(d);
  };

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setFormError(null);
    try {
      const message = await action();
      toast('success', message);
      setDialog(null);
      reload();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setFormError(errorMessage(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!m || !dialog) return;
    if (dialog.kind === 'status') {
      return run(async () => {
        await adminApi.updateAdminMerchant(m.id, { status: dialog.to });
        return `${m.name}: ${MERCHANT_STATUS[dialog.to].label.toLowerCase()}`;
      });
    }
    if (dialog.kind === 'adjust') {
      return run(async () => {
        const res = await adminApi.adjustAdminMerchantWallet(m.id, { amount: Number(amount), note });
        return `Wallet corrected. Balance ${formatINR(res.data.balance)}`;
      });
    }
    if (dialog.kind === 'payout') {
      return run(async () => {
        const res = await adminApi.createAdminMerchantPayout(m.id, {
          ...(amount.trim() ? { amount: Number(amount) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        return `Payout ${res.data.payoutNumber} created for ${formatINR(res.data.amount)}`;
      });
    }
    return run(async () => {
      await adminApi.cancelAdminMerchantPayout(dialog.payoutId, note);
      return `Payout ${dialog.payoutNumber} cancelled`;
    });
  };

  if (error && !m) {
    return (
      <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>Retry</Button>}>
        {error}
      </Alert>
    );
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Merchant partners', href: '/merchants' }, { label: m?.name ?? '…' }]}
        title={m?.name ?? <Skeleton className="h-6 w-56" />}
        meta={
          m && (
            <>
              <Badge tone={merchantBadge(m).tone}>{merchantBadge(m).label}</Badge>
              <Tag className="font-mono">{m.merchantCode}</Tag>
              {m.imported && <Tag>From HOPE Hub</Tag>}
            </>
          )
        }
        actions={m && !m.deletedAt && <StatusActions m={m} onPick={open} onEdit={() => setEditing(true)} />}
      />
      <MerchantTabs />

      {m?.status === 'PENDING' && (
        <Alert tone="warning" className="mb-6" title="Waiting for approval">
          Outlets cannot bill guests for this partner until you approve them.
        </Alert>
      )}

      {m?.deletedAt && (
        <Alert tone="info" className="mb-6" title={`Account deleted by the partner on ${formatDate(m.deletedAt)}`}>
          Their personal details were erased. Bills, commission and payouts are kept for the accounts. This account cannot be reactivated; the same person
          can register again as a new partner.
        </Alert>
      )}
      {m?.payoutHoldUntil && (
        <Alert tone="warning" className="mb-6" title={`Payouts on hold until ${formatDateTime(m.payoutHoldUntil)}`}>
          The partner changed the UPI ID in the app. For safety no payout is created for 24 hours.
        </Alert>
      )}
      {m && m.balance < 0 && (
        <Alert tone="warning" className="mb-6" title={`The wallet is ${formatINR(Math.abs(m.balance))} below zero`}>
          A bill was cancelled after its commission was paid out. The next commissions make it up before anything is paid again.
        </Alert>
      )}

      <Panel className="mb-6 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 md:grid-cols-3 xl:grid-cols-6">
        {[
          { label: 'Wallet balance', value: m ? formatINR(m.balance) : '—', strong: true },
          { label: 'Pending payout', value: m ? formatINR(m.pendingPayout) : '—' },
          { label: 'Paid out', value: m ? formatINR(m.paidOut) : '—' },
          { label: 'Commission earned', value: m ? formatINR(m.commission) : '—' },
          { label: 'Guest sales', value: m ? formatINR(m.sales) : '—' },
          { label: 'Bills · guests', value: m ? `${formatNumber(m.bills)} · ${formatNumber(m.guests)}` : '—' },
        ].map((t) => (
          <div key={t.label} className="bg-white px-5 py-4">
            <p className="text-xs text-stone-500">{t.label}</p>
            <p className={cn('tabular mt-1 truncate text-lg font-semibold', t.strong ? 'text-maroon-800' : 'text-stone-900')}>{t.value}</p>
          </div>
        ))}
      </Panel>

      <div className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Panel>
          <PanelHeader title="Profile" />
          <div className="px-5 py-2">
            {m ? (
              <DetailList
                items={[
                  { label: 'Contact person', value: m.contactName ?? '—' },
                  { label: 'Mobile', value: m.mobile },
                  { label: 'Email', value: m.email ?? '—' },
                  { label: 'Business type', value: m.businessType ?? '—' },
                  { label: 'Address', value: [m.address, m.city, m.pincode].filter(Boolean).join(', ') || '—' },
                  { label: 'UPI ID', value: m.upiId ? <span className="font-mono">{m.upiId}</span> : <Tag>No UPI ID: payouts blocked</Tag> },
                  { label: 'Referred by', value: m.referredByText ?? '—' },
                  {
                    label: 'Own rates',
                    value:
                      m.commissionOverride == null && m.discountOverride == null
                        ? 'None (outlet or default rates)'
                        : `Commission ${m.commissionOverride ?? '—'}% · discount ${m.discountOverride ?? '—'}%`,
                  },
                  { label: 'Password', value: m.hasPassword ? 'Set' : 'Not set yet ("Forgot password" in the app)' },
                  { label: 'Joined', value: formatDate(m.createdAt) },
                  {
                    label: 'QR / share link',
                    value: (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-left text-maroon-700 hover:underline"
                        onClick={() => navigator.clipboard.writeText(m.qr.shareUrl).then(() => toast('success', 'Link copied'))}
                      >
                        {m.qr.shareUrl} <Copy className="h-3 w-3" />
                      </button>
                    ),
                  },
                ]}
              />
            ) : (
              <Skeleton className="my-3 h-64 w-full" />
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Rates at each outlet" description="What this partner earns and what their guests save at outlets taking merchant referrals." />
          {m && m.outlets.length === 0 ? (
            <EmptyState icon={Receipt} title="No outlets in the programme" description="Turn outlets on under Settings & outlets." />
          ) : (
            <TableScroll>
              <Table>
                <THead>
                  <tr>
                    <TH>Outlet</TH>
                    <TH align="right">Commission</TH>
                    <TH align="right">Guest discount</TH>
                  </tr>
                </THead>
                <TBody>
                  {m?.outlets.map((o) => (
                    <TR key={o.id}>
                      <TD className="font-medium text-stone-900">{o.name}</TD>
                      <TD align="right">{o.commissionPercentage}%</TD>
                      <TD align="right">{o.discountPercentage}%</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
        </Panel>
      </div>

      <Panel className="mb-6">
        <PanelHeader
          title="Wallet"
          description="Every credit and debit in ₹, newest first (last 100)."
          actions={
            m && (
              <>
                <Button size="sm" variant="secondary" onClick={() => open({ kind: 'adjust' })}>
                  <Wallet className="h-3.5 w-3.5" /> Correct wallet
                </Button>
                {canPay && (
                  <Button size="sm" variant="secondary" onClick={() => open({ kind: 'payout' })} disabled={m.balance <= 0 || !!m.deletedAt || !!m.payoutHoldUntil}>
                    <Banknote className="h-3.5 w-3.5" /> Create payout
                  </Button>
                )}
              </>
            )
          }
        />
        {m && m.entries.length === 0 ? (
          <EmptyState icon={Wallet} title="No wallet activity yet" description="Commission appears here when an outlet bills one of this partner's guests." />
        ) : (
          <TableScroll>
            <Table className="min-w-[760px]">
              <THead>
                <tr>
                  <TH>Date</TH>
                  <TH>Type</TH>
                  <TH>Details</TH>
                  <TH align="right">Amount</TH>
                </tr>
              </THead>
              <TBody>
                {m?.entries.map((e) => (
                  <TR key={e.id}>
                    <TD className="whitespace-nowrap text-stone-500">{formatDateTime(e.createdAt)}</TD>
                    <TD>
                      <Tag>{e.type === 'PAYOUT' && e.amount > 0 ? 'Payout returned' : ENTRY_TYPE[e.type]}</Tag>
                    </TD>
                    <TD className="max-w-[420px] truncate text-stone-600">
                      {e.type === 'COMMISSION'
                        ? [e.guestName, e.outletName, e.billNumber].filter(Boolean).join(' · ')
                        : [e.payoutNumber, e.note].filter(Boolean).join(' · ') || '—'}
                    </TD>
                    <TD align="right" className={cn('font-medium', e.amount >= 0 ? 'text-emerald-700' : 'text-stone-900')}>
                      {e.amount >= 0 ? '+' : '−'}
                      {formatINR(Math.abs(e.amount))}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      <Panel className="mb-6">
        <PanelHeader title="Payouts" />
        {m && m.payouts.length === 0 ? (
          <EmptyState icon={Banknote} title="No payouts yet" description="The weekly run creates one when the balance reaches the minimum." />
        ) : (
          <TableScroll>
            <Table className="min-w-[860px]">
              <THead>
                <tr>
                  <TH>Payout ID</TH>
                  <TH align="right">Amount</TH>
                  <TH>UPI ID</TH>
                  <TH>Requested</TH>
                  <TH>Status</TH>
                  <TH>UPI txn ref</TH>
                  {canPay && <TH />}
                </tr>
              </THead>
              <TBody>
                {m?.payouts.map((p) => (
                  <TR key={p.id}>
                    <TD className="font-mono text-[12px] text-stone-800">{p.payoutNumber}</TD>
                    <TD align="right" className="font-medium text-stone-900">
                      {formatINR(p.amount)}
                      {p.paidAmount !== null && p.paidAmount !== p.amount && (
                        <span className="block text-[11px] font-normal text-stone-500">Paid {formatINR(p.paidAmount)}</span>
                      )}
                    </TD>
                    <TD className="font-mono text-[12px] text-stone-600">{p.upiId}</TD>
                    <TD className="whitespace-nowrap text-stone-500">{formatDateTime(p.requestedAt)}</TD>
                    <TD>
                      <Badge tone={PAYOUT_STATUS[p.status].tone}>{PAYOUT_STATUS[p.status].label}</Badge>
                      {p.failureNote && <p className="mt-1 max-w-[200px] truncate text-[11px] text-stone-500">{p.failureNote}</p>}
                    </TD>
                    <TD className="font-mono text-[11px] text-stone-600">
                      {p.upiTxnRef ?? '—'}
                      {p.paidOn && <span className="block font-sans text-stone-400">{formatDate(p.paidOn)}</span>}
                    </TD>
                    {canPay && (
                      <TD align="right">
                        {p.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => open({ kind: 'cancel', payoutId: p.id, payoutNumber: p.payoutNumber, amount: p.amount })}
                          >
                            Cancel
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      <Panel className="mb-6">
        <PanelHeader
          title="Bills"
          description="Latest 50 merchant referral bills. Open one to see its tax or cancel it."
          actions={
            m && m.bills > 0 && (
              <Link href={`/merchants/bills?merchantId=${m.id}`} className="text-xs font-medium text-maroon-700 hover:underline">
                All {formatNumber(m.bills)} bills →
              </Link>
            )
          }
        />
        {m && m.recentBills.length === 0 ? (
          <EmptyState icon={Receipt} title="No bills yet" />
        ) : (
          <TableScroll>
            <Table className="min-w-[980px]">
              <THead>
                <tr>
                  <TH>Bill</TH>
                  <TH>Outlet</TH>
                  <TH>Guest</TH>
                  <TH align="right">Bill</TH>
                  <TH align="right">Discount</TH>
                  <TH align="right">Commission</TH>
                  <TH>Rate from</TH>
                </tr>
              </THead>
              <TBody>
                {m?.recentBills.map((b) => (
                  <TR
                    key={b.id}
                    interactive
                    tabIndex={0}
                    className={b.cancelledAt ? 'opacity-60' : undefined}
                    onClick={() => setBill(b)}
                    onKeyDown={(e) => e.key === 'Enter' && setBill(b)}
                  >
                    <TD>
                      <p className="font-mono text-[12px] text-stone-800">{b.billNumber}</p>
                      <p className="text-[11px] text-stone-400">{formatDateTime(b.createdAt)}</p>
                      {b.cancelledAt && <Badge tone="danger">Cancelled</Badge>}
                    </TD>
                    <TD className="text-stone-700">{b.outletName ?? (b.imported ? '—' : 'Deleted outlet')}</TD>
                    <TD>
                      <p className="text-stone-800">{b.guestName}</p>
                      <p className="tabular text-[11px] text-stone-500">{b.guestMobile}</p>
                    </TD>
                    <TD align="right">{formatINR(b.billAmount)}</TD>
                    <TD align="right" className="text-stone-600">
                      {formatINR(b.discountAmount)} <span className="text-[11px] text-stone-400">({b.discountPercentage}%)</span>
                    </TD>
                    <TD align="right" className="font-medium text-stone-900">
                      {formatINR(b.commissionAmount)} <span className="text-[11px] font-normal text-stone-400">({b.commissionPercentage}%)</span>
                    </TD>
                    <TD className="text-xs text-stone-500">{RATE_SOURCE[b.rateSource]}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="Guests" description="Guests this partner referred first. Only bills made with this partner's own QR are counted." />
        {m && m.guestList.length === 0 ? (
          <EmptyState icon={Users} title="No guests yet" />
        ) : (
          <TableScroll>
            <Table className="min-w-[760px]">
              <THead>
                <tr>
                  <TH>Guest</TH>
                  <TH align="right">Bills</TH>
                  <TH align="right">Spent</TH>
                  <TH align="right">Commission</TH>
                  <TH>Last visit</TH>
                </tr>
              </THead>
              <TBody>
                {m?.guestList.map((g) => (
                  <TR key={g.id}>
                    <TD>
                      <p className="text-stone-800">{g.name}</p>
                      <p className="tabular text-[11px] text-stone-500">{g.mobile}</p>
                    </TD>
                    <TD align="right">{formatNumber(g.bills)}</TD>
                    <TD align="right">{formatINR(g.totalSpent)}</TD>
                    <TD align="right">{formatINR(g.commission)}</TD>
                    <TD className="whitespace-nowrap text-stone-500">{g.lastVisitAt ? formatDate(g.lastVisitAt) : '—'}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      <MerchantBillDrawer
        bill={bill}
        onClose={() => setBill(null)}
        onCancelled={(next) => {
          setBill(next);
          reload();
        }}
      />

      {m && (
        <MerchantFormDrawer open={editing} onClose={() => setEditing(false)} merchant={m} onSaved={(next) => setData(() => next)} />
      )}

      <ConfirmDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        onConfirm={confirm}
        busy={busy}
        tone={(dialog?.kind === 'status' && dialog.danger) || dialog?.kind === 'cancel' ? 'danger' : 'primary'}
        title={
          dialog?.kind === 'status'
            ? dialog.title
            : dialog?.kind === 'adjust'
              ? 'Correct the wallet'
              : dialog?.kind === 'payout'
                ? 'Create a payout'
                : dialog?.kind === 'cancel'
                  ? `Cancel payout ${dialog.payoutNumber}?`
                  : ''
        }
        description={
          dialog?.kind === 'status'
            ? dialog.description
            : dialog?.kind === 'adjust'
              ? 'A positive amount adds to the wallet, a negative amount takes away. The reason is shown to the partner.'
              : dialog?.kind === 'payout'
                ? `It goes on the next payout sheet as Pending, paid to ${m?.upiId ?? 'their UPI ID'}. Leave the amount empty to pay the whole balance (${m ? formatINR(m.balance) : ''}).`
                : dialog?.kind === 'cancel'
                  ? `${formatINR(dialog.amount)} goes back into the wallet.`
                  : undefined
        }
        confirmLabel={
          dialog?.kind === 'status' ? dialog.label : dialog?.kind === 'cancel' ? 'Cancel payout' : 'Save'
        }
        confirmDisabled={
          (dialog?.kind === 'adjust' && (!amount.trim() || note.trim().length < 3)) || (dialog?.kind === 'cancel' && note.trim().length < 3) ||
          (dialog?.kind === 'payout' && m?.status === 'SUSPENDED' && note.trim().length < 3)
        }
      >
        {(dialog?.kind === 'adjust' || dialog?.kind === 'payout' || dialog?.kind === 'cancel' || formError) && (
          <div className="space-y-3">
            {formError && <Alert tone="danger">{formError}</Alert>}
            {(dialog?.kind === 'adjust' || dialog?.kind === 'payout') && (
              <Field label={dialog.kind === 'adjust' ? 'Amount (+ or −)' : 'Amount (optional)'} htmlFor="dlg-amount">
                <Input id="dlg-amount" inputMode="decimal" prefix="₹" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            )}
            {dialog !== null && dialog.kind !== 'status' && (
              <Field
                label={dialog.kind === 'payout' && m?.status !== 'SUSPENDED' ? 'Note (optional)' : 'Reason'}
                htmlFor="dlg-note"
                hint={dialog.kind === 'payout' && m?.status === 'SUSPENDED' ? 'This partner is suspended: say why they are being paid.' : undefined}
              >
                <Input id="dlg-note" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}

function StatusActions({ m, onPick, onEdit }: { m: AdminMerchantDetail; onPick: (d: Dialog) => void; onEdit: () => void }) {
  return (
    <>
      <Button variant="secondary" onClick={onEdit}>
        <Pencil className="h-4 w-4" /> Edit
      </Button>
      {m.status === 'PENDING' && (
        <>
          <Button
            variant="danger-outline"
            onClick={() =>
              onPick({ kind: 'status', to: 'REJECTED', label: 'Reject', title: `Reject ${m.name}?`, description: 'They will not be able to sign in or earn commission.', danger: true })
            }
          >
            Reject
          </Button>
          <Button
            onClick={() =>
              onPick({ kind: 'status', to: 'ACTIVE', label: 'Approve', title: `Approve ${m.name}?`, description: 'Outlets can then bill their guests and they start earning commission.' })
            }
          >
            Approve
          </Button>
        </>
      )}
      {m.status === 'ACTIVE' && (
        <Button
          variant="danger-outline"
          onClick={() =>
            onPick({
              kind: 'status',
              to: 'SUSPENDED',
              label: 'Suspend',
              title: `Suspend ${m.name}?`,
              description: 'They are signed out of the app, outlets cannot bill their guests and weekly payouts skip them. Their wallet stays as it is.',
              danger: true,
            })
          }
        >
          Suspend
        </Button>
      )}
      {(m.status === 'SUSPENDED' || m.status === 'REJECTED') && (
        <Button
          onClick={() => onPick({ kind: 'status', to: 'ACTIVE', label: 'Reactivate', title: `Reactivate ${m.name}?`, description: 'They can sign in and earn commission again.' })}
        >
          Reactivate
        </Button>
      )}
    </>
  );
}
