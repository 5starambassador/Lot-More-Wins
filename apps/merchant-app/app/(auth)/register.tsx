import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { MerchantOtpSent, MerchantSession } from '@lotmorewins/types';
import { merchantRegisterSchema } from '@lotmorewins/validation';
import { isReferralErrorCode, isRefusal, parseReferralCode, type ReferralCheck } from '@lotmorewins/invite';
import { Button, Field, Notice, OtpInput, Screen, TopBar, Txt } from '../../components/ui';
import { api, ApiError, errorMessage } from '../../lib/api';
import { referrals } from '../../lib/referral';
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
  /** The referral code in "Referred by", once the server has confirmed it. */
  const [referral, setReferral] = useState<ReferralCheck | null>(null);
  const [inviteExpired, setInviteExpired] = useState(false);
  const answered = useRef(false);

  // Fill in "Referred by" from the invite this person came with, unless they have typed in it.
  useEffect(() => {
    let active = true;
    void referrals.resolve().then((result) => {
      if (!active) return;
      if (result.status === 'invalid') setInviteExpired(true);
      if (answered.current) return;
      if (result.status === 'valid') setReferral(result.referral);
      const code = result.status === 'valid' ? result.referral.code : result.status === 'unchecked' ? result.code : null;
      if (code) setForm((f) => ({ ...f, referredBy: code }));
    });
    return () => {
      active = false;
    };
  }, []);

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

  /**
   * "Referred by" also takes a plain name, so only what looks like a code is checked. False when the
   * server refuses it; a check that could not run leaves it to the server at registration.
   */
  const checkReferral = async (): Promise<boolean> => {
    const typed = form.referredBy.trim();
    const code = parseReferralCode(typed);
    if (!code) {
      setReferral(null);
      return true;
    }
    try {
      setReferral(await api<ReferralCheck>(`/invite/${encodeURIComponent(typed)}?app=merchant`, { auth: false }));
      return true;
    } catch (e) {
      setReferral(null);
      if (!isRefusal(e)) return true;
      setErrors({ referredBy: `${errorMessage(e)} Correct it or leave it empty.` });
      return false;
    }
  };

  const sendCode = async () => {
    setError(null);
    if (!checkDetails()) return;
    setBusy(true);
    try {
      if (!(await checkReferral())) return;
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
      const session = await api<MerchantSession>('/merchant/auth/register', {
        body: { ...form, email: form.email.trim(), otp, password, ...(referral ? { referralCode: referral.code } : null) },
        auth: false,
      });
      await setSession(session);
      router.replace('/home');
    } catch (e) {
      if (e instanceof ApiError && isReferralErrorCode(e.code)) {
        // The code stopped working since step 1 (or is their own): it must not block the account.
        setReferral(null);
        set('referredBy')('');
        await referrals.discard();
        setError(`${errorMessage(e)} It has been removed. Tap Create my account to continue without it.`);
      } else {
        setError(errorMessage(e));
      }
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
      <Field
        label="Referred by (optional)"
        value={form.referredBy}
        onChangeText={(v) => {
          answered.current = true;
          setReferral(null);
          set('referredBy')(v);
        }}
        error={errors.referredBy}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="Referral code or name"
        hint={
          referral && form.referredBy
            ? `Invited by ${referral.referrerName}`
            : inviteExpired && !form.referredBy
              ? 'The invite link you used is no longer active. You can still register.'
              : 'The referral code in your invitation, if you have one.'
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.lg, marginBottom: space.xl, gap: space.xs },
  otp: { marginBottom: space.xl },
  row: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
});
