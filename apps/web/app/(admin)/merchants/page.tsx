'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Handshake, Plus, Search } from 'lucide-react';
import type { MerchantStatus } from '@lotmorewins/types';
import { FilterBar } from '@/components/admin/filter-bar';
import { MERCHANT_STATUS, MERCHANT_STATUSES, merchantBadge, MerchantFormDrawer, MerchantTabs } from '@/components/admin/merchants';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { Pagination, SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { adminApi, useAdminQuery, useDebounced } from '@/lib/admin-client';
import { formatDate, formatINR, formatNumber, initials } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

/** Merchant partners (HOPE Hub moved into LMW): who they are, what they earned and what they are owed. */
function MerchantsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [search, setSearch] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState<MerchantStatus | undefined>(
    MERCHANT_STATUSES.includes(params.get('status') as MerchantStatus) ? (params.get('status') as MerchantStatus) : undefined
  );
  const [page, setPage] = useState(Number(params.get('page')) || 1);
  const [adding, setAdding] = useState(false);
  const q = useDebounced(search.trim());

  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (status) next.set('status', status);
    if (page > 1) next.set('page', String(page));
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [q, status, page, pathname, router]);

  const filters = { search: q || undefined, status };
  const list = useAdminQuery(() => adminApi.listAdminMerchants({ page, limit: PAGE_SIZE, ...filters }), [page, q, status]);
  const report = useAdminQuery(() => adminApi.getAdminMerchantReport().then((r) => r.data), []);
  const merchants = list.data?.data ?? null;
  const filtered = Boolean(q || status);
  const r = report.data;

  return (
    <>
      <PageHeader
        title="Merchant partners"
        description="Drivers, resorts, guest houses and others who refer guests to outlets and earn a ₹ commission on the guest's bill, paid weekly by UPI."
        meta={list.data && <Tag className="tabular">{formatNumber(list.data.meta.total)} {filtered ? 'matching' : 'total'}</Tag>}
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add merchant partner
          </Button>
        }
      />
      <MerchantTabs />

      <Panel className="mb-6 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 animate-rise-in md:grid-cols-3 xl:grid-cols-6">
        {[
          { label: 'Active partners', value: r ? formatNumber(r.merchants.active) : '—' },
          {
            label: 'Waiting approval',
            value: r ? formatNumber(r.merchants.pending) : '—',
            onClick: r?.merchants.pending ? () => (setStatus('PENDING'), setPage(1)) : undefined,
          },
          { label: 'Bills (all time)', value: r ? formatNumber(r.bills.count) : '—' },
          { label: 'Guest sales', value: r ? formatINR(r.bills.sales) : '—' },
          { label: 'Commission earned', value: r ? formatINR(r.bills.commission) : '—' },
          { label: 'Owed now (wallets + pending)', value: r ? formatINR(r.liability.walletBalance + r.liability.pendingPayouts) : '—', strong: true },
        ].map((m) => (
          <button
            key={m.label}
            type="button"
            disabled={!m.onClick}
            onClick={m.onClick}
            className={cn('bg-white px-5 py-4 text-left', m.onClick && 'hover:bg-stone-25')}
          >
            <p className="text-xs text-stone-500">{m.label}</p>
            <p className={cn('tabular mt-1 truncate text-lg font-semibold', m.strong ? 'text-maroon-800' : 'text-stone-900')}>{m.value}</p>
          </button>
        ))}
      </Panel>

      <FilterBar
        onClear={filtered && (() => (setSearch(''), setStatus(undefined), setPage(1)))}
        exportCsv={{ path: '/admin/merchants', params: filters }}
      >
        <div className="w-full sm:w-72">
          <Input
            icon={Search}
            placeholder="Name, code, mobile, email or city"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search merchant partners"
          />
        </div>
        <Select
          aria-label="Status"
          value={status ?? ''}
          onChange={(e) => {
            setStatus((e.target.value || undefined) as MerchantStatus | undefined);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">Any status</option>
          {MERCHANT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {MERCHANT_STATUS[s].label}
            </option>
          ))}
        </Select>
      </FilterBar>

      {list.error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={list.reload}>Retry</Button>}>
          {list.error}
        </Alert>
      )}

      <Panel className="animate-rise-in">
        {merchants && merchants.length === 0 && !list.loading ? (
          <EmptyState
            icon={Handshake}
            title={filtered ? 'No merchant partners match these filters' : 'No merchant partners yet'}
            description={filtered ? 'Try a different search or clear the filters.' : 'They appear here when they register in the Merchant app, or add one yourself.'}
          />
        ) : (
          <TableScroll>
            <Table className="min-w-[1180px]">
              <THead>
                <tr>
                  <TH>Merchant partner</TH>
                  <TH>Contact</TH>
                  <TH>City</TH>
                  <TH align="right">Guests</TH>
                  <TH align="right">Bills</TH>
                  <TH align="right">Commission</TH>
                  <TH align="right">Wallet</TH>
                  <TH>UPI ID</TH>
                  <TH>Status</TH>
                  <TH>Joined</TH>
                </tr>
              </THead>
              <TBody className={list.loading && merchants ? 'opacity-60 transition-opacity' : undefined}>
                {!merchants ? (
                  <SkeletonRows cols={10} rows={8} />
                ) : (
                  merchants.map((m) => (
                    <TR
                      key={m.id}
                      interactive
                      tabIndex={0}
                      onClick={() => router.push(`/merchants/${m.id}`)}
                      onKeyDown={(e) => e.key === 'Enter' && router.push(`/merchants/${m.id}`)}
                    >
                      <TD>
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-maroon-50 text-[11px] font-semibold text-maroon-700">
                            {initials(m.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-stone-900">{m.name}</p>
                            <p className="font-mono text-[11px] text-stone-500">
                              {m.merchantCode}
                              {m.imported && <span className="ml-1.5 font-sans text-stone-400">· from HOPE</span>}
                            </p>
                          </div>
                        </div>
                      </TD>
                      <TD>
                        <p className="tabular text-stone-800">{m.mobile}</p>
                        <p className="max-w-[200px] truncate text-xs text-stone-500">{m.contactName ?? m.email}</p>
                      </TD>
                      <TD className="text-stone-700">{m.city ?? <span className="text-stone-300">—</span>}</TD>
                      <TD align="right">{formatNumber(m.guests)}</TD>
                      <TD align="right">{formatNumber(m.bills)}</TD>
                      <TD align="right">{formatINR(m.commission)}</TD>
                      <TD align="right" className={cn('font-medium', m.balance < 0 ? 'text-red-700' : 'text-stone-900')}>
                        {formatINR(m.balance)}
                      </TD>
                      <TD className="font-mono text-[12px] text-stone-600">{m.upiId ?? <Tag>No UPI ID</Tag>}</TD>
                      <TD>
                        <Badge tone={merchantBadge(m).tone}>{merchantBadge(m).label}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-stone-500">{formatDate(m.createdAt)}</TD>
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
            noun="merchant partners"
          />
        )}
      </Panel>

      <MerchantFormDrawer
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(m) => router.push(`/merchants/${m.id}`)}
      />
    </>
  );
}

export default function MerchantsPage() {
  return (
    <Suspense>
      <MerchantsView />
    </Suspense>
  );
}
