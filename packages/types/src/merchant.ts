/**
 * Merchant Partner programme (HOPE Hub moved into LMW): merchant partners refer guests to outlets
 * and earn a ₹ commission on the guest's bill, paid out weekly by UPI. Separate from LMW partners.
 * Money is always ₹ on the wire; the app shows it as points when `walletDisplay` is POINTS.
 */

import type { BillRecord, PaginationMeta } from './index';

export type MerchantStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REJECTED';
export type MerchantWalletDisplay = 'POINTS' | 'RUPEES';
export type MerchantOtpPurpose = 'register' | 'reset';
export type MerchantWalletEntryType =
  | 'COMMISSION'
  | 'PAYOUT'
  | 'ADJUSTMENT'
  | 'COMMISSION_REVERSAL'
  | 'LEGACY_WELCOME_BONUS'
  | 'LEGACY_TIER_REWARD';
export type MerchantPayoutStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';

export interface MerchantProfile {
  id: string;
  merchantCode: string;
  name: string;
  contactName: string | null;
  mobile: string;
  email: string | null;
  businessType: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  upiId: string | null;
  status: MerchantStatus;
  createdAt: string;
}

export interface MerchantSession {
  token: string;
  merchant: MerchantProfile;
}

/** How amounts are shown: ₹, or points at `pointsPerRupee`. */
export interface MerchantDisplaySettings {
  walletDisplay: MerchantWalletDisplay;
  pointsPerRupee: number;
}

/** The QR outlets scan to bill a guest this partner referred, and the link to share. */
export interface MerchantQr {
  payload: string;
  shareUrl: string;
}

export interface MerchantBillItem {
  id: string;
  billNumber: string;
  outletName: string | null;
  guestName: string;
  guestMobile: string;
  billAmount: number;
  discountAmount: number;
  commissionPercentage: number;
  commissionAmount: number;
  /** Cancelled by the Lot More Wins team: the commission was taken back. */
  cancelledAt: string | null;
  createdAt: string;
}

export interface MerchantHome {
  merchant: MerchantProfile;
  display: MerchantDisplaySettings;
  qr: MerchantQr;
  balance: number;
  /** Payouts waiting to be paid by Finance. */
  pendingPayout: number;
  /** Payouts are on hold until then because the UPI ID was just changed; null = no hold. */
  payoutHoldUntil: string | null;
  totals: {
    guests: number;
    bills: number;
    sales: number;
    commission: number;
    commissionThisWeek: number;
    paidOut: number;
  };
  /** Programme default rates; outlets may set their own. */
  defaultRates: { commissionPercentage: number; discountPercentage: number };
  payout: { minimum: number; weekday: number; enabled: boolean };
  recentBills: MerchantBillItem[];
  /** Outlets that take merchant referrals, with the rates there. */
  outlets: MerchantOutletRate[];
}

export interface MerchantOutletRate {
  id: string;
  name: string;
  address: string | null;
  logoUrl: string | null;
  commissionPercentage: number;
  discountPercentage: number;
}

export interface MerchantWalletEntryItem {
  id: string;
  type: MerchantWalletEntryType;
  amount: number;
  note: string | null;
  billNumber: string | null;
  outletName: string | null;
  guestName: string | null;
  payoutNumber: string | null;
  createdAt: string;
}

export interface MerchantWallet {
  display: MerchantDisplaySettings;
  balance: number;
  entries: MerchantWalletEntryItem[];
  nextCursor: string | null;
}

export interface MerchantGuestItem {
  id: string;
  name: string;
  mobile: string;
  bills: number;
  totalSpent: number;
  commission: number;
  lastVisitAt: string | null;
  createdAt: string;
}

export interface MerchantReferrals {
  guests: MerchantGuestItem[];
  bills: MerchantBillItem[];
}

