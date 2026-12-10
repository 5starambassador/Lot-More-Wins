import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { confirmAction } from '../../lib/confirm';
import { Badge, Group, Initials, ListRow, Screen, SectionLabel, Txt, type BadgeTone } from '../../components/ui';
import { useAuthStore } from '../../store/auth-store';
import { useSignOut } from '../../lib/use-sign-out';
import { shortDate } from '../../lib/format';
import { space } from '../../theme/tokens';

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  PENDING: { label: 'Awaiting approval', tone: 'gold' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  REJECTED: { label: 'Not approved', tone: 'danger' },
};

export default function ProfileScreen() {
  const router = useRouter();
  const merchant = useAuthStore((s) => s.merchant);
  const signOut = useSignOut();
  if (!merchant) return null;
  const status = STATUS[merchant.status] ?? STATUS.PENDING;

  const confirmSignOut = () =>
    confirmAction('Sign out?', 'You can sign in again with your email and password.', 'Sign out', () => void signOut());

  return (
    <Screen edges={['top']}>
      <View style={styles.head}>
        <Initials name={merchant.name} size={64} />
        <View style={styles.flex}>
          <Txt variant="title" numberOfLines={2}>
            {merchant.name}
          </Txt>
          <Txt variant="small" tone="secondary" numberOfLines={1}>
            {[merchant.contactName, merchant.businessType].filter(Boolean).join(' · ') || `Since ${shortDate(merchant.createdAt)}`}
          </Txt>
          <View style={styles.badges}>
            <Badge label={status.label} tone={status.tone} />
            <Badge label={merchant.merchantCode} tone="muted" />
          </View>
        </View>
      </View>

      <SectionLabel label="Payouts" />
      <Group inset={52}>
        <ListRow icon="card-outline" label="UPI ID" value={merchant.upiId ?? 'Add it to get paid'} onPress={() => router.push('/edit-profile')} />
        <ListRow icon="cash-outline" label="Payout history" onPress={() => router.push('/payouts')} />
      </Group>

      <View style={styles.section}>
        <SectionLabel label="Details" action="Edit" onAction={() => router.push('/edit-profile')} />
        <Group inset={52}>
          <ListRow icon="call-outline" label="Mobile" value={`+91 ${merchant.mobile}`} />
          <ListRow icon="mail-outline" label="Sign-in email" value={merchant.email ?? 'Not added'} />
          <ListRow icon="location-outline" label="Address" value={[merchant.address, merchant.city, merchant.pincode].filter(Boolean).join(', ') || 'Not added'} />
        </Group>
      </View>

      <View style={styles.section}>
        <SectionLabel label="Account" />
        <Group inset={52}>
          <ListRow icon="key-outline" label="Change password" onPress={() => router.push('/change-password')} />
          <ListRow icon="log-out-outline" label="Sign out" onPress={confirmSignOut} />
          <ListRow icon="trash-outline" label="Delete account" destructive onPress={() => router.push('/delete-account')} />
        </Group>
      </View>
      <Txt variant="caption" tone="muted" align="center" style={styles.since}>
        Merchant partner since {shortDate(merchant.createdAt)}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, marginBottom: space.xl },
  flex: { flex: 1 },
  badges: { flexDirection: 'row', gap: space.xs, flexWrap: 'wrap', marginTop: space.xs },
  section: { marginTop: space.xl },
  since: { marginTop: space.xl },
});
