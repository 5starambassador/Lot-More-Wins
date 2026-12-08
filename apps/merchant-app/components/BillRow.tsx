import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { MerchantBillItem, MerchantDisplaySettings } from '@lotmorewins/types';
import { Txt } from './ui';
import { dateTime, percent, rupees, walletAmount } from '../lib/format';
import { colors, space } from '../theme/tokens';

/** One referral bill: guest, outlet, bill amount and the commission it earned. */
export function BillRow({ bill, display }: { bill: MerchantBillItem; display?: MerchantDisplaySettings }) {
  return (
    <View style={styles.row}>
      <View style={styles.icon}>
        <Ionicons name="receipt-outline" size={18} color={colors.gold} />
      </View>
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {bill.guestName}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {bill.outletName ?? 'Outlet'} · {dateTime(bill.createdAt)}
        </Txt>
        <Txt variant="caption" tone="secondary">
          Bill {rupees(bill.billAmount)} · {percent(bill.commissionPercentage)}
        </Txt>
      </View>
      <Txt variant="bodyMedium" tone="success">
        +{walletAmount(bill.commissionAmount, display)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  icon: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.goldLine, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});
