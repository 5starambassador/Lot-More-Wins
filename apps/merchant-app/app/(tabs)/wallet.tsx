import type { ComponentProps } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Ionicons } from '@expo/vector-icons';
import type { MerchantDisplaySettings, MerchantWalletEntryItem, MerchantWalletEntryType } from '@lotmorewins/types';
import { Button, CardSkeleton, Glass, Group, IconDot, Screen, StateView, Txt, type DotTone } from '../../components/ui';
import { NegativeBalanceNotice, PayoutStatus } from '../../components/PayoutStatus';
import { useHome, useWallet } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { groupByDay, timeOnly, walletAmount } from '../../lib/format';
import { colors, space } from '../../theme/tokens';

type Kind = { title: string; icon: ComponentProps<typeof Ionicons>['name']; tone: DotTone };

const KINDS: Record<MerchantWalletEntryType, Kind> = {
  COMMISSION: { title: 'Referral commission', icon: 'receipt-outline', tone: 'success' },
  PAYOUT: { title: 'UPI payout', icon: 'arrow-up-outline', tone: 'gold' },
  ADJUSTMENT: { title: 'Adjustment', icon: 'construct-outline', tone: 'muted' },
  COMMISSION_REVERSAL: { title: 'Bill cancelled', icon: 'close-outline', tone: 'danger' },
  LEGACY_WELCOME_BONUS: { title: 'Welcome bonus (HOPE Hub)', icon: 'gift-outline', tone: 'success' },
  LEGACY_TIER_REWARD: { title: 'Tier reward (HOPE Hub)', icon: 'trophy-outline', tone: 'success' },
};

/** A failed or cancelled payout (or its unpaid part) comes back as a positive PAYOUT entry. */
const RETURNED: Kind = { title: 'Payout returned to wallet', icon: 'arrow-down-outline', tone: 'success' };
/** For a type a newer server may add. */
const OTHER: Kind = { title: 'Wallet entry', icon: 'ellipse-outline', tone: 'muted' };

function detail(e: MerchantWalletEntryItem): string {
  if (e.type === 'COMMISSION' || e.type === 'COMMISSION_REVERSAL') return [e.guestName, e.outletName].filter(Boolean).join(' · ') || e.billNumber || '';
  if (e.type === 'PAYOUT') return e.payoutNumber ?? '';
  return e.note ?? '';
}

function EntryRow({ entry: e, display }: { entry: MerchantWalletEntryItem; display: MerchantDisplaySettings }) {
  const credit = e.amount >= 0;
  const kind = e.type === 'PAYOUT' && credit ? RETURNED : KINDS[e.type] ?? OTHER;
  const about = detail(e);
  return (
    <View style={styles.row}>
      <IconDot icon={kind.icon} tone={kind.tone} />
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {kind.title}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {timeOnly(e.createdAt)}
          {about ? ` · ${about}` : ''}
        </Txt>
        {e.type === 'COMMISSION_REVERSAL' && e.note ? (
          <Txt variant="caption" tone="secondary" numberOfLines={2}>
            {e.note}
          </Txt>
        ) : null}
      </View>
      <Txt variant="bodyMedium" tone={credit ? 'success' : 'default'}>
        {credit ? '+' : '−'}
        {walletAmount(Math.abs(e.amount), display)}
      </Txt>
    </View>
  );
}

/** Balance and the full ledger by day, newest first, loaded 30 at a time. */
export default function WalletScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching, fetchNextPage, hasNextPage, isFetchingNextPage } = useWallet();
  const home = useHome();
  const first = data?.pages[0];
  const entries = data?.pages.flatMap((p) => p.entries) ?? [];
  const refresh = () => {
    void refetch();
    void home.refetch();
  };

  return (
    <Screen edges={['top']} refreshControl={<RefreshControl refreshing={isRefetching && !isFetchingNextPage} onRefresh={refresh} tintColor={colors.gold} />}>
      <View style={styles.head}>
        <Txt variant="title">Wallet</Txt>
      </View>
      {isLoading ? (
        <CardSkeleton rows={5} />
      ) : error || !first ? (
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load your wallet" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      ) : (
        <>
          <NegativeBalanceNotice balance={first.balance} />
          <Glass style={styles.balance}>
            <Txt variant="smallMedium" tone="gold">
              Balance
            </Txt>
            <Txt variant="figure" numberOfLines={1} adjustsFontSizeToFit>
              {walletAmount(first.balance, first.display)}
            </Txt>
            {first.display.walletDisplay === 'POINTS' ? (
              <Txt variant="caption" tone="muted">
                {first.display.pointsPerRupee} points = ₹1. Payouts are paid in rupees.
              </Txt>
            ) : null}
            {home.data ? (
              <View style={styles.status}>
                <PayoutStatus home={{ ...home.data, balance: first.balance }} />
              </View>
            ) : null}
            <Button label="Payout history" variant="secondary" compact onPress={() => router.push('/payouts')} style={styles.payoutBtn} />
          </Glass>
          {entries.length === 0 ? (
            <StateView
              icon="wallet-outline"
              title="No entries yet"
              message="Commission from your guests' bills lands here. Share your QR to get the first one."
              actionLabel="Show my QR"
              onAction={() => router.push('/my-qr')}
            />
          ) : (
            groupByDay(entries).map((g) => (
              <View key={g.day} style={styles.day}>
                <Txt variant="smallMedium" tone="secondary" style={styles.dayLabel} accessibilityRole="header">
                  {g.day}
                </Txt>
                <Group inset={52}>
                  {g.items.map((e) => (
                    <EntryRow key={e.id} entry={e} display={first.display} />
                  ))}
                </Group>
              </View>
            ))
          )}
          {hasNextPage ? <Button label="Load more" variant="ghost" onPress={() => fetchNextPage()} loading={isFetchingNextPage} /> : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.md, marginBottom: space.lg },
  balance: { padding: space.lg, marginBottom: space.lg },
  status: { marginTop: space.sm },
  payoutBtn: { alignSelf: 'flex-start', marginTop: space.md },
  day: { marginBottom: space.lg },
  dayLabel: { marginBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  flex: { flex: 1 },
});
