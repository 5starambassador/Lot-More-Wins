import type { MerchantDisplaySettings } from '@lotmorewins/types';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** ₹1,234.50 */
export const rupees = (n: number) => `₹${inr.format(Math.round(n * 100) / 100)}`;

/**
 * An amount as the Super Admin chose to show the wallet: rupees, or points at the points ratio.
 * Payouts are always paid (and shown) in rupees.
 */
export function walletAmount(n: number, display: MerchantDisplaySettings | undefined): string {
  if (display?.walletDisplay === 'POINTS') return `${whole.format(Math.round(n * display.pointsPerRupee))} pts`;
  return rupees(n);
}

export const percent = (n: number) => `${inr.format(n)}%`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 5 Dec 2026 (IST) */
export function shortDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** 5 Dec, 3:40 pm (IST) */
export function dateTime(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes().toString().padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
