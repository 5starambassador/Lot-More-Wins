'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Ban } from 'lucide-react';
import type { AdminMerchantBill } from '@lotmorewins/types';
import { useAdminAccess } from '@/components/admin/admin-access';
import { RATE_SOURCE } from '@/components/admin/merchants';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Drawer } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { DetailList } from '@/components/ui/panel';
import { useToast } from '@/components/ui/toast';
import { adminApi, errorMessage, isUnauthenticated } from '@/lib/admin-client';
import { formatDateTime, formatINR, formatNumber } from '@/lib/format';

/**
 * One merchant referral bill, with "Cancel bill" for admins who have the Merchant partners page.
 * `onCancelled` gets the updated bill so the page behind it can reload.
 */
export function MerchantBillDrawer({
  bill,
  onClose,
  onCancelled,
}: {
  bill: AdminMerchantBill | null;
  onClose: () => void;
  onCancelled: (bill: AdminMerchantBill) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const { canOpen } = useAdminAccess();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!bill) return null;
  const canManage = canOpen('merchants');

  const ask = (open: boolean) => {
    setAsking(open);
    setReason('');
    setError(null);
  };

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi.cancelAdminMerchantBill(bill.id, reason.trim());
      toast('success', `Bill ${bill.billNumber} cancelled`, `${formatINR(bill.commissionAmount)} commission was taken back.`);
      ask(false);
      onCancelled(res.data);
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setError(errorMessage(err, 'Could not cancel this bill.'));
    } finally {
      setBusy(false);
    }
  };

  const money: { label: string; value: string }[] = [
    { label: 'Bill amount', value: formatINR(bill.billAmount) },
    { label: `Guest discount (${formatNumber(bill.discountPercentage)}%)`, value: `− ${formatINR(bill.discountAmount)}` },
    { label: 'After discount', value: formatINR(bill.taxableAmount) },
  ];
  if (bill.serviceChargeAmount > 0) money.push({ label: 'Service charge', value: `+ ${formatINR(bill.serviceChargeAmount)}` });
  if (bill.gstAmount > 0) money.push({ label: `GST (${formatNumber(bill.gstPercentage)}%)`, value: `+ ${formatINR(bill.gstAmount)}` });
  if (bill.roundOffAmount !== 0) {
    money.push({ label: 'Round off', value: `${bill.roundOffAmount > 0 ? '+' : '−'} ${formatINR(Math.abs(bill.roundOffAmount))}` });
  }

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        title={<span className="font-mono">{bill.billNumber}</span>}
        subtitle={`${formatDateTime(bill.createdAt)} · ${bill.outletName ?? (bill.imported ? 'Imported from HOPE' : 'Deleted outlet')}`}
        footer={
          canManage &&
          !bill.cancelledAt && (
            <div className="flex justify-end">
              <Button variant="danger-outline" onClick={() => ask(true)}>
                <Ban className="h-4 w-4" /> Cancel bill
              </Button>
            </div>
          )
        }
      >
        <div className="border-b border-stone-150 bg-stone-25 px-6 py-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Tag gold>Merchant guest</Tag>
            {bill.belowMinimumBill && <Tag>Below minimum bill</Tag>}
            {bill.cancelledAt && <Badge tone="danger">Cancelled</Badge>}
          </div>
          <p className="mt-4 text-xs text-stone-500">Guest paid</p>
          <p className={`tabular text-3xl font-semibold tracking-[-0.01em] ${bill.cancelledAt ? 'text-stone-400 line-through' : 'text-stone-900'}`}>
            {formatINR(bill.finalAmount)}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-stone-150 pt-4 text-[13px]">
            {money.map((x) => (
              <div key={x.label}>
                <p className="text-xs text-stone-500">{x.label}</p>
                <p className="tabular font-medium text-stone-900">{x.value}</p>
              </div>
            ))}
          </div>
        </div>
        {bill.cancelledAt && (
          <div className="px-6 pt-5">
            <Alert tone="danger" title={`Cancelled ${formatDateTime(bill.cancelledAt)}`}>
              {bill.cancelReason}
            </Alert>
          </div>
        )}
        <div className="px-6 py-5">
          <DetailList
            items={[
              { label: 'Guest', value: `${bill.guestName} · ${bill.guestMobile}` },
              {
                label: 'Merchant partner',
                value: canManage ? (
                  <Link href={`/merchants/${bill.merchantId}`} className="inline-flex items-center gap-1 text-maroon-700 hover:underline">
                    {bill.merchantName} ({bill.merchantCode}) <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                ) : (
                  `${bill.merchantName} (${bill.merchantCode})`
                ),
              },
              {
                label: bill.cancelledAt ? 'Commission (taken back)' : 'Commission',
                value: `${formatINR(bill.commissionAmount)} · ${formatNumber(bill.commissionPercentage)}% of the bill amount`,
              },
              { label: 'Rate from', value: RATE_SOURCE[bill.rateSource] },
            ]}
          />
        </div>
      </Drawer>
      <ConfirmDialog
        open={asking}
        onClose={() => ask(false)}
        onConfirm={cancel}
        busy={busy}
        tone="danger"
        title={`Cancel bill ${bill.billNumber}?`}
        confirmLabel="Cancel bill"
        cancelLabel="Keep bill"
        confirmDisabled={reason.trim().length < 3}
        description={`The bill stays on record as Cancelled and leaves every total. ${formatINR(bill.commissionAmount)} commission is taken back from ${bill.merchantName}; if it was already paid out, the wallet goes below zero and later commission makes it up. This cannot be undone.`}
      >
        <div className="space-y-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Reason" htmlFor="bill-cancel-reason" hint="The partner sees this in their wallet." required>
            <Input id="bill-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        </div>
      </ConfirmDialog>
    </>
  );
}
