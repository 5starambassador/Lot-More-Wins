'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Cake, Search } from 'lucide-react';
import type { PartnerStatus } from '@lotmorewins/types';
import { FilterBar } from '@/components/admin/filter-bar';
import { PartnerTabs } from '@/components/admin/partner-tabs';
import { PARTNER_CATEGORY } from '@/components/admin/revised-labels';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { Pagination, SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { adminApi, useAdminQuery, useDebounced } from '@/lib/admin-client';
import { PARTNER_STATUS } from '@/lib/admin-labels';
import { formatDate, formatNumber, initials } from '@/lib/format';

const PAGE_SIZE = 50;
const STATUSES = ['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED'] as const;

/** Today's date in IST, e.g. "Tuesday, 8 December". */
function todayIst(): string {
  return new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
}

/** The age the partner turns today, from a YYYY-MM-DD date of birth. */
function turning(dateOfBirth: string): number | null {
  const born = Number(dateOfBirth.slice(0, 4));
  const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 4));
  const age = year - born;
  return born > 1900 && age > 0 && age < 120 ? age : null;
}

/** Day and month of a YYYY-MM-DD date with its year, without shifting it by time zone. */
function formatDob(dateOfBirth: string): string {
  return new Date(`${dateOfBirth}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
}

/** Partners whose birthday is today (IST): who to wish, and whether their own bills get the birthday bonus today. */
export default function PartnerBirthdaysPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PartnerStatus | undefined>(undefined);
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());

  const filters = { birthday: 'today' as const, search: q || undefined, status, sort: 'name' as const };
  const { data, error, loading, reload } = useAdminQuery(
    () => adminApi.listAdminPartners({ page, limit: PAGE_SIZE, ...filters }),
    [page, q, status]
  );
  const partners = data?.data ?? null;
  const filtered = Boolean(q || status);
  const clearAll = () => {
    setSearch('');
    setStatus(undefined);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Today’s birthdays"
        description={`Partners whose birthday is today, ${todayIst()} (IST). Their own bills today get the birthday bonus, unless they changed their date of birth in the last 30 days.`}
        meta={data && <Tag className="tabular">{formatNumber(data.meta.total)} {filtered ? 'matching' : 'today'}</Tag>}
      />

      <PartnerTabs />

      <FilterBar onClear={filtered && clearAll} exportCsv={{ path: '/admin/partners', params: filters }}>
        <div className="w-full sm:w-64">
          <Input
            icon={Search}
            placeholder="Name, mobile, email, code or city"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search birthday partners"
          />
        </div>
        <Select
          aria-label="Status"
          value={status ?? ''}
          onChange={(e) => {
            setStatus((e.target.value || undefined) as PartnerStatus | undefined);
            setPage(1);
          }}
          className="w-36"
        >
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {PARTNER_STATUS[s].label}
            </option>
          ))}
        </Select>
      </FilterBar>

      {error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      )}

      <Panel className="animate-rise-in">
        {partners && partners.length === 0 && !loading ? (
          <EmptyState
            icon={Cake}
            title={filtered ? 'No birthday partners match these filters' : 'No partner birthdays today'}
            description={
              filtered ? 'Try a different search or clear the filters.' : 'Partners who gave their date of birth in the Partner App appear here on their birthday.'
            }
            action={filtered && <Button variant="secondary" onClick={clearAll}>Clear filters</Button>}
          />
        ) : (
          <TableScroll>
            <Table className="min-w-[1100px]">
              <THead>
                <tr>
                  <TH>Partner</TH>
                  <TH>Contact</TH>
                  <TH>Date of birth</TH>
                  <TH>Birthday bonus</TH>
                  <TH>City</TH>
                  <TH align="right">Own bills</TH>
                  <TH>Category</TH>
                  <TH>Status</TH>
                  <TH>Joined</TH>
                </tr>
              </THead>
              <TBody className={loading && partners ? 'opacity-60 transition-opacity' : undefined}>
                {!partners ? (
                  <SkeletonRows cols={9} rows={6} />
                ) : (
                  partners.map((p) => {
                    const age = p.dateOfBirth ? turning(p.dateOfBirth) : null;
                    return (
                      <TR
                        key={p.id}
                        interactive
                        tabIndex={0}
                        onClick={() => router.push(`/partners/${p.id}`)}
                        onKeyDown={(e) => e.key === 'Enter' && router.push(`/partners/${p.id}`)}
                      >
                        <TD>
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-50 text-[11px] font-semibold text-maroon-700">
                              {initials(p.name)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-stone-900">{p.name}</p>
                              <p className="font-mono text-[11px] text-stone-500">{p.partnerCode}</p>
                            </div>
                          </div>
                        </TD>
                        <TD>
                          <p className="tabular text-stone-800">{p.mobile}</p>
                          <p className="max-w-[220px] truncate text-xs text-stone-500">{p.email}</p>
                        </TD>
                        <TD className="whitespace-nowrap">
                          {p.dateOfBirth ? (
                            <>
                              <p className="tabular text-stone-800">{formatDob(p.dateOfBirth)}</p>
                              {age && <p className="text-xs text-stone-500">Turns {age} today</p>}
                            </>
                          ) : (
                            <span className="text-stone-300">—</span>
                          )}
                        </TD>
                        <TD>
                          {p.birthdayBonusToday ? (
                            <Badge tone="success">Gets bonus today</Badge>
                          ) : (
                            <span title="The date of birth was changed in the last 30 days">
                              <Badge tone="neutral">No bonus (date changed)</Badge>
                            </span>
                          )}
                        </TD>
                        <TD className="text-stone-700">{p.city ?? <span className="text-stone-300">—</span>}</TD>
                        <TD align="right" className="text-stone-900">
                          {formatNumber(p.directBillCount)}
                        </TD>
                        <TD>
                          <p className="text-stone-800">{PARTNER_CATEGORY[p.category]}</p>
                        </TD>
                        <TD>
                          <Badge tone={PARTNER_STATUS[p.status].tone}>{PARTNER_STATUS[p.status].label}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap text-stone-500">{formatDate(p.createdAt)}</TD>
                      </TR>
                    );
                  })
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
        {data && (
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            total={data.meta.total}
            pageSize={PAGE_SIZE}
            onPage={setPage}
            noun="partners"
          />
        )}
      </Panel>
    </>
  );
}
