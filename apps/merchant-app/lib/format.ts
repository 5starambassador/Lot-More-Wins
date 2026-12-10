import type { MerchantDisplaySettings } from '@lotmorewins/types';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
/** Paise are shown in full or not at all: ₹1,234 or ₹1,234.50. */
const paise = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** ₹1,234.50, or −₹50 */
export function rupees(n: number): string {
  const value = Math.abs(Math.round(n * 100) / 100);
  return `${n < 0 ? '−' : ''}₹${(Number.isInteger(value) ? whole : paise).format(value)}`;
}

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

/** 3:40 pm (IST) */
export const timeOnly = (iso: string) => dateTime(iso).split(', ')[1];

/** Today, Yesterday, or the date (IST). */
export function dayLabel(iso: string): string {
  const day = shortDate(iso);
  if (day === shortDate(new Date().toISOString())) return 'Today';
  if (day === shortDate(new Date(Date.now() - 24 * 3600 * 1000).toISOString())) return 'Yesterday';
  return day;
}

/** Newest-first items split into one block per day. */
export function groupByDay<T extends { createdAt: string }>(items: T[]): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = dayLabel(item.createdAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Rough shape check that enables a button; the server validates the email properly. */
export const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