export interface MerchantPayoutItem {
  id: string;
  payoutNumber: string;
  amount: number;
  /** What was really paid; less than `amount` when Finance paid a part (the rest returned to the wallet). */
  paidAmount: number | null;
  status: MerchantPayoutStatus;
  upiId: string;
  requestedAt: string;
  paidOn: string | null;
  upiTxnRef: string | null;
  failureNote: string | null;
}

export interface MerchantPayouts {
  display: MerchantDisplaySettings;
  payouts: MerchantPayoutItem[];
  payout: { minimum: number; weekday: number; enabled: boolean };
  payoutHoldUntil: string | null;
}

export interface MerchantOtpSent {
  channel: 'email' | 'whatsapp';
  destination: string;
  expiresAt: string;
  devOtp?: string;
}

// ============================================================================
// Outlet Admin: merchant referral bills
// ============================================================================

/** Where a bill's rates came from: the partner's own rate, the outlet's, or the programme default. */
export type MerchantRateSource = 'PARTNER' | 'OUTLET' | 'GLOBAL' | 'HOPE_IMPORT';

/** A scanned merchant QR, checked for this outlet. */
export interface MerchantScanResult {
  merchant: { id: string; merchantCode: string; name: string; contactName: string | null; city: string | null };
  outlet: { id: string; name: string };
  commissionPercentage: number;
  discountPercentage: number;
  rateSource: MerchantRateSource;
}

/** The lines between the discount and what the guest pays, calculated like an LMW bill. */
export interface MerchantBillCharges {
  /** The bill after the discount. */
  taxableAmount: number;
  serviceChargeAmount: number;
  gstPercentage: number;
  gstAmount: number;
  /** Rounding to whole rupees (+/−). */
  roundOffAmount: number;
  /** Under the outlet's minimum bill: no guest discount. */
  belowMinimumBill: boolean;
}

export interface MerchantBillPreview extends MerchantScanResult, MerchantBillCharges {
  billAmount: number;
  discountAmount: number;
  /** What the guest pays. */
  finalAmount: number;
  commissionAmount: number;
  minBillAmount: number;
  /** The guest already has an LMW bill here today for another amount; null when they have none. */
  otherProgrammeBill: OtherProgrammeBill | null;
}

/** A bill the same person already has at this outlet today in the other programme (LMW or Merchant). */
export interface OtherProgrammeBill {
  programme: 'LMW' | 'MERCHANT';
  billNumber: string;
  billAmount: number;
  createdAt: string;
}

