import { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Group, Initials, ListSkeleton, Screen, Segmented, StatRow, StateView, Txt } from '../../components/ui';
import { BillRow } from '../../components/BillRow';
import { useHome, useReferrals } from '../../lib/queries';
import { errorMessage } from '../../lib/api';
import { groupByDay, rupees, shortDate, walletAmount } from '../../lib/format';
import { colors, space } from '../../theme/tokens';

type Tab = 'guests' | 'bills';

/** Guests this merchant referred (mobile masked) and every bill they paid, by day. */
export default function ReferralsScreen() {
  const router = useRouter();
  const { tab: wanted } = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(wanted === 'bills' ? 'bills' : 'guests');
  const { data, isLoading, error, refetch, isRefetching } = useReferrals();
  const home = useHome().data;
  const display = home?.display;

  // "See all" on Home opens the bills, even when this tab is already mounted.
  useEffect(() => {
    if (wanted !== 'bills') return;
    setTab('bills');
    router.setParams({ tab: undefined });
  }, [wanted, router]);

  return (
    <Screen edges={['top']} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.gold} />}>
      <View style={styles.head}>
        <Txt variant="title">Referrals</Txt>
        <Txt variant="small" tone="secondary">
          A guest is yours from their first bill with your QR.
        </Txt>
      </View>
      {home ? (
        <View style={styles.stats}>
          <StatRow
            items={[
              { label: 'Guests', value: String(home.totals.guests) },
              { label: 'Guest bills', value: rupees(home.totals.sales) },
              { label: 'Earned', value: walletAmount(home.totals.commission, display) },
            ]}
          />
        </View>
      ) : null}
      <Segmented
        options={[
          { value: 'guests', label: 'Guests' },
          { value: 'bills', label: 'Bills' },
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
            <StateView
              icon="people-outline"
              title="No guests yet"
              message="Share your QR with guests. They appear here after their first bill."
              actionLabel="Show my QR"
              onAction={() => router.push('/my-qr')}
            />
          ) : (
            <Group inset={52}>
              {data.guests.map((g) => (
                <View key={g.id} style={styles.row}>
                  <Initials name={g.name} />
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {g.name}
                    </Txt>
                    <Txt variant="caption" tone="muted" numberOfLines={1}>
                      {g.mobile}
                    </Txt>
                    <Txt variant="caption" tone="muted" numberOfLines={1}>
                      {g.lastVisitAt ? `Last visit ${shortDate(g.lastVisitAt)}` : `Since ${shortDate(g.createdAt)}`}
                    </Txt>
                  </View>
                  <View style={styles.amounts}>
                    <Txt variant="bodyMedium" tone="success">
                      +{walletAmount(g.commission, display)}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {g.bills} {g.bills === 1 ? 'bill' : 'bills'} · {rupees(g.totalSpent)}
                    </Txt>
                  </View>
                </View>
              ))}
            </Group>
          )
        ) : data.bills.length === 0 ? (
          <StateView icon="receipt-outline" title="No bills yet" message="Bills your guests pay at outlets appear here with your commission." />
        ) : (
          groupByDay(data.bills).map((g) => (
            <View key={g.day} style={styles.day}>
              <Txt variant="smallMedium" tone="secondary" style={styles.dayLabel} accessibilityRole="header">
                {g.day}
              </Txt>
              <Group inset={52}>
                {g.items.map((b) => (
                  <BillRow key={b.id} bill={b} display={display} underDay />
                ))}
              </Group>
            </View>
          ))
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: space.md, marginBottom: space.lg, gap: space.xxs },
  stats: { marginBottom: space.md },
  list: { marginTop: space.lg },
  day: { marginBottom: space.lg },
  dayLabel: { marginBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  amounts: { alignItems: 'flex-end' },
  flex: { flex: 1 },
});
