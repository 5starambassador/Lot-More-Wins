import { z } from 'zod';

/**
 * Common Primitive Validators
 */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Please enter a valid 10-digit Indian mobile number');

export const emailSchema = z
  .string()
  .trim()
  .email('Please enter a valid email address')
  .toLowerCase();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/**
 * Health Check Schema
 */
export const healthCheckResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  service: z.string(),
  version: z.string().optional(),
  timestamp: z.string(),
  database: z
    .object({
      status: z.enum(['connected', 'disconnected', 'not_configured']),
      latencyMs: z.number().optional(),
    })
    .optional(),
});

/**
 * Phase 2 Validation Schemas
 */

export const otpSendSchema = z.object({
  identifier: z.string().trim().min(5, 'Mobile number or email is required'),
  name: z.string().trim().optional(),
  /** Delivery address used in email mode when the identifier is a mobile number. */
  email: emailSchema.optional(),
});

export const otpVerifySchema = z.object({
  identifier: z.string().trim().min(5, 'Mobile number or email is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be exactly 6 digits'),
});

const partnerNameSchema = z.string().trim().min(2, 'Name must be at least 2 characters').max(100);

/** Calendar date as YYYY-MM-DD: a real date, not in the future and not more than 120 years ago. */
export const dateOfBirthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be in YYYY-MM-DD format')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
    const now = new Date();
    return date.getTime() <= now.getTime() && y >= now.getUTCFullYear() - 120;
  }, 'Please enter a valid date of birth');

const partnerAddressFields = {
  city: z.string().trim().min(2, 'Please enter your city').max(80),
  state: z.string().trim().min(2, 'Please enter your state').max(80),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, 'Please enter a valid 6-digit pincode'),
};

/** One registration path for every partner: contact, address, optional birthday, OTP and password. */
export const REFERRED_BY_TYPES = ['PARTNER', 'OUTLET', 'MARKETING_REP', 'OTHER'] as const;

/**
 * The optional "Referred by" answer. Choosing Partner, Outlet or Others asks for one more
 * detail (partner ID, outlet, free text); Marketing rep needs nothing further.
 */
export const referredBySchema = z
  .object({
    type: z.enum(REFERRED_BY_TYPES),
    partnerCode: z.string().trim().max(40, 'Partner ID is too long').optional(),
    outletId: z.string().trim().uuid('Please choose an outlet').optional(),
    other: z.string().trim().max(120, 'Please keep this under 120 characters').optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'PARTNER' && !value.partnerCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partnerCode'],
        message: 'Please enter the partner ID',
      });
    }
    if (value.type === 'OUTLET' && !value.outletId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['outletId'],
        message: 'Please choose an outlet',
      });
    }
    if (value.type === 'OTHER' && !value.other) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['other'],
        message: 'Please tell us who referred you',
      });
    }
  });

/** UPI virtual payment address, name@handle (e.g. ravi.kumar@okhdfc). Stored lowercase. */
export const upiIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(100, 'UPI ID is too long')
  .regex(/^[a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63}$/, 'Please enter a valid UPI ID, like name@bank');

export const partnerOnboardingSchema = z
  .object({
    name: partnerNameSchema,
    mobile: phoneSchema,
    email: emailSchema,
    ...partnerAddressFields,
    dateOfBirth: dateOfBirthSchema.optional().nullable(),
    referredBy: referredBySchema.optional().nullable(),
    /** An invite's referral code. Checked strictly, and used in place of referredBy. */
    referralCode: z.string().trim().max(40).optional().nullable(),
    /** Optional: the Partner App no longer asks for it at registration (partners add it in Profile); older app versions still send it. */
    upiId: upiIdSchema.optional().nullable(),
    /** The current app sends none (code sign-in only); v1.0.0 apps send one, which the partner then signs in with. */
    password: z.string().max(200).optional(),
    confirmPassword: z.string().max(200).optional(),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be exactly 6 digits'),
  })
  .strict();

export type PartnerOnboardingFormValues = z.infer<typeof partnerOnboardingSchema>;

/** Step-level schemas for the registration wizard (same rules as the full payload). */
export const partnerContactStepSchema = z.object({
  name: partnerNameSchema,
  mobile: phoneSchema,
  email: emailSchema,
  referredBy: referredBySchema.optional().nullable(),
});
export const partnerAddressStepSchema = z.object(partnerAddressFields);


/**
 * Phase 3 Validation Schemas
 */

