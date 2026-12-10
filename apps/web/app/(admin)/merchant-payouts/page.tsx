'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Download, FileSpreadsheet, Play, Search, Upload, Wallet, XCircle } from 'lucide-react';
import type { AdminMerchantPayout, PayoutSheetAction, PayoutStatus, PayoutUploadResult } from '@lotmorewins/types';
import { DateRangeFilter, FilterBar, NO_DATES, dateQuery, readDateRange } from '@/components/admin/filter-bar';
import { WEEKDAYS } from '@/components/admin/merchants';
import { PAYOUT_SOURCE, PAYOUT_STATUS } from '@/components/admin/revised-labels';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel';
import { Pagination, SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { adminApi, downloadFile, errorMessage, fileToBase64, isUnauthenticated, useAdminQuery, useDebounced } from '@/lib/admin-client';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
const STATUSES = ['PENDING', 'PAID', 'FAILED', 'CANCELLED'] as const satisfies readonly PayoutStatus[];

const ACTION: Record<PayoutSheetAction, { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  PAID: { label: 'Mark Paid', tone: 'success' },
  FAILED: { label: 'Mark Failed', tone: 'warning' },
  UNCHANGED: { label: 'No change', tone: 'neutral' },
  ERROR: { label: 'Error', tone: 'danger' },
};

/**
 * Merchant payouts: the weekly run creates Pending payouts (the amount leaves the wallet), Finance
 * downloads the sheet, pays by UPI, fills in upi_txn_ref / paid_on / status and uploads it. Failed
 * or cancelled payouts return their amount to the wallet.
 */
function MerchantPayoutsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();

  const [search, setSearch] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState<PayoutStatus | undefined>(
    STATUSES.includes(params.get('status') as PayoutStatus) ? (params.get('status') as PayoutStatus) : undefined
  );
  const [dates, setDates] = useState(() => readDateRange(params));
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());

  useEffect(() => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (status) next.set('status', status);
    if (dates.from) next.set('from', dates.from);
    if (dates.to) next.set('to', dates.to);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [q, status, dates, pathname, router]);

  const filters = { search: q || undefined, status, ...dateQuery(dates) };
  const list = useAdminQuery(() => adminApi.listAdminMerchantPayouts({ ...filters, page, limit: PAGE_SIZE }).then((r) => r.data), [
    q,
    status,
    dates.from,
    dates.to,
    page,
  ]);
  const uploads = useAdminQuery(() => adminApi.listMerchantPayoutUploads().then((r) => r.data), []);
  const settings = useAdminQuery(() => adminApi.getMerchantProgramSettings().then((r) => r.data), []);
  const filtered = Boolean(q || status || dates.from || dates.to);
  const t = list.data?.totals;
  const s = settings.data;

  const [exporting, setExporting] = useState(false);
  const exportSheet = async () => {
    setExporting(true);
    try {
      await downloadFile('/admin/merchants/payouts', { ...filters }, 'xlsx');
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', 'Could not export', errorMessage(err, 'The payout sheet could not be created.'));
    } finally {
      setExporting(false);
    }
  };

  const [confirmRun, setConfirmRun] = useState(false);
  const [running, setRunning] = useState(false);
  const runNow = async () => {
    setRunning(true);
    try {
      const r = (await adminApi.runMerchantWeeklyPayouts()).data;
      toast(
        'success',
        `${r.created} payout${r.created === 1 ? '' : 's'} created (${formatINR(r.createdAmount)})`,
        [
          `Week ${r.weekKey}`,
          r.skippedNoUpi ? `${r.skippedNoUpi} skipped: no UPI ID` : null,
          r.skippedUpiHold ? `${r.skippedUpiHold} on hold: UPI ID just changed` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      );
      setConfirmRun(false);
      list.reload();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', 'The run failed', errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const [cancelling, setCancelling] = useState<AdminMerchantPayout | null>(null);
  const [note, setNote] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const cancel = async () => {
    if (!cancelling) return;
    setCancelBusy(true);
    try {
      await adminApi.cancelAdminMerchantPayout(cancelling.id, note);
      toast('success', `Payout ${cancelling.payoutNumber} cancelled`, `${formatINR(cancelling.amount)} is back in the wallet.`);
      setCancelling(null);
      list.reload();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', 'Could not cancel', errorMessage(err));
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Merchant payouts"
        description={
          s
            ? s.payoutEnabled
              ? `Every ${WEEKDAYS[s.payoutWeekday]} (IST), each active merchant partner with a UPI ID and at least ${formatINR(s.payoutMinimum)} gets a Pending payout for their balance. Download the sheet, pay by UPI, then upload it filled in.`
              : 'The weekly payout is turned off (Merchant partners → Settings). Run now still creates this week’s payouts.'
            : 'Weekly UPI payouts to merchant partners.'
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirmRun(true)}>
              <Play className="h-4 w-4" /> Run now
            </Button>
            <Button variant="secondary" onClick={exportSheet} loading={exporting}>
              {!exporting && <Download className="h-4 w-4" />} Download sheet
            </Button>
          </>
        }
      />

      <Panel className="mb-6 grid grid-cols-2 gap-px overflow-hidden bg-stone-150 md:grid-cols-4">
        {[
          { label: 'Waiting to be paid', value: t ? `${formatINR(t.pendingAmount)} · ${formatNumber(t.pendingCount)}` : '—', strong: true },
          { label: filtered ? 'Payouts matching' : 'Payouts (all time)', value: t ? formatNumber(t.count) : '—' },
          { label: filtered ? 'Amount matching' : 'Amount (all time)', value: t ? formatINR(t.amount) : '—' },
          { label: filtered ? 'Paid matching' : 'Paid (all time)', value: t ? formatINR(t.paidAmount) : '—' },
        ].map((m) => (
          <div key={m.label} className="bg-white px-5 py-4">
            <p className="text-xs text-stone-500">{m.label}</p>
            <p className={cn('tabular mt-1 truncate text-lg font-semibold', m.strong ? 'text-maroon-800' : 'text-stone-900')}>{m.value}</p>
          </div>
        ))}
      </Panel>

      <FilterBar onClear={filtered && (() => (setSearch(''), setStatus(undefined), setDates(NO_DATES), setPage(1)))}>
        <div className="w-full sm:w-64">
          <Input
            aria-label="Search payouts"
            placeholder="Payout ID, partner, code, mobile or UPI"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            icon={Search}
          />
        </div>
        <DateRangeFilter
          label="Requested"
          value={dates}
          onChange={(v) => {
            setDates(v);
            setPage(1);
          }}
        />
        <Select
          aria-label="Payout status"
          value={status ?? ''}
          onChange={(e) => {
            setStatus((e.target.value || undefined) as PayoutStatus | undefined);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">All payouts</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>
              {PAYOUT_STATUS[x].label}
            </option>
          ))}
        </Select>
      </FilterBar>

      {list.error && (
        <Alert tone="danger" className="mb-4" action={<Button size="sm" variant="secondary" onClick={list.reload}>Retry</Button>}>
          {list.error}
        </Alert>
      )}

      <UploadPanel
        onApplied={() => {
          list.reload();
          uploads.reload();
        }}
      />

      <Panel className="mb-6">
        <PanelHeader title="Payouts" description="Requested in the selected dates (all time without dates), newest first." />
        {list.data && list.data.payouts.length === 0 ? (
          <EmptyState icon={Wallet} title="No payouts" description="The weekly run and manual payouts appear here as Pending." />
        ) : (
          <TableScroll>
            <Table className="min-w-[1140px]">
              <THead>
                <tr>
                  <TH>Payout ID</TH>
                  <TH>Merchant partner</TH>
                  <TH>UPI ID</TH>
                  <TH align="right">Amount</TH>
                  <TH>Requested</TH>
                  <TH>Paid on</TH>
                  <TH>Status</TH>
                  <TH>UPI txn ref</TH>
                  <TH />
                </tr>
              </THead>
              <TBody className={list.loading && list.data ? 'opacity-60 transition-opacity' : undefined}>
                {!list.data ? (
                  <SkeletonRows cols={9} rows={6} />
                ) : (
                  list.data.payouts.map((x) => (
                    <TR key={x.id}>
                      <TD className="font-mono text-[12px] text-stone-800">
                        {x.payoutNumber}
                        {x.note && (
                          <span className="block max-w-[220px] truncate font-sans text-[11px] text-stone-500" title={x.note}>
                            {x.note}
                          </span>
                        )}
                      </TD>
                      <TD>
                        <Link href={`/merchants/${x.merchant.id}`} className="font-medium text-stone-900 hover:text-maroon-700">
                          {x.merchant.name}
                        </Link>
                        <p className="font-mono text-[11px] text-stone-500">
                          {x.merchant.merchantCode} · {x.merchant.mobile}
                        </p>
                      </TD>
                      <TD className="font-mono text-[12px] text-stone-600">{x.upiId}</TD>
                      <TD align="right" className="font-medium text-stone-900">
                        {formatINR(x.amount)}
                        {x.paidAmount !== null && x.paidAmount !== x.amount && (
                          <span className="block text-[11px] text-stone-500">Paid {formatINR(x.paidAmount)}</span>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap text-stone-500">
                        {formatDateTime(x.requestedAt)}
                        <span className="block text-[11px] text-stone-400">
                          {PAYOUT_SOURCE[x.source]}
                          {x.weekKey ? ` · ${x.weekKey}` : ''}
                          {x.imported ? ' · from HOPE' : ''}
                        </span>
                      </TD>
                      <TD className="whitespace-nowrap text-stone-600">{x.paidOn ? formatDate(x.paidOn) : '—'}</TD>
                      <TD>
                        <Badge tone={PAYOUT_STATUS[x.status].tone}>{PAYOUT_STATUS[x.status].label}</Badge>
                        {x.failureNote && <p className="mt-1 max-w-[180px] truncate text-[11px] text-stone-500">{x.failureNote}</p>}
                      </TD>
                      <TD className="font-mono text-[11px] text-stone-600">{x.upiTxnRef ?? '—'}</TD>
                      <TD align="right">
                        {x.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setNote('');
                              setCancelling(x);
                            }}
                          >
                            Cancel
                          </Button>
                        )}
                      </TD>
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
            noun="payouts"
          />
        )}
      </Panel>

      <Panel>
        <PanelHeader title="Upload history" description="Every merchant payout sheet that was applied: who uploaded which file and what it changed." />
        {uploads.error ? (
          <div className="p-5">
            <Alert tone="danger">{uploads.error}</Alert>
          </div>
        ) : uploads.data && uploads.data.length === 0 ? (
          <EmptyState icon={FileSpreadsheet} title="No sheets uploaded yet" description="Applied payout sheets are listed here." />
        ) : (
          <TableScroll>
            <Table className="min-w-[860px]">
              <THead>
                <tr>
                  <TH>Uploaded</TH>
                  <TH>File</TH>
                  <TH>By</TH>
                  <TH align="right">Rows</TH>
                  <TH align="right">Paid</TH>
                  <TH align="right">Failed</TH>
                  <TH align="right">Unchanged</TH>
                  <TH align="right">Amount paid</TH>
                </tr>
              </THead>
              <TBody>
                {!uploads.data ? (
                  <SkeletonRows cols={8} rows={3} />
                ) : (
                  uploads.data.map((u) => (
                    <TR key={u.id}>
                      <TD className="whitespace-nowrap text-stone-500">{formatDateTime(u.createdAt)}</TD>
                      <TD className="max-w-[220px] truncate text-stone-800">{u.fileName}</TD>
                      <TD className="max-w-[200px] truncate text-stone-600">{u.uploadedByEmail}</TD>
                      <TD align="right">{formatNumber(u.rowCount)}</TD>
                      <TD align="right">{formatNumber(u.paidCount)}</TD>
                      <TD align="right">{formatNumber(u.failedCount)}</TD>
                      <TD align="right">{formatNumber(u.unchangedCount)}</TD>
                      <TD align="right" className="font-medium text-stone-900">
                        {formatINR(u.paidAmount)}
                      </TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      <ConfirmDialog
        open={confirmRun}
        onClose={() => setConfirmRun(false)}
        onConfirm={runNow}
        busy={running}
        title="Run this week's payouts now?"
        description={
          s
            ? `Every active merchant partner with a UPI ID and a balance of at least ${formatINR(s.payoutMinimum)} gets a Pending payout for the whole balance, taken out of their wallet. Partners who already have this week's payout are skipped.`
            : undefined
        }
        confirmLabel="Run now"
      />

      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        onConfirm={cancel}
        busy={cancelBusy}
        tone="danger"
        title={`Cancel payout ${cancelling?.payoutNumber ?? ''}?`}
        description={cancelling ? `${formatINR(cancelling.amount)} goes back into ${cancelling.merchant.name}'s wallet.` : undefined}
        confirmLabel="Cancel payout"
        confirmDisabled={note.trim().length < 3}
      >
        <Field label="Reason" htmlFor="cancel-note">
          <Input id="cancel-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </>
  );
}

/** Choose a sheet → check (nothing changed) → apply (one transaction). */
function UploadPanel({ onApplied }: { onApplied: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; base64: string } | null>(null);
  const [preview, setPreview] = useState<PayoutUploadResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    if (input.current) input.current.value = '';
  };

  const send = async (chosen: { name: string; base64: string }, apply: boolean) => {
    setBusy(apply ? 'apply' : 'preview');
    setError(null);
    try {
      const res = await adminApi.uploadMerchantPayoutSheet({ fileName: chosen.name, base64: chosen.base64, apply });
      if (apply) {
        const r = res.data;
        toast('success', 'Payout sheet applied', `${r.paidCount} paid (${formatINR(r.paidAmount)}), ${r.failedCount} failed, ${r.unchangedCount} unchanged.`);
        reset();
        onApplied();
      } else setPreview(res.data);
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setError(errorMessage(err, 'The sheet could not be checked.'));
    } finally {
      setBusy(null);
    }
  };

  const choose = async (picked: File | undefined) => {
    if (!picked) return;
    setPreview(null);
    const chosen = { name: picked.name, base64: await fileToBase64(picked) };
    setFile(chosen);
    await send(chosen, false);
  };

  const hasErrors = (preview?.errorCount ?? 0) > 0;
  const changes = preview ? preview.paidCount + preview.failedCount : 0;

  return (
    <Panel className="mb-6">
      <PanelHeader
        title="Upload payout sheet"
        description="The downloaded sheet with upi_txn_ref, paid_on (YYYY-MM-DD) and status (PAID, FAILED or PENDING) filled in. A paid amount lower than the payout returns the rest to the wallet. One bad row rejects the whole file; uploading the same sheet again changes nothing."
        actions={
          <>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="hidden"
              onChange={(e) => choose(e.target.files?.[0])}
            />
            <Button variant="secondary" size="sm" onClick={() => input.current?.click()} loading={busy === 'preview'}>
              {busy !== 'preview' && <Upload className="h-3.5 w-3.5" />} Choose file
            </Button>
          </>
        }
      />
      {(error || preview) && (
        <PanelBody className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {preview && (
            <>
              {hasErrors ? (
                <Alert tone="danger" title={`${preview.errorCount} row${preview.errorCount === 1 ? '' : 's'} with errors: nothing was applied`}>
                  Fix the rows below in the sheet and upload it again.
                </Alert>
              ) : (
                <Alert tone={changes > 0 ? 'success' : 'info'} title={`${file?.name ?? preview.fileName} is valid`}>
                  {changes > 0
                    ? `Applying will mark ${preview.paidCount} payout${preview.paidCount === 1 ? '' : 's'} Paid (${formatINR(preview.paidAmount)}) and ${preview.failedCount} Failed. ${preview.unchangedCount} row${preview.unchangedCount === 1 ? '' : 's'} change nothing.`
                    : 'Every row is still Pending or was already applied, so applying changes nothing.'}
                </Alert>
              )}
              <TableScroll>
                <Table className="min-w-[760px]">
                  <THead>
                    <tr>
                      <TH>Row</TH>
                      <TH>Payout ID</TH>
                      <TH>Merchant partner</TH>
                      <TH align="right">Amount</TH>
                      <TH>Result</TH>
                      <TH>Details</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {preview.rows.map((row) => (
                      <TR key={row.row} className={row.action === 'ERROR' ? 'bg-red-50/40' : undefined}>
                        <TD className="tabular text-stone-500">{row.row}</TD>
                        <TD className="font-mono text-[12px] text-stone-800">{row.payoutNumber ?? '—'}</TD>
                        <TD className="text-stone-700">{row.partnerName ?? '—'}</TD>
                        <TD align="right" className="text-stone-900">
                          {row.amount !== null ? formatINR(row.amount) : '—'}
                        </TD>
                        <TD>
                          <Badge tone={ACTION[row.action].tone}>{ACTION[row.action].label}</Badge>
                        </TD>
                        <TD className="text-xs">
                          {row.errors.length > 0 ? (
                            <ul className="space-y-0.5 text-red-700">
                              {row.errors.map((e) => (
                                <li key={e} className="flex items-start gap-1">
                                  <XCircle className="mt-0.5 h-3 w-3 shrink-0" /> {e}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-stone-500">{row.note ?? ''}</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={reset} disabled={busy !== null}>
                  Cancel
                </Button>
                {!hasErrors && changes > 0 && file && (
                  <Button onClick={() => send(file, true)} loading={busy === 'apply'}>
                    {busy !== 'apply' && <CheckCircle2 className="h-4 w-4" />} Apply {changes} change{changes === 1 ? '' : 's'}
                  </Button>
                )}
              </div>
            </>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export default function MerchantPayoutsPage() {
  return (
    <Suspense>
      <MerchantPayoutsView />
    </Suspense>
  );
}
