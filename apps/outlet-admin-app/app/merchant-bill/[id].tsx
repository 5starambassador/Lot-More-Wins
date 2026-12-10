import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useQuery } from '@tanstack/react-query';
import { Badge, FullScreenLoader, InfoRow, Notice, Panel, Screen, SectionLabel, StateView, TopBar, Txt } from '../../components/ui';
import { MerchantBreakdown } from '../../components/scan/MerchantBillStep';
import apiClient, { describeError } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { space } from '../../theme/tokens';

/** One merchant guest's bill, opened from Billing history. */
export default function MerchantBillDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['merchant-bill', id], queryFn: async () => (await apiClient.getMerchantBillForOutlet(id)).data, enabled: !!id });

  if (query.isLoading) return <FullScreenLoader />;

  if (query.isError || !query.data) {
    return (
      <Screen>
        <TopBar title="Bill details" />
        <StateView
          tone="error"
          icon="alert-circle-outline"
          title="Couldn’t load this bill"
          message={describeError(query.error)}
          actionLabel="Try again"
          onAction={() => query.refetch()}
        />
      </Screen>
    );
  }

  const bill = query.data;
  return (
    <Screen padded={false}>
      <TopBar title="Bill details" />
      <Animated.View entering={FadeInDown.duration(350)} style={styles.body}>
        <Txt variant="mono">{bill.billNumber}</Txt>
        <Txt variant="small" tone="secondary">
          {formatDateTime(bill.createdAt)}
        </Txt>
        <View style={styles.badges}>
          <Badge label="Merchant guest" tone="gold" />
          {bill.cancelledAt && <Badge label="Cancelled" tone="danger" />}
        </View>

        {bill.cancelledAt && (
          <View style={styles.section}>
            <Notice
              tone="warning"
              title={`Cancelled ${formatDateTime(bill.cancelledAt)}`}
              message={`${bill.cancelReason ?? 'Cancelled by the Super Admin'}. This bill is not counted in your totals.`}
            />
          </View>
        )}

        <View style={styles.section}>
          <SectionLabel label="Guest" />
          <InfoRow label={bill.guestName} value={`+91 ${bill.guestMobile}`} />
        </View>
        <View style={styles.section}>
          <SectionLabel label="Sent by" />
          <InfoRow label={bill.merchantName} value={bill.merchantCode} />
        </View>
        <View style={styles.section}>
          <SectionLabel label="Bill" />
          <Panel>
            <MerchantBreakdown bill={bill} />
          </Panel>
        </View>
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingBottom: space.xl },
  badges: { flexDirection: 'row', gap: space.xs, marginTop: space.sm },
  section: { marginTop: space.xl },
});
