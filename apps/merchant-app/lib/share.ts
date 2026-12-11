import { Platform } from 'react-native';
import { canShareImageOnWeb, downloadPngOnWeb, GUEST_QR_TITLE, guestQrMessage } from '@lotmorewins/invite';
import { qrToPngBase64 } from '@lotmorewins/invite/src/qr-png';
import type { MerchantHome } from '@lotmorewins/types';
import { notify } from './confirm';
import { percent } from './format';
import { shareImage } from './invite';

/** The best guest discount this merchant's QR gives at any outlet. */
export const bestDiscount = (home: MerchantHome) =>
  home.outlets.length ? Math.max(...home.outlets.map((o) => o.discountPercentage)) : home.defaultRates.discountPercentage;

/**
 * Shares the merchant's guest QR as a picture with the invitation, as the Partner App's referral QR
 * page does. `card` is the branded picture from the server; until it has loaded (or offline) the
 * same QR is drawn on the phone. A browser that cannot share pictures (most computers) downloads it.
 */
export async function shareQr(home: MerchantHome, card: string | undefined): Promise<void> {
  const off = bestDiscount(home);
  const message = guestQrMessage({
    name: home.merchant.name,
    fallbackName: 'A Lot More merchant partner',
    discount: off > 0 ? percent(off) : null,
    code: home.merchant.merchantCode,
  });
  const base64 = card ?? qrToPngBase64(home.qr.payload);
  const fileName = 'lotmore-merchant-referral-qr';
  if (Platform.OS === 'web' && !canShareImageOnWeb()) {
    downloadPngOnWeb(base64, fileName);
    notify('QR downloaded', 'Your browser cannot share pictures, so your QR was saved to your downloads. You can send it from there.');
    return;
  }
  try {
    await shareImage({
      base64,
      mimeType: 'image/png',
      fileName,
      message,
      title: GUEST_QR_TITLE,
    });
  } catch {
    // Closing the sheet is not a failure.
  }
}
