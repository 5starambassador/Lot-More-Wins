'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Download, Eye, Pencil, Plus, Search, Ticket, Trash2 } from 'lucide-react';
import type {
  CouponType,
  CreateOutletCouponPayload,
  DiscountType,
  OutletCouponDetail,
  OutletCouponRecord,
  UpdateOutletCouponPayload,
} from '@lotmorewins/types';
import {
  MAX_COUPON_BATCH_SIZE,
  MAX_COUPON_RANDOM_LENGTH,
  MIN_COUPON_RANDOM_LENGTH,
  couponCreateSchema,
  couponUpdateSchema,
} from '@lotmorewins/validation';
import { Badge, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Drawer } from '@/components/ui/dialog';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { SkeletonRows, TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { adminApi, errorMessage, isUnauthenticated, useAdminQuery } from '@/lib/admin-client';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

const TYPE_LABEL: Record<CouponType, string> = {
  SINGLE: 'Single (non-unique)',
  UNIQUE_SERIAL: 'Unique · Serial',
  UNIQUE_RANDOM: 'Unique · Random',
};

const RANDOM_LENGTHS = [4, 5, 6, 7, 8] as const;

function todayYmd() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function defaultValidTill() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + 30 * 86_400_000);
  return ist.toISOString().slice(0, 10);
}

interface FormState {
  name: string;
  type: CouponType;
  code: string;
  tag: string;
  serialStart: string;
  serialEnd: string;
  randomLength: number;
  quantity: string;
  discountType: DiscountType;
  discountValue: string;
  minBillAmount: string;
  validTill: string;
  isActive: boolean;
}

function emptyForm(): FormState {
  return {
    name: '',
    type: 'SINGLE',
    code: '',
    tag: '',
    serialStart: '001',
    serialEnd: '150',
    randomLength: 6,
    quantity: '50',
    discountType: 'PERCENTAGE',
    discountValue: '10',
    minBillAmount: '0',
    validTill: defaultValidTill(),
    isActive: true,
  };
}

function formFromCoupon(c: OutletCouponRecord): FormState {
  return {
    name: c.name,
    type: c.type,
    code: c.code ?? '',
    tag: c.tag ?? '',
    serialStart: c.serialStart !== null ? String(c.serialStart).padStart(c.serialWidth ?? 3, '0') : '001',
    serialEnd: c.serialEnd !== null ? String(c.serialEnd).padStart(c.serialWidth ?? 3, '0') : '150',
    randomLength: c.randomLength ?? 6,
    quantity: c.quantity !== null ? String(c.quantity) : '50',
    discountType: c.discountType,
    discountValue: String(c.discountValue),
    minBillAmount: String(c.minBillAmount),
    validTill: c.validTill,
    isActive: c.isActive,
  };
}

function couponStatusBadge(c: OutletCouponRecord) {
  if (c.isExpired) return { label: 'Expired', tone: 'neutral' as const };
  if (!c.isActive) return { label: 'Inactive', tone: 'warning' as const };
  if (c.type !== 'SINGLE' && c.totalCodes > 0 && c.redeemedCount >= c.totalCodes) {
    return { label: 'Exhausted', tone: 'neutral' as const };
  }
  return { label: 'Active', tone: 'success' as const };
}

function serialPreview(tag: string, startStr: string, endStr: string) {
  const cleanTag = tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TAG';
  const start = Number(startStr);
  const end = Number(endStr);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) return null;
  const width = Math.max(startStr.trim().length, endStr.trim().length);
  const count = end - start + 1;
  const first = `LMW-${cleanTag}-${String(start).padStart(width, '0')}`;
  const last = `LMW-${cleanTag}-${String(end).padStart(width, '0')}`;
  return { first, last, count, width };
}

function randomPreview(tag: string, length: number, qtyStr: string) {
  const cleanTag = tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TAG';
  const qty = Number(qtyStr);
  const sample = 'A7K9M2P4'.slice(0, length);
  return {
    sample: `LMW-${cleanTag}-${sample}`,
    count: Number.isInteger(qty) && qty >= 1 ? qty : 0,
  };
}

