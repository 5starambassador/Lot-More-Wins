'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, Store } from 'lucide-react';
import type { AdminMerchantOutlet, MerchantProgramSettings } from '@lotmorewins/types';
import { MerchantTabs, WEEKDAYS } from '@/components/admin/merchants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelBody, PanelFooter, PanelHeader } from '@/components/ui/panel';
import { TBody, TD, TH, THead, TR, Table, TableScroll } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { adminApi, errorMessage, isUnauthenticated, useAdminQuery } from '@/lib/admin-client';
import { formatINR, formatNumber } from '@/lib/format';

type Form = {
  commissionPercentage: string;
  discountPercentage: string;
  walletDisplay: 'POINTS' | 'RUPEES';
  payoutEnabled: boolean;
  payoutMinimum: string;
  payoutWeekday: number;
  androidAppUrl: string;
  androidAppLinkType: 'STORE' | 'DIRECT';
  iosAppUrl: string;
  iosAppLinkType: 'STORE' | 'DIRECT';
};

const toForm = (s: MerchantProgramSettings): Form => ({
  commissionPercentage: String(s.commissionPercentage),
  discountPercentage: String(s.discountPercentage),
  walletDisplay: s.walletDisplay,
  payoutEnabled: s.payoutEnabled,
  payoutMinimum: String(s.payoutMinimum),
  payoutWeekday: s.payoutWeekday,
  androidAppUrl: s.androidAppUrl ?? '',
  androidAppLinkType: s.androidAppLinkType,
  iosAppUrl: s.iosAppUrl ?? '',
  iosAppLinkType: s.iosAppLinkType,
});

