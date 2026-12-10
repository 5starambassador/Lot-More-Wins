import { RefreshControl, StyleSheet, View } from 'react-native';
import type { MerchantPayoutItem, MerchantPayoutStatus } from '@lotmorewins/types';
import { Badge, CardSkeleton, Glass, Group, Notice, Screen, SectionLabel, StateView, TopBar, Txt, type BadgeTone } from '../components/ui';
import { PayoutStatus } from '../components/PayoutStatus';
import { useHome, usePayouts } from '../lib/queries';
import { errorMessage } from '../lib/api';
import { rupees, shortDate } from '../lib/format';
import { colors, space } from '../theme/tokens';

const STATUS: Record<MerchantPayoutStatus, { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'On its way', tone: 'gold' },
  PAID: { label: 'Paid', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'muted' },
};

function PayoutRow({ payout: p }: { payout: MerchantPayoutItem }) {
  const paid = p.paidAmount ?? p.amount;
  const part = p.status === 'PAID' && paid < p.amount;
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Txt variant="heading">{rupees(p.status === 'PAID' ? paid : p.amount)}</Txt>
        <Txt variant="caption" tone="secondary">
          {p.paidOn ? `Paid ${shortDate(p.paidOn)}` : `Requested ${shortDate(p.requestedAt)}`} to {p.upiId}
        </Txt>
        <Txt variant="caption" tone="muted" selectable>
          {p.payoutNumber}
          {p.upiTxnRef ? ` · UPI ref ${p.upiTxnRef}` : ''}
        </Txt>
        {part ? (
          <Txt variant="caption" tone="gold">
            Part payment of {rupees(p.amount)}; {rupees(p.amount - paid)} went back to your wallet.
          </Txt>
        ) : null}
        {p.failureNote && p.status !== 'PAID' ? (
          <Txt variant="caption" tone="danger">
            {p.failureNote}
          </Txt>
        ) : null}
        {p.status === 'FAILED' || p.status === 'CANCELLED' ? (
          <Txt variant="caption" tone="muted">
            The amount is back in your wallet.
          </Txt>
        ) : null}
      </View>
      <Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />
    </View>
  );
}

/** Weekly UPI payouts: always shown in rupees. */
export default function PayoutsScreen() {
  const { data, isLoading, error, refetch, isRefetching } = usePayouts();
  const home = useHome();
  const refresh = () => {
    void refetch();
    void home.refetch();
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refresh} tintColor={colors.gold} />}>
      <TopBar title="Payouts" />
      {isLoading ? (
        <CardSkeleton rows={4} />
      ) : error || !data ? (
        <StateView icon="cloud-offline-outline" tone="error" title="Could not load payouts" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
      ) : (
        <View style={styles.body}>
          {home.data ? (
            <Glass style={styles.next}>
              <Txt variant="smallMedium" tone="gold">
                Next payout
              </Txt>
              <Txt variant="figure" numberOfLines={1} adjustsFontSizeToFit>
                {rupees(home.data.balance)}
              </Txt>
              <View style={styles.status}>
                <PayoutStatus home={{ ...home.data, payout: data.payout, payoutHoldUntil: data.payoutHoldUntil }} />
              </View>
            </Glass>
          ) : !data.payout.enabled ? (
            <Notice tone="info" message="Weekly payouts are paused for now. Your balance stays safe in your wallet." />
          ) : null}
          <SectionLabel label="History" />
          {data.payouts.length === 0 ? (
            <StateView icon="cash-outline" title="No payouts yet" message="Your first payout appears here once your balance reaches the minimum." />
          ) : (
            <Group>
              {data.payouts.map((p) => (
                <PayoutRow key={p.id} payout={p} />
              ))}
            </Group>
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: space.md },
  next: { padding: space.lg, marginBottom: space.xl },
  status: { marginTop: space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.md },
  flex: { flex: 1, gap: 2 },
});
