import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type { BillHistoryRange, BillRecord, MerchantOutletBill } from '@lotmorewins/types';
import * as Haptics from '../../lib/haptics';
import { Badge, Divider, ListSkeleton, Segmented, StatTile, StateView, Txt } from '../../components/ui';
import { BrandLogo } from '../../components/brand/Brand';
import apiClient, { describeError } from '../../lib/api';
import { formatDateTime, formatINR, formatINRCompact, formatTime, notificationBadge } from '../../lib/format';
import { canvasFill, colors, GUTTER, space } from '../../theme/tokens';

const PAGE_SIZE = 20;

type Kind = 'lmw' | 'merchant';

/** A merchant referral bill: the guest a merchant partner sent, and what they paid. */
function MerchantBillRow({ bill, range }: { bill: MerchantOutletBill; range: BillHistoryRange }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`Bill ${bill.billNumber}, ${bill.guestName}, ${formatINR(bill.finalAmount)}`}>
      <View style={styles.rowIcon}>
        <Ionicons name="storefront-outline" size={18} color={colors.gold} />
      </View>
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {bill.guestName}
        </Txt>
        <Txt variant="small" tone="secondary" numberOfLines={1}>
          Referred by {bill.merchantName} · {range === 'today' ? formatTime(bill.createdAt) : formatDateTime(bill.createdAt)}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {bill.billNumber} · +91 {bill.guestMobile}
        </Txt>
      </View>
      <View style={styles.amounts}>
        <Txt variant="bodyMedium">{formatINR(bill.finalAmount)}</Txt>
        <Txt variant="caption" tone="success">
          −{formatINR(bill.discountAmount)}
        </Txt>
      </View>
    </View>
  );
}