/** Normalizes +91 / 0 prefixes, spaces and dashes to a bare 10-digit Indian mobile. */
export function normalizeIndianMobile(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export const normalizedMobileSchema = z
  .string()
  .transform(normalizeIndianMobile)
  .pipe(phoneSchema);

/** Registration step 1: is this mobile number or email already used by a partner? */
export const partnerRegistrationCheckSchema = z.object({
  mobile: normalizedMobileSchema,
  email: emailSchema,
});

const hasAtMostTwoDecimals = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

export const percentageSchema = z
  .number({ invalid_type_error: 'Percentage must be a number' })
  .finite()
  .min(0, 'Percentage cannot be negative')
  .max(100, 'Percentage cannot exceed 100')
  .refine(hasAtMostTwoDecimals, 'Percentage can have at most 2 decimal places');

/**
 * A bill is never reduced by more than this share of the bill amount: every discount (with any
 * birthday bonus or referral reward on top) and every wallet redemption stops here, so a bill can
 * never come to ₹0.
 */
export const MAX_BILL_REDUCTION_PERCENT = 50;

/** A discount percentage: at most half the bill. */
export const discountPercentageSchema = percentageSchema.refine(
  (v) => v <= MAX_BILL_REDUCTION_PERCENT,
  `A discount cannot exceed ${MAX_BILL_REDUCTION_PERCENT}% of the bill`
);

const ratioPartSchema = z
  .number({ invalid_type_error: 'Ratio must be a number' })
  .finite()
  .positive('Ratio values must be greater than 0')
  .max(1_000_000, 'Ratio value is too large')
  .refine(hasAtMostTwoDecimals, 'Ratio can have at most 2 decimal places');

/** 0 means no expiry. */
const validityDaysSchema = z
  .number({ invalid_type_error: 'Validity must be a number of days' })
  .int('Validity must be a whole number of days')
  .min(0, 'Validity cannot be negative')
  .max(3650, 'Validity cannot exceed 3650 days')
  .default(0);

const appLinkUrlSchema = (label: string) =>
  z
    .string()
    .trim()
    .max(2048)
    .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), `${label} must be an http(s) URL`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const appLinkTypeSchema = z
  .enum(['DIRECT', 'STORE'], {
    errorMap: () => ({ message: 'Link type must be "DIRECT" or "STORE"' }),
  })
  .optional();

export const programSettingsUpdateSchema = z
  .object({
    messagingMode: z.enum(['email', 'whatsapp'], {
      errorMap: () => ({
        message: 'Messaging mode must be "email" or "whatsapp"',
      }),
    }),
    firstTimeDiscount: discountPercentageSchema,
    firstTimeValidityDays: validityDaysSchema,
    repeatDiscount: discountPercentageSchema,
    birthdayBonusDiscount: discountPercentageSchema,
    referralDiscount: discountPercentageSchema,
    referralRewardGoal: z
      .number({ invalid_type_error: 'Referral goal must be a number' })
      .int('Referral goal must be a whole number')
      .min(1, 'Referral goal must be at least 1')
      .max(1000, 'Referral goal cannot exceed 1000'),
    referralRewardDiscount: discountPercentageSchema,
    pointsToRupees: z.object({ points: ratioPartSchema, rupees: ratioPartSchema }).strict(),
    referralPointsPercentage: percentageSchema,
    purchasePointsPercentage: percentageSchema,
    purchasePointsValidityDays: validityDaysSchema,
    referralPointsValidityDays: validityDaysSchema,
    pointsBasis: z.enum(['BILL_AMOUNT', 'PAYABLE_AMOUNT'], {
      errorMap: () => ({
        message: 'Points basis must be "BILL_AMOUNT" or "PAYABLE_AMOUNT"',
      }),
    }),
    /** Empty string clears the link. */
    appDownloadUrl: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'App download link must be an http(s) URL')
      .transform((v) => (v === '' ? null : v))
      .nullable(),
    /** Image attached to the partner invite message; null clears it, omitted keeps it. */
    inviteImageUrl: z.lazy(() => imageUrlSchema).nullable().optional(),
    homePopupEnabled: z.boolean({ invalid_type_error: 'Home popup must be on or off' }).optional(),
    /** e.g. "1.1.0"; empty string or null clears it, omitted keeps it. */
    latestAppVersion: z
      .string()
      .trim()
      .max(20)
      .refine((v) => v === '' || /^\d+(\.\d+){0,3}$/.test(v), 'Latest app version must look like 1.1.0')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    walletDisplay: z
      .enum(['POINTS', 'RUPEES'], {
        errorMap: () => ({
          message: 'Wallet display must be "POINTS" or "RUPEES"',
        }),
      })
      .optional(),
    /** Empty string or null clears a link; omitted keeps it. */
    androidAppUrl: appLinkUrlSchema('Android download link'),
    androidAppLinkType: appLinkTypeSchema,
    iosAppUrl: appLinkUrlSchema('iOS download link'),
    iosAppLinkType: appLinkTypeSchema,
    // Revised flow: omitted keeps the stored value.
    achariyaFirstTimeDiscount: discountPercentageSchema.optional(),
    achariyaReferralPointsPercentage: percentageSchema.optional(),
    cashRewardPurchasePercentage: percentageSchema.optional(),
    cashRewardReferralPercentage: percentageSchema.optional(),
    weeklyPayoutEnabled: z.boolean({ invalid_type_error: 'Weekly payout must be on or off' }).optional(),
    payoutMinimumAmount: z
      .number({ invalid_type_error: 'Minimum payout must be a number' })
      .finite()
      .min(1, 'Minimum payout must be at least ₹1')
      .max(1_000_000, 'Minimum payout is too large')
      .refine(hasAtMostTwoDecimals, 'Minimum payout can have at most 2 decimal places')
      .optional(),
    payoutWeekday: z
      .number({ invalid_type_error: 'Payout day must be a weekday' })
      .int()
      .min(0, 'Payout day must be a weekday')
      .max(6, 'Payout day must be a weekday')
      .optional(),
    redeemQrEnabled: z.boolean({ invalid_type_error: 'Redeem QR must be on or off' }).optional(),
    walletEnabled: z.boolean({ invalid_type_error: 'Wallet must be on or off' }).optional(),
  })
  .strict();

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(200),
});

/** Either an absolute http(s) URL or an asset served by this API (/api/media/<uuid>). */
export const imageUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) => /^https?:\/\/\S+$/i.test(v) || /^\/api\/media\/[0-9a-f-]{36}$/i.test(v),
    'Image must be an http(s) URL or an uploaded image'
  );

