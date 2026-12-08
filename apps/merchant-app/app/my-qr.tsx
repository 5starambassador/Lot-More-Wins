import { Share, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { Button, Screen, StateView, TopBar, Txt } from '../components/ui';
import { useHome } from '../lib/queries';
import { percent } from '../lib/format';
import { colors, radius, space } from '../theme/tokens';

/** Full-size referral QR for the guest to show (or the outlet to scan) at the counter. */
export default function MyQrScreen() {
  const { data } = useHome();
  if (!data) {
    return (
      <Screen>
        <TopBar title="My referral QR" />
        <StateView icon="qr-code-outline" title="Loading your QR" />
      </Screen>
    );
  }
  const rates = data.outlets[0] ?? data.defaultRates;
  return (
    <Screen
      footer={
        <Button
          label="Share link"
          icon={<Ionicons name="share-social-outline" size={18} color={colors.textOnGold} />}
          onPress={() => Share.share({ message: `Show this at the Lot More Wins partner outlet for a discount on your bill: ${data.qr.shareUrl}` })}
        />
      }
    >
      <TopBar title="My referral QR" />
      <View style={styles.center}>
        <View style={styles.qr}>
          <QRCode value={data.qr.payload} size={240} backgroundColor="#FFFFFF" color="#0A3A33" />
        </View>
        <Txt variant="mono" style={styles.code}>
          {data.merchant.merchantCode}
        </Txt>
        <Txt variant="heading" align="center">
          {data.merchant.name}
        </Txt>
        <Txt variant="body" tone="secondary" align="center" style={styles.note}>
          Ask the outlet to scan this QR when the guest pays. The guest saves {percent(rates.discountPercentage)} and you earn{' '}
          {percent(rates.commissionPercentage)} of the bill.
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', marginTop: space.xl, gap: space.sm },
  qr: { padding: space.md, backgroundColor: '#FFFFFF', borderRadius: radius.xl },
  code: { marginTop: space.sm, color: colors.gold },
  note: { marginTop: space.sm },
});
