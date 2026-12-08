import { RefreshControl, Share, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { Badge, Button, Divider, Glass, ListSkeleton, Notice, Screen, SectionLabel, StateView, Txt } from '../../components/ui';
import { BrandLogo } from '../../components/brand/Brand';
import { BillRow } from '../../components/BillRow';
import { useHome } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { percent, rupees, walletAmount, WEEKDAYS } from '../../lib/format';
import { colors, radius, space } from '../../theme/tokens';

export default function HomeScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = useHome();

  if (isLoading) {
    return (
      <Screen>
        <View style={styles.top} />
        <ListSkeleton rows={5} />
      </Screen>
    );
  }
  if (error || !data) {
    return (
      <Screen>
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load your home" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      </Screen>
    );
  }

  const { merchant, display, totals } = data;
  const active = merchant.status === 'ACTIVE';
  const share = () =>
    Share.share({
      message: `Visit our partner outlets with my Lot More Wins referral and get a discount on your bill. Show this at the counter: ${data.qr.shareUrl} (code ${merchant.merchantCode})`,
    });

  return (
    <Screen refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
      <View style={styles.top}>
        <View style={styles.flex}>
          <Txt variant="small" tone="secondary">
            Hello, {merchant.contactName || merchant.name}
          </Txt>
          <Txt variant="heading" numberOfLines={1}>
            {merchant.name}
          </Txt>
        </View>
        <BrandLogo size={44} />
      </View>

      {merchant.status === 'PENDING' ? (
        <Notice tone="info" message="Your account is waiting for approval by the Lot More Wins team. Your referral QR works once it is approved." />
      ) : null}
      {!merchant.upiId ? <Notice tone="error" message="Add your UPI ID in Profile so we can pay your commission." /> : null}

      <Glass style={styles.balance} onPress={() => router.navigate('/wallet')} accessibilityLabel="Open wallet">
        <Txt variant="overline" tone="gold">
          Wallet balance
        </Txt>
        <Txt variant="figure">{walletAmount(data.balance, display)}</Txt>
        <View style={styles.balanceRow}>
          <Txt variant="small" tone="secondary">
            This week +{walletAmount(totals.commissionThisWeek, display)}
          </Txt>
          {data.pendingPayout > 0 ? <Badge label={`Payout ${rupees(data.pendingPayout)} pending`} /> : null}
        </View>
        <Txt variant="caption" tone="muted">
          {data.payout.enabled
            ? `Paid to your UPI every ${WEEKDAYS[data.payout.weekday] ?? 'week'} when the balance is ${rupees(data.payout.minimum)} or more.`
            : 'Weekly payouts are paused for now.'}
        </Txt>
      </Glass>

      <View style={styles.stats}>
        {[
          { label: 'Guests', value: String(totals.guests) },
          { label: 'Bills', value: String(totals.bills) },
          { label: 'Earned', value: walletAmount(totals.commission, display) },
        ].map((s) => (
          <View key={s.label} style={styles.stat}>
            <Txt variant="heading">{s.value}</Txt>
            <Txt variant="caption" tone="muted">
              {s.label}
            </Txt>
          </View>
        ))}
      </View>

      <Glass style={styles.qrCard} onPress={active ? () => router.push('/my-qr') : undefined} accessibilityLabel="Open my referral QR">
        <View style={[styles.qrBox, !active && styles.dim]}>
          <QRCode value={data.qr.payload} size={88} backgroundColor="#FFFFFF" color="#0A3A33" />
        </View>
        <View style={styles.flex}>
          <Txt variant="bodyMedium">My referral QR</Txt>
          <Txt variant="small" tone="secondary">
            Code <Txt variant="mono">{merchant.merchantCode}</Txt>
          </Txt>
          <Txt variant="caption" tone="muted">
            Guests show it at the outlet counter when paying.
          </Txt>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
      </Glass>
      <Button label="Share with a guest" variant="secondary" onPress={share} disabled={!active} icon={<Ionicons name="share-social-outline" size={18} color={colors.gold} />} />

      <View style={styles.section}>
        <SectionLabel label="Where guests can use it" />
        {data.outlets.length === 0 ? (
          <Txt variant="small" tone="muted">
            Outlets will appear here when they join the programme. Default: guests save {percent(data.defaultRates.discountPercentage)}, you earn{' '}
            {percent(data.defaultRates.commissionPercentage)}.
          </Txt>
        ) : (
          data.outlets.map((o, i) => (
            <View key={o.id}>
              {i > 0 && <Divider />}
              <View style={styles.outlet}>
                <View style={styles.flex}>
                  <Txt variant="bodyMedium">{o.name}</Txt>
                  {o.address ? (
                    <Txt variant="caption" tone="muted" numberOfLines={1}>
                      {o.address}
                    </Txt>
                  ) : null}
                </View>
                <View style={styles.rates}>
                  <Txt variant="smallMedium" tone="gold">
                    You earn {percent(o.commissionPercentage)}
                  </Txt>
                  <Txt variant="caption" tone="secondary">
                    Guest saves {percent(o.discountPercentage)}
                  </Txt>
                </View>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <SectionLabel label="Recent bills" action={data.recentBills.length ? 'See all' : undefined} onAction={() => router.navigate('/referrals')} />
        {data.recentBills.length === 0 ? (
          <Txt variant="small" tone="muted">
            No bills yet. When a guest you referred pays at an outlet, it shows here with your commission.
          </Txt>
        ) : (
          data.recentBills.map((b, i) => (
            <View key={b.id}>
              {i > 0 && <Divider inset={48} />}
              <BillRow bill={b} display={display} />
            </View>
          ))
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md, marginBottom: space.lg },
  balance: { padding: space.lg, gap: space.xs, marginBottom: space.lg },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  stats: { flexDirection: 'row', gap: space.sm, marginBottom: space.lg },
  stat: { flex: 1, paddingVertical: space.md, alignItems: 'center', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.surface },
  qrCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, marginBottom: space.sm },
  qrBox: { padding: 6, backgroundColor: '#FFFFFF', borderRadius: radius.md },
  dim: { opacity: 0.35 },
  section: { marginTop: space.xl },
  outlet: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  rates: { alignItems: 'flex-end' },
});