/** Gallery size limit of an outlet, enforced by the API and mirrored by the upload forms. */
export const MAX_OUTLET_IMAGES = 12;

/** Free text where an empty value means "not set". */
const optionalTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

const outletProfileFields = {
  name: z.string().trim().min(2, 'Outlet name must be at least 2 characters').max(120),
  email: emailSchema,
  mobile: normalizedMobileSchema,
  description: optionalTextSchema(1000),
  address: optionalTextSchema(300),
  /** Empty string clears the link. */
  mapUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Map link must be an http(s) URL')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  logoUrl: imageUrlSchema.nullable(),
  images: z.array(imageUrlSchema).max(MAX_OUTLET_IMAGES, `At most ${MAX_OUTLET_IMAGES} outlet images are allowed`),
};

const outletPasswordSchema = z.string().min(8, 'Password must be at least 8 characters').max(200);

/** Discount override: null (or empty in a form) uses the programme setting. At most half the bill. */
const discountOverrideSchema = discountPercentageSchema.nullable();

/** Reward override (points or cash reward %): null (or empty in a form) uses the programme setting. */
const rewardOverrideSchema = percentageSchema.nullable();

/** A percentage service charge is at most this share of the discounted amount. */
export const MAX_SERVICE_CHARGE_PERCENT = 50;
/** A fixed service charge is at most this many rupees per bill. */
export const MAX_SERVICE_CHARGE_RUPEES = 10000;

export const serviceChargeTypeSchema = z.enum(['PERCENTAGE', 'FIXED'], {
  errorMap: () => ({ message: 'Service charge must be a percentage or a fixed amount' }),
});

/** A service charge % or ₹ amount; checked against its type by refineServiceCharge. */
export const serviceChargeValueSchema = z
  .number({ invalid_type_error: 'Service charge must be a number' })
  .finite()
  .min(0, 'Service charge cannot be negative')
  .max(MAX_SERVICE_CHARGE_RUPEES, `A service charge cannot exceed ₹${MAX_SERVICE_CHARGE_RUPEES}`)
  .refine(hasAtMostTwoDecimals, 'Service charge can have at most 2 decimal places');

/** A flat (₹) partner discount slab is at most this; the bill caps it at half the bill anyway. */
export const MAX_FLAT_DISCOUNT_RUPEES = 100000;

export const discountTypeSchema = z.enum(['PERCENTAGE', 'FIXED'], {
  errorMap: () => ({ message: 'Discount must be a percentage or a flat amount' }),
});

/** A flat ₹ discount: a slab cap, or the amount picked on one bill. Whole rupees. */
export const flatDiscountSchema = z
  .number({ invalid_type_error: 'Discount must be a number' })
  .finite()
  .int('Discount must be in whole rupees')
  .min(0, 'Discount cannot be negative')
  .max(MAX_FLAT_DISCOUNT_RUPEES, `A discount cannot exceed ₹${MAX_FLAT_DISCOUNT_RUPEES}`);

/** A flat ₹ reward slab (credited per bill, never more than the bill). */
export const flatRewardSchema = z
  .number({ invalid_type_error: 'Reward must be a number' })
  .finite()
  .min(0, 'Reward cannot be negative')
  .max(MAX_FLAT_DISCOUNT_RUPEES, `A reward cannot exceed ₹${MAX_FLAT_DISCOUNT_RUPEES}`)
  .refine(hasAtMostTwoDecimals, 'Reward can have at most 2 decimal places');

/** Bills below this get no discount at the outlet; 0 = no minimum. */
export const MAX_MIN_BILL_RUPEES = 1_000_000;
export const minBillAmountSchema = z
  .number({ invalid_type_error: 'Minimum bill must be a number' })
  .finite()
  .min(0, 'Minimum bill cannot be negative')
  .max(MAX_MIN_BILL_RUPEES, `Minimum bill cannot exceed ₹${MAX_MIN_BILL_RUPEES}`)
  .refine(hasAtMostTwoDecimals, 'Minimum bill can have at most 2 decimal places');

/**
 * The outlet slabs that can each be a % or a flat ₹ amount: the % fields it writes (two for slabs
 * with an Achariya rate), its type field and its flat ₹ field. A flat discount is a cap the Outlet
 * Admin picks under on each bill; a flat reward is credited per bill.
 */
export const OUTLET_SLABS = [
  { key: 'firstTimeDiscount', kind: 'discount', percentFields: ['firstTimeDiscount', 'achariyaFirstTimeDiscount'], typeField: 'firstTimeDiscountType', flatField: 'flatFirstTimeDiscount' },
  { key: 'repeatDiscount', kind: 'discount', percentFields: ['repeatDiscount'], typeField: 'repeatDiscountType', flatField: 'flatRepeatDiscount' },
  { key: 'referralDiscount', kind: 'discount', percentFields: ['referralDiscount'], typeField: 'referralDiscountType', flatField: 'flatReferralDiscount' },
  { key: 'purchasePoints', kind: 'reward', percentFields: ['purchasePointsPercentage'], typeField: 'purchasePointsType', flatField: 'flatPurchasePoints' },
  { key: 'referralPoints', kind: 'reward', percentFields: ['referralPointsPercentage', 'achariyaReferralPointsPercentage'], typeField: 'referralPointsType', flatField: 'flatReferralPoints' },
  { key: 'cashRewardPurchase', kind: 'reward', percentFields: ['cashRewardPurchasePercentage'], typeField: 'cashRewardPurchaseType', flatField: 'flatCashRewardPurchase' },
  { key: 'cashRewardReferral', kind: 'reward', percentFields: ['cashRewardReferralPercentage'], typeField: 'cashRewardReferralType', flatField: 'flatCashRewardReferral' },
] as const;

