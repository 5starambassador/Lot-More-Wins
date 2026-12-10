import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { confirmAction, notify } from '../lib/confirm';
import { Button, Field, Glass, Notice, Screen, TopBar, Txt } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useSignOut } from '../lib/use-sign-out';
import { colors, space } from '../theme/tokens';

const WHAT_HAPPENS = [
  'Your name, contact person, mobile, email, address and UPI ID are erased.',
  'You are signed out and cannot sign in to this account again.',
  'Your QR code and share link stop working, so guests no longer get your discount.',
  'Bill and payout records are kept without your personal details, as accounting rules require.',
];

/**
 * Deletes the merchant's own account (app store rules require this in the app). The server refuses
 * while money is in the wallet or a payout is still Pending, and says why.
 */
export default function DeleteAccountScreen() {
  const signOut = useSignOut();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/merchant/me', { method: 'DELETE', body: { password } });
      notify('Account deleted', 'Your merchant partner account has been deleted.');
      await signOut();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    confirmAction('Delete your account?', 'This cannot be undone.', 'Delete', () => void remove());

  return (
    <Screen footer={<Button label="Delete my account" variant="danger" onPress={confirm} loading={busy} disabled={!password} />}>
      <TopBar title="Delete account" />
      <Glass style={styles.card}>
        <Txt variant="bodyMedium">What happens</Txt>
        <View style={styles.list}>
          {WHAT_HAPPENS.map((line) => (
            <View key={line} style={styles.point}>
              <View style={styles.dot} />
              <Txt variant="small" tone="secondary" style={styles.pointText}>
                {line}
              </Txt>
            </View>
          ))}
        </View>
        <Txt variant="caption" tone="muted" style={styles.note}>
          If your wallet still has money, or a payout is being processed, it must be paid out first. Contact the Lot More Wins team for help.
        </Txt>
      </Glass>
      {error ? <Notice tone="error" message={error} /> : null}
      <Field label="Your password" secureTextEntry value={password} onChangeText={setPassword} autoComplete="current-password" hint="Enter your password to confirm." />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, marginTop: space.md, marginBottom: space.lg },
  list: { marginTop: space.sm, gap: space.sm },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  // Centred on the first line of the small text (line height 20).
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold, marginTop: 8 },
  pointText: { flex: 1 },
  note: { marginTop: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});
