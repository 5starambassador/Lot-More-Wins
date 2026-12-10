import { Platform, Share } from 'react-native';
import type { MerchantHome } from '@lotmorewins/types';
import { notify } from './confirm';
import { percent } from './format';

/** The best guest discount this merchant's QR gives at any outlet. */
export const bestDiscount = (home: MerchantHome) =>
  home.outlets.length ? Math.max(...home.outlets.map((o) => o.discountPercentage)) : home.defaultRates.discountPercentage;

/** Opens the phone's share sheet with the guest link; a browser without one gets the link copied. */
export async function shareQr(home: MerchantHome): Promise<void> {
  const off = bestDiscount(home);
  const message = `Get ${off > 0 ? `up to ${percent(off)} off` : 'a discount on'} your bill at Lot More Wins partner outlets. Show this at the counter: ${home.qr.shareUrl} (code ${home.merchant.merchantCode})`;
  try {
    await Share.share({ message });
  } catch (error) {
    // Closing the sheet is not a failure.
    if (Platform.OS !== 'web' || (error as Error)?.name === 'AbortError') return;
    try {
      await navigator.clipboard.writeText(message);
      notify('Link copied', 'Paste it in a message to your guest.');
    } catch {
      notify('Could not share', home.qr.shareUrl);
    }
  }
}
