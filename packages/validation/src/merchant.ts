import { z } from 'zod';

/** Merchant Partner programme: request bodies shared by the server and the Merchant app. */

const mobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, '').slice(-10))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Please enter a valid 10-digit mobile number'));

/**
 * The merchant's sign-in identity: registration and password-reset codes are emailed here.
 * Not editable in the app (a typo would lock the merchant out); the Super Admin can change it.
 */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Please enter your email address')
  .max(254, 'Email is too long')
  .email('Please enter a valid email address');

export const merchantPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password is too long');

const otp = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

/** Lower-case name@handle, as LMW stores UPI IDs. */
export const merchantUpiSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(100, 'UPI ID is too long')
  .regex(/^[a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63}$/, 'Please enter a valid UPI ID, like name@bank');

const text = (label: string, max = 120) => z.string().trim().min(2, `Please enter ${label}`).max(max, `${label} is too long`);

/** Codes go by email only for now. Registration also sends the mobile, so a taken number is caught before the code. */
export const merchantOtpRequestSchema = z.object({
  email,
  purpose: z.enum(['register', 'reset']),
  mobile: mobile.optional(),
  name: z.string().trim().max(120).optional(),
});

export const merchantRegisterSchema = z.object({
  name: text('your business name'),
  contactName: text('the contact person'),
  mobile,
  email,
  businessType: text('the business type', 60),
  address: text('the address', 300),
  city: text('the city', 80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Please enter a 6-digit pincode'),
  upiId: merchantUpiSchema,
  referredBy: z.string().trim().max(120).optional().nullable(),
  /** An invite's referral code. Checked strictly, and used in place of referredBy. */
  referralCode: z.string().trim().max(40).optional().nullable(),
  otp,
  password: merchantPasswordSchema,
});

export const merchantLoginSchema = z.object({
  email,
  password: z.string().min(1, 'Please enter your password').max(200),
});

export const merchantResetPasswordSchema = z.object({
  email,
  otp,
  password: merchantPasswordSchema,
});

export const merchantProfileUpdateSchema = z
  .object({
    contactName: text('the contact person'),
    businessType: text('the business type', 60),
    address: text('the address', 300),
    city: text('the city', 80),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Please enter a 6-digit pincode'),
    upiId: merchantUpiSchema,
    /** Needed only when the UPI ID changes: payouts go there. */
    currentPassword: z.string().min(1, 'Please enter your password').max(200),
  })
  .partial()
  .strict();

export const merchantChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Please enter your current password').max(200),
  newPassword: merchantPasswordSchema,
});

/** Deleting the account needs the password again. */
export const merchantDeleteAccountSchema = z.object({
  password: z.string().min(1, 'Please enter your password').max(200),
});

export type MerchantRegisterInput = z.input<typeof merchantRegisterSchema>;
export type MerchantProfileUpdateInput = z.input<typeof merchantProfileUpdateSchema>;

// ============================================================================
// Outlet Admin: merchant referral bills
// ============================================================================

const twoDecimals = (value: number) => Math.abs(Math.round(value * 100) - value * 100) < 1e-6;

const merchantBillAmount = z
  .number({ invalid_type_error: 'Bill amount must be a number' })
  .finite()
  .positive('Bill amount must be greater than 0')
  .max(10_000_000, 'Bill amount is too large')
  .refine(twoDecimals, 'Bill amount can have at most 2 decimal places');

/** The scanned merchant QR / link, or the merchant code typed by the cashier. */
const merchantCodeInput = z.string().trim().min(1, 'Scan or enter the merchant code').max(512);

export const merchantScanSchema = z.object({ code: merchantCodeInput }).strict();

export const merchantBillPreviewSchema = z
  .object({
    code: merchantCodeInput,
    billAmount: merchantBillAmount,
    /** Once entered: also checks whether this guest already has an LMW bill here today. */
    guestMobile: mobile.optional(),
  })
  .strict();

export const merchantBillCreateSchema = z
  .object({
    code: merchantCodeInput,
    billAmount: merchantBillAmount,
    guest: z.object({
      mobile,
      name: z.string().trim().min(2, 'Guest name must be at least 2 characters').max(100),
    }),
    idempotencyKey: z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Invalid idempotency key'),
  })
  .strict();

export const merchantOutletBillListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  range: z.enum(['today', 'all']).default('all'),
});

/** Outlet Admin billing history: LMW and merchant bills together by default. */
export const outletHistoryQuerySchema = merchantOutletBillListQuerySchema.extend({
  programme: z.enum(['all', 'lmw', 'merchant']).default('all'),
});

// ============================================================================
// Super Admin: merchant partners
// ============================================================================

const percentage = z
  .number({ invalid_type_error: 'Percentage must be a number' })
  .finite()
  .min(0, 'Percentage cannot be negative')
  .max(50, 'Percentage cannot be more than 50')
  .refine(twoDecimals, 'Percentage can have at most 2 decimal places');

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date')
  .optional();

export const merchantStatusSchema = z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED']);

export const adminMerchantListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  status: merchantStatusSchema.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

