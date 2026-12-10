import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { MerchantOtpSent, MerchantSession } from '@lotmorewins/types';
import { merchantRegisterSchema } from '@lotmorewins/validation';
import { Button, Field, Notice, OtpInput, Screen, TopBar, Txt } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuthStore } from '../../store/auth-store';
import { space } from '../../theme/tokens';

type DetailKey = 'name' | 'contactName' | 'mobile' | 'email' | 'businessType' | 'address' | 'city' | 'pincode' | 'upiId' | 'referredBy';
type Errors = Partial<Record<DetailKey | 'password' | 'otp', string>>;

const BUSINESS_TYPES = ['Driver', 'Hotel', 'Resort', 'Guest house', 'Travel agent', 'Shop', 'Other'];

/**
 * Two steps: business details, then the code emailed to them plus a password. They sign in with that email.
 * The account starts as pending until the Lot More Wins team approves it.
 */
export default function RegisterScreen() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);
  const [form, setForm] = useState<Record<DetailKey, string>>({
    name: '',
    contactName: '',
    mobile: '',
    email: '',
    businessType: '',
    address: '',
    city: '',
    pincode: '',
    upiId: '',
    referredBy: '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const [sent, setSent] = useState<MerchantOtpSent | null>(null);
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (key: DetailKey) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  /** Validates the details with the server's own schema (placeholder code and password). */
  const checkDetails = (): boolean => {
    const result = merchantRegisterSchema.safeParse({ ...form, otp: '000000', password: 'placeholder' });
    if (result.success) {
      setErrors({});
      return true;
    }
    const next: Errors = {};
    for (const issue of result.error.issues) {
      const key = issue.path[0] as DetailKey;
      if (!next[key]) next[key] = issue.message;
    }
    setErrors(next);
    return false;
  };

  const sendCode = async () => {
    setError(null);
    if (!checkDetails()) return;
    setBusy(true);
    try {
      const result = await api<MerchantOtpSent>('/merchant/auth/otp', {
        body: { email: form.email.trim(), purpose: 'register', mobile: form.mobile, name: form.contactName },
        auth: false,
      });
      setSent(result);
      setOtp(result.devOtp ?? '');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const register = async () => {
    setError(null);
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      const session = await api<MerchantSession>('/merchant/auth/register', { body: { ...form, email: form.email.trim(), otp, password }, auth: false });
      await setSession(session);
      router.replace('/home');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen footer={<Button label="Create my account" onPress={register} loading={busy} disabled={otp.length !== 6 || !password || !confirm} />}>
        <TopBar onBack={() => setSent(null)} />
        <View style={styles.head}>
          <Txt variant="overline" tone="gold">
            Step 2 of 2
          </Txt>
          <Txt variant="title">Verify and set a password</Txt>
          <Txt variant="body" tone="secondary">
            Enter the code we emailed to {sent.destination}. Check your spam folder if it has not arrived.
          </Txt>
        </View>
        {error ? <Notice tone="error" message={error} /> : null}
        <View style={styles.otp}>
          <OtpInput value={otp} onChange={setOtp} />
        </View>
        <Field label="Password" required secureTextEntry value={password} onChangeText={setPassword} hint="At least 8 characters" autoComplete="new-password" />
        <Field label="Confirm password" required secureTextEntry value={confirm} onChangeText={setConfirm} autoComplete="new-password" />
        <Button label="Send a new code" variant="ghost" compact onPress={sendCode} disabled={busy} />
      </Screen>
    );
  }

  return (
    <Screen footer={<Button label="Continue" onPress={sendCode} loading={busy} />}>
      <TopBar />
      <View style={styles.head}>
        <Txt variant="overline" tone="gold">
          Step 1 of 2
        </Txt>
        <Txt variant="title">Your business</Txt>
        <Txt variant="body" tone="secondary">
          Commission is paid weekly to the UPI ID you give here. Fields marked * are required.
        </Txt>
      </View>
      {error ? <Notice tone="error" message={error} /> : null}

      <Field label="Business name" required value={form.name} onChangeText={set('name')} error={errors.name} placeholder="e.g. Sea Breeze Resort" />
      <Field label="Contact person" required value={form.contactName} onChangeText={set('contactName')} error={errors.contactName} autoComplete="name" />
      <Field
        label="Email"
        required
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        placeholder="you@example.com"
        value={form.email}
        onChangeText={set('email')}
        error={errors.email}
        hint="You sign in with this email. We email your verification code here."
      />
      <Field
        label="Mobile number (WhatsApp)"
        required
        prefix="+91"
        keyboardType="phone-pad"
        maxLength={10}
        value={form.mobile}
        onChangeText={(v) => set('mobile')(v.replace(/\D/g, ''))}
        error={errors.mobile}
      />
      <Field
        label="Business type"
        required
        value={form.businessType}
        onChangeText={set('businessType')}
        error={errors.businessType}
        hint={BUSINESS_TYPES.join(' · ')}
        placeholder="e.g. Driver"
      />
      <Field label="Address" required value={form.address} onChangeText={set('address')} error={errors.address} multiline />
      <View style={styles.row}>
        <View style={styles.flex}>
          <Field label="City" required value={form.city} onChangeText={set('city')} error={errors.city} />
        </View>
        <View style={styles.flex}>
          <Field label="Pincode" required keyboardType="number-pad" maxLength={6} value={form.pincode} onChangeText={(v) => set('pincode')(v.replace(/\D/g, ''))} error={errors.pincode} />
        </View>
      </View>
      <Field label="UPI ID for payouts" required autoCapitalize="none" value={form.upiId} onChangeText={set('upiId')} error={errors.upiId} placeholder="name@bank" />
      <Field label="Referred by (optional)" value={form.referredBy} onChangeText={set('referredBy')} error={errors.referredBy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.lg, marginBottom: space.xl, gap: space.xs },
  otp: { marginBottom: space.xl },
  row: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
});