/** The error for a service charge value under its type, or null when it is allowed. */
export function serviceChargeError(type: 'PERCENTAGE' | 'FIXED', value: number): string | null {
  if (type === 'PERCENTAGE' && value > MAX_SERVICE_CHARGE_PERCENT) {
    return `A service charge cannot exceed ${MAX_SERVICE_CHARGE_PERCENT}% of the bill`;
  }
  return null;
}

/** Maximum wallet redemption when an outlet has not set one: half the bill (the original rule). */
export const DEFAULT_WALLET_REDEEM_CAP_PERCENT = MAX_BILL_REDUCTION_PERCENT;

/** Maximum wallet redemption: a % of the bill (0–100) or a flat ₹ amount; checked against its type by walletRedeemCapError. */
export const walletRedeemCapValueSchema = z
  .number({ invalid_type_error: 'Maximum wallet redemption must be a number' })
  .finite()
  .min(0, 'Maximum wallet redemption cannot be negative')
  .max(MAX_FLAT_DISCOUNT_RUPEES, `Maximum wallet redemption cannot exceed ₹${MAX_FLAT_DISCOUNT_RUPEES}`)
  .refine(hasAtMostTwoDecimals, 'Maximum wallet redemption can have at most 2 decimal places');

/** The error for a maximum wallet redemption under its type, or null when it is allowed. */
export function walletRedeemCapError(type: 'PERCENTAGE' | 'FIXED', value: number): string | null {
  if (type === 'PERCENTAGE' && value > 100) return 'Maximum wallet redemption cannot exceed 100% of the bill';
  return null;
}

/** When a payload sends both, the value must suit the type (the server re-checks against the saved type). */
function refineServiceCharge(
  v: {
    serviceChargeType?: 'PERCENTAGE' | 'FIXED';
    serviceChargeValue?: number;
    walletRedeemCapType?: 'PERCENTAGE' | 'FIXED';
    walletRedeemCapValue?: number;
  },
  ctx: z.RefinementCtx
) {
  if (v.walletRedeemCapType !== undefined && v.walletRedeemCapValue !== undefined) {
    const capMessage = walletRedeemCapError(v.walletRedeemCapType, v.walletRedeemCapValue);
    if (capMessage) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['walletRedeemCapValue'], message: capMessage });
  }
  if (v.serviceChargeType === undefined || v.serviceChargeValue === undefined) return;
  const message = serviceChargeError(v.serviceChargeType, v.serviceChargeValue);
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['serviceChargeValue'], message });
}

/** The offer fields (slabs) an Outlet Admin may edit. */
const outletOfferFields = {
  firstTimeDiscount: discountOverrideSchema,
  achariyaFirstTimeDiscount: discountOverrideSchema,
  repeatDiscount: discountOverrideSchema,
  referralDiscount: discountOverrideSchema,
  /** @deprecated Older builds: sets all three discount slabs' types. */
  discountType: discountTypeSchema,
  firstTimeDiscountType: discountTypeSchema,
  repeatDiscountType: discountTypeSchema,
  referralDiscountType: discountTypeSchema,
  purchasePointsType: discountTypeSchema,
  referralPointsType: discountTypeSchema,
  cashRewardPurchaseType: discountTypeSchema,
  cashRewardReferralType: discountTypeSchema,
  flatFirstTimeDiscount: flatDiscountSchema,
  flatRepeatDiscount: flatDiscountSchema,
  flatReferralDiscount: flatDiscountSchema,
  flatPurchasePoints: flatRewardSchema,
  flatReferralPoints: flatRewardSchema,
  flatCashRewardPurchase: flatRewardSchema,
  flatCashRewardReferral: flatRewardSchema,
  minBillAmount: minBillAmountSchema,
  walletRedemptionEnabled: z.boolean({ invalid_type_error: 'Wallet redemption must be on or off' }),
  walletRedeemCapType: discountTypeSchema,
  walletRedeemCapValue: walletRedeemCapValueSchema,
  /** First referral bonus: ₹ amount plus % of the bill on a partner's first referral bill here; both 0 = off. */
  firstReferralBonusAmount: flatRewardSchema,
  firstReferralBonusPercentage: percentageSchema,
  gstPercentage: percentageSchema.refine((v) => v <= 50, 'GST cannot exceed 50%'),
  serviceChargeType: serviceChargeTypeSchema,
  serviceChargeValue: serviceChargeValueSchema,
  purchasePointsPercentage: rewardOverrideSchema,
  referralPointsPercentage: rewardOverrideSchema,
  achariyaReferralPointsPercentage: rewardOverrideSchema,
  cashRewardPurchasePercentage: rewardOverrideSchema,
  cashRewardReferralPercentage: rewardOverrideSchema,
};

/** Super Admin only, on top of the offer fields. */
const outletOfferAdminFields = {
  givesCashReward: z.boolean({
    invalid_type_error: 'Cash reward must be on or off',
  }),
  canEditOffers: z.boolean({
    invalid_type_error: 'Outlet editing must be on or off',
  }),
};

