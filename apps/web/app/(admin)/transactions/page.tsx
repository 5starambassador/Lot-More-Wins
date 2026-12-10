'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import type { AdminMerchantBill, BillNotificationStatus, BillRecord, BillTransactionType } from '@lotmorewins/types';
import { BillDrawer, BillsTable } from '@/components/admin/bills';
import { MerchantBillDrawer } from '@/components/admin/merchant-bill-drawer';
import { DateRangeFilter, FilterBar, NO_DATES, dateQuery, lastDays, readDateRange, type DateRange } from '@/components/admin/filter-bar';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { useAdminAccess } from '@/components/admin/admin-access';
import { Alert } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { Pagination } from '@/components/ui/table';
import { adminApi, errorMessage, useAdminQuery, useDebounced } from '@/lib/admin-client';
import { BILL_TYPE_LABEL, NOTIFICATION_STATUS } from '@/lib/admin-labels';
import { formatINR, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
const TYPES = ['DIRECT_PARTNER', 'REFERRAL', 'WALLET_REDEEM'] as const;
const NOTIFICATIONS = ['SENT', 'PENDING', 'FAILED', 'SKIPPED'] as const;
const PROGRAMMES = ['lmw', 'merchant'] as const;
type Programme = (typeof PROGRAMMES)[number];
const UUID = /^[0-9a-f-]{36}$/i;

function pick<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

/** Dates from the URL; older links still carry a `range` preset instead of from / to. */
function initialDates(params: URLSearchParams): DateRange {
  const preset = params.get('range');
  const fallback = preset === 'today' ? lastDays(1) : preset === '7d' ? lastDays(7) : preset === '30d' ? lastDays(30) : NO_DATES;
  return readDateRange(params, fallback);
}

function TransactionsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [search, setSearch] = useState(params.get('q') ?? '');
  const [dates, setDates] = useState(() => initialDates(params));
  const [outletId, setOutletId] = useState(UUID.test(params.get('outletId') ?? '') ? params.get('outletId')! : '');
  const [partnerId, setPartnerId] = useState(UUID.test(params.get('partnerId') ?? '') ? params.get('partnerId')! : '');
  const [type, setType] = useState<BillTransactionType | undefined>(pick(params.get('type'), TYPES));
  const [notification, setNotification] = useState<BillNotificationStatus | undefined>(pick(params.get('notification'), NOTIFICATIONS));
  const [programme, setProgramme] = useState<Programme | undefined>(pick(params.get('programme'), PROGRAMMES));
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<BillRecord | null>(null);
  const [selectedMerchant, setSelectedMerchant] = useState<AdminMerchantBill | null>(null);
  const [deleting, setDeleting] = useState<BillRecord | null>(null);
  const [finalCheck, setFinalCheck] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const closeDelete = () => {
    setDeleting(null);
    setFinalCheck(false);
    setTyped('');
  };
  const toast = useToast();
  const { canDelete } = useAdminAccess();
  const q = useDebounced(search.trim());

  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (dates.from) next.set('from', dates.from);
    if (dates.to) next.set('to', dates.to);
    if (outletId) next.set('outletId', outletId);
    if (partnerId) next.set('partnerId', partnerId);
    if (type) next.set('type', type);
    if (notification) next.set('notification', notification);
    if (programme) next.set('programme', programme);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [q, dates, outletId, partnerId, type, notification, programme, pathname, router]);

  const filters = {
    search: q || undefined,
    ...dateQuery(dates),
    outletId: outletId || undefined,
    partnerId: partnerId || undefined,
    type,
    notification,
    programme: programme ?? ('all' as const),
  };
  const outlets = useAdminQuery(() => adminApi.listAdminOutletOptions().then((r) => r.data), []);
  const { data, error, loading, reload } = useAdminQuery(
    () => adminApi.listAdminTransactions({ page, limit: PAGE_SIZE, ...filters }).then((r) => r.data),
    [page, q, dates.from, dates.to, outletId, partnerId, type, notification, programme]
  );

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const filtered = Boolean(q || dates.from || dates.to || outletId || partnerId || type || notification || programme);
  const clearAll = () => {
    setSearch('');
    setDates(NO_DATES);
    setOutletId('');
    setPartnerId('');
    setType(undefined);
    setNotification(undefined);
    setProgramme(undefined);
    setPage(1);
  };
  const s = data?.summary;
  const ms = data?.merchantSummary;
  // The type, message and partner filters have no meaning on merchant bills.
  const lmwOnlyFilter = Boolean(partnerId || type || notification);
  const pickProgramme = (next: Programme | undefined) => {
    setProgramme(next);
    if (next === 'merchant') {
      setPartnerId('');
      setType(undefined);
      setNotification(undefined);
    }
    setPage(1);
  };
  const partnerName =
    partnerId &&
    data?.bills
      .map((b) => (b.partner?.id === partnerId ? b.partner : b.referrerPartner?.id === partnerId ? b.referrerPartner : null))
      .find(Boolean)?.name;

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every bill created by every outlet: Lot More Wins bills and merchant guests' bills together, with the discount, tax and rewards."
      />

      <FilterBar onClear={filtered && clearAll} exportCsv={{ path: '/admin/transactions', params: filters }}>
        <div className="w-full sm:w-64">
          <Input
            icon={Search}
            placeholder="Partner / customer name, email, mobile or bill no."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search transactions"
          />
        </div>
        <DateRangeFilter value={dates} onChange={reset(setDates)} />
        <Select aria-label="Outlet" value={outletId} onChange={(e) => reset(setOutletId)(e.target.value)} className="w-44">
          <option value="">All outlets</option>
          {outlets.data?.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Programme"
          value={programme ?? ''}
          onChange={(e) => pickProgramme((e.target.value || undefined) as Programme | undefined)}
          className="w-44"
        >
          <option value="">LMW and Merchant</option>
          <option value="lmw">Lot More Wins only</option>
          <option value="merchant">Merchant only</option>
        </Select>
        <Select
          aria-label="Transaction type"
          disabled={programme === 'merchant'}
          value={type ?? ''}
          onChange={(e) => reset(setType)((e.target.value || undefined) as BillTransactionType | undefined)}
          className="w-36"
        >
          <option value="">All types</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {BILL_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Message status"
          disabled={programme === 'merchant'}
          value={notification ?? ''}
          onChange={(e) => reset(setNotification)((e.target.value || undefined) as BillNotificationStatus | undefined)}
          className="w-44"
        >
          <option value="">Any message status</option>
          {NOTIFICATIONS.map((n) => (
            <option key={n} value={n}>
              Message {NOTIFICATION_STATUS[n].label.toLowerCase()}
            </option>
          ))}
        </Select>
        {partnerId && (
          <button
            type="button"
            onClick={() => reset(setPartnerId)('')}
            className="inline-flex h-9 items-center gap-1 rounded-full border border-gold-300 bg-gold-50 px-3 text-xs font-medium text-gold-800 hover:bg-gold-100"
          >
            Partner{partnerName ? `: ${partnerName}` : ''} <X className="h-3 w-3" />
          </button>
        )}
      </FilterBar>

      {programme === undefined && lmwOnlyFilter && (
        <p className="mb-4 text-xs text-stone-500">
          Merchant bills have no partner, type or message status, so this filter shows Lot More Wins bills only.
        </p>
      )}

      {/* Merchant bills matching the filter, and both programmes together. Cancelled bills are left out. */}
      {programme !== 'lmw' && !lmwOnlyFilter && (
        <Panel className="mb-3 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 animate-rise-in md:grid-cols-5">
          {[
            { label: 'Merchant bills', value: ms ? formatNumber(ms.billCount) : '—' },
            { label: 'Merchant sales', value: ms ? formatINR(ms.billAmount) : '—' },
            { label: 'Guest discounts', value: ms ? formatINR(ms.discountAmount) : '—' },
            { label: 'Merchant commission', value: ms ? formatINR(ms.commissionAmount) : '—' },
            programme === 'merchant'
              ? { label: 'Collected from guests', value: ms ? formatINR(ms.finalAmount) : '—' }
              : { label: 'LMW + Merchant sales', value: s && ms ? formatINR(s.billAmount + ms.billAmount) : '—' },
          ].map((x) => (
            <div key={x.label} className="bg-white px-5 py-4 last:col-span-2 md:last:col-span-1">
              <p className="text-xs text-stone-500">{x.label}</p>
              <p className="tabular mt-1 truncate text-lg font-semibold text-stone-900">{x.value}</p>
            </div>
          ))}
        </Panel>
      )}

      {/* LMW totals for the current filter */}
      <Panel
        className={cn(
          'mb-6 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 animate-rise-in md:grid-cols-7',
          programme === 'merchant' && 'hidden'
        )}
      >
        {[
          { label: 'LMW bills', value: s ? formatNumber(s.billCount) : '—' },
          {
            label: 'LMW gross sales',
            value: s ? formatINR(s.billAmount) : '—',
            strong: true,
          },
          { label: 'Discounts', value: s ? formatINR(s.discountAmount) : '—' },
          { label: 'GST', value: s ? formatINR(s.gstAmount) : '—' },
          { label: 'Collected', value: s ? formatINR(s.finalAmount) : '—' },
          { label: 'Cash reward', value: s ? formatINR(s.cashReward) : '—' },
          {
            label: 'Points issued',
            value: s ? formatNumber(s.purchasePoints + s.referralPoints) : '—',
          },
        ].map((m) => (
          <div key={m.label} className="bg-white px-5 py-4 last:col-span-2 md:last:col-span-1">
            <p className="text-xs text-stone-500">{m.label}</p>
            <p className={`tabular mt-1 truncate text-lg font-semibold ${m.strong ? 'text-maroon-800' : 'text-stone-900'}`}>{m.value}</p>
          </div>
        ))}
      </Panel>

      {error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      )}

      <Panel>
        <div className={loading && data ? 'opacity-60 transition-opacity' : undefined}>
          <BillsTable
            bills={data?.bills ?? null}
            rows={data?.rows ?? null}
            onSelect={setSelected}
            onSelectMerchant={setSelectedMerchant}
            emptyTitle={filtered ? 'No transactions match' : 'No transactions yet'}
            emptyDescription={
              filtered ? 'Try a wider date range or clear the filters.' : 'Bills appear here as soon as an outlet completes a sale.'
            }
          />
        </div>
        {data && (
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            total={data.meta.total}
            pageSize={PAGE_SIZE}
            onPage={setPage}
            noun="bills"
          />
        )}
      </Panel>

      <BillDrawer bill={selected} onClose={() => setSelected(null)} onDelete={canDelete('transactions') ? setDeleting : undefined} />

      <MerchantBillDrawer
        bill={selectedMerchant}
        onClose={() => setSelectedMerchant(null)}
        onCancelled={(bill) => {
          setSelectedMerchant(bill);
          reload();
        }}
      />

      {/* Step 1: what the delete reverses. */}
      <ConfirmDialog
        open={!!deleting && !finalCheck}
        onClose={closeDelete}
        tone="danger"
        title={`Delete transaction ${deleting?.billNumber ?? ''}?`}
        confirmLabel="Continue"
        description={
          <>
            <p>The bill is removed everywhere as if it never happened:</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
              <li>Points and cash rewards it credited leave the partner wallets, including any part already spent.</li>
              <li>A wallet redeem paid on it is undone and the points go back to the partner&apos;s wallet.</li>
              <li>It disappears from the Partner App, the Outlet Admin app history and metrics, and the panel reports.</li>
            </ul>
          </>
        }
        onConfirm={() => setFinalCheck(true)}
      />

      {/* Step 2: the double check, typing the bill number. */}
      <ConfirmDialog
        open={!!deleting && finalCheck}
        onClose={closeDelete}
        busy={busy}
        tone="danger"
        title="Are you sure? This cannot be undone."
        confirmLabel="Delete permanently"
        confirmDisabled={typed.trim().toUpperCase() !== deleting?.billNumber.toUpperCase()}
        description={
          <>
            Type <span className="font-mono font-semibold text-stone-900">{deleting?.billNumber}</span> to delete this transaction.
          </>
        }
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          try {
            await adminApi.deleteAdminTransaction(deleting.id);
            toast('success', `Transaction ${deleting.billNumber} deleted`);
            setSelected(null);
            setBusy(false);
            closeDelete();
            reload();
          } catch (err) {
            toast('error', 'Could not delete this transaction', errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={deleting?.billNumber} aria-label="Bill number" autoComplete="off" />
      </ConfirmDialog>
    </>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense>
      <TransactionsView />
    </Suspense>
  );
}
