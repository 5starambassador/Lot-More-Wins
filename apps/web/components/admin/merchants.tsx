'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { AdminMerchantDetail, MerchantRateSource, MerchantStatus, MerchantWalletEntryType } from '@lotmorewins/types';
import type { AdminMerchantPayload } from '@lotmorewins/api-client';
import type { Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { adminApi, errorMessage, isUnauthenticated } from '@/lib/admin-client';
import { cn } from '@/lib/utils';

/** Shared pieces of the Merchant Partner pages (Super Admin). */

export const MERCHANT_STATUSES = ['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED'] as const satisfies readonly MerchantStatus[];

export const MERCHANT_STATUS: Record<MerchantStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  PENDING: { label: 'Waiting approval', tone: 'warning' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  REJECTED: { label: 'Rejected', tone: 'neutral' },
};

export const RATE_SOURCE: Record<MerchantRateSource, string> = {
  PARTNER: "Partner's own rate",
  OUTLET: 'Outlet rate',
  GLOBAL: 'Programme default',
  HOPE_IMPORT: 'Imported from HOPE',
};

export const ENTRY_TYPE: Record<MerchantWalletEntryType, string> = {
  COMMISSION: 'Commission',
  PAYOUT: 'Payout',
  ADJUSTMENT: 'Correction',
  COMMISSION_REVERSAL: 'Commission taken back',
  LEGACY_WELCOME_BONUS: 'Welcome bonus (HOPE)',
  LEGACY_TIER_REWARD: 'Tier reward (HOPE)',
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The status badge: a deleted account is SUSPENDED in the database but shown as Deleted. */
export const merchantBadge = (m: { status: MerchantStatus; deletedAt: string | null }): { label: string; tone: Tone } =>
  m.deletedAt ? { label: 'Deleted', tone: 'neutral' } : MERCHANT_STATUS[m.status];

/** Partners · Bills · Outlet statement · Settings, above each Merchant Partners page. */
export function MerchantTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/merchants', label: 'Partners', active: pathname === '/merchants' || /^\/merchants\/[^/]+$/.test(pathname) && !/\/(bills|settings|statement)$/.test(pathname) },
    { href: '/merchants/bills', label: 'Bills', active: pathname.startsWith('/merchants/bills') },
    { href: '/merchants/statement', label: 'Outlet statement', active: pathname.startsWith('/merchants/statement') },
    { href: '/merchants/settings', label: 'Settings & outlets', active: pathname.startsWith('/merchants/settings') },
  ];
  return (
    <nav aria-label="Merchant Partner sections" className="mb-6 flex gap-1 border-b border-stone-200">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors',
            t.active ? 'border-maroon-700 text-maroon-800' : 'border-transparent text-stone-500 hover:text-stone-800'
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

type FormState = Record<
  'name' | 'contactName' | 'mobile' | 'email' | 'businessType' | 'address' | 'city' | 'pincode' | 'upiId' | 'referredByText' | 'commissionOverride' | 'discountOverride',
  string
> & { status: MerchantStatus };

const EMPTY: FormState = {
  name: '',
  contactName: '',
  mobile: '',
  email: '',
  businessType: '',
  address: '',
  city: '',
  pincode: '',
  upiId: '',
  referredByText: '',
  commissionOverride: '',
  discountOverride: '',
  status: 'ACTIVE',
};

function fromMerchant(m: AdminMerchantDetail): FormState {
  return {
    name: m.name,
    contactName: m.contactName ?? '',
    mobile: m.mobile,
    email: m.email ?? '',
    businessType: m.businessType ?? '',
    address: m.address ?? '',
    city: m.city ?? '',
    pincode: m.pincode ?? '',
    upiId: m.upiId ?? '',
    referredByText: m.referredByText ?? '',
    commissionOverride: m.commissionOverride == null ? '' : String(m.commissionOverride),
    discountOverride: m.discountOverride == null ? '' : String(m.discountOverride),
    status: m.status,
  };
}

/** Clears the partner's own rate; it takes effect when the form is saved. */
function UseDefaultRate({ show, onClick }: { show: boolean; onClick: () => void }) {
  if (!show) return null;
  return (
    <button type="button" onClick={onClick} className="mt-1.5 text-xs font-medium text-maroon-700 hover:underline">
      Use the default rate instead
    </button>
  );
}

const pct = (v: string) => (v.trim() === '' ? null : Number(v));

/** Add a merchant partner (no `merchant`) or edit one. */
export function MerchantFormDrawer({
  open,
  onClose,
  merchant,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  merchant?: AdminMerchantDetail;
  onSaved: (m: AdminMerchantDetail) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(merchant ? fromMerchant(merchant) : EMPTY);
      setError(null);
    }
  }, [open, merchant]);

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    const payload: AdminMerchantPayload = {
      name: form.name,
      contactName: form.contactName || null,
      mobile: form.mobile,
      email: form.email,
      businessType: form.businessType || null,
      address: form.address || null,
      city: form.city || null,
      pincode: form.pincode || null,
      upiId: form.upiId || null,
      referredByText: form.referredByText || null,
      status: form.status,
      commissionOverride: pct(form.commissionOverride),
      discountOverride: pct(form.discountOverride),
    };
    try {
      const res = merchant ? await adminApi.updateAdminMerchant(merchant.id, payload) : await adminApi.createAdminMerchant(payload);
      toast('success', merchant ? 'Merchant partner updated' : 'Merchant partner added', res.data.merchantCode);
      onSaved(res.data);
      onClose();
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setError(errorMessage(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={() => !busy && onClose()}
      title={merchant ? `Edit ${merchant.name}` : 'Add merchant partner'}
      subtitle={merchant ? merchant.merchantCode : 'We email them how to set a password and sign in to the Merchant app.'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy}>
            {merchant ? 'Save changes' : 'Add partner'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-5">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Business name" htmlFor="m-name" required>
          <Input id="m-name" value={form.name} onChange={set('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contact person" htmlFor="m-contact">
            <Input id="m-contact" value={form.contactName} onChange={set('contactName')} />
          </Field>
          <Field label="Business type" htmlFor="m-type" hint="Driver, resort, guest house…">
            <Input id="m-type" value={form.businessType} onChange={set('businessType')} />
          </Field>
          <Field label="Mobile" htmlFor="m-mobile" required>
            <Input id="m-mobile" inputMode="numeric" prefix="+91" value={form.mobile} onChange={set('mobile')} />
          </Field>
          <Field label="Email" htmlFor="m-email" hint="The partner signs in to the Merchant app with this email" required>
            <Input id="m-email" type="email" value={form.email} onChange={set('email')} />
          </Field>
        </div>
        <Field label="Address" htmlFor="m-address">
          <Input id="m-address" value={form.address} onChange={set('address')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City" htmlFor="m-city">
            <Input id="m-city" value={form.city} onChange={set('city')} />
          </Field>
          <Field label="Pincode" htmlFor="m-pin">
            <Input id="m-pin" inputMode="numeric" value={form.pincode} onChange={set('pincode')} />
          </Field>
        </div>
        <Field label="UPI ID" htmlFor="m-upi" hint="Payouts are paid here. No UPI ID = no payouts.">
          <Input id="m-upi" placeholder="name@bank" value={form.upiId} onChange={set('upiId')} />
        </Field>
        <Field label="Referred by" htmlFor="m-ref">
          <Input id="m-ref" value={form.referredByText} onChange={set('referredByText')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Own commission %" htmlFor="m-com" hint="Empty = the outlet's rate, then the default.">
            <Input id="m-com" inputMode="decimal" suffix="%" value={form.commissionOverride} onChange={set('commissionOverride')} />
            <UseDefaultRate show={form.commissionOverride !== ''} onClick={() => setForm((f) => ({ ...f, commissionOverride: '' }))} />
          </Field>
          <Field label="Own guest discount %" htmlFor="m-dis" hint="Empty = the outlet's rate, then the default.">
            <Input id="m-dis" inputMode="decimal" suffix="%" value={form.discountOverride} onChange={set('discountOverride')} />
            <UseDefaultRate show={form.discountOverride !== ''} onClick={() => setForm((f) => ({ ...f, discountOverride: '' }))} />
          </Field>
        </div>
        <Field label="Status" htmlFor="m-status">
          <Select id="m-status" value={form.status} onChange={set('status')}>
            {MERCHANT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {MERCHANT_STATUS[s].label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Drawer>
  );
}
