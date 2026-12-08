import { Alert, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Divider, Glass, ListRow, Screen, SectionLabel, Txt } from '../../components/ui';
import { useAuthStore } from '../../store/auth-store';
import { useSignOut } from '../../lib/use-sign-out';
import { shortDate } from '../../lib/format';
import { space } from '../../theme/tokens';

const STATUS: Record<string, { label: string; tone: 'gold' | 'muted' | 'success' }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  PENDING: { label: 'Awaiting approval', tone: 'gold' },
  SUSPENDED: { label: 'Suspended', tone: 'muted' },
  REJECTED: { label: 'Not approved', tone: 'muted' },
};

export default function ProfileScreen() {
  const router = useRouter();
  const merchant = useAuthStore((s) => s.merchant);
  const signOut = useSignOut();
  if (!merchant) return null;
  const status = STATUS[merchant.status] ?? STATUS.PENDING;

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You can sign in again with your mobile number and password.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <Screen>
      <View style={styles.head}>
        <Txt variant="title">Profile</Txt>
      </View>
      <Glass style={styles.card}>
        <Txt variant="heading">{merchant.name}</Txt>
        <Txt variant="small" tone="secondary">
          {merchant.contactName ?? ''}
          {merchant.businessType ? ` · ${merchant.businessType}` : ''}
        </Txt>
        <View style={styles.badges}>
          <Badge label={status.label} tone={status.tone} />
          <Badge label={merchant.merchantCode} tone="muted" />
        </View>
        <Txt variant="caption" tone="muted">
          Member since {shortDate(merchant.createdAt)}
        </Txt>
      </Glass>

      <SectionLabel label="Details" />
      <ListRow icon="call-outline" label="Mobile" value={`+91 ${merchant.mobile}`} />
      <Divider inset={44} />
      <ListRow icon="mail-outline" label="Email" value={merchant.email ?? 'Not added'} />
      <Divider inset={44} />
      <ListRow icon="location-outline" label="Address" value={[merchant.address, merchant.city, merchant.pincode].filter(Boolean).join(', ') || 'Not added'} />
      <Divider inset={44} />
      <ListRow icon="card-outline" label="UPI ID for payouts" value={merchant.upiId ?? 'Not added'} />

      <View style={styles.section}>
        <SectionLabel label="Account" />
        <ListRow icon="create-outline" label="Edit details" onPress={() => router.push('/edit-profile')} />
        <Divider inset={44} />
        <ListRow icon="cash-outline" label="Payout history" onPress={() => router.push('/payouts')} />
        <Divider inset={44} />
        <ListRow icon="key-outline" label="Change password" onPress={() => router.push('/change-password')} />
        <Divider inset={44} />
        <ListRow icon="log-out-outline" label="Sign out" destructive onPress={confirmSignOut} />
        <Divider inset={44} />
        <ListRow icon="trash-outline" label="Delete account" destructive onPress={() => router.push('/delete-account')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.md, marginBottom: space.lg },
  card: { padding: space.lg, gap: space.xs, marginBottom: space.xl },
  badges: { flexDirection: 'row', gap: space.xs, flexWrap: 'wrap', marginVertical: space.xxs },
  section: { marginTop: space.xl },
});
