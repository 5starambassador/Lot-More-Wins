import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MerchantProfile } from '@lotmorewins/types';
import { merchantProfileUpdateSchema } from '@lotmorewins/validation';
import { Button, Field, Notice, Screen, TopBar } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useAuthStore } from '../store/auth-store';

const KEYS = ['contactName', 'email', 'businessType', 'address', 'city', 'pincode', 'upiId'] as const;
type Key = (typeof KEYS)[number];

/** Contact details and the payout UPI ID. Business name and mobile are changed by the LMW team. */
export default function EditProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { merchant, updateMerchant } = useAuthStore();
  const [form, setForm] = useState<Record<Key, string>>(() => Object.fromEntries(KEYS.map((k) => [k, merchant?.[k] ?? ''])) as Record<Key, string>);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: Key) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setError(null);
    // Only send what changed; empty optional fields are left as they are (email may be cleared).
    const changes: Partial<Record<Key, string | null>> = {};
    for (const k of KEYS) {
      const before = merchant?.[k] ?? '';
      if (form[k].trim() === before) continue;
      if (k === 'email') changes.email = form.email.trim() || null;
      else if (form[k].trim()) changes[k] = form[k];
    }
    const parsed = merchantProfileUpdateSchema.safeParse(changes);
    if (!parsed.success) {
      const next: Partial<Record<Key, string>> = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as Key] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    if (Object.keys(changes).length === 0) return router.back();
    setBusy(true);
    try {
      const updated = await api<MerchantProfile>('/merchant/me', { method: 'PATCH', body: changes });
      updateMerchant(updated);
      await queryClient.invalidateQueries({ queryKey: ['home'] });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button label="Save" onPress={save} loading={busy} />}>
      <TopBar title="Edit details" />
      {error ? <Notice tone="error" message={error} /> : null}
      <Field label="UPI ID for payouts" autoCapitalize="none" value={form.upiId} onChangeText={set('upiId')} error={errors.upiId} placeholder="name@bank" />
      <Field label="Contact person" value={form.contactName} onChangeText={set('contactName')} error={errors.contactName} />
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={set('email')} error={errors.email} />
      <Field label="Business type" value={form.businessType} onChangeText={set('businessType')} error={errors.businessType} />
      <Field label="Address" value={form.address} onChangeText={set('address')} error={errors.address} multiline />
      <Field label="City" value={form.city} onChangeText={set('city')} error={errors.city} />
      <Field label="Pincode" keyboardType="number-pad" maxLength={6} value={form.pincode} onChangeText={(v) => set('pincode')(v.replace(/\D/g, ''))} error={errors.pincode} />
    </Screen>
  );
}