export const OUTLET_OFFER_FIELDS = [
  'firstTimeDiscount',
  'achariyaFirstTimeDiscount',
  'repeatDiscount',
  'referralDiscount',
  'firstTimeDiscountType',
  'repeatDiscountType',
  'referralDiscountType',
  'purchasePointsType',
  'referralPointsType',
  'cashRewardPurchaseType',
  'cashRewardReferralType',
  'flatFirstTimeDiscount',
  'flatRepeatDiscount',
  'flatReferralDiscount',
  'flatPurchasePoints',
  'flatReferralPoints',
  'flatCashRewardPurchase',
  'flatCashRewardReferral',
  'minBillAmount',
  'walletRedemptionEnabled',
  'walletRedeemCapType',
  'walletRedeemCapValue',
  'firstReferralBonusAmount',
  'firstReferralBonusPercentage',
  'gstPercentage',
  'serviceChargeType',
  'serviceChargeValue',
  'purchasePointsPercentage',
  'referralPointsPercentage',
  'achariyaReferralPointsPercentage',
  'cashRewardPurchasePercentage',
  'cashRewardReferralPercentage',
  'givesCashReward',
  'canEditOffers',
] as const;

export const outletOffersUpdateSchema = z.object(outletOfferFields).partial().strict().superRefine(refineServiceCharge);

export const outletCreateSchema = z
  .object({
    ...outletProfileFields,
    description: outletProfileFields.description.optional(),
    address: outletProfileFields.address.optional(),
    mapUrl: outletProfileFields.mapUrl.optional(),
    logoUrl: outletProfileFields.logoUrl.optional(),
    images: outletProfileFields.images.optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    // Every offer field is optional on create: omitted keeps the default.
    ...z.object(outletOfferFields).partial().shape,
    ...z.object(outletOfferAdminFields).partial().shape,
    adminEmail: emailSchema,
    adminPassword: outletPasswordSchema,
  })
  .strict()
  .superRefine(refineServiceCharge);

export const outletUpdateSchema = z
  .object({
    ...outletProfileFields,
    ...outletOfferFields,
    ...outletOfferAdminFields,
    status: z.enum(['ACTIVE', 'INACTIVE']),
    adminPassword: outletPasswordSchema,
  })
  .partial()
  .strict()
  .superRefine(refineServiceCharge);

/** Outlet Admins may edit profile fields only — never status or credentials. */
export const outletProfileUpdateSchema = z.object(outletProfileFields).partial().strict();

// ============================================================================
// Web panel admin accounts
// ============================================================================

/**
 * Pages a Super Admin can give an admin. "Admins" (account management) is never in this list:
 * only Super Admins have it.
 */
export const ADMIN_PAGES = ['dashboard', 'partners', 'outlets', 'transactions', 'settings', 'finance', 'merchants', 'merchant-payouts'] as const;

export const ADMIN_PAGE_LABELS: Record<(typeof ADMIN_PAGES)[number], string> = {
  dashboard: 'Dashboard',
  partners: 'Partners',
  outlets: 'Outlets',
  transactions: 'Transactions',
  settings: 'Programme settings',
  finance: 'Finance (wallets & payouts)',
  merchants: 'Merchant Partners',
  'merchant-payouts': 'Merchant payouts (Finance)',
};

const adminPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(200)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must contain letters and numbers');

const adminAccountFields = {
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: emailSchema,
  mobile: normalizedMobileSchema,
  position: z.string().trim().min(2, 'Position must be at least 2 characters').max(80),
  pages: z.array(z.enum(ADMIN_PAGES)).max(ADMIN_PAGES.length).transform((pages) => [...new Set(pages)]),
  canDelete: z.boolean(),
  isActive: z.boolean(),
};

export const adminAccountCreateSchema = z
  .object({
    ...adminAccountFields,
    isActive: adminAccountFields.isActive.optional(),
    password: adminPasswordSchema,
  })
  .strict();

/** Every field optional; a password resets the account's password. */
export const adminAccountUpdateSchema = z.object({ ...adminAccountFields, password: adminPasswordSchema }).partial().strict();

export const mediaUploadSchema = z
  .object({
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    base64: z.string().min(1).max(4_000_000, 'Image is too large (max ~3 MB)'),
  })
  .strict();

export const qrCodeInputSchema = z.string().trim().min(1, 'QR code is required').max(512);

export const scanRequestSchema = z.object({ qrCode: qrCodeInputSchema }).strict();

export const billAmountSchema = z
  .number({ invalid_type_error: 'Bill amount must be a number' })
  .finite()
  .positive('Bill amount must be greater than 0')
  .max(10_000_000, 'Bill amount is too large')
  .refine(hasAtMostTwoDecimals, 'Bill amount can have at most 2 decimal places');

export const referredCustomerSchema = z
  .object({
    name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(100),
    mobile: normalizedMobileSchema,
    email: z
      .union([emailSchema, z.literal('')])
      .optional()
      .nullable()
      .transform((v) => (v ? v : null)),
  })
  .strict();

/**
 * Strict: any client attempt to send discount, partner type, first-time status,
 * outlet or partner identifiers is rejected rather than silently trusted.
 */
export const billPreviewSchema = z
  .object({
    qrCode: qrCodeInputSchema,
    billAmount: billAmountSchema,
    customer: referredCustomerSchema.optional(),
    /** FIXED-discount outlets: the ₹ discount picked for this bill; the server caps it. */
    flatDiscount: flatDiscountSchema.optional(),
    /** Optional outlet coupon code to apply. */
    couponCode: z
      .string()
      .trim()
      .min(1, 'Enter a coupon code')
      .max(40, 'Coupon code is too long')
      .transform((v) => v.toUpperCase())
      .optional(),
  })
  .strict();

