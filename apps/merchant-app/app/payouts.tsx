import { RefreshControl, StyleSheet, View } from 'react-native';
import type { MerchantPayoutStatus } from '@lotmorewins/types';
import { Badge, Divider, ListSkeleton, Notice, Screen, StateView, TopBar, Txt } from '../components/ui';
import { usePayouts } from '../lib/queries';
import { errorMessage } from '../lib/api';
import { rupees, shortDate, WEEKDAYS } from '../lib/format';
import { colors, space } from '../theme/tokens';

const STATUS: Record<MerchantPayoutStatus, { label: string; tone: 'gold' | 'muted' | 'success' }> = {
  PENDING: { label: 'Processing', tone: 'gold' },
  PAID: { label: 'Paid', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'muted' },
  CANCELLED: { label: 'Cancelled', tone: 'muted' },
};

/** Weekly UPI payouts: always shown in rupees. */
export default function PayoutsScreen() {
  const { data, isLoading, error, refetch, isRefetching } = usePayouts();
  return (
    <Screen refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
      <TopBar title="Payouts" />
      {isLoading ? (
        <ListSkeleton rows={4} />
      ) : error || !data ? (
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load payouts" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      ) : (
        <>
          <Notice
            tone="info"
            message={
              data.payout.enabled
                ? `Every ${WEEKDAYS[data.payout.weekday] ?? 'week'}, a balance of ${rupees(data.payout.minimum)} or more is paid to your UPI ID.`
                : 'Weekly payouts are paused for now. Your balance stays safe in your wallet.'
            }
          />
          <View style={styles.list}>
            {data.payouts.length === 0 ? (
              <StateView icon="cash-outline" title="No payouts yet" message="Your first payout appears here once your balance reaches the minimum." />
            ) : (
              data.payouts.map((p, i) => (
                <View key={p.id}>
                  {i > 0 && <Divider />}
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      <Txt variant="bodyMedium">{rupees(p.amount)}</Txt>
                      <Txt variant="caption" tone="muted">
                        {p.payoutNumber} · to {p.upiId}
                      </Txt>
                      <Txt variant="caption" tone="muted">
                        {p.paidOn ? `Paid ${shortDate(p.paidOn)}` : `Requested ${shortDate(p.requestedAt)}`}
                        {p.upiTxnRef ? ` · Ref ${p.upiTxnRef}` : ''}
                      </Txt>
                      {p.failureNote ? (
                        <Txt variant="caption" tone="danger">
                          {p.failureNote}
                        </Txt>
                      ) : null}
                    </View>
                    <Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />
                  </View>
                </View>
              ))
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  flex: { flex: 1, gap: 2 },
});
