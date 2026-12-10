import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { MerchantOtpSent, MerchantSession } from '@lotmorewins/types';
import { Button, Field, Notice, OtpInput, Screen, TopBar, Txt } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { looksLikeEmail } from '../../lib/format';
import { useAuthStore } from '../../store/auth-store';
import { space } from '../../theme/tokens';

/**
 * Sets a new password with a code emailed to the account's email. HOPE Hub partners who never set a
 * password there use this too. Signs the merchant in when done.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState((params.email ?? '').trim());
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
      const result = await api<MerchantOtpSent>('/merchant/auth/otp', { body: { email: email.trim(), purpose: 'reset' }, auth: false });
      setSent(result);
      setOtp(result.devOtp ?? '');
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
      const session = await api<MerchantSession>('/merchant/auth/reset-password', { body: { email: email.trim(), otp, password }, auth: false });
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
          <Button label="Email me a code" onPress={sendCode} loading={busy} disabled={!looksLikeEmail(email)} />
        )
      }
    >
      <TopBar onBack={sent ? () => setSent(null) : undefined} />
      <View style={styles.head}>
        <Txt variant="title">Set your password</Txt>
        <Txt variant="body" tone="secondary">
          {sent
            ? `Enter the code we emailed to ${sent.destination}, then choose a password. Check your spam folder if it has not arrived.`
            : 'Enter the email registered to your merchant account. We will email you a code.'}
        </Txt>
      </View>
      {error ? <Notice tone="error" message={error} /> : null}

      {!sent ? (
        <Field
          label="Email"
          required
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          placeholder="you@example.com"
          value={email}
          onChangeText={setEmail}
          onSubmitEditing={() => looksLikeEmail(email) && void sendCode()}
        />
      ) : (
        <>
          <View style={styles.otp}>
            <OtpInput value={otp} onChange={setOtp} />
          </View>
          <Field label="New password" required secureTextEntry value={password} onChangeText={setPassword} hint="At least 8 characters" autoComplete="new-password" />
          <Field label="Confirm password" required secureTextEntry value={confirm} onChangeText={setConfirm} autoComplete="new-password" />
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