/** Merchant programme settings (default rates, wallet display, weekly payout, app links) and the outlets taking part. */
export default function MerchantSettingsPage() {
  const router = useRouter();
  const toast = useToast();
  const settings = useAdminQuery(() => adminApi.getMerchantProgramSettings().then((r) => r.data), []);
  const outlets = useAdminQuery(() => adminApi.listAdminMerchantOutlets().then((r) => r.data), []);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data) setForm(toForm(settings.data));
  }, [settings.data]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi.updateMerchantProgramSettings({
        commissionPercentage: Number(form.commissionPercentage),
        discountPercentage: Number(form.discountPercentage),
        walletDisplay: form.walletDisplay,
        payoutEnabled: form.payoutEnabled,
        payoutMinimum: Number(form.payoutMinimum),
        payoutWeekday: form.payoutWeekday,
        androidAppUrl: form.androidAppUrl || null,
        androidAppLinkType: form.androidAppLinkType,
        iosAppUrl: form.iosAppUrl || null,
        iosAppLinkType: form.iosAppLinkType,
      });
      settings.setData(() => res.data);
      outlets.reload();
      toast('success', 'Merchant settings saved');
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else setError(errorMessage(err, 'Could not save the settings.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Merchant settings & outlets" description="Programme defaults, the weekly payout and which outlets take merchant referrals." />
      <MerchantTabs />

      <Panel className="mb-6">
        <PanelHeader
          title="Programme settings"
          description="Rates are used in this order: the partner's own rate, then the outlet's, then these defaults. Each bill keeps the rate it was billed at."
        />
        {!form ? (
          <PanelBody>{settings.error ? <Alert tone="danger">{settings.error}</Alert> : <Skeleton className="h-56 w-full" />}</PanelBody>
        ) : (
          <>
            <PanelBody className="space-y-6">
              {error && <Alert tone="danger">{error}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Field label="Default commission" htmlFor="s-com" hint="Of the guest's gross bill.">
                  <Input id="s-com" inputMode="decimal" suffix="%" value={form.commissionPercentage} onChange={(e) => set('commissionPercentage', e.target.value)} />
                </Field>
                <Field label="Default guest discount" htmlFor="s-dis">
                  <Input id="s-dis" inputMode="decimal" suffix="%" value={form.discountPercentage} onChange={(e) => set('discountPercentage', e.target.value)} />
                </Field>
                <Field
                  label="Wallet shown in the app as"
                  htmlFor="s-display"
                  hint={settings.data ? `Points use the LMW ratio: ${settings.data.pointsPerRupee} points = ₹1. Payouts are always in ₹.` : undefined}
                >
                  <Select id="s-display" value={form.walletDisplay} onChange={(e) => set('walletDisplay', e.target.value as Form['walletDisplay'])}>
                    <option value="RUPEES">Rupees (₹)</option>
                    <option value="POINTS">Points</option>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Field label="Weekly payout" htmlFor="s-payout" hint="Off: no payouts are created automatically. Run now still works.">
                  <Select id="s-payout" value={form.payoutEnabled ? 'on' : 'off'} onChange={(e) => set('payoutEnabled', e.target.value === 'on')}>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </Select>
                </Field>
                <Field label="Payout day (IST)" htmlFor="s-day">
                  <Select id="s-day" value={form.payoutWeekday} onChange={(e) => set('payoutWeekday', Number(e.target.value))}>
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Minimum balance for a payout" htmlFor="s-min">
                  <Input id="s-min" inputMode="decimal" prefix="₹" value={form.payoutMinimum} onChange={(e) => set('payoutMinimum', e.target.value)} />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
                  <Field label="Android app link" htmlFor="s-android">
                    <Input id="s-android" placeholder="https://play.google.com/…" value={form.androidAppUrl} onChange={(e) => set('androidAppUrl', e.target.value)} />
                  </Field>
                  <Field label="Type" htmlFor="s-android-type">
                    <Select id="s-android-type" value={form.androidAppLinkType} onChange={(e) => set('androidAppLinkType', e.target.value as 'STORE' | 'DIRECT')}>
                      <option value="STORE">Play Store</option>
                      <option value="DIRECT">APK / direct</option>
                    </Select>
                  </Field>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
                  <Field label="iPhone app link" htmlFor="s-ios">
                    <Input id="s-ios" placeholder="https://apps.apple.com/…" value={form.iosAppUrl} onChange={(e) => set('iosAppUrl', e.target.value)} />
                  </Field>
                  <Field label="Type" htmlFor="s-ios-type">
                    <Select id="s-ios-type" value={form.iosAppLinkType} onChange={(e) => set('iosAppLinkType', e.target.value as 'STORE' | 'DIRECT')}>
                      <option value="STORE">App Store</option>
                      <option value="DIRECT">Direct link</option>
                    </Select>
                  </Field>
                </div>
              </div>
            </PanelBody>
            <PanelFooter className="justify-end">
              <Button onClick={save} loading={busy}>
                {!busy && <Save className="h-4 w-4" />} Save settings
              </Button>
            </PanelFooter>
          </>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          title="Outlets"
          description="Turn an outlet on so its Outlet Admin app can bill merchant referrals. Leave its rates empty to use the defaults above."
        />
        {outlets.error && (
          <PanelBody>
            <Alert tone="danger">{outlets.error}</Alert>
          </PanelBody>
        )}
        {outlets.data && outlets.data.length === 0 ? (
          <EmptyState icon={Store} title="No outlets" />
        ) : (
          <TableScroll>
            <Table className="min-w-[1040px]">
              <THead>
                <tr>
                  <TH>Outlet</TH>
                  <TH>Merchant referrals</TH>
                  <TH>Commission</TH>
                  <TH>Guest discount</TH>
                  <TH align="right">Bills</TH>
                  <TH align="right">Commission paid</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {outlets.data?.map((o) => (
                  <OutletRow key={o.id} outlet={o} onSaved={(next) => outlets.setData((list) => list?.map((x) => (x.id === next.id ? next : x)) ?? null)} />
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Panel>
    </>
  );
}

function OutletRow({ outlet, onSaved }: { outlet: AdminMerchantOutlet; onSaved: (o: AdminMerchantOutlet) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(outlet.merchantProgramEnabled);
  const [commission, setCommission] = useState(outlet.merchantCommissionPercentage?.toString() ?? '');
  const [discount, setDiscount] = useState(outlet.merchantDiscountPercentage?.toString() ?? '');
  const [busy, setBusy] = useState(false);

  const dirty =
    enabled !== outlet.merchantProgramEnabled ||
    commission !== (outlet.merchantCommissionPercentage?.toString() ?? '') ||
    discount !== (outlet.merchantDiscountPercentage?.toString() ?? '');

  const save = async () => {
    setBusy(true);
    try {
      const res = await adminApi.updateAdminMerchantOutlet(outlet.id, {
        merchantProgramEnabled: enabled,
        merchantCommissionPercentage: commission.trim() ? Number(commission) : null,
        merchantDiscountPercentage: discount.trim() ? Number(discount) : null,
      });
      onSaved(res.data);
      toast('success', `${outlet.name} updated`);
    } catch (err) {
      if (isUnauthenticated(err)) router.replace('/login');
      else toast('error', `Could not update ${outlet.name}`, errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <TR>
      <TD>
        <p className="font-medium text-stone-900">{outlet.name}</p>
        {outlet.status !== 'ACTIVE' && <Badge tone="neutral">Inactive outlet</Badge>}
      </TD>
      <TD>
        <Select aria-label={`Merchant referrals at ${outlet.name}`} value={enabled ? 'on' : 'off'} onChange={(e) => setEnabled(e.target.value === 'on')} className="w-28">
          <option value="on">On</option>
          <option value="off">Off</option>
        </Select>
      </TD>
      <TD>
        <div className="w-32">
          <Input
            aria-label={`Commission at ${outlet.name}`}
            inputMode="decimal"
            suffix="%"
            placeholder={`${outlet.effectiveCommissionPercentage} (default)`}
            value={commission}
            onChange={(e) => setCommission(e.target.value)}
          />
        </div>
      </TD>
      <TD>
        <div className="w-32">
          <Input
            aria-label={`Guest discount at ${outlet.name}`}
            inputMode="decimal"
            suffix="%"
            placeholder={`${outlet.effectiveDiscountPercentage} (default)`}
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
        </div>
      </TD>
      <TD align="right">{formatNumber(outlet.bills)}</TD>
      <TD align="right">{formatINR(outlet.commission)}</TD>
      <TD align="right">
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} loading={busy} onClick={save}>
          Save
        </Button>
      </TD>
    </TR>
  );
}
