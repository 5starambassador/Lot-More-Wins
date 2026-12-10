import { StyleSheet, View } from 'react-native';
import type { MerchantBillItem, MerchantDisplaySettings } from '@lotmorewins/types';
import { Badge, IconDot, Txt } from './ui';
import { dateTime, percent, rupees, timeOnly, walletAmount } from '../lib/format';
import { space } from '../theme/tokens';

/** One referral bill: guest, outlet, bill amount and the commission it earned. `underDay`: the date is already in the heading above. */
export function BillRow({ bill, display, underDay = false }: { bill: MerchantBillItem; display?: MerchantDisplaySettings; underDay?: boolean }) {
  const cancelled = !!bill.cancelledAt;
  return (
    <View style={styles.row}>
      <IconDot icon={cancelled ? 'close-outline' : 'receipt-outline'} tone={cancelled ? 'danger' : 'gold'} />
      <View style={styles.flex}>
        <Txt variant="bodyMedium" numberOfLines={1}>
          {bill.guestName}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {underDay ? timeOnly(bill.createdAt) : dateTime(bill.createdAt)} · {bill.outletName ?? 'Outlet'}
        </Txt>
        {cancelled ? (
          <View style={styles.badge}>
            <Badge label="Cancelled" tone="danger" />
          </View>
        ) : null}
      </View>
      <View style={styles.amounts}>
        <Txt variant="bodyMedium" tone={cancelled ? 'muted' : 'success'} style={cancelled && styles.struck}>
          +{walletAmount(bill.commissionAmount, display)}
        </Txt>
        <Txt variant="caption" tone="muted">
          {percent(bill.commissionPercentage)} of {rupees(bill.billAmount)}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  flex: { flex: 1 },
  badge: { marginTop: 4 },
  amounts: { alignItems: 'flex-end' },
  struck: { textDecorationLine: 'line-through' },
});
