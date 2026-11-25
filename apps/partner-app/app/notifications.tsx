import { useEffect, useMemo, type ComponentProps } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import type { PartnerNotification, PartnerNotificationType } from '@lotmorewins/types';
import apiClient from '../lib/api';
import { Divider, ListSkeleton, StateView, TopBar, Txt } from '../components/ui';
import { describeError, useNotifications } from '../lib/queries';
import { formatDate, formatRelative } from '../lib/format';
import { canvasFill, colors, GUTTER, space } from '../theme/tokens';

type IconName = ComponentProps<typeof Ionicons>['name'];

const ICONS: Record<PartnerNotificationType, IconName> = {
  PURCHASE_POINTS: 'bag-handle-outline',
  REFERRAL_POINTS: 'people-outline',
  POINTS_CLAIMED: 'diamond-outline',
  POINTS_REDEEMED: 'arrow-up-outline',
  REFERRAL_REWARD: 'trophy-outline',
  BILL_RECEIPT: 'receipt-outline',
  CASH_REWARD: 'cash-outline',
  PAYOUT_REQUESTED: 'time-outline',
  PAYOUT_PAID: 'checkmark-done-outline',
  PAYOUT_FAILED: 'alert-circle-outline',
  WALLET_TRANSFER_IN: 'arrow-down-outline',
  WALLET_TRANSFER_OUT: 'paper-plane-outline',
  OFFER: 'gift-outline',
};

/** Notifications about the wallet (receipts, rewards, payouts) open the Wallet page. */
const OPENS_WALLET: ReadonlySet<PartnerNotificationType> = new Set([
  'PURCHASE_POINTS',
  'REFERRAL_POINTS',
  'POINTS_CLAIMED',
  'POINTS_REDEEMED',
  'BILL_RECEIPT',
  'CASH_REWARD',
  'PAYOUT_REQUESTED',
  'PAYOUT_PAID',
  'PAYOUT_FAILED',
  'WALLET_TRANSFER_IN',
  'WALLET_TRANSFER_OUT',
]);

function NotificationRow({ item, onOpen }: { item: PartnerNotification; onOpen: (item: PartnerNotification) => void }) {
  // Offers open their full message; wallet notifications open the Wallet page.
  const opensPage = item.type === 'OFFER';
  const opensWallet = opensPage || OPENS_WALLET.has(item.type);
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && opensWallet && styles.pressed]}
      disabled={!opensWallet}
      onPress={() => onOpen(item)}
      accessibilityRole={opensWallet ? 'button' : undefined}
      accessibilityLabel={`${item.title}. ${item.body}`}
      accessibilityHint={opensPage ? 'Opens the full message' : opensWallet ? 'Opens your wallet' : undefined}
    >
      <View style={[styles.icon, !item.read && styles.iconUnread]}>
        <Ionicons name={ICONS[item.type] ?? 'notifications-outline'} size={18} color={colors.gold} />
      </View>
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <Txt variant="bodyMedium" style={styles.flex} numberOfLines={1}>
            {item.title}
          </Txt>
          {!item.read ? <View style={styles.unreadDot} /> : null}
        </View>
        <Txt variant="small" tone="secondary">
          {item.body}
        </Txt>
        <View style={styles.meta}>
          <Txt variant="caption" tone="muted">
            {formatRelative(item.createdAt)}
          </Txt>
          {item.expiresAt ? (
            <View style={styles.validity}>
              <Ionicons name="time-outline" size={12} color={colors.gold} />
              <Txt variant="caption" tone="gold">
                Valid till {formatDate(item.expiresAt)}
              </Txt>
            </View>
          ) : null}
        </View>
      </View>
      {opensWallet ? <Ionicons name="chevron-forward" size={16} color={colors.textMuted} style={styles.chevron} /> : null}
    </Pressable>
  );
}

/** Everything that changed the partner's wallet: their own purchases, their referred customers' purchases, redemptions. */
export default function NotificationsScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const notifications = useNotifications();
  const items = useMemo(() => notifications.data?.pages.flatMap((page) => page.notifications) ?? [], [notifications.data]);
  const unread = notifications.data?.pages[0]?.unread ?? 0;

  // Opening the page marks everything as read; the rows keep their unread marker until the next refresh.
  useEffect(() => {
    if (unread === 0) return;
    apiClient
      .markPartnerNotificationsRead()
      .then(() => queryClient.invalidateQueries({ queryKey: ['home'] }))
      .catch(() => {});
  }, [unread, queryClient]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
      <TopBar title="Notifications" />
      {notifications.isLoading ? (
        <View style={styles.pad}>
          <ListSkeleton rows={6} />
        </View>
      ) : notifications.isError ? (
        <StateView
          tone="error"
          icon="cloud-offline-outline"
          title="Couldn’t load notifications"
          message={describeError(notifications.error)}
          actionLabel="Try again"
          onAction={() => notifications.refetch()}
        />
      ) : (
        <FlatList
          data={items}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (notifications.hasNextPage && !notifications.isFetchingNextPage) notifications.fetchNextPage();
          }}
          ListFooterComponent={notifications.isFetchingNextPage ? <ActivityIndicator color={colors.gold} style={styles.more} /> : undefined}
          keyExtractor={(n) => n.id}
          contentContainerStyle={[styles.pad, styles.grow]}
          renderItem={({ item }) => (
            <NotificationRow
              item={item}
              onOpen={(n) =>
                n.type === 'OFFER' ? router.push({ pathname: '/notification/[id]', params: { id: n.id } }) : router.navigate('/wallet')
              }
            />
          )}
          ItemSeparatorComponent={() => <Divider inset={40 + space.md} />}
          refreshControl={
            <RefreshControl
              refreshing={notifications.isRefetching && !notifications.isFetchingNextPage}
              onRefresh={() => void notifications.refetch()}
              tintColor={colors.gold}
            />
          }
          ListEmptyComponent={
            <StateView
              icon="notifications-outline"
              title="No notifications yet"
              message="Points you earn from your purchases and from your referred customers’ purchases will show up here."
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, ...canvasFill },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  more: { paddingVertical: space.lg },
  pad: { paddingHorizontal: GUTTER, paddingBottom: space.xl },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  pressed: { opacity: 0.6 },
  chevron: { alignSelf: 'center' },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconUnread: { borderColor: colors.gold, backgroundColor: colors.goldSoft },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, marginTop: 2 },
  validity: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
