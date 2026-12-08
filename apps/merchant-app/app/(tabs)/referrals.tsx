import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Divider, ListSkeleton, Screen, Segmented, StateView, Txt } from '../../components/ui';
import { BillRow } from '../../components/BillRow';
import { useHome, useReferrals } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { rupees, shortDate, walletAmount } from '../../lib/format';
import { colors, space } from '../../theme/tokens';

type View_ = 'guests' | 'bills';

/** Guests this merchant referred (mobile masked) and every bill they paid. */
export default function ReferralsScreen() {
  const [tab, setTab] = useState<View_>('guests');
  const { data, isLoading, error, refetch, isRefetching } = useReferrals();
  const display = useHome().data?.display;

  return (
    <Screen refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
      <View style={styles.head}>
        <Txt variant="title">Referrals</Txt>
        <Txt variant="small" tone="secondary">
          A guest is yours from their first bill with your QR.
        </Txt>
      </View>
      <Segmented
        options={[
          { value: 'guests', label: `Guests${data ? ` (${data.guests.length})` : ''}` },
          { value: 'bills', label: `Bills${data ? ` (${data.bills.length})` : ''}` },
        ]}
        value={tab}
        onChange={setTab}
      />
      <View style={styles.list}>
        {isLoading ? (
          <ListSkeleton rows={5} />
        ) : error || !data ? (
          <StateView icon="cloud-offline-outline" tone="error" title="Could not load referrals" message={errorMessage(error)} actionLabel="Try again" onAction={() => refetch()} />
        ) : tab === 'guests' ? (
          data.guests.length === 0 ? (
            <StateView icon="people-outline" title="No guests yet" message="Share your QR with guests. They appear here after their first bill." />
          ) : (
            data.guests.map((g, i) => (
              <View key={g.id}>
                {i > 0 && <Divider inset={48} />}
                <View style={styles.row}>
                  <View style={styles.icon}>
                    <Ionicons name="person-outline" size={18} color={colors.gold} />
                  </View>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {g.name}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {g.mobile} · {g.bills} {g.bills === 1 ? 'bill' : 'bills'} · spent {rupees(g.totalSpent)}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {g.lastVisitAt ? `Last visit ${shortDate(g.lastVisitAt)}` : `Since ${shortDate(g.createdAt)}`}
                    </Txt>
                  </View>
                  <Txt variant="bodyMedium" tone="success">
                    {walletAmount(g.commission, display)}
                  </Txt>
                </View>
              </View>
            ))
          )
        ) : data.bills.length === 0 ? (
          <StateView icon="receipt-outline" title="No bills yet" message="Bills your guests pay at outlets appear here with your commission." />
        ) : (
          data.bills.map((b, i) => (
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
  head: { marginTop: space.md, marginBottom: space.lg, gap: space.xxs },
  list: { marginTop: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  icon: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.goldLine, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});