const adminMerchantFields = {
  name: text('the business name'),
  contactName: optionalText(120),
  mobile,
  /** The merchant signs in with it, so it can be changed but never left empty. */
  email,
  businessType: optionalText(60),
  address: optionalText(300),
  city: optionalText(80),
  pincode: z
    .union([z.literal(''), z.string().trim().regex(/^\d{6}$/, 'Please enter a 6-digit pincode')])
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  upiId: z
    .union([z.literal(''), merchantUpiSchema])
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  status: merchantStatusSchema,
  /** Null = the outlet's rate, then the programme default. */
  commissionOverride: percentage.nullable(),
  discountOverride: percentage.nullable(),
  referredByText: optionalText(120),
};

/** Super Admin onboards a merchant partner. No password: the partner sets one with "Forgot password". */
export const adminMerchantCreateSchema = z
  .object({
    ...adminMerchantFields,
    status: merchantStatusSchema.default('ACTIVE'),
    commissionOverride: percentage.nullable().default(null),
    discountOverride: percentage.nullable().default(null),
  })
  .strict();

export const adminMerchantUpdateSchema = z.object(adminMerchantFields).partial().strict();

/** Wallet correction: + credits, − debits. A debit may not take the balance below zero. */
export const adminMerchantAdjustmentSchema = z
  .object({
    amount: z
      .number({ invalid_type_error: 'Amount must be a number' })
      .finite()
      .refine((v) => v !== 0, 'Amount cannot be zero')
      .refine((v) => Math.abs(v) <= 1_000_000, 'Amount is too large')
      .refine(twoDecimals, 'Amount can have at most 2 decimal places'),
    note: z.string().trim().min(3, 'Please give a reason').max(300),
  })
  .strict();

export const adminMerchantBillListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  merchantId: z.string().uuid().optional(),
  outletId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  from: dateParam,
  to: dateParam,
  format: z.enum(['json', 'csv']).default('json'),
});

/** format=csv: the outlet statement — sales and commission per outlet for the dates. */
export const adminMerchantReportQuerySchema = z.object({ from: dateParam, to: dateParam, format: z.enum(['json', 'csv']).default('json') });

/** Cancelling a merchant bill: the reason is kept on the bill. */
export const adminMerchantBillCancelSchema = z
  .object({ reason: z.string().trim().min(3, 'Please give a reason').max(300) })
  .strict();

const appUrl = z
  .union([z.literal(''), z.string().trim().url('Please enter a valid link').max(500)])
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const merchantSettingsUpdateSchema = z
  .object({
    commissionPercentage: percentage,
    discountPercentage: percentage,
    walletDisplay: z.enum(['POINTS', 'RUPEES']),
    payoutEnabled: z.boolean(),
    payoutMinimum: z
      .number()
      .finite()
      .min(0, 'Minimum cannot be negative')
      .max(100_000, 'Minimum is too large')
      .refine(twoDecimals, 'Minimum can have at most 2 decimal places'),
    /** IST weekday of the weekly run; 0 = Sunday. */
    payoutWeekday: z.number().int().min(0).max(6),
    androidAppUrl: appUrl,
    androidAppLinkType: z.enum(['STORE', 'DIRECT']),
    iosAppUrl: appUrl,
    iosAppLinkType: z.enum(['STORE', 'DIRECT']),
  })
  .partial()
  .strict();

/** An outlet's merchant programme switch and its own rates (null = programme default). */
export const adminMerchantOutletUpdateSchema = z
  .object({
    merchantProgramEnabled: z.boolean(),
    merchantCommissionPercentage: percentage.nullable(),
    merchantDiscountPercentage: percentage.nullable(),
  })
  .partial()
  .strict();

export type MerchantBillCreateInput = z.input<typeof merchantBillCreateSchema>;
export type AdminMerchantCreateInput = z.input<typeof adminMerchantCreateSchema>;
export type AdminMerchantUpdateInput = z.input<typeof adminMerchantUpdateSchema>;
export type MerchantSettingsUpdateInput = z.input<typeof merchantSettingsUpdateSchema>;

// ============================================================================
// Super Admin: merchant payouts (weekly run, Excel sheet, upload)
// ============================================================================

/** Columns of the merchant payout sheet Finance downloads, fills in and uploads (in this order). */
export const MERCHANT_PAYOUT_SHEET_COLUMNS = [
  'payout_id',
  'merchant_code',
  'merchant_name',
  'mobile',
  'upi_id',
  'amount',
  'requested_on',
  'source',
  'upi_txn_ref',
  'paid_on',
  'status',
] as const;

export const adminMerchantPayoutListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  merchantId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'PAID', 'FAILED', 'CANCELLED']).optional(),
  from: dateParam,
  to: dateParam,
  /** xlsx: the payout sheet for the same filter (Payouts + Wallets). */
  format: z.enum(['json', 'xlsx']).default('json'),
});

/** A payout outside the weekly run. No amount = the whole wallet balance. A suspended partner needs a note. */
export const adminMerchantManualPayoutSchema = z
  .object({
    amount: z
      .number()
      .finite()
      .positive('Amount must be greater than 0')
      .max(1_000_000, 'Amount is too large')
      .refine(twoDecimals, 'Amount can have at most 2 decimal places')
      .optional(),
    note: z.string().trim().min(3, 'Please give a reason').max(300).optional(),
  })
  .strict();

export const adminMerchantPayoutCancelSchema = z
  .object({ note: z.string().trim().min(3, 'Please give a reason').max(300) })
  .strict();