export const billCreateSchema = billPreviewSchema
  .extend({
    idempotencyKey: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Invalid idempotency key'),
    settingsVersion: z.string().datetime({ message: 'Invalid settings version' }).optional(),
  })
  .strict();

export const billHistoryQuerySchema = paginationQuerySchema.extend({
  range: z.enum(['today', 'all']).default('all'),
});

export const customerLookupQuerySchema = z.object({ mobile: normalizedMobileSchema }).strict();

// ============================================================================
// Super Admin: read-only list queries
// ============================================================================

/** A real calendar date as YYYY-MM-DD (IST calendar on the server). */
const adminDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be in YYYY-MM-DD format')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, 'Please enter a valid date');

/**
 * Shared by every admin list: an inclusive from–to date filter (either end optional) and
 * `format=csv` to download the whole filtered result instead of one JSON page.
 */
const adminFilterFields = {
  from: adminDateSchema.optional(),
  to: adminDateSchema.optional(),
  format: z.enum(['json', 'csv']).default('json'),
};

const fromNotAfterTo = (v: { from?: string; to?: string }) => !v.from || !v.to || v.from <= v.to;
const fromNotAfterToError = {
  message: 'The start date cannot be after the end date',
  path: ['from'],
};

export const adminPartnerListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED']).optional(),
    /** Partners with / without at least one successful referral. */
    referrals: z.enum(['with', 'without']).optional(),
    sort: z.enum(['newest', 'oldest', 'name']).default('newest'),
    /** Only partners whose birthday is today (IST). */
    birthday: z.enum(['today']).optional(),
    ...adminFilterFields,
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

