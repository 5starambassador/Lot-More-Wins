import { ComponentProps } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { MerchantWalletEntryItem, MerchantWalletEntryType } from '@lotmorewins/types';
import { Button, Divider, Glass, ListSkeleton, Screen, SectionLabel, StateView, Txt } from '../../components/ui';
import { useWallet } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { dateTime, walletAmount } from '../../lib/format';
import { colors, space } from '../../theme/tokens';

const LABELS: Record<MerchantWalletEntryType, { title: string; icon: ComponentProps<typeof Ionicons>['name'] }> = {
  COMMISSION: { title: 'Referral commission', icon: 'receipt-outline' },
  PAYOUT: { title: 'UPI payout', icon: 'arrow-up-circle-outline' },
  ADJUSTMENT: { title: 'Adjustment', icon: 'construct-outline' },
  LEGACY_WELCOME_BONUS: { title: 'Welcome bonus (HOPE Hub)', icon: 'gift-outline' },
  LEGACY_TIER_REWARD: { title: 'Tier reward (HOPE Hub)', icon: 'trophy-outline' },
};

function detail(e: MerchantWalletEntryItem): string {
  if (e.type === 'COMMISSION') return [e.guestName, e.outletName].filter(Boolean).join(' · ') || e.billNumber || '';
  if (e.type === 'PAYOUT') return e.payoutNumber ?? '';
  return e.note ?? '';
}

/** Balance and the full ledger, newest first, loaded 30 at a time. */
export default function WalletScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching, fetchNextPage, hasNextPage, isFetchingNextPage } = useWallet();
  const first = data?.pages[0];
  const entries = data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <Screen refreshControl={<RefreshControl refreshing={isRefetching && !isFetchingNextPage} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
      <View style={styles.head}>
        <Txt variant="title">Wallet</Txt>
      </View>
      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : error || !first ? (
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load your wallet" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      ) : (
        <>
          <Glass style={styles.balance}>
            <Txt variant="overline" tone="gold">
              Balance
            </Txt>
            <Txt variant="figure">{walletAmount(first.balance, first.display)}</Txt>
            {first.display.walletDisplay === 'POINTS' ? (
              <Txt variant="caption" tone="muted">
                {first.display.pointsPerRupee} points = ₹1. Payouts are paid in rupees.
              </Txt>
            ) : null}
            <Button label="Payout history" variant="secondary" compact onPress={() => router.push('/payouts')} style={styles.payoutBtn} />
          </Glass>
          <SectionLabel label="History" />
          {entries.length === 0 ? (
            <StateView icon="wallet-outline" title="Nothing here yet" message="Commission from your guests' bills will show here." />
          ) : (
            entries.map((e, i) => {
              const credit = e.amount >= 0;
              // A failed or cancelled payout (or its unpaid part) comes back as a positive PAYOUT entry.
              const meta = e.type === 'PAYOUT' && credit ? { title: 'Payout returned to wallet', icon: 'arrow-down-circle-outline' as const } : LABELS[e.type];
              return (
                <View key={e.id}>
                  {i > 0 && <Divider inset={48} />}
                  <View style={styles.row}>
                    <View style={styles.icon}>
                      <Ionicons name={meta.icon} size={18} color={colors.gold} />
                    </View>
                    <View style={styles.flex}>
                      <Txt variant="bodyMedium">{meta.title}</Txt>
                      {detail(e) ? (
                        <Txt variant="caption" tone="secondary" numberOfLines={1}>
                          {detail(e)}
                        </Txt>
                      ) : null}
                      <Txt variant="caption" tone="muted">
                        {dateTime(e.createdAt)}
                      </Txt>
                    </View>
                    <Txt variant="bodyMedium" tone={credit ? 'success' : 'default'}>
                      {credit ? '+' : '−'}
                      {walletAmount(Math.abs(e.amount), first.display)}
                    </Txt>
                  </View>
                </View>
              );
            })
          )}
          {hasNextPage ? <Button label="Load more" variant="ghost" onPress={() => fetchNextPage()} loading={isFetchingNextPage} /> : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.md, marginBottom: space.lg },
  balance: { padding: space.lg, gap: space.xs, marginBottom: space.xl },
  payoutBtn: { alignSelf: 'flex-start', marginTop: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  icon: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.goldLine, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});