export interface MerchantOutletBill extends MerchantBillCharges {
  id: string;
  billNumber: string;
  merchantCode: string;
  merchantName: string;
  guestName: string;
  guestMobile: string;
  billAmount: number;
  discountPercentage: number;
  discountAmount: number;
  finalAmount: number;
  commissionPercentage: number;
  commissionAmount: number;
  /** Cancelled by the Super Admin: left out of every total. */
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

/** Outlet Admin billing history: LMW bills and merchant guests' bills in one list, newest first. */
export type OutletHistoryFilter = 'all' | 'lmw' | 'merchant';
export type OutletHistoryRow = { kind: 'LMW'; bill: BillRecord } | { kind: 'MERCHANT'; bill: MerchantOutletBill };

export interface OutletHistoryPage {
  rows: OutletHistoryRow[];
  /** Totals of the whole filter; cancelled merchant bills are left out. */
  summary: { billCount: number; billAmount: number; discountAmount: number; gstAmount: number; finalAmount: number };
  meta: PaginationMeta;
}

export interface MerchantBillCreated {
  bill: MerchantOutletBill;
  /** True when this request key was already used: the original bill is returned. */
  replayed: boolean;
}

export interface MerchantOutletBillList {
  bills: MerchantOutletBill[];
  totals: { bills: number; billAmount: number; discountAmount: number; finalAmount: number };
  meta: { page: number; limit: number; total: number; totalPages: number };
}

// ============================================================================
// Super Admin
// ============================================================================

export interface AdminMerchantListItem {
  id: string;
  merchantCode: string;
  name: string;
  contactName: string | null;
  mobile: string;
  email: string | null;
  city: string | null;
  businessType: string | null;
  upiId: string | null;
  status: MerchantStatus;
  commissionOverride: number | null;
  discountOverride: number | null;
  guests: number;
  bills: number;
  sales: number;
  commission: number;
  balance: number;
  /** Imported from HOPE Hub. */
  imported: boolean;
  /** The partner deleted the account; it cannot be edited or reactivated. */
  deletedAt: string | null;
  /** Has signed in with a password (bcrypt or the HOPE one). */
  hasPassword: boolean;
  createdAt: string;
}

export interface AdminMerchantBill extends MerchantOutletBill {
  merchantId: string;
  outletId: string | null;
  outletName: string | null;
  rateSource: MerchantRateSource;
  imported: boolean;
}

export interface AdminMerchantDetail extends AdminMerchantListItem {
  address: string | null;
  pincode: string | null;
  referredByText: string | null;
  paidOut: number;
  pendingPayout: number;
  payoutHoldUntil: string | null;
  qr: MerchantQr;
  /** The rates this partner gets at each outlet taking merchant referrals. */
  outlets: MerchantOutletRate[];
  recentBills: AdminMerchantBill[];
  entries: (MerchantWalletEntryItem & { createdById: string | null })[];
  payouts: MerchantPayoutItem[];
  guestList: MerchantGuestItem[];
}

export interface MerchantProgramSettings {
  commissionPercentage: number;
  discountPercentage: number;
  walletDisplay: MerchantWalletDisplay;
  pointsPerRupee: number;
  payoutEnabled: boolean;
  payoutMinimum: number;
  payoutWeekday: number;
  androidAppUrl: string | null;
  androidAppLinkType: 'STORE' | 'DIRECT';
  iosAppUrl: string | null;
  iosAppLinkType: 'STORE' | 'DIRECT';
}

export interface AdminMerchantOutlet {
  id: string;
  name: string;
  status: string;
  merchantProgramEnabled: boolean;
  /** The outlet's own rate; null = programme default. */
  merchantCommissionPercentage: number | null;
  merchantDiscountPercentage: number | null;
  /** The rate that applies (own or default). */
  effectiveCommissionPercentage: number;
  effectiveDiscountPercentage: number;
  bills: number;
  sales: number;
  commission: number;
}

export interface AdminMerchantReport {
  range: { from: string | null; to: string | null };
  merchants: { total: number; active: number; pending: number; suspended: number; rejected: number };
  bills: { count: number; sales: number; discount: number; commission: number; guests: number };
  /** Money owed now (all time): every wallet balance, and payouts waiting to be paid. */
  liability: { walletBalance: number; pendingPayouts: number };
  paidOut: number;
  byOutlet: {
    outletId: string | null;
    outletName: string;
    bills: number;
    sales: number;
    discount: number;
    paidByGuests: number;
    commission: number;
  }[];
  topMerchants: { id: string; merchantCode: string; name: string; bills: number; sales: number; commission: number }[];
}

// ============================================================================
// Super Admin: merchant payouts
// ============================================================================

export interface AdminMerchantPayout extends MerchantPayoutItem {
  source: 'WEEKLY' | 'MANUAL';
  weekKey: string | null;
  /** Manual payouts: why it was made. */
  note: string | null;
  settledAt: string | null;
  imported: boolean;
  merchant: { id: string; merchantCode: string; name: string; mobile: string };
}

export interface AdminMerchantPayoutList {
  payouts: AdminMerchantPayout[];
  totals: {
    /** Waiting to be paid by Finance (all time, whatever the filter). */
    pendingCount: number;
    pendingAmount: number;
    /** Matching the filter. */
    count: number;
    amount: number;
    paidAmount: number;
  };
  meta: { page: number; limit: number; total: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
}
