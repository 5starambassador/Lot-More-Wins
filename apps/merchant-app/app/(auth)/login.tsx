import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { MerchantSession } from '@lotmorewins/types';
import { Button, Field, Notice, Screen, TopBar, Txt } from '../../components/ui';
import { api, ApiError, errorMessage } from '../../lib/api';
import { useAuthStore } from '../../store/auth-store';
import { colors, space } from '../../theme/tokens';

/** Mobile number + password. HOPE Hub partners sign in with the password they used there. */
export default function LoginScreen() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setNeedsPassword(false);
    setBusy(true);
    try {
      const session = await api<MerchantSession>('/merchant/auth/login', { body: { mobile, password }, auth: false });
      await setSession(session);
      router.replace('/home');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PASSWORD_NOT_SET') setNeedsPassword(true);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={<Button label="Sign in" onPress={submit} loading={busy} disabled={mobile.replace(/\D/g, '').length < 10 || !password} />}
    >
      <TopBar />
      <View style={styles.head}>
        <Txt variant="title">Welcome back</Txt>
        <Txt variant="body" tone="secondary">
          Sign in with your registered mobile number and password.
        </Txt>
      </View>

      {error ? <Notice tone="error" message={error} /> : null}
      {needsPassword ? (
        <Button
          label="Set my password"
          variant="secondary"
          onPress={() => router.push({ pathname: '/forgot-password', params: { mobile } })}
          style={styles.setPassword}
        />
      ) : null}

      <Field
        label="Mobile number"
        prefix="+91"
        keyboardType="phone-pad"
        maxLength={10}
        value={mobile}
        onChangeText={(v) => setMobile(v.replace(/\D/g, ''))}
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <Field
        label="Password"
        secureTextEntry={!showPassword}
        value={password}
        onChangeText={setPassword}
        autoComplete="password"
        textContentType="password"
        onSubmitEditing={submit}
        accessory={
          <Pressable hitSlop={10} onPress={() => setShowPassword((s) => !s)} style={styles.eye} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textMuted} />
          </Pressable>
        }
      />
      <Pressable onPress={() => router.push({ pathname: '/forgot-password', params: { mobile } })} hitSlop={8}>
        <Txt variant="smallMedium" tone="gold">
          Forgot password? / First time from HOPE Hub?
        </Txt>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.lg, marginBottom: space.xl, gap: space.xs },
  eye: { paddingHorizontal: space.md },
  setPassword: { marginBottom: space.lg },
});
