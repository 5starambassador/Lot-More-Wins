import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MerchantProfile } from '@lotmorewins/types';
import { merchantProfileUpdateSchema } from '@lotmorewins/validation';
import { Button, Field, Notice, Screen, SectionLabel, TopBar, Txt } from '../components/ui';
import { api, ApiError, errorMessage } from '../lib/api';
import { useAuthStore } from '../store/auth-store';
import { space } from '../theme/tokens';

const KEYS = ['contactName', 'businessType', 'address', 'city', 'pincode', 'upiId'] as const;
type Key = (typeof KEYS)[number];

/** Contact details and the payout UPI ID. Business name, mobile and the sign-in email are changed by the LMW team. */
export default function EditProfileScreen() {
  const router = useRouter();
  // Opened from a link there may be no screen to go back to: land on Profile then.
  const backToProfile = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  const queryClient = useQueryClient();
  const { merchant, updateMerchant } = useAuthStore();
  const [form, setForm] = useState<Record<Key, string>>(() => Object.fromEntries(KEYS.map((k) => [k, merchant?.[k] ?? ''])) as Record<Key, string>);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: Key) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Payouts go to this ID, so the server asks for the password when it changes.
  const upiChanged = form.upiId.trim() !== '' && form.upiId.trim() !== (merchant?.upiId ?? '');

  const save = async () => {
    setError(null);
    setPasswordError(null);
    // Only send what changed; emptied fields are left as they are.
    const changes: Partial<Record<Key, string | null>> = {};
    for (const k of KEYS) {
      const before = merchant?.[k] ?? '';
      if (form[k].trim() === before) continue;
      if (form[k].trim()) changes[k] = form[k];
    }
    const parsed = merchantProfileUpdateSchema.safeParse(changes);
    if (!parsed.success) {
      const next: Partial<Record<Key, string>> = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as Key] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    if (Object.keys(changes).length === 0) return backToProfile();
    if (upiChanged && !password) return setPasswordError('Enter your password to change the UPI ID.');
    setBusy(true);
    try {
      const updated = await api<MerchantProfile>('/merchant/me', { method: 'PATCH', body: upiChanged ? { ...changes, currentPassword: password } : changes });
      updateMerchant(updated);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['home'] }), queryClient.invalidateQueries({ queryKey: ['payouts'] })]);
      backToProfile();
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'INVALID_PASSWORD' || e.code === 'PASSWORD_REQUIRED')) setPasswordError(e.message);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button label="Save" onPress={save} loading={busy} />}>
      <TopBar title="Edit details" />
      {error ? <Notice tone="error" message={error} /> : null}
      <View style={{ height: space.md }} />
      <SectionLabel label="Payouts" />
      <Field label="UPI ID for payouts" autoCapitalize="none" value={form.upiId} onChangeText={set('upiId')} error={errors.upiId} placeholder="name@bank" />
      {upiChanged ? (
        <>
          <Field
            label="Your password"
            required
            secureTextEntry
            autoComplete="current-password"
            value={password}
            onChangeText={setPassword}
            error={passwordError}
          />
          <Txt variant="caption" tone="muted" style={{ marginTop: -space.sm, marginBottom: space.lg }}>
            To keep your money safe, payouts pause for 24 hours after the UPI ID changes, and we email you about it.
          </Txt>
        </>
      ) : null}
      <SectionLabel label="Business details" />
      <Field label="Contact person" value={form.contactName} onChangeText={set('contactName')} error={errors.contactName} />
      <Field label="Business type" value={form.businessType} onChangeText={set('businessType')} error={errors.businessType} />
      <Field label="Address" value={form.address} onChangeText={set('address')} error={errors.address} multiline />
      <Field label="City" value={form.city} onChangeText={set('city')} error={errors.city} />
      <Field label="Pincode" keyboardType="number-pad" maxLength={6} value={form.pincode} onChangeText={(v) => set('pincode')(v.replace(/\D/g, ''))} error={errors.pincode} />
    </Screen>
  );
}
