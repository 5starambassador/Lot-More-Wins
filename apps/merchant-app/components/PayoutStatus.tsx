import { StyleSheet, View } from 'react-native';
import type { MerchantHome } from '@lotmorewins/types';
import { Notice, ProgressBar, Txt } from './ui';
import { dateTime, rupees, WEEKDAYS } from '../lib/format';
import { space } from '../theme/tokens';

/** Where the balance stands against the next weekly payout, in one bar and one line. */
export function PayoutStatus({ home }: { home: MerchantHome }) {
  const { balance, payout, payoutHoldUntil, merchant } = home;
  const day = WEEKDAYS[payout.weekday] ?? 'payout day';
  const ready = balance >= payout.minimum && balance > 0;
  let line: string;
  if (!payout.enabled) line = 'Weekly payouts are paused for now. Your balance stays safe here.';
  else if (payoutHoldUntil) line = `Payouts are on hold until ${dateTime(payoutHoldUntil)} because your UPI ID was changed.`;
  else if (!ready) line = `${rupees(payout.minimum - balance)} more to reach the ${rupees(payout.minimum)} minimum for a ${day} payout.`;
  else if (!merchant.upiId) line = `Add your UPI ID to get ${rupees(balance)} on ${day}.`;
  else line = `${rupees(balance)} goes to ${merchant.upiId} on ${day}.`;
  return (
    <View style={styles.wrap}>
      {payout.enabled ? <ProgressBar value={payout.minimum > 0 ? balance / payout.minimum : 1} label="Progress to the next payout" /> : null}
      <Txt variant="small" tone="secondary">
        {line}
      </Txt>
    </View>
  );
}

/** Shown when a cancelled bill took back more commission than the wallet held. */
export function NegativeBalanceNotice({ balance }: { balance: number }) {
  if (balance >= 0) return null;
  return <Notice tone="info" message={`A cancelled bill took back ${rupees(-balance)} more than your wallet had. Your next commission clears this first.`} />;
}

const styles = StyleSheet.create({ wrap: { gap: space.xs } });