export function OutletCouponsSection({ outletId }: { outletId: string }) {
  const router = useRouter();
  const toast = useToast();

  const query = useAdminQuery(() => adminApi.listAdminOutletCoupons(outletId).then((r) => r.data), [outletId]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<OutletCouponRecord | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<OutletCouponRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [viewing, setViewing] = useState<OutletCouponDetail | null>(null);
  const [viewingLoading, setViewingLoading] = useState(false);
  const [codeFilter, setCodeFilter] = useState<'all' | 'available' | 'redeemed'>('all');
  const [codeSearch, setCodeSearch] = useState('');

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (coupon: OutletCouponRecord) => {
    setEditing(coupon);
    setForm(formFromCoupon(coupon));
    setFieldErrors({});
    setFormError(null);
    setEditorOpen(true);
  };

  const openCodes = async (coupon: OutletCouponRecord) => {
    setViewingLoading(true);
    setCodeFilter('all');
    setCodeSearch('');
    try {
      const res = await adminApi.getAdminOutletCoupon(outletId, coupon.id);
      setViewing(res.data);
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', 'Could not load coupon codes', errorMessage(err));
    } finally {
      setViewingLoading(false);
    }
  };

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('success', message);
    } catch {
      toast('error', 'Could not copy to clipboard');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    if (editing) {
      const payload: UpdateOutletCouponPayload = {
        name: form.name.trim(),
        ...(editing.type === 'SINGLE' ? { code: form.code.trim().toUpperCase() } : {}),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minBillAmount: Number(form.minBillAmount || 0),
        validTill: form.validTill,
        isActive: form.isActive,
      };
      const parsed = couponUpdateSchema.safeParse(payload);
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        for (const issue of parsed.error.issues) errs[String(issue.path[0] ?? 'form')] ??= issue.message;
        setFieldErrors(errs);
        return;
      }
      setSaving(true);
      try {
        await adminApi.updateAdminOutletCoupon(outletId, editing.id, parsed.data);
        toast('success', 'Coupon updated');
        setEditorOpen(false);
        query.reload();
      } catch (err) {
        if (isUnauthenticated(err)) router.replace('/login');
        else setFormError(errorMessage(err, 'Could not update coupon'));
      } finally {
        setSaving(false);
      }
      return;
    }

    const serialWidth =
      form.type === 'UNIQUE_SERIAL'
        ? Math.min(8, Math.max(1, form.serialStart.trim().length, form.serialEnd.trim().length))
        : undefined;

    const payload: CreateOutletCouponPayload = {
      name: form.name.trim(),
      type: form.type,
      ...(form.type === 'SINGLE' ? { code: form.code.trim().toUpperCase() } : {}),
      ...(form.type === 'UNIQUE_SERIAL'
        ? {
            tag: form.tag.trim().toUpperCase(),
            serialStart: Number(form.serialStart),
            serialEnd: Number(form.serialEnd),
            serialWidth,
          }
        : {}),
      ...(form.type === 'UNIQUE_RANDOM'
        ? {
            tag: form.tag.trim().toUpperCase(),
            randomLength: form.randomLength,
            quantity: Number(form.quantity),
          }
        : {}),
      discountType: form.discountType,
      discountValue: Number(form.discountValue),
      minBillAmount: Number(form.minBillAmount || 0),
      validTill: form.validTill,
      isActive: form.isActive,
    };

    const parsed = couponCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[String(issue.path[0] ?? 'form')] ??= issue.message;
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const res = await adminApi.createAdminOutletCoupon(outletId, parsed.data);
      toast(
        'success',
        res.data.type === 'SINGLE' ? `Coupon ${res.data.code} created` : `${res.data.totalCodes} unique coupon codes created`
      );
      setEditorOpen(false);
      query.reload();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setFormError(errorMessage(err, 'Could not create coupon'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await adminApi.deleteAdminOutletCoupon(outletId, deleting.id);
      toast('success', `Coupon "${deleting.name}" deleted`);
      setDeleting(null);
      query.reload();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', 'Could not delete coupon', errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const filteredCodes = useMemo(() => {
    if (!viewing) return [];
    const q = codeSearch.trim().toUpperCase();
    return viewing.codes.filter((c) => {
      if (codeFilter === 'available' && c.redeemedAt) return false;
      if (codeFilter === 'redeemed' && !c.redeemedAt) return false;
      if (q && !c.code.includes(q) && !(c.billNumber ?? '').toUpperCase().includes(q)) return false;
      return true;
    });
  }, [viewing, codeFilter, codeSearch]);

  const sp = form.type === 'UNIQUE_SERIAL' ? serialPreview(form.tag, form.serialStart, form.serialEnd) : null;
  const rp = form.type === 'UNIQUE_RANDOM' ? randomPreview(form.tag, form.randomLength, form.quantity) : null;

  return (
    <>
      <Panel>
        <PanelHeader
          title="Outlet coupons"
          description="Create reusable single codes or unique single-use coupon batches. Coupon bills replace regular discounts and credit zero points or cashback."
          actions={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Create coupon
            </Button>
          }
        />

        {query.error ? (
          <div className="p-5">
            <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={query.reload}>Retry</Button>}>
              {query.error}
            </Alert>
          </div>
        ) : query.data && query.data.length === 0 ? (
          <EmptyState
            icon={Ticket}
            title="No coupons yet"
            description="Create a single reusable code or generate unique serial / random coupon codes for this outlet."
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Create first coupon
              </Button>
            }
          />
        ) : (
          <TableScroll>
            <Table className="min-w-[820px]">
              <THead>
                <tr>
                  <TH>Coupon</TH>
                  <TH>Type &amp; code</TH>
                  <TH align="right">Discount</TH>
                  <TH align="right">Min bill</TH>
                  <TH>Valid till</TH>
                  <TH align="right">Usage</TH>
                  <TH>Status</TH>
                  <TH align="right">Actions</TH>
                </tr>
              </THead>
              <TBody>
                {!query.data ? (
                  <SkeletonRows cols={8} rows={3} />
                ) : (
                  query.data.map((c) => {
                    const status = couponStatusBadge(c);
                    return (
                      <TR key={c.id}>
                        <TD>
                          <p className="font-medium text-stone-900">{c.name}</p>
                          <p className="text-[11px] text-stone-500">
                            Added {formatDate(c.createdAt)} · {c.createdByType === 'OUTLET_ADMIN' ? 'Outlet Admin' : 'Super Admin'}
                          </p>
                        </TD>
                        <TD>
                          <div className="flex flex-col gap-1">
                            <span className="font-mono text-[12px] font-medium text-stone-900">{c.codeSummary}</span>
                            <div>
                              <Tag gold={c.type !== 'SINGLE'}>{TYPE_LABEL[c.type]}</Tag>
                            </div>
                          </div>
                        </TD>
                        <TD align="right" className="font-medium text-maroon-800">
                          {c.discountType === 'FIXED' ? `${formatINR(c.discountValue)} off` : `${formatNumber(c.discountValue)}% off`}
                        </TD>
                        <TD align="right" className="text-stone-700">
                          {c.minBillAmount > 0 ? formatINR(c.minBillAmount) : 'None'}
                        </TD>
                        <TD className="whitespace-nowrap text-stone-700">{formatDate(`${c.validTill}T00:00:00Z`)}</TD>
                        <TD align="right" className="tabular text-stone-700">
                          {c.type === 'SINGLE' ? `${formatNumber(c.redeemedCount)} uses` : `${formatNumber(c.redeemedCount)} / ${formatNumber(c.totalCodes)}`}
                        </TD>
                        <TD>
                          <Badge tone={status.tone}>{status.label}</Badge>
                        </TD>
                        <TD align="right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {c.type === 'SINGLE' && c.code ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => copyText(c.code!, `Copied ${c.code}`)}
                                title="Copy code"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openCodes(c)}
                                disabled={viewingLoading}
                                title="View generated codes"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Codes
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => openEdit(c)} title="Edit coupon">
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeleting(c)}
                              title="Delete coupon"
                              className="text-red-700 hover:bg-red-50 hover:text-red-800"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TD>
                      </TR>
                    );
                  })
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>

      {/* Create / Edit Drawer */}
      <Drawer
        open={editorOpen}
        onClose={() => !saving && setEditorOpen(false)}
        title={editing ? 'Edit coupon' : 'Create coupon'}
        subtitle={
          editing
            ? `${TYPE_LABEL[editing.type]} · ${editing.codeSummary}`
            : 'Single reusable code or unique single-use coupon batch'
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditorOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="outlet-coupon-form" loading={saving}>
              {editing ? 'Save changes' : 'Create coupon'}
            </Button>
          </div>
        }
      >
        <form id="outlet-coupon-form" onSubmit={handleSave} className="space-y-5 p-6">
          {formError && <Alert tone="danger">{formError}</Alert>}

          <Field label="Coupon name" required error={fieldErrors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Health Camp Offer, Diwali Voucher"
              disabled={saving}
            />
          </Field>

          {!editing && (
            <Field label="Coupon type" required>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    ['SINGLE', 'Single code', 'One reusable code'],
                    ['UNIQUE_SERIAL', 'Unique · Serial', 'LMW-TAG-001..150'],
                    ['UNIQUE_RANDOM', 'Unique · Random', 'LMW-TAG-XXXX'],
                  ] as const
                ).map(([value, title, sub]) => {
                  const active = form.type === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setForm({ ...form, type: value });
                        setFieldErrors({});
                      }}
                      className={cn(
                        'rounded-md border px-3 py-2.5 text-left transition-colors',
                        active
                          ? 'border-gold-500 bg-gold-50/70 text-maroon-900 ring-1 ring-gold-400/40'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                      )}
                    >
                      <p className="text-[13px] font-semibold">{title}</p>
                      <p className="mt-0.5 text-[11px] text-stone-500">{sub}</p>
                    </button>
                  );
                })}
              </div>
            </Field>
          )}

          {form.type === 'SINGLE' && (
            <Field
              label="Coupon code"
              required
              error={fieldErrors.code}
              hint="Non-unique: can be redeemed multiple times until valid till. Letters, numbers and hyphens only."
            >
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })}
                placeholder="e.g. LMW-WELCOME20"
                disabled={saving}
                className="font-mono uppercase"
              />
            </Field>
          )}

          {!editing && form.type === 'UNIQUE_SERIAL' && (
            <div className="space-y-4 rounded-lg border border-stone-150 bg-stone-25 p-4">
              <Field
                label="Coupon denoting tag"
                required
                error={fieldErrors.tag}
                hint="Placed after LMW-, e.g. HEL produces LMW-HEL-001."
              >
                <Input
                  prefix="LMW-"
                  value={form.tag}
                  onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  placeholder="HEL"
                  maxLength={12}
                  disabled={saving}
                  className="font-mono uppercase pl-14"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start serial" required error={fieldErrors.serialStart} hint="Leading zeros set padding (e.g. 001)">
                  <Input
                    value={form.serialStart}
                    onChange={(e) => setForm({ ...form, serialStart: e.target.value.replace(/[^0-9]/g, '') })}
                    placeholder="001"
                    maxLength={8}
                    disabled={saving}
                    className="font-mono"
                  />
                </Field>
                <Field label="End serial" required error={fieldErrors.serialEnd} hint={`Max ${MAX_COUPON_BATCH_SIZE} codes per batch`}>
                  <Input
                    value={form.serialEnd}
                    onChange={(e) => setForm({ ...form, serialEnd: e.target.value.replace(/[^0-9]/g, '') })}
                    placeholder="150"
                    maxLength={8}
                    disabled={saving}
                    className="font-mono"
                  />
                </Field>
              </div>
              {sp && (
                <div className="rounded-md border border-gold-200 bg-gold-50/70 px-3 py-2 text-xs text-maroon-900">
                  Preview: <span className="font-mono font-semibold">{sp.first}</span> to{' '}
                  <span className="font-mono font-semibold">{sp.last}</span> ({formatNumber(sp.count)} unique single-use codes)
                </div>
              )}
            </div>
          )}

          {!editing && form.type === 'UNIQUE_RANDOM' && (
            <div className="space-y-4 rounded-lg border border-stone-150 bg-stone-25 p-4">
              <Field
                label="Coupon denoting tag"
                required
                error={fieldErrors.tag}
                hint="Placed after LMW-, e.g. HEL produces LMW-HEL-A7K9M2."
              >
                <Input
                  prefix="LMW-"
                  value={form.tag}
                  onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  placeholder="HEL"
                  maxLength={12}
                  disabled={saving}
                  className="font-mono uppercase pl-14"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Random char length"
                  required
                  error={fieldErrors.randomLength}
                  hint={`${MIN_COUPON_RANDOM_LENGTH} to ${MAX_COUPON_RANDOM_LENGTH} characters`}
                >
                  <Select
                    value={String(form.randomLength)}
                    onChange={(e) => setForm({ ...form, randomLength: Number(e.target.value) })}
                    disabled={saving}
                  >
                    {RANDOM_LENGTHS.map((n) => (
                      <option key={n} value={n}>
                        {n} characters
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Number of codes" required error={fieldErrors.quantity} hint={`1 to ${MAX_COUPON_BATCH_SIZE}`}>
                  <Input
                    type="number"
                    min={1}
                    max={MAX_COUPON_BATCH_SIZE}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value.replace(/[^0-9]/g, '') })}
                    placeholder="50"
                    disabled={saving}
                  />
                </Field>
              </div>
              {rp && (
                <div className="rounded-md border border-gold-200 bg-gold-50/70 px-3 py-2 text-xs text-maroon-900">
                  Example: <span className="font-mono font-semibold">{rp.sample}</span>
                  {rp.count > 0 ? ` · ${formatNumber(rp.count)} unique single-use codes` : ''}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Discount type" required>
              <Select
                value={form.discountType}
                onChange={(e) => setForm({ ...form, discountType: e.target.value as DiscountType })}
                disabled={saving}
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED">Flat amount (₹)</option>
              </Select>
            </Field>
            <Field
              label={form.discountType === 'FIXED' ? 'Discount amount' : 'Discount percentage'}
              required
              error={fieldErrors.discountValue}
            >
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={form.discountType === 'PERCENTAGE' ? '100' : '100000'}
                prefix={form.discountType === 'FIXED' ? '₹' : undefined}
                suffix={form.discountType === 'PERCENTAGE' ? '%' : undefined}
                value={form.discountValue}
                onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
                disabled={saving}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Minimum bill amount" error={fieldErrors.minBillAmount} hint="0 = no minimum bill">
              <Input
                type="number"
                step="0.01"
                min="0"
                prefix="₹"
                value={form.minBillAmount}
                onChange={(e) => setForm({ ...form, minBillAmount: e.target.value })}
                disabled={saving}
              />
            </Field>
            <Field label="Valid till" required error={fieldErrors.validTill} hint="Inclusive (IST end of day)">
              <Input
                type="date"
                min={editing ? undefined : todayYmd()}
                value={form.validTill}
                onChange={(e) => setForm({ ...form, validTill: e.target.value })}
                disabled={saving}
              />
            </Field>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-stone-150 bg-stone-25 px-3.5 py-3">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              disabled={saving}
              className="mt-0.5 h-4 w-4 accent-maroon-800"
            />
            <div>
              <p className="text-[13px] font-medium text-stone-900">Coupon is active</p>
              <p className="text-xs text-stone-500">Inactive coupons cannot be applied during billing.</p>
            </div>
          </label>

          <Alert tone="info">
            When redeemed on a bill, this coupon replaces the outlet&apos;s regular partner/referral discount and no purchase points,
            cashback, or referral rewards are credited.
          </Alert>
        </form>
      </Drawer>

      {/* Generated Unique Codes Drawer */}
      <Drawer
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? viewing.name : 'Coupon codes'}
        subtitle={
          viewing
            ? `${TYPE_LABEL[viewing.type]} · ${formatNumber(viewing.redeemedCount)} / ${formatNumber(viewing.totalCodes)} redeemed · Valid till ${formatDate(`${viewing.validTill}T00:00:00Z`)}`
            : undefined
        }
      >
        {viewing && (
          <div className="space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-md border border-stone-200 bg-stone-50 p-0.5 text-xs">
                {(
                  [
                    ['all', `All (${viewing.codes.length})`],
                    ['available', `Available (${viewing.codes.filter((c) => !c.redeemedAt).length})`],
                    ['redeemed', `Redeemed (${viewing.codes.filter((c) => !!c.redeemedAt).length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCodeFilter(key)}
                    className={cn(
                      'rounded px-2.5 py-1 font-medium transition-colors',
                      codeFilter === key ? 'bg-white text-maroon-800 shadow-sm' : 'text-stone-600 hover:text-stone-900'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const available = viewing.codes.filter((c) => !c.redeemedAt).map((c) => c.code);
                    if (!available.length) return toast('error', 'No available codes to copy');
                    copyText(available.join('\n'), `Copied ${available.length} available codes`);
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy available
                </Button>
                <a
                  href={`/api/admin/outlets/${encodeURIComponent(outletId)}/coupons/${encodeURIComponent(viewing.id)}?format=csv`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </a>
              </div>
            </div>

            <Input
              icon={Search}
              value={codeSearch}
              onChange={(e) => setCodeSearch(e.target.value)}
              placeholder="Search coupon code or bill number…"
            />

            <div className="overflow-hidden rounded-md border border-stone-150">
              <Table>
                <THead>
                  <tr>
                    <TH>Code</TH>
                    <TH>Status</TH>
                    <TH>Bill / Redeemed</TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredCodes.length === 0 ? (
                    <TR>
                      <TD colSpan={3} className="py-8 text-center text-xs text-stone-500">
                        No codes match the current filter.
                      </TD>
                    </TR>
                  ) : (
                    filteredCodes.map((item) => (
                      <TR key={item.id}>
                        <TD className="font-mono text-[12px] font-medium text-stone-900">
                          <div className="flex items-center gap-2">
                            <span>{item.code}</span>
                            {!item.redeemedAt && (
                              <button
                                type="button"
                                onClick={() => copyText(item.code, `Copied ${item.code}`)}
                                className="text-stone-400 hover:text-maroon-700"
                                title="Copy code"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </TD>
                        <TD>
                          <Badge tone={item.redeemedAt ? 'neutral' : 'success'}>{item.redeemedAt ? 'Redeemed' : 'Available'}</Badge>
                        </TD>
                        <TD className="text-xs text-stone-600">
                          {item.redeemedAt ? (
                            <>
                              {item.billNumber && <span className="block font-mono text-stone-800">{item.billNumber}</span>}
                              <span>{formatDateTime(item.redeemedAt)}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </TD>
                      </TR>
                    ))
                  )}
                </TBody>
              </Table>
            </div>
          </div>
        )}
      </Drawer>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        busy={deleteBusy}
        tone="danger"
        title={deleting ? `Delete coupon "${deleting.name}"?` : 'Delete coupon?'}
        confirmLabel="Delete coupon"
        description={
          deleting
            ? deleting.type === 'SINGLE'
              ? `Code ${deleting.code} will stop working immediately. Past bills that used this coupon are kept.`
              : `All ${formatNumber(deleting.totalCodes)} generated codes in this batch will be removed and unused codes will stop working. Past bills are kept.`
            : undefined
        }
      />
    </>
  );
}
