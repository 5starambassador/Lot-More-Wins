import { Image, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { Badge, Button, CardSkeleton, Glass, Group, Initials, Notice, Screen, SectionLabel, StatRow, StateView, Txt } from '../../components/ui';
import { BrandLogo } from '../../components/brand/Brand';
import { InviteCard } from '../../components/InviteCard';
import { InstallPopup } from '../../components/install/InstallPopup';
import { BillRow } from '../../components/BillRow';
import { NegativeBalanceNotice, PayoutStatus } from '../../components/PayoutStatus';
import { useHome, useQrCard } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { percent, rupees, walletAmount } from '../../lib/format';
import { shareQr } from '../../lib/share';
import { colors, radius, space } from '../../theme/tokens';

/** Balance and next payout first, then the QR (what a merchant opens the app for), then activity. */
export default function HomeScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = useHome();
  const card = useQrCard(data?.merchant.merchantCode, data?.merchant.status === 'ACTIVE');

  if (isLoading) {
    return (
      <Screen edges={['top']}>
        <View style={styles.loading}>
          <CardSkeleton rows={3} />
        </View>
      </Screen>
    );
  }
  if (error || !data) {
    return (
      <Screen edges={['top']}>
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load your home" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      </Screen>
    );
  }

  const { merchant, display, totals } = data;
  const active = merchant.status === 'ACTIVE';

  return (
    <View style={styles.flex}>
      <Screen edges={['top']} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
        <View style={styles.top}>
          <View style={styles.flex}>
            <Txt variant="small" tone="secondary" numberOfLines={1}>
              Hello, {merchant.contactName || merchant.name}
            </Txt>
            <Txt variant="title" numberOfLines={1}>
              {merchant.name}
            </Txt>
          </View>
          <BrandLogo size={44} />
        </View>

        {merchant.status === 'PENDING' ? (
          <Notice tone="info" message="Your account is waiting for approval by the Lot More Wins team. Your referral QR works once it is approved." />
        ) : null}
        <NegativeBalanceNotice balance={data.balance} />

        <Glass style={styles.balance} onPress={() => router.navigate('/wallet')} accessibilityLabel={`Wallet balance ${walletAmount(data.balance, display)}. Open wallet`}>
          <View style={styles.between}>
            <Txt variant="smallMedium" tone="gold">
              Wallet balance
            </Txt>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </View>
          <Txt variant="figure" numberOfLines={1} adjustsFontSizeToFit>
            {walletAmount(data.balance, display)}
          </Txt>
          {totals.commissionThisWeek > 0 || data.pendingPayout > 0 ? (
            <View style={styles.badges}>
              {totals.commissionThisWeek > 0 ? <Badge label={`+${walletAmount(totals.commissionThisWeek, display)} this week`} tone="success" /> : null}
              {data.pendingPayout > 0 ? <Badge label={`${rupees(data.pendingPayout)} payout on its way`} /> : null}
            </View>
          ) : null}
          <View style={styles.payout}>
            <PayoutStatus home={data} />
          </View>
        </Glass>

        {!merchant.upiId ? (
          <View style={styles.upi}>
            <Notice tone="error" message="No UPI ID yet, so we cannot pay your commission." />
            <Button label="Add UPI ID" variant="secondary" compact onPress={() => router.push('/edit-profile')} />
          </View>
        ) : null}

        <Group style={styles.qrCard}>
          <View style={styles.qrInner}>
            <View style={styles.qrTop}>
              <View style={[styles.qrBox, !active && styles.dim]}>
                <QRCode value={data.qr.payload} size={84} backgroundColor="#FFFFFF" color="#0A3A33" />
              </View>
              <View style={styles.flex}>
                <Txt variant="heading">My referral QR</Txt>
                <Txt variant="mono" tone="gold">
                  {merchant.merchantCode}
                </Txt>
                <Txt variant="caption" tone="muted">
                  The outlet scans it when your guest pays.
                </Txt>
              </View>
            </View>
            <View style={styles.qrActions}>
              <Button label="Show QR" onPress={() => router.push('/my-qr')} disabled={!active} style={styles.qrButton} icon={<Ionicons name="qr-code-outline" size={18} color={colors.textOnGold} />} />
              <Button
                label="Share"
                variant="secondary"
                onPress={() => shareQr(data, card.data)}
                disabled={!active}
                style={styles.qrButton}
                icon={<Ionicons name="share-social-outline" size={18} color={colors.gold} />}
              />
            </View>
          </View>
        </Group>

        <StatRow
          items={[
            { label: 'Guests', value: String(totals.guests) },
            { label: 'Bills', value: String(totals.bills) },
            { label: 'Earned', value: walletAmount(totals.commission, display) },
          ]}
        />

        <View style={styles.section}>
          <SectionLabel label="Recent bills" action={data.recentBills.length ? 'See all' : undefined} onAction={() => router.navigate('/referrals?tab=bills')} />
          {data.recentBills.length === 0 ? (
            <Group>
              <Txt variant="small" tone="secondary" style={styles.empty}>
                No bills yet. When a guest you sent pays at an outlet, the bill and your commission show here.
              </Txt>
            </Group>
          ) : (
            <Group inset={52}>
              {data.recentBills.map((b) => (
                <BillRow key={b.id} bill={b} display={display} />
              ))}
            </Group>
          )}
        </View>

        <View style={styles.section}>
          <SectionLabel label="Where guests can use it" />
          {data.outlets.length === 0 ? (
            <Group>
              <Txt variant="small" tone="secondary" style={styles.empty}>
                Outlets show here when they join. Guests usually save {percent(data.defaultRates.discountPercentage)} and you earn {percent(data.defaultRates.commissionPercentage)}.
              </Txt>
            </Group>
          ) : (
            <Group inset={52}>
              {data.outlets.map((o) => (
                <View key={o.id} style={styles.outlet}>
                  {o.logoUrl ? <Image source={{ uri: o.logoUrl }} style={styles.logo} accessibilityIgnoresInvertColors /> : <Initials name={o.name} />}
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {o.name}
                    </Txt>
                    {o.address ? (
                      <Txt variant="caption" tone="muted" numberOfLines={1}>
                        {o.address}
                      </Txt>
                    ) : null}
                  </View>
                  <View style={styles.rates}>
                    <Txt variant="smallMedium" tone="success">
                      You earn {percent(o.commissionPercentage)}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      Guest saves {percent(o.discountPercentage)}
                    </Txt>
                  </View>
                </View>
              ))}
            </Group>
          )}
        </View>

        <View style={styles.section}>
          <InviteCard onPress={() => router.push('/invite-merchants')} />
        </View>
      </Screen>
      <InstallPopup />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { marginTop: space.xxxl },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md, marginBottom: space.lg },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balance: { padding: space.lg, marginBottom: space.md },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xxs },
  payout: { marginTop: space.md },
  upi: { marginBottom: space.md },
  qrCard: { marginBottom: space.md },
  qrInner: { paddingVertical: space.md, gap: space.md },
  qrTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  qrBox: { padding: 8, backgroundColor: '#FFFFFF', borderRadius: radius.md },
  qrActions: { flexDirection: 'row', gap: space.sm },
  // Less side padding, so both labels fit on one line on narrow phones.
  qrButton: { flex: 1, paddingHorizontal: space.sm },
  dim: { opacity: 0.35 },
  section: { marginTop: space.xl },
  empty: { paddingVertical: space.md },
  outlet: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF' },
  rates: { alignItems: 'flex-end' },
});
