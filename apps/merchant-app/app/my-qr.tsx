import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { Button, Screen, StateView, TopBar, Txt } from '../components/ui';
import { useHome, useQrCard } from '../lib/queries';
import { errorMessage } from '../lib/api';
import { percent } from '../lib/format';
import { bestDiscount, shareQr } from '../lib/share';
import { colors, GUTTER, radius, space } from '../theme/tokens';

/** Full-size referral QR on a white pass, for the guest to show (or the outlet to scan) at the counter. */
export default function MyQrScreen() {
  const { data, error, refetch } = useHome();
  const card = useQrCard(data?.merchant.merchantCode, data?.merchant.status === 'ACTIVE');
  const { width } = useWindowDimensions();
  if (!data) {
    return (
      <Screen>
        <TopBar title="My referral QR" />
        {error ? (
          <StateView icon="cloud-offline-outline" tone="error" title="Could not load your QR" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
        ) : (
          <StateView icon="qr-code-outline" title="Loading your QR" />
        )}
      </Screen>
    );
  }
  const off = bestDiscount(data);
  const active = data.merchant.status === 'ACTIVE';
  const size = Math.min(280, width - GUTTER * 2 - space.xl * 2);
  return (
    <Screen footer={<Button label="Share QR" disabled={!active} icon={<Ionicons name="share-social-outline" size={18} color={colors.textOnGold} />} onPress={() => shareQr(data, card.data)} />}>
      <TopBar title="My referral QR" />
      <View style={styles.center}>
        <View style={styles.pass}>
          <Txt variant="heading" align="center" style={styles.ink} numberOfLines={2}>
            {data.merchant.name}
          </Txt>
          <View style={[styles.qr, !active && styles.dim]}>
            <QRCode value={data.qr.payload} size={size} backgroundColor="#FFFFFF" color="#0A3A33" />
          </View>
          <Txt variant="mono" style={[styles.ink, styles.code]}>
            {data.merchant.merchantCode}
          </Txt>
          {off > 0 ? (
            <View style={styles.offer}>
              <Txt variant="bodyMedium" style={styles.ink}>
                Up to {percent(off)} off your bill
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt variant="small" tone="secondary" align="center" style={styles.note}>
          {active
            ? 'Ask the outlet to scan this before the guest pays. If the camera does not read it, they can type the code.'
            : 'This QR starts working once your account is approved.'}
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, paddingVertical: space.lg },
  pass: { alignItems: 'center', padding: space.xl, gap: space.md, backgroundColor: '#FFFFFF', borderRadius: radius.xl, maxWidth: '100%' },
  ink: { color: colors.canvas },
  qr: { alignItems: 'center' },
  dim: { opacity: 0.25 },
  code: { fontSize: 18, lineHeight: 26 },
  offer: { backgroundColor: colors.gold, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 6 },
  note: { maxWidth: 320 },
});
