'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Receipt, Search } from 'lucide-react';
import type { AdminMerchantBill } from '@lotmorewins/types';
import { DateRangeFilter, FilterBar, NO_DATES, dateQuery, readDateRange } from '@/components/admin/filter-bar';
import { MerchantBillDrawer } from '@/components/admin/merchant-bill-drawer';
import { MerchantTabs, RATE_SOURCE } from '@/components/admin/merchants';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { Pagination, SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { adminApi, useAdminQuery, useDebounced } from '@/lib/admin-client';
import { formatDateTime, formatINR, formatNumber } from '@/lib/format';

const PAGE_SIZE = 25;

/** Every merchant referral bill, filterable by outlet, partner, dates and search; CSV export. */
function MerchantBillsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [search, setSearch] = useState(params.get('q') ?? '');
  const [outletId, setOutletId] = useState(params.get('outletId') ?? '');
  const merchantId = params.get('merchantId') ?? '';
  const [dates, setDates] = useState(() => readDateRange(params));
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminMerchantBill | null>(null);
  const q = useDebounced(search.trim());

  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (outletId) next.set('outletId', outletId);
    if (merchantId) next.set('merchantId', merchantId);
    if (dates.from) next.set('from', dates.from);
    if (dates.to) next.set('to', dates.to);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [q, outletId, merchantId, dates, pathname, router]);

  const filters = { search: q || undefined, outletId: outletId || undefined, merchantId: merchantId || undefined, ...dateQuery(dates) };
  const list = useAdminQuery(() => adminApi.listAdminMerchantBills({ ...filters, page, limit: PAGE_SIZE }), [
    q,
    outletId,
    merchantId,
    dates.from,
    dates.to,
    page,
  ]);
  const outlets = useAdminQuery(() => adminApi.listAdminMerchantOutlets().then((r) => r.data), []);
  const bills = list.data?.data ?? null;
  const t = list.data?.totals;
  const filtered = Boolean(q || outletId || merchantId || dates.from || dates.to);
  const clear = () => {
    setSearch('');
    setOutletId('');
    setDates(NO_DATES);
    setPage(1);
    router.replace(pathname);
  };

  return (
    <>
      <PageHeader
        title="Merchant bills"
        description="Bills outlets recorded for guests referred by merchant partners: what the guest paid and the commission earned. Open a bill to see its tax or cancel it; cancelled bills are not counted."
        meta={list.data && <Tag className="tabular">{formatNumber(list.data.meta.total)} {filtered ? 'matching' : 'total'}</Tag>}
      />
      <MerchantTabs />

      <Panel className="mb-6 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 md:grid-cols-4">
        {[
          { label: 'Bills', value: t ? formatNumber(t.bills) : '—' },
          { label: 'Guest sales', value: t ? formatINR(t.sales) : '—' },
          { label: 'Guest discounts', value: t ? formatINR(t.discount) : '—' },
          { label: 'Commission', value: t ? formatINR(t.commission) : '—' },
        ].map((m) => (
          <div key={m.label} className="bg-white px-5 py-4">
            <p className="text-xs text-stone-500">{m.label}</p>
            <p className="tabular mt-1 truncate text-lg font-semibold text-stone-900">{m.value}</p>
          </div>
        ))}
      </Panel>

      <FilterBar onClear={filtered && clear} exportCsv={{ path: '/admin/merchants/bills', params: filters }}>
        <div className="w-full sm:w-64">
          <Input
            icon={Search}
            placeholder="Bill no., guest, partner or code"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search bills"
          />
        </div>
        <DateRangeFilter
          value={dates}
          onChange={(v) => {
            setDates(v);
            setPage(1);
          }}
        />
        <Select
          aria-label="Outlet"
          value={outletId}
          onChange={(e) => {
            setOutletId(e.target.value);
            setPage(1);
          }}
          className="w-52"
        >
          <option value="">All outlets</option>
          {outlets.data?.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
        {merchantId && <Tag>One merchant partner</Tag>}
      </FilterBar>

      {list.error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={list.reload}>Retry</Button>}>
          {list.error}
        </Alert>
      )}

      <Panel>
        {bills && bills.length === 0 && !list.loading ? (
          <EmptyState icon={Receipt} title={filtered ? 'No bills match these filters' : 'No merchant bills yet'} />
        ) : (
          <TableScroll>
            <Table className="min-w-[1240px]">
              <THead>
                <tr>
                  <TH>Bill</TH>
                  <TH>Outlet</TH>
                  <TH>Merchant partner</TH>
                  <TH>Guest</TH>
                  <TH align="right">Bill</TH>
                  <TH align="right">Discount</TH>
                  <TH align="right">Guest paid</TH>
                  <TH align="right">Commission</TH>
                  <TH>Rate from</TH>
                </tr>
              </THead>
              <TBody className={list.loading && bills ? 'opacity-60 transition-opacity' : undefined}>
                {!bills ? (
                  <SkeletonRows cols={9} rows={8} />
                ) : (
                  bills.map((b) => (
                    <TR
                      key={b.id}
                      interactive
                      tabIndex={0}
                      className={b.cancelledAt ? 'opacity-60' : undefined}
                      onClick={() => setSelected(b)}
                      onKeyDown={(e) => e.key === 'Enter' && setSelected(b)}
                    >
                      <TD>
                        <p className="font-mono text-[12px] text-stone-800">{b.billNumber}</p>
                        <p className="text-[11px] text-stone-400">{formatDateTime(b.createdAt)}</p>
                        {b.cancelledAt && <Badge tone="danger">Cancelled</Badge>}
                      </TD>
                      <TD className="text-stone-700">{b.outletName ?? (b.imported ? '—' : 'Deleted outlet')}</TD>
                      <TD>
                        <Link href={`/merchants/${b.merchantId}`} onClick={(e) => e.stopPropagation()} className="font-medium text-stone-900 hover:text-maroon-700">
                          {b.merchantName}
                        </Link>
                        <p className="font-mono text-[11px] text-stone-500">{b.merchantCode}</p>
                      </TD>
                      <TD>
                        <p className="text-stone-800">{b.guestName}</p>
                        <p className="tabular text-[11px] text-stone-500">{b.guestMobile}</p>
                      </TD>
                      <TD align="right">{formatINR(b.billAmount)}</TD>
                      <TD align="right" className="text-stone-600">
                        {formatINR(b.discountAmount)} <span className="text-[11px] text-stone-400">({b.discountPercentage}%)</span>
                      </TD>
                      <TD align="right">{formatINR(b.finalAmount)}</TD>
                      <TD align="right" className="font-medium text-stone-900">
                        {formatINR(b.commissionAmount)} <span className="text-[11px] font-normal text-stone-400">({b.commissionPercentage}%)</span>
                      </TD>
                      <TD className="text-xs text-stone-500">{RATE_SOURCE[b.rateSource]}</TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
        {list.data && (
          <Pagination
            page={list.data.meta.page}
            totalPages={list.data.meta.totalPages}
            total={list.data.meta.total}
            pageSize={PAGE_SIZE}
            onPage={setPage}
            noun="bills"
          />
        )}
      </Panel>

      <MerchantBillDrawer
        bill={selected}
        onClose={() => setSelected(null)}
        onCancelled={(bill) => {
          setSelected(bill);
          list.reload();
        }}
      />
    </>
  );
}

export default function MerchantBillsPage() {
  return (
    <Suspense>
      <MerchantBillsView />
    </Suspense>
  );
}