function BillRow({ bill, range, onPress }: { bill: BillRecord; range: BillHistoryRange; onPress: () => void }) {
  const isReferral = bill.transactionType === 'REFERRAL';
  const isRedeem = bill.transactionType === 'WALLET_REDEEM';
  const partner = bill.partner ?? bill.referrerPartner;
  const buyer = isReferral ? bill.customer?.name ?? 'Customer' : partner?.name ?? 'Partner';
  const message = notificationBadge(bill.notification);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Bill ${bill.billNumber}, ${buyer}, ${formatINR(bill.finalAmount)}`}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfacePressed }]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={isReferral ? 'people-outline' : isRedeem ? 'wallet-outline' : 'person-outline'} size={18} color={colors.gold} />
      </View>
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {buyer}
        </Txt>
        <Txt variant="small" tone="secondary" numberOfLines={1}>
          {isReferral ? `Referred by ${partner?.name ?? '—'}` : isRedeem ? 'Wallet redeem' : 'Partner discount'} ·{' '}
          {range === 'today' ? formatTime(bill.createdAt) : formatDateTime(bill.createdAt)}
        </Txt>
        <View style={styles.badges}>
          {bill.couponCode && <Badge label={`Coupon · ${bill.couponCode}`} tone="gold" />}
          {bill.isFirstTime && !isReferral && <Badge label="First-time bonus" />}
          {bill.gstAmount > 0 && <Badge label={`GST ${formatINR(bill.gstAmount)}`} tone="muted" />}
          <Badge label={message.label} tone={message.tone} />
        </View>
      </View>
      <View style={styles.amounts}>
        <Txt variant="bodyMedium">{formatINR(bill.finalAmount)}</Txt>
        <Txt variant="caption" tone="success">
          −{formatINR(isRedeem ? bill.walletRedeemAmount : bill.discountAmount)}
        </Txt>
      </View>
    </Pressable>
  );
}

export default function HistoryScreen() {
  const router = useRouter();
  const [range, setRange] = useState<BillHistoryRange>('today');
  const [kind, setKind] = useState<Kind>('lmw');

  // The Merchant bills switch shows only at outlets that have merchant referral bills; older
  // servers without the endpoint simply never show it.
  const merchantProbe = useQuery({
    queryKey: ['merchant-bills', 'probe'],
    queryFn: () => apiClient.listMerchantBillsForOutlet({ page: 1, limit: 1, range: 'all' }),
    retry: false,
    staleTime: 60_000,
  });
  const hasMerchant = (merchantProbe.data?.data.meta.total ?? 0) > 0;
  const showMerchant = hasMerchant && kind === 'merchant';

  const merchantQuery = useInfiniteQuery({
    queryKey: ['merchant-bills', range],
    initialPageParam: 1,
    enabled: showMerchant,
    queryFn: ({ pageParam }) => apiClient.listMerchantBillsForOutlet({ page: pageParam, limit: PAGE_SIZE, range }),
    getNextPageParam: (last) => (last.data.meta.page < last.data.meta.totalPages ? last.data.meta.page + 1 : undefined),
  });
  const merchantBills = merchantQuery.data?.pages.flatMap((p) => p.data.bills) ?? [];
  const merchantTotals = merchantQuery.data?.pages[0]?.data.totals;

  const query = useInfiniteQuery({
    queryKey: ['transactions', range],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => apiClient.getOutletTransactions(pageParam, PAGE_SIZE, range),
    getNextPageParam: (last) => (last.meta.hasNextPage ? last.meta.page + 1 : undefined),
  });

  const bills = query.data?.pages.flatMap((p) => p.data) ?? [];
  const summary = query.data?.pages[0]?.meta.summary;

  /** The list on screen: LMW bills or merchant referral bills. */
  const active = {
    isRefetching: showMerchant ? merchantQuery.isRefetching : query.isRefetching,
    isFetchingNextPage: showMerchant ? merchantQuery.isFetchingNextPage : query.isFetchingNextPage,
    hasNextPage: showMerchant ? merchantQuery.hasNextPage : query.hasNextPage,
    isLoading: showMerchant ? merchantQuery.isLoading : query.isLoading,
    isError: showMerchant ? merchantQuery.isError : query.isError,
    error: showMerchant ? merchantQuery.error : query.error,
    refetch: () => {
      merchantProbe.refetch();
      return showMerchant ? merchantQuery.refetch() : query.refetch();
    },
    fetchNextPage: () => (showMerchant ? merchantQuery.fetchNextPage() : query.fetchNextPage()),
  };

  const header = (
    <View>
      <View style={styles.header}>
        <Txt variant="title">Billing history</Txt>
        <BrandLogo size={36} />
      </View>
      {hasMerchant && (
        <View style={styles.kind}>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: 'lmw', label: 'LMW bills' },
              { value: 'merchant', label: 'Merchant bills' },
            ]}
          />
        </View>
      )}
      <Segmented
        value={range}
        onChange={setRange}
        options={[
          { value: 'today', label: 'Today' },
          { value: 'all', label: 'All bills' },
        ]}
      />
      {showMerchant && merchantTotals && (
        <Animated.View entering={FadeIn.duration(300)} style={styles.summary}>
          <View style={styles.tiles}>
            <StatTile label="Bills" value={String(merchantTotals.bills)} />
            <StatTile label="Collected" value={formatINRCompact(merchantTotals.finalAmount)} />
          </View>
          <View style={styles.tiles}>
            <StatTile label="Merchant discount" value={formatINRCompact(merchantTotals.discountAmount)} />
          </View>
        </Animated.View>
      )}
      {!showMerchant && summary && (
        <Animated.View entering={FadeIn.duration(300)} style={styles.summary}>
          <View style={styles.tiles}>
            <StatTile label="Bills" value={String(summary.billCount)} />
            <StatTile label="Collected" value={formatINRCompact(summary.finalAmount)} />
          </View>
          <View style={styles.tiles}>
            <StatTile label="Discount given" value={formatINRCompact(summary.discountAmount)} />
            {summary.gstAmount > 0 && <StatTile label="GST collected" value={formatINRCompact(summary.gstAmount)} />}
          </View>
        </Animated.View>
      )}
      <Txt variant="overline" tone="gold" style={styles.listLabel}>
        {showMerchant ? (range === 'today' ? "Today's merchant bills" : 'All merchant bills') : range === 'today' ? "Today's bills" : 'All bills'}
      </Txt>
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <FlatList<BillRecord | MerchantOutletBill>
        contentContainerStyle={styles.content}
        data={showMerchant ? merchantBills : bills}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) =>
          showMerchant ? (
            <MerchantBillRow bill={item as MerchantOutletBill} range={range} />
          ) : (
            <BillRow bill={item as BillRecord} range={range} onPress={() => router.push({ pathname: '/bill/[id]', params: { id: item.id } })} />
          )
        }
        ItemSeparatorComponent={() => <Divider inset={40 + space.md} />}
        refreshControl={
          <RefreshControl refreshing={active.isRefetching && !active.isFetchingNextPage} onRefresh={() => active.refetch()} tintColor={colors.gold} />
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (active.hasNextPage && !active.isFetchingNextPage) active.fetchNextPage();
        }}
        ListHeaderComponent={header}
        ListFooterComponent={active.isFetchingNextPage ? <ActivityIndicator color={colors.gold} style={{ paddingVertical: space.md }} /> : null}
        ListEmptyComponent={
          active.isLoading ? (
            <ListSkeleton rows={4} />
          ) : active.isError ? (
            <StateView
              tone="error"
              icon="cloud-offline-outline"
              title="Couldn’t load billing history"
              message={describeError(active.error)}
              actionLabel="Try again"
              onAction={() => active.refetch()}
            />
          ) : (
            <StateView
              icon="receipt-outline"
              title={range === 'today' ? 'No bills today yet' : 'No bills yet'}
              message={showMerchant ? 'Bills for guests sent by merchant partners appear here.' : 'Bills completed at this outlet appear here.'}
            />
          )
        }
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, ...canvasFill },
  content: { paddingHorizontal: GUTTER, paddingBottom: space.xl, flexGrow: 1 },
  flex: { flex: 1, gap: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.lg,
    marginBottom: space.lg,
  },
  kind: { marginBottom: space.sm },
  summary: { marginTop: space.lg, gap: space.sm },
  tiles: { flexDirection: 'row', gap: space.sm },
  listLabel: { marginTop: space.xl, marginBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    paddingVertical: space.md,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.goldLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  amounts: { alignItems: 'flex-end' },
});
