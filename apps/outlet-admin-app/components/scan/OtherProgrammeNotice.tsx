import type { OtherProgrammeBill } from '@lotmorewins/types';
import { Notice } from '../ui';
import { formatINR, formatTime } from '../../lib/format';

/**
 * This person already has a bill here today in the other programme, for another amount. The server
 * refuses the same amount; a different one may be a second visit, so the cashier decides.
 */
export function OtherProgrammeNotice({ bill }: { bill?: OtherProgrammeBill | null }) {
  if (!bill) return null;
  return (
    <Notice
      tone="warning"
      title="Already billed here today"
      message={`${formatINR(bill.billAmount)} at ${formatTime(bill.createdAt)} ${
        bill.programme === 'LMW' ? 'as a Lot More Wins bill' : 'as a merchant guest'
      } (${bill.billNumber}). Continue only if this is a different meal.`}
    />
  );
}
