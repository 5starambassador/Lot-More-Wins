import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { MerchantOtpSent, MerchantSession } from '@lotmorewins/types';
import { Button, Field, Notice, OtpInput, Screen, TopBar, Txt } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuthStore } from '../../store/auth-store';
import { space } from '../../theme/tokens';

/**
 * Sets a new password with a code sent on WhatsApp or email. HOPE Hub partners who never set a
 * password there use this too. Signs the merchant in when done.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mobile?: string }>();
  const setSession = useAuthStore((s) => s.setSession);
  const [mobile, setMobile] = useState((params.mobile ?? '').replace(/\D/g, '').slice(-10));
  const [sent, setSent] = useState<MerchantOtpSent | null>(null);
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sendCode = async () => {
    setError(null);
    setBusy(true);
    try {
      const result = await api<MerchantOtpSent>('/merchant/auth/otp', { body: { mobile, purpose: 'reset' }, auth: false });
      setSent(result);
      if (result.devOtp) setOtp(result.devOtp);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setError(null);
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      const session = await api<MerchantSession>('/merchant/auth/reset-password', { body: { mobile, otp, password }, auth: false });
      await setSession(session);
      router.replace('/home');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        sent ? (
          <Button label="Save password and sign in" onPress={save} loading={busy} disabled={otp.length !== 6 || !password || !confirm} />
        ) : (
          <Button label="Send code" onPress={sendCode} loading={busy} disabled={mobile.length !== 10} />
        )
      }
    >
      <TopBar />
      <View style={styles.head}>
        <Txt variant="title">Set your password</Txt>
        <Txt variant="body" tone="secondary">
          {sent
            ? `Enter the code sent by ${sent.channel === 'email' ? 'email' : 'WhatsApp'} to ${sent.destination}, then choose a password.`
            : 'We will send a code to your registered WhatsApp number or email.'}
        </Txt>
      </View>
      {error ? <Notice tone="error" message={error} /> : null}

      {!sent ? (
        <Field label="Mobile number" prefix="+91" keyboardType="phone-pad" maxLength={10} value={mobile} onChangeText={(v) => setMobile(v.replace(/\D/g, ''))} />
      ) : (
        <>
          <View style={styles.otp}>
            <OtpInput value={otp} onChange={setOtp} />
          </View>
          <Field label="New password" secureTextEntry value={password} onChangeText={setPassword} hint="At least 8 characters" autoComplete="new-password" />
          <Field label="Confirm password" secureTextEntry value={confirm} onChangeText={setConfirm} autoComplete="new-password" />
          <Button label="Send a new code" variant="ghost" compact onPress={sendCode} disabled={busy} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.lg, marginBottom: space.xl, gap: space.xs },
  otp: { marginBottom: space.xl },
});
