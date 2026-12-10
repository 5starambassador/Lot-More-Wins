'use client';

import { useState } from 'react';
import { Store } from 'lucide-react';
import { DateRangeFilter, FilterBar, dateQuery, type DateRange } from '@/components/admin/filter-bar';
import { MerchantTabs } from '@/components/admin/merchants';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { adminApi, useAdminQuery } from '@/lib/admin-client';
import { formatINR, formatNumber } from '@/lib/format';

/** The whole current calendar month: what an outlet is usually settled on. */
function thisMonth(): DateRange {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  return { from: `${month}-01`, to: `${month}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}` };
}

/** What each outlet sold to merchant guests and the commission those bills cost, for a month or any dates. */
export default function MerchantStatementPage() {
  const [dates, setDates] = useState(thisMonth);
  const query = dateQuery(dates);
  const { data, error, loading, reload } = useAdminQuery(
    () => adminApi.getAdminMerchantReport(query).then((r) => r.data),
    [dates.from, dates.to]
  );
  const rows = data?.byOutlet ?? null;
  const sum = (key: 'bills' | 'sales' | 'discount' | 'paidByGuests' | 'commission') => rows?.reduce((s, r) => s + r[key], 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Outlet statement"
        description="Merchant guests' bills per outlet and the commission earned on them, so each outlet's share can be settled. Cancelled bills are left out."
      />
      <MerchantTabs />
      <FilterBar exportCsv={{ path: '/admin/merchants/report', params: { ...query } }}>
        <DateRangeFilter label="Statement period" value={dates} onChange={setDates} />
      </FilterBar>
      {error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      )}
      <Panel>
        <PanelHeader title="By outlet" description="Commission is on the bill amount, before the discount, service charge and GST." />
        {rows && rows.length === 0 && !loading ? (
          <EmptyState icon={Store} title="No merchant bills in these dates" />
        ) : (
          <TableScroll>
            <Table className="min-w-[860px]">
              <THead>
                <tr>
                  <TH>Outlet</TH>
                  <TH align="right">Bills</TH>
                  <TH align="right">Sales</TH>
                  <TH align="right">Guest discount</TH>
                  <TH align="right">Paid by guests</TH>
                  <TH align="right">Commission</TH>
                </tr>
              </THead>
              <TBody className={loading && rows ? 'opacity-60 transition-opacity' : undefined}>
                {!rows ? (
                  <SkeletonRows cols={6} rows={5} />
                ) : (
                  rows.map((r) => (
                    <TR key={r.outletId ?? r.outletName}>
                      <TD className="font-medium text-stone-900">{r.outletName}</TD>
                      <TD align="right">{formatNumber(r.bills)}</TD>
                      <TD align="right">{formatINR(r.sales)}</TD>
                      <TD align="right">{formatINR(r.discount)}</TD>
                      <TD align="right">{formatINR(r.paidByGuests)}</TD>
                      <TD align="right" className="font-medium text-stone-900">
                        {formatINR(r.commission)}
                      </TD>
                    </TR>
                  ))
                )}
                {rows && rows.length > 1 && (
                  <TR className="font-semibold text-stone-900">
                    <TD>Total</TD>
                    <TD align="right">{formatNumber(sum('bills'))}</TD>
                    <TD align="right">{formatINR(sum('sales'))}</TD>
                    <TD align="right">{formatINR(sum('discount'))}</TD>
                    <TD align="right">{formatINR(sum('paidByGuests'))}</TD>
                    <TD align="right" className="text-maroon-800">
                      {formatINR(sum('commission'))}
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>
    </>
  );
}
