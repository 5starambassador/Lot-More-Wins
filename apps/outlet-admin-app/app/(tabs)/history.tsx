import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { ApiClientError } from '@lotmorewins/api-client';
import type { BillHistoryRange, BillRecord, MerchantOutletBill, OutletHistoryFilter, OutletHistoryPage } from '@lotmorewins/types';
import * as Haptics from '../../lib/haptics';
import { Badge, Divider, ListSkeleton, Segmented, StatTile, StateView, Txt } from '../../components/ui';
import { BrandLogo } from '../../components/brand/Brand';
import apiClient, { describeError } from '../../lib/api';
import { formatDateTime, formatINR, formatINRCompact, formatTime, notificationBadge } from '../../lib/format';
import { canvasFill, colors, GUTTER, radius, space } from '../../theme/tokens';

const PAGE_SIZE = 20;

const FILTERS: { value: OutletHistoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'lmw', label: 'LMW' },
  { value: 'merchant', label: 'Merchant guests' },
];

const EMPTY: Record<OutletHistoryFilter, string> = {
  all: 'LMW bills and merchant guests’ bills completed at this outlet appear here.',
  lmw: 'Bills made with a partner, referral or redeem QR appear here.',
  merchant: 'Bills for guests sent by merchant partners appear here.',
};

/** A page of history; `lmwOnly` when the server is too old to list both programmes together. */
type Page = OutletHistoryPage & { lmwOnly?: boolean };

async function loadPage(page: number, range: BillHistoryRange, programme: OutletHistoryFilter): Promise<Page> {
  try {
    return (await apiClient.getOutletHistory({ page, limit: PAGE_SIZE, range, programme })).data;
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
    const res = await apiClient.getOutletTransactions(page, PAGE_SIZE, range);
    const s = res.meta.summary;
    return {
      rows: res.data.map((bill) => ({ kind: 'LMW', bill })),
      summary: {
        billCount: s?.billCount ?? res.meta.total,
        billAmount: s?.billAmount ?? 0,
        discountAmount: s?.discountAmount ?? 0,
        gstAmount: s?.gstAmount ?? 0,
        finalAmount: s?.finalAmount ?? 0,
      },
      meta: res.meta,
      lmwOnly: true,
    };
  }
}

const whenOf = (iso: string, range: BillHistoryRange) => (range === 'today' ? formatTime(iso) : formatDateTime(iso));

function Row({
  icon,
  label,
  onPress,
  dimmed,
  children,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  dimmed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.row, dimmed && styles.dimmed, pressed && { backgroundColor: colors.surfacePressed }]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color={colors.gold} />
      </View>
      {children}
    </Pressable>
  );
}

/** A merchant referral bill: the guest a merchant partner sent, and what they paid. */
function MerchantBillRow({ bill, range, onPress }: { bill: MerchantOutletBill; range: BillHistoryRange; onPress: () => void }) {
  const cancelled = !!bill.cancelledAt;
  return (
    <Row
      icon="storefront-outline"
      dimmed={cancelled}
      onPress={onPress}
      label={`Merchant guest bill ${bill.billNumber}, ${bill.guestName}, ${formatINR(bill.finalAmount)}${cancelled ? ', cancelled' : ''}`}
    >
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {bill.guestName}
        </Txt>
        <Txt variant="small" tone="secondary" numberOfLines={1}>
          Sent by {bill.merchantName} · {whenOf(bill.createdAt, range)}
        </Txt>
        <View style={styles.badges}>
          <Badge label="Merchant guest" tone="gold" />
          {cancelled && <Badge label="Cancelled" tone="danger" />}
          {bill.gstAmount > 0 && <Badge label={`GST ${formatINR(bill.gstAmount)}`} tone="muted" />}
        </View>
      </View>
      <View style={styles.amounts}>
        <Txt variant="bodyMedium" style={cancelled && styles.struck}>
          {formatINR(bill.finalAmount)}
        </Txt>
        {bill.discountAmount > 0 && (
          <Txt variant="caption" tone={cancelled ? 'muted' : 'success'}>
            −{formatINR(bill.discountAmount)}
          </Txt>
        )}
      </View>
    </Row>
  );
}

function BillRow({ bill, range, onPress }: { bill: BillRecord; range: BillHistoryRange; onPress: () => void }) {
  const isReferral = bill.transactionType === 'REFERRAL';
  const isRedeem = bill.transactionType === 'WALLET_REDEEM';
  const partner = bill.partner ?? bill.referrerPartner;
  const buyer = isReferral ? bill.customer?.name ?? 'Customer' : partner?.name ?? 'Partner';
  const message = notificationBadge(bill.notification);

  return (
    <Row
      icon={isReferral ? 'people-outline' : isRedeem ? 'wallet-outline' : 'person-outline'}
      onPress={onPress}
      label={`LMW bill ${bill.billNumber}, ${buyer}, ${formatINR(bill.finalAmount)}`}
    >
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {buyer}
        </Txt>
        <Txt variant="small" tone="secondary" numberOfLines={1}>
          {isReferral ? `Referred by ${partner?.name ?? '—'}` : isRedeem ? 'Wallet redeem' : 'Partner discount'} · {whenOf(bill.createdAt, range)}
        </Txt>
        <View style={styles.badges}>
          <Badge label="LMW" tone="muted" />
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
    </Row>
  );
}