export const adminTransactionListQuerySchema = paginationQuerySchema
  .extend({
    outletId: z.string().uuid().optional(),
    partnerId: z.string().uuid().optional(),
    type: z.enum(['DIRECT_PARTNER', 'REFERRAL', 'WALLET_REDEEM']).optional(),
    notification: z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']).optional(),
    programme: z.enum(['all', 'lmw', 'merchant']).default('lmw'),
    range: z.enum(['today', '7d', '30d', 'all']).default('all'),
    ...adminFilterFields,
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

export const adminOutletListQuerySchema = z
  .object({
    search: z.string().trim().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    ...adminFilterFields,
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

/** Single partner: the activity log (own purchases, successful referrals, redemptions, QR shares). */
export const adminPartnerActivityQuerySchema = paginationQuerySchema
  .extend({
    outletId: z.string().uuid().optional(),
    kind: z.enum(['PURCHASE', 'REFERRAL', 'REDEMPTION', 'SHARE']).optional(),
    ...adminFilterFields,
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

/** Single outlet: wallet redemptions made there. */
export const adminOutletRedemptionsQuerySchema = paginationQuerySchema
  .extend(adminFilterFields)
  .refine(fromNotAfterTo, fromNotAfterToError);

/** Dashboard period; defaults to the last 30 days. */
export const adminDashboardQuerySchema = z
  .object({
    ...adminFilterFields,
    source: z.enum(['live', 'test']).default('live'),
    outletId: z.string().trim().min(1).max(64).optional(),
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

/** Dashboard search across partners and outlets. */
export const adminSearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Enter something to search for').max(100),
});

/** A partner's registered mobile number (any common Indian format) or email, resolved to the stored form. */
export const partnerLoginIdentifierSchema = z
  .string()
  .trim()
  .min(3, 'Enter your mobile number or email')
  .max(200)
  .transform((identifier) =>
    identifier.includes('@')
      ? { kind: 'email' as const, value: identifier.toLowerCase() }
      : { kind: 'mobile' as const, value: normalizeIndianMobile(identifier) }
  )
  .refine((v) => (v.kind === 'email' ? emailSchema.safeParse(v.value).success : /^[6-9]\d{9}$/.test(v.value)), {
    message: 'Enter a valid 10-digit mobile number or email address',
  });

/** Partner sign-in, step 1: ask for a one-time code for the registered mobile number or email. */
export const partnerLoginOtpRequestSchema = z.object({ identifier: partnerLoginIdentifierSchema });

/** Partner sign-in, step 2: the registered mobile number or email plus the 6-digit code. No password. */
export const partnerLoginSchema = z.object({
  identifier: partnerLoginIdentifierSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

/**
 * Partner sign-in with a password: only Partner App versions from before code sign-in (v1.0.0, still
 * installed as APKs) send it. The current app signs in with a code only.
 */
export const partnerPasswordLoginSchema = z.object({
  identifier: partnerLoginIdentifierSchema,
  password: z.string().min(1, 'Password is required').max(200),
});

/** Partner profile edit: any subset of the registration details, plus the profile photo. */
export const partnerProfileUpdateSchema = z
  .object({
    name: partnerNameSchema,
    mobile: normalizedMobileSchema,
    email: emailSchema,
    ...partnerAddressFields,
    dateOfBirth: dateOfBirthSchema.nullable(),
    photoUrl: imageUrlSchema.nullable(),
    /** Can be changed, not removed: payouts need it. */
    upiId: upiIdSchema,
  })
  .partial()
  .strict();

/** Super Admin partner edit. */
export const adminPartnerUpdateSchema = z
  .object({
    status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED']),
    category: z.enum(['ACHARIYA', 'NON_ACHARIYA']),
  })
  .partial()
  .strict()
  .refine((v) => v.status !== undefined || v.category !== undefined, 'Nothing to update');

// ============================================================================
// Cash reward payouts & Finance
// ============================================================================

/** A manual payout request is for the whole available balance; the body is empty. */
export const payoutRequestSchema = z.object({}).strict();

export const financeReportQuerySchema = paginationQuerySchema
  .extend({
    partnerId: z.string().uuid().optional(),
    status: z.enum(['PENDING', 'PAID', 'FAILED']).optional(),
    from: adminDateSchema.optional(),
    to: adminDateSchema.optional(),
    /** xlsx: the payout sheet (Payouts + Wallets) for the same filter. */
    format: z.enum(['json', 'xlsx']).default('json'),
  })
  .refine(fromNotAfterTo, fromNotAfterToError);

export const payoutUploadSchema = z
  .object({
    fileName: z.string().trim().min(1, 'File name is required').max(200),
    base64: z.string().min(1, 'The file is empty').max(14_000_000, 'The file is too large (max ~10 MB)'),
    apply: z.boolean(),
  })
  .strict()
  .refine((v) => /\.(xlsx|csv)$/i.test(v.fileName), {
    message: 'Upload the payout sheet as .xlsx or .csv',
    path: ['fileName'],
  });

/** Columns of the payout sheet, in order: the export has all of them, Finance fills the last three. */
export const PAYOUT_SHEET_COLUMNS = [
  'payout_id',
  'partner_id',
  'partner_name',
  'mobile',
  'upi_id',
  'amount',
  'requested_on',
  'source',
  'upi_txn_ref',
  'paid_on',
  'status',
] as const;

// ============================================================================
// Wallet redemption, notifications & push
// ============================================================================

export const redeemScanSchema = z.object({ qrCode: z.string().trim().min(1, 'QR code is required').max(1024) }).strict();

/**
 * Outlet Admin app versions from before redeem bills (v1.0.0) redeem with this: the rupees to take
 * off and the bill. The server turns it into a redeem bill.
 */
export const redeemSchema = z
  .object({
    qrCode: z.string().trim().min(1, 'QR code is required').max(1024),
    rupees: z
      .number({ invalid_type_error: 'Amount must be a number' })
      .finite()
      .positive('Amount must be greater than 0')
      .max(10_000_000, 'Amount is too large')
      .refine(hasAtMostTwoDecimals, 'Amount can have at most 2 decimal places'),
    billAmount: z
      .number({ invalid_type_error: 'Bill amount must be a number' })
      .finite()
      .positive('Bill amount must be greater than 0')
      .max(10_000_000, 'Bill amount is too large')
      .refine(hasAtMostTwoDecimals, 'Bill amount can have at most 2 decimal places')
      .optional(),
  })
  .strict()
  .refine((v) => v.billAmount === undefined || v.rupees <= v.billAmount, {
    message: 'The amount to redeem cannot be more than the bill',
    path: ['rupees'],
  });

// ============================================================================
// Partner-to-partner wallet transfer
// ============================================================================

/** A partner can send at most this share of their wallet in one transfer. */
export const MAX_WALLET_TRANSFER_PERCENT = 50;

const transferPointsSchema = z
  .number({ invalid_type_error: 'Amount must be a number' })
  .finite()
  .positive('Amount must be greater than 0')
  .max(100_000_000, 'Amount is too large')
  .refine(hasAtMostTwoDecimals, 'Amount can have at most 2 decimal places');

/** Look up the partner to send to: by their registered mobile number only. */
export const walletTransferRecipientQuerySchema = z.object({ mobile: normalizedMobileSchema }).strict();

/** Wallet page history: filter by kind and an inclusive IST date range; the app asks for more by raising the limit. */
export const PARTNER_TRANSACTIONS_MAX_LIMIT = 500;
export const partnerTransactionsQuerySchema = z
  .object({
    type: z.enum(['ALL', 'BILLS', 'PURCHASE', 'REFERRAL', 'CASHBACK', 'RECEIVED', 'SENT', 'REDEEMED']).default('ALL'),
    from: adminDateSchema.optional(),
    to: adminDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(PARTNER_TRANSACTIONS_MAX_LIMIT).default(50),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'The start date cannot be after the end date', path: ['from'] });

/** Step 1: ask for the one-time code that confirms this transfer. */
export const walletTransferOtpSchema = z.object({ mobile: normalizedMobileSchema, points: transferPointsSchema }).strict();

/** Step 2: send. `points` is in wallet points (the app converts a rupee amount at the ratio). */
export const walletTransferSchema = z
  .object({
    mobile: normalizedMobileSchema,
    points: transferPointsSchema,
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
    idempotencyKey: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Invalid idempotency key'),
  })
  .strict();

export const pushTokenSchema = z
  .object({
    token: z
      .string()
      .trim()
      .regex(/^(Expo|Exponent)PushToken\[[^\]]+\]$/, 'Invalid push token'),
    platform: z.enum(['ios', 'android', 'web']).optional(),
  })
  .strict();

/** POST /partner/wallet/redeem-qr: the outlet to redeem at (older apps send no body: any outlet). */
export const redeemQrCreateSchema = z
  .object({
    outletId: z.string().uuid('Choose an outlet to redeem at').optional(),
  })
  .strict();

// ============================================================================
// Outlet Coupons
// ============================================================================

export const COUPON_TYPES = ['SINGLE', 'UNIQUE_SERIAL', 'UNIQUE_RANDOM'] as const;
export const MAX_COUPON_BATCH_SIZE = 2000;
export const MIN_COUPON_RANDOM_LENGTH = 4;
export const MAX_COUPON_RANDOM_LENGTH = 8;

export const couponNameSchema = z.string().trim().min(2, 'Coupon name must be at least 2 characters').max(100, 'Coupon name is too long');

export const couponSingleCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, 'Coupon code must be at least 3 characters')
  .max(40, 'Coupon code can be at most 40 characters')
  .regex(/^[A-Z0-9-]+$/, 'Coupon code can contain only letters, numbers and hyphens');

export const couponTagSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'Enter the coupon denoting code (e.g. HEL)')
  .max(12, 'Denoting code can be at most 12 characters')
  .regex(/^[A-Z0-9]+$/, 'Denoting code can contain only letters and numbers');

export const couponDiscountValueSchema = z
  .number({ invalid_type_error: 'Discount value must be a number' })
  .finite()
  .positive('Discount value must be greater than 0')
  .max(MAX_FLAT_DISCOUNT_RUPEES, `Discount value cannot exceed ₹${MAX_FLAT_DISCOUNT_RUPEES}`)
  .refine(hasAtMostTwoDecimals, 'Discount value can have at most 2 decimal places');

export const couponValidTillSchema = adminDateSchema;

export const couponCreateSchema = z
  .object({
    name: couponNameSchema,
    type: z.enum(COUPON_TYPES, {
      errorMap: () => ({ message: 'Coupon type must be SINGLE, UNIQUE_SERIAL or UNIQUE_RANDOM' }),
    }),
    code: couponSingleCodeSchema.optional(),
    tag: couponTagSchema.optional(),
    serialStart: z.number({ invalid_type_error: 'Start number must be a number' }).int('Start number must be a whole number').min(1, 'Start number must be at least 1').max(99999999).optional(),
    serialEnd: z.number({ invalid_type_error: 'End number must be a number' }).int('End number must be a whole number').min(1, 'End number must be at least 1').max(99999999).optional(),
    serialWidth: z.number({ invalid_type_error: 'Digit length must be a number' }).int().min(1).max(8).optional(),
    randomLength: z
      .number({ invalid_type_error: 'Random code length must be a number' })
      .int('Random code length must be a whole number')
      .min(MIN_COUPON_RANDOM_LENGTH, `Random code length must be at least ${MIN_COUPON_RANDOM_LENGTH}`)
      .max(MAX_COUPON_RANDOM_LENGTH, `Random code length can be at most ${MAX_COUPON_RANDOM_LENGTH}`)
      .optional(),
    quantity: z
      .number({ invalid_type_error: 'Quantity must be a number' })
      .int('Quantity must be a whole number')
      .min(1, 'Generate at least 1 coupon')
      .max(MAX_COUPON_BATCH_SIZE, `At most ${MAX_COUPON_BATCH_SIZE} unique codes can be generated at once`)
      .optional(),
    discountType: discountTypeSchema,
    discountValue: couponDiscountValueSchema,
    minBillAmount: minBillAmountSchema.default(0),
    validTill: couponValidTillSchema,
    isActive: z.boolean().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.discountType === 'PERCENTAGE' && v.discountValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountValue'],
        message: 'Percentage discount cannot exceed 100%',
      });
    }
    if (v.type === 'SINGLE') {
      if (!v.code) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['code'], message: 'Enter a coupon code' });
      }
    } else if (v.type === 'UNIQUE_SERIAL') {
      if (!v.tag) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tag'], message: 'Enter the coupon denoting code (e.g. HEL)' });
      }
      if (v.serialStart === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['serialStart'], message: 'Enter the starting serial number' });
      }
      if (v.serialEnd === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['serialEnd'], message: 'Enter the ending serial number' });
      }
      if (v.serialStart !== undefined && v.serialEnd !== undefined) {
        if (v.serialEnd < v.serialStart) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['serialEnd'], message: 'Ending number cannot be less than starting number' });
        } else if (v.serialEnd - v.serialStart + 1 > MAX_COUPON_BATCH_SIZE) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['serialEnd'],
            message: `Serial range can generate at most ${MAX_COUPON_BATCH_SIZE} codes at once`,
          });
        }
      }
    } else if (v.type === 'UNIQUE_RANDOM') {
      if (!v.tag) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tag'], message: 'Enter the coupon denoting code (e.g. HEL)' });
      }
      if (v.randomLength === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['randomLength'], message: 'Choose random code length (4 to 8)' });
      }
      if (v.quantity === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quantity'], message: 'Enter how many unique codes to generate' });
      }
    }
  });

export const couponUpdateSchema = z
  .object({
    name: couponNameSchema,
    code: couponSingleCodeSchema,
    discountType: discountTypeSchema,
    discountValue: couponDiscountValueSchema,
    minBillAmount: minBillAmountSchema,
    validTill: couponValidTillSchema,
    isActive: z.boolean(),
  })
  .partial()
  .strict()
  .superRefine((v, ctx) => {
    if (v.discountType === 'PERCENTAGE' && v.discountValue !== undefined && v.discountValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountValue'],
        message: 'Percentage discount cannot exceed 100%',
      });
    }
  });

export const couponValidateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'Enter a coupon code')
      .max(40, 'Coupon code is too long')
      .transform((v) => v.toUpperCase()),
    billAmount: billAmountSchema.optional(),
  })
  .strict();

export * from './merchant';