/** Every bill of this outlet, both programmes together; the chips narrow it to one. */
export default function HistoryScreen() {
  const router = useRouter();
  const [range, setRange] = useState<BillHistoryRange>('today');
  const [filter, setFilter] = useState<OutletHistoryFilter>('all');

  const query = useInfiniteQuery({
    queryKey: ['transactions', 'history', filter, range],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => loadPage(pageParam, range, filter),
    getNextPageParam: (last) => (last.meta.hasNextPage ? last.meta.page + 1 : undefined),
  });

  const rows = query.data?.pages.flatMap((p) => p.rows) ?? [];
  const first = query.data?.pages[0];
  // The tiles keep their place while another filter loads, so the list does not jump.
  const summary = first?.summary;
  const figure = (show: (s: NonNullable<typeof summary>) => string) => (summary ? show(summary) : '–');

  const header = (
    <View>
      <View style={styles.header}>
        <Txt variant="title">Billing history</Txt>
        <BrandLogo size={36} />
      </View>
      <Segmented
        value={range}
        onChange={setRange}
        options={[
          { value: 'today', label: 'Today' },
          { value: 'all', label: 'All time' },
        ]}
      />
      {!first?.lmwOnly && (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Show bills from">
          {FILTERS.map((f) => {
            const active = f.value === filter;
            return (
              <Pressable
                key={f.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => {
                  if (!active) Haptics.selectionAsync();
                  setFilter(f.value);
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Txt variant="smallMedium" style={{ color: active ? colors.textOnGold : colors.textSecondary }}>
                  {f.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      )}
      {(summary || query.isLoading) && (
        <Animated.View entering={FadeIn.duration(300)} style={styles.summary}>
          <View style={styles.tiles}>
            <StatTile label="Bills" value={figure((s) => String(s.billCount))} />
            <StatTile label="Collected" value={figure((s) => formatINRCompact(s.finalAmount))} />
          </View>
          <View style={styles.tiles}>
            <StatTile label="Discount given" value={figure((s) => formatINRCompact(s.discountAmount))} />
            {summary && summary.gstAmount > 0 && <StatTile label="GST collected" value={formatINRCompact(summary.gstAmount)} />}
          </View>
        </Animated.View>
      )}
      <Txt variant="overline" tone="gold" style={styles.listLabel}>
        {range === 'today' ? 'Today' : 'All time'}
        {filter === 'all' ? '' : filter === 'lmw' ? ' · LMW' : ' · Merchant guests'}
      </Txt>
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <FlatList
        contentContainerStyle={styles.content}
        data={rows}
        keyExtractor={(r) => r.bill.id}
        renderItem={({ item }) =>
          item.kind === 'MERCHANT' ? (
            <MerchantBillRow
              bill={item.bill}
              range={range}
              onPress={() => router.push({ pathname: '/merchant-bill/[id]', params: { id: item.bill.id } })}
            />
          ) : (
            <BillRow bill={item.bill} range={range} onPress={() => router.push({ pathname: '/bill/[id]', params: { id: item.bill.id } })} />
          )
        }
        ItemSeparatorComponent={() => <Divider inset={40 + space.md} />}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => query.refetch()}
            tintColor={colors.gold}
          />
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
        }}
        ListHeaderComponent={header}
        ListFooterComponent={query.isFetchingNextPage ? <ActivityIndicator color={colors.gold} style={{ paddingVertical: space.md }} /> : null}
        ListEmptyComponent={
          query.isLoading ? (
            <ListSkeleton rows={4} />
          ) : query.isError ? (
            <StateView
              tone="error"
              icon="cloud-offline-outline"
              title="Couldn’t load billing history"
              message={describeError(query.error)}
              actionLabel="Try again"
              onAction={() => query.refetch()}
            />
          ) : (
            <StateView icon="receipt-outline" title={range === 'today' ? 'No bills today yet' : 'No bills yet'} message={EMPTY[filter]} />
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.md },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  summary: { marginTop: space.lg, gap: space.sm },
  tiles: { flexDirection: 'row', gap: space.sm },
  listLabel: { marginTop: space.xl, marginBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    paddingVertical: space.md,
  },
  dimmed: { opacity: 0.6 },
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
  struck: { textDecorationLine: 'line-through' },
});
