import type { InviteApp, InviteInfo, ReferralCheck } from '@lotmorewins/invite';
import type {
  ApiResponse,
  HealthCheckResponse,
  WalletTransferOtpPayload,
  CreateRedeemQrPayload,
  PartnerLatestBill,
  WalletTransferOtpResponse,
  WalletTransferPayload,
  WalletTransferRecipient,
  WalletTransferResponse,
  OtpSendPayload,
  OtpSendResponse,
  OtpVerifyPayload,
  OtpVerifyResponse,
  PartnerOnboardingPayload,
  BillDeletionResult,
  PartnerRegistrationCheckPayload,
  PartnerRegistrationCheckResponse,
  OutletOption,
  PartnerOnboardingResponse,
  PartnerQrResponse,
  PartnerQrCardResponse,
  QRCodeType,
  PartnerLoginOtpRequestPayload,
  PartnerLoginOtpResponse,
  PartnerLoginPayload,
  PaginatedResponse,
  ProgramSettings,
  UpdateProgramSettingsPayload,
  SuperAdminProfile,
  Outlet,
  AdminOutlet,
  CreateOutletPayload,
  UpdateOutletPayload,
  UpdateOutletProfilePayload,
  MediaUploadPayload,
  MediaUploadResponse,
  LoginPayload,
  OutletAdminSession,
  ScanResult,
  BillPreviewPayload,
  BillCreatePayload,
  BillCalculation,
  BillCreateResponse,
  BillRecord,
  BillHistoryRange,
  BillHistorySummary,
  CustomerLookup,
  PartnerWallet,
  DiwaliLeaderboard,
  DiwaliRegistrationLeaderboard,
  PartnerReferralHistory,
  PartnerRegistrationReferralsPage,
  PartnerTransaction,
  PartnerTransactionsPage,
  PartnerTransactionsQuery,
  PartnerHome,
  PartnerOffers,
  PartnerNotification,
  PartnerNotificationPage,
  PushTokenPayload,
  RedeemQr,
  RedeemScanResult,
  RedeemPayload,
  RedemptionReceipt,
  UpdatePartnerProfilePayload,
  AdminDashboard,
  AdminSearchResult,
  AdminPartnerDetail,
  AdminPartnerListItem,
  AdminPartnerListQuery,
  AdminTransactionListQuery,
  AdminTransactionPage,
  AdminDashboardQuery,
  AdminDateRangeQuery,
  AdminOutletListQuery,
  AdminOutletRedemptionsPage,
  AdminOutletRedemptionsQuery,
  AdminPartnerActivityPage,
  AdminPartnerActivityQuery,
  AdminTestPushResult,
  AdminAccount,
  CreateAdminAccountPayload,
  UpdateAdminAccountPayload,
  DeletionImpact,
  AdminOutletOption,
  OutletSettingsView,
  UpdateOutletOffersPayload,
  OutletOfferChangeRecord,
  PayoutRequestResponse,
  CashWallet,
  UpdateAdminPartnerPayload,
  FinanceReport,
  FinanceReportQuery,
  PayoutUploadPayload,
  PayoutUploadResult,
  PayoutUploadRecord,
  OutletCouponRecord,
  OutletCouponDetail,
  CreateOutletCouponPayload,
  UpdateOutletCouponPayload,
  ValidateCouponPayload,
  ValidatedCoupon,
  AdminMerchantBill,
  AdminMerchantDetail,
  AdminMerchantListItem,
  AdminMerchantOutlet,
  AdminMerchantPayout,
  AdminMerchantPayoutList,
  AdminMerchantReport,
  MerchantBillCreated,
  MerchantBillPreview,
  MerchantOutletBill,
  MerchantOutletBillList,
  OutletHistoryFilter,
  OutletHistoryPage,
  MerchantProgramSettings,
  MerchantScanResult,
  MerchantStatus,
  WeeklyPayoutRunResult,
} from '@lotmorewins/types';

export interface ApiClientConfig {
  baseUrl: string;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  getAuthToken?: () => string | null | Promise<string | null>;
}

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
  timeoutMs?: number;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly getAuthToken?: () => string | null | Promise<string | null>;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...config.defaultHeaders,
    };
    this.timeoutMs = config.timeoutMs ?? 15000;
    this.getAuthToken = config.getAuthToken;
  }

  public async request<T = unknown>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { params, timeoutMs, headers = {}, ...customConfig } = options;
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

    let urlString = `${this.baseUrl}${cleanEndpoint}`;
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          searchParams.append(key, String(value));
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        urlString += (urlString.includes('?') ? '&' : '?') + queryString;
      }
    }

    const mergedHeaders: Record<string, string> = {
      ...this.defaultHeaders,
      ...(headers as Record<string, string>),
    };

    if (this.getAuthToken && !mergedHeaders.Authorization) {
      const token = await this.getAuthToken();
      if (token) {
        mergedHeaders.Authorization = `Bearer ${token}`;
      }
    }

    const controller = new AbortController();
    const effectiveTimeout = timeoutMs ?? this.timeoutMs;
    const timeoutId = setTimeout(() => controller.abort(), effectiveTimeout);

    try {
      const response = await fetch(urlString, {
        ...customConfig,
        headers: mergedHeaders,
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const data = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        let errorMessage = `HTTP Error ${response.status}: ${response.statusText}`;
        let errorCode: string | undefined;
        let errorDetails: unknown;

        if (isJson && typeof data === 'object' && data !== null) {
          const jsonObj = data as Record<string, unknown>;
          if (typeof jsonObj.message === 'string') {
            errorMessage = jsonObj.message;
          }
          if (typeof jsonObj.code === 'string') {
            errorCode = jsonObj.code;
          }
          errorDetails = jsonObj.details || jsonObj.errors;
        }

        throw new ApiClientError(response.status, errorMessage, errorCode, errorDetails);
      }

      return data as T;
    } catch (error: unknown) {
      if (error instanceof ApiClientError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ApiClientError(408, `Request timed out after ${effectiveTimeout}ms`, 'TIMEOUT');
      }
      const message = error instanceof Error ? error.message : 'Unknown network error';
      throw new ApiClientError(0, message, 'NETWORK_ERROR');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  public get<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  public post<T, B = unknown>(endpoint: string, body?: B, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public put<T, B = unknown>(endpoint: string, body?: B, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public patch<T, B = unknown>(endpoint: string, body?: B, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public delete<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  public checkHealth(): Promise<HealthCheckResponse> {
    return this.get<HealthCheckResponse>('/health');
  }

  // ==========================================================================
  // Phase 2: Onboarding & Authentication Methods
  // ==========================================================================

  public sendOtp(payload: OtpSendPayload): Promise<OtpSendResponse> {
    return this.post<OtpSendResponse>('/auth/otp', payload);
  }

  public verifyOtp(payload: OtpVerifyPayload): Promise<OtpVerifyResponse> {
    return this.put<OtpVerifyResponse>('/auth/otp', payload);
  }

  /** Registration step 1: whether the mobile number or email already belongs to a partner. */
  public checkPartnerRegistration(payload: PartnerRegistrationCheckPayload): Promise<ApiResponse<PartnerRegistrationCheckResponse>> {
    return this.post<ApiResponse<PartnerRegistrationCheckResponse>>('/partner/onboarding/check', payload);
  }

  public registerPartner(payload: PartnerOnboardingPayload): Promise<ApiResponse<PartnerOnboardingResponse>> {
    return this.post<ApiResponse<PartnerOnboardingResponse>>('/partner/onboarding', payload);
  }

  /** Public: whether a referral code can be used to register in `app`, and who it belongs to. */
  public checkReferral(code: string, app: InviteApp): Promise<ApiResponse<ReferralCheck>> {
    return this.get<ApiResponse<ReferralCheck>>(`/invite/${encodeURIComponent(code)}`, { params: { app } });
  }

  /** The signed-in partner's or outlet's own permanent invite link. */
  public getInvite(role: 'partner' | 'outlet'): Promise<ApiResponse<InviteInfo>> {
    return this.get<ApiResponse<InviteInfo>>(`/${role}/invite`);
  }

  /** Partner sign-in, step 1: sends a one-time code on the channel set by the Super Admin. */
  public requestPartnerLoginOtp(
    payload: PartnerLoginOtpRequestPayload
  ): Promise<ApiResponse<PartnerLoginOtpResponse>> {
    return this.post<ApiResponse<PartnerLoginOtpResponse>>('/partner/auth/otp', payload);
  }

  /** Partner sign-in, step 2: registered mobile/email plus the code; returns the same session shape as onboarding. */
  public partnerLogin(payload: PartnerLoginPayload): Promise<ApiResponse<PartnerOnboardingResponse>> {
    return this.post<ApiResponse<PartnerOnboardingResponse>>('/partner/auth/login', payload);
  }

  public getPartnerQrCodes(): Promise<ApiResponse<PartnerQrResponse>> {
    return this.get<ApiResponse<PartnerQrResponse>>('/partner/qr');
  }

  /** The partner is identified by the Bearer token only. */
  public getPartnerMe(): Promise<ApiResponse<PartnerOnboardingResponse>> {
    return this.get<ApiResponse<PartnerOnboardingResponse>>('/partner/me');
  }

  /** Edits the partner's own profile. A new mobile or email must have been OTP-verified first. */
  public updatePartnerProfile(payload: UpdatePartnerProfilePayload): Promise<ApiResponse<PartnerOnboardingResponse>> {
    return this.patch<ApiResponse<PartnerOnboardingResponse>>('/partner/me', payload);
  }

  /** Public: the first-purchase and birthday offers advertised during registration. */
  public getPartnerOffers(): Promise<ApiResponse<PartnerOffers>> {
    return this.get<ApiResponse<PartnerOffers>>('/partner/offers');
  }

  /** Referral progress, current offers and the unread notification count for the Home screen. */
  public getPartnerHome(): Promise<ApiResponse<PartnerHome>> {
    return this.get<ApiResponse<PartnerHome>>('/partner/home');
  }

  /** Records one tap of "Share QR" on the referral QR page (Super Admin tracking). */
  /** The partner's own QR as a branded PNG card, for download and sharing. */
  public getPartnerQrCard(type: QRCodeType): Promise<ApiResponse<PartnerQrCardResponse>> {
    return this.get<ApiResponse<PartnerQrCardResponse>>('/partner/qr-card', {
      params: { type },
      timeoutMs: 30000,
    });
  }

  public trackReferralShare(): Promise<ApiResponse<{ recorded: boolean }>> {
    return this.post<ApiResponse<{ recorded: boolean }>>('/partner/referral-share');
  }

  /** Totals and the bills closed at outlets with this partner's referral QR. */
  public getPartnerReferralHistory(page = 1, limit = 20): Promise<ApiResponse<PartnerReferralHistory>> {
    return this.get<ApiResponse<PartnerReferralHistory>>('/partner/referral-history', { params: { page, limit } });
  }

  /** Totals and history of partners who registered naming this partner in "Referred by". */
  public getPartnerRegistrationReferrals(page = 1, limit = 20): Promise<ApiResponse<PartnerRegistrationReferralsPage>> {
    return this.get<ApiResponse<PartnerRegistrationReferralsPage>>('/partner/registration-referrals', { params: { page, limit } });
  }

  public getPartnerNotifications(page = 1, limit = 30): Promise<ApiResponse<PartnerNotificationPage>> {
    return this.get<ApiResponse<PartnerNotificationPage>>('/partner/notifications', { params: { page, limit } });
  }

  public getPartnerNotification(id: string): Promise<ApiResponse<PartnerNotification>> {
    return this.get<ApiResponse<PartnerNotification>>(`/partner/notifications/${encodeURIComponent(id)}`);
  }

  public markPartnerNotificationsRead(): Promise<ApiResponse<{ updated: number }>> {
    return this.post<ApiResponse<{ updated: number }>>('/partner/notifications/read');
  }

  public registerPushToken(payload: PushTokenPayload): Promise<ApiResponse<{ registered: boolean }>> {
    return this.post<ApiResponse<{ registered: boolean }>>('/partner/push-token', payload);
  }

  public removePushToken(token: string): Promise<ApiResponse<{ removed: boolean }>> {
    return this.delete<ApiResponse<{ removed: boolean }>>('/partner/push-token', { params: { token } });
  }


  /** Active outlets managed by the Super Admin. */
  public getOutlets(): Promise<ApiResponse<Outlet[]>> {
    return this.get<ApiResponse<Outlet[]>>('/outlets');
  }

  /** Public: active outlet names for the "Referred by" list shown while registering. */
  public getOutletOptions(): Promise<ApiResponse<OutletOption[]>> {
    return this.get<ApiResponse<OutletOption[]>>('/outlets/options');
  }

  // ==========================================================================
  // Phase 3: Super Admin (session cookie on the web panel)
  // ==========================================================================

  public adminLogin(payload: LoginPayload): Promise<ApiResponse<{ admin: SuperAdminProfile }>> {
    return this.post<ApiResponse<{ admin: SuperAdminProfile }>>('/admin/auth/login', payload);
  }

  public adminLogout(): Promise<ApiResponse<{ signedOut: boolean }>> {
    return this.post<ApiResponse<{ signedOut: boolean }>>('/admin/auth/logout');
  }

  public getAdminSettings(): Promise<ApiResponse<ProgramSettings>> {
    return this.get<ApiResponse<ProgramSettings>>('/admin/settings');
  }

  public updateAdminSettings(payload: UpdateProgramSettingsPayload): Promise<ApiResponse<ProgramSettings>> {
    return this.put<ApiResponse<ProgramSettings>>('/admin/settings', payload);
  }

  public listAdminOutlets(query: AdminOutletListQuery = {}): Promise<ApiResponse<AdminOutlet[]>> {
    return this.get<ApiResponse<AdminOutlet[]>>('/admin/outlets', {
      params: { ...query },
    });
  }

  /** Wallet redemptions made at one outlet, with totals for the date filter. */
  public getAdminOutletRedemptions(
    id: string,
    query: AdminOutletRedemptionsQuery = {}
  ): Promise<ApiResponse<AdminOutletRedemptionsPage>> {
    return this.get<ApiResponse<AdminOutletRedemptionsPage>>(`/admin/outlets/${encodeURIComponent(id)}/redemptions`, {
      params: { ...query },
    });
  }

  public getAdminOutlet(id: string): Promise<ApiResponse<AdminOutlet>> {
    return this.get<ApiResponse<AdminOutlet>>(`/admin/outlets/${encodeURIComponent(id)}`);
  }

  public createAdminOutlet(payload: CreateOutletPayload): Promise<ApiResponse<AdminOutlet>> {
    return this.post<ApiResponse<AdminOutlet>>('/admin/outlets', payload);
  }

  public updateAdminOutlet(id: string, payload: UpdateOutletPayload): Promise<ApiResponse<AdminOutlet>> {
    return this.patch<ApiResponse<AdminOutlet>>(`/admin/outlets/${encodeURIComponent(id)}`, payload);
  }

  /** `from` / `to` set the period of the dashboard's metrics and charts (default: last 30 days). */
  /** Partners (name, mobile, email, code, id) and outlets matching one query, for the dashboard search. */
  public adminSearch(q: string): Promise<ApiResponse<AdminSearchResult>> {
    return this.get<ApiResponse<AdminSearchResult>>('/admin/search', {
      params: { q },
    });
  }

  public getAdminDashboard(query: AdminDashboardQuery = {}): Promise<ApiResponse<AdminDashboard>> {
    return this.get<ApiResponse<AdminDashboard>>('/admin/dashboard', {
      params: { ...query },
    });
  }

  public listAdminPartners(query: AdminPartnerListQuery = {}): Promise<PaginatedResponse<AdminPartnerListItem>> {
    return this.get<PaginatedResponse<AdminPartnerListItem>>('/admin/partners', { params: { ...query } });
  }

  public getAdminPartner(id: string): Promise<ApiResponse<AdminPartnerDetail>> {
    return this.get<ApiResponse<AdminPartnerDetail>>(`/admin/partners/${encodeURIComponent(id)}`);
  }

  /** One partner's activity log: own purchases, successful referrals, redemptions and QR shares. */
  /** Outlet ids and names for filter dropdowns (any admin with Outlets, Partners or Transactions). */
  public listAdminOutletOptions(): Promise<ApiResponse<AdminOutletOption[]>> {
    return this.get<ApiResponse<AdminOutletOption[]>>('/admin/outlets', {
      params: { view: 'options' },
    });
  }

  // --- Admin accounts (Super Admin only) -------------------------------------------------

  public getAdminMe(): Promise<ApiResponse<{ admin: SuperAdminProfile }>> {
    return this.get<ApiResponse<{ admin: SuperAdminProfile }>>('/admin/auth/me');
  }

  public listAdminAccounts(): Promise<ApiResponse<AdminAccount[]>> {
    return this.get<ApiResponse<AdminAccount[]>>('/admin/admins');
  }

  public createAdminAccount(payload: CreateAdminAccountPayload): Promise<ApiResponse<AdminAccount>> {
    return this.post<ApiResponse<AdminAccount>>('/admin/admins', payload);
  }

  public updateAdminAccount(id: string, payload: UpdateAdminAccountPayload): Promise<ApiResponse<AdminAccount>> {
    return this.patch<ApiResponse<AdminAccount>>(`/admin/admins/${encodeURIComponent(id)}`, payload);
  }

  public deleteAdminAccount(id: string): Promise<ApiResponse<{ deleted: boolean }>> {
    return this.delete<ApiResponse<{ deleted: boolean }>>(`/admin/admins/${encodeURIComponent(id)}`);
  }

  // --- Permanent deletes (need the page and the delete permission) ----------------------

  public getPartnerDeletionImpact(id: string): Promise<ApiResponse<DeletionImpact>> {
    return this.get<ApiResponse<DeletionImpact>>(`/admin/partners/${encodeURIComponent(id)}/deletion`);
  }

  public deleteAdminPartner(id: string): Promise<ApiResponse<DeletionImpact>> {
    return this.delete<ApiResponse<DeletionImpact>>(`/admin/partners/${encodeURIComponent(id)}`, { timeoutMs: 60000 });
  }

  public getOutletDeletionImpact(id: string): Promise<ApiResponse<DeletionImpact>> {
    return this.get<ApiResponse<DeletionImpact>>(`/admin/outlets/${encodeURIComponent(id)}/deletion`);
  }

  public deleteAdminOutlet(id: string): Promise<ApiResponse<DeletionImpact>> {
    return this.delete<ApiResponse<DeletionImpact>>(`/admin/outlets/${encodeURIComponent(id)}`, { timeoutMs: 60000 });
  }

  public deleteAdminTransaction(id: string): Promise<ApiResponse<BillDeletionResult>> {
    return this.delete<ApiResponse<BillDeletionResult>>(`/admin/transactions/${encodeURIComponent(id)}`);
  }

  /** Activate / deactivate a partner or change their classification (Achariya / Non-Achariya). */
  public updateAdminPartner(id: string, payload: UpdateAdminPartnerPayload): Promise<ApiResponse<AdminPartnerDetail>> {
    return this.patch<ApiResponse<AdminPartnerDetail>>(`/admin/partners/${encodeURIComponent(id)}`, payload);
  }

  /** Audit log of an outlet's offer settings (discounts, GST, cash reward, edit permission), newest first. */
  public getAdminOutletOfferChanges(id: string): Promise<ApiResponse<OutletOfferChangeRecord[]>> {
    return this.get<ApiResponse<OutletOfferChangeRecord[]>>(`/admin/outlets/${encodeURIComponent(id)}/offer-changes`);
  }

  // --- Outlet coupons (Super Admin) ------------------------------------------------------

  public listAdminOutletCoupons(outletId: string): Promise<ApiResponse<OutletCouponRecord[]>> {
    return this.get<ApiResponse<OutletCouponRecord[]>>(`/admin/outlets/${encodeURIComponent(outletId)}/coupons`);
  }

  public getAdminOutletCoupon(outletId: string, couponId: string): Promise<ApiResponse<OutletCouponDetail>> {
    return this.get<ApiResponse<OutletCouponDetail>>(
      `/admin/outlets/${encodeURIComponent(outletId)}/coupons/${encodeURIComponent(couponId)}`
    );
  }

  public createAdminOutletCoupon(outletId: string, payload: CreateOutletCouponPayload): Promise<ApiResponse<OutletCouponRecord>> {
    return this.post<ApiResponse<OutletCouponRecord>>(`/admin/outlets/${encodeURIComponent(outletId)}/coupons`, payload, {
      timeoutMs: 30000,
    });
  }

  public updateAdminOutletCoupon(
    outletId: string,
    couponId: string,
    payload: UpdateOutletCouponPayload
  ): Promise<ApiResponse<OutletCouponRecord>> {
    return this.patch<ApiResponse<OutletCouponRecord>>(
      `/admin/outlets/${encodeURIComponent(outletId)}/coupons/${encodeURIComponent(couponId)}`,
      payload
    );
  }

  public deleteAdminOutletCoupon(outletId: string, couponId: string): Promise<ApiResponse<{ deleted: boolean }>> {
    return this.delete<ApiResponse<{ deleted: boolean }>>(
      `/admin/outlets/${encodeURIComponent(outletId)}/coupons/${encodeURIComponent(couponId)}`
    );
  }

  // --- Finance: partner wallets and payouts (needs the finance page) ---------------------

  /** Wallet totals, per-partner balances and payouts for the filter; format=xlsx on the same route downloads the payout sheet. */
  public getFinanceReport(query: FinanceReportQuery = {}): Promise<ApiResponse<FinanceReport>> {
    return this.get<ApiResponse<FinanceReport>>('/admin/finance/payouts', {
      params: { ...query },
    });
  }

  /** Validates a filled-in payout sheet (apply: false) or validates and applies it in one transaction (apply: true). */
  public uploadPayoutSheet(payload: PayoutUploadPayload): Promise<ApiResponse<PayoutUploadResult>> {
    return this.post<ApiResponse<PayoutUploadResult>>('/admin/finance/payouts/upload', payload, { timeoutMs: 120000 });
  }

  /** Payout sheets applied so far, newest first: who uploaded which file and what it changed. */
  public listPayoutUploads(): Promise<ApiResponse<PayoutUploadRecord[]>> {
    return this.get<ApiResponse<PayoutUploadRecord[]>>('/admin/finance/payouts/upload');
  }

  // --- Merchant Partner programme (needs the merchants page) ------------------------------

  public listAdminMerchants(
    query: { page?: number; limit?: number; search?: string; status?: MerchantStatus } = {}
  ): Promise<PaginatedResponse<AdminMerchantListItem>> {
    return this.get<PaginatedResponse<AdminMerchantListItem>>('/admin/merchants', { params: { ...query } });
  }

  public getAdminMerchant(id: string): Promise<ApiResponse<AdminMerchantDetail>> {
    return this.get<ApiResponse<AdminMerchantDetail>>(`/admin/merchants/${encodeURIComponent(id)}`);
  }

  /** Onboards a merchant partner (ACTIVE unless a status is given); they set a password with "Forgot password". */
  public createAdminMerchant(payload: AdminMerchantPayload): Promise<ApiResponse<AdminMerchantDetail>> {
    return this.post<ApiResponse<AdminMerchantDetail>>('/admin/merchants', payload);
  }

  /** Details, status (approve / suspend / reject) and the partner's own rates (null = outlet rate, then default). */
  public updateAdminMerchant(id: string, payload: Partial<AdminMerchantPayload>): Promise<ApiResponse<AdminMerchantDetail>> {
    return this.patch<ApiResponse<AdminMerchantDetail>>(`/admin/merchants/${encodeURIComponent(id)}`, payload);
  }

  /** Wallet correction: + credit, − debit (never below zero). */
  public adjustAdminMerchantWallet(id: string, payload: { amount: number; note: string }): Promise<ApiResponse<{ balance: number; entryId: string }>> {
    return this.post<ApiResponse<{ balance: number; entryId: string }>>(`/admin/merchants/${encodeURIComponent(id)}/adjustments`, payload);
  }

  public listAdminMerchantBills(
    query: { page?: number; limit?: number; merchantId?: string; outletId?: string; search?: string; from?: string; to?: string } = {}
  ): Promise<PaginatedResponse<AdminMerchantBill> & { totals: { bills: number; sales: number; discount: number; commission: number } }> {
    return this.get('/admin/merchants/bills', { params: { ...query } });
  }

  /** Cancels a merchant bill: it stays on record, leaves every total, and its commission is taken back. */
  public cancelAdminMerchantBill(billId: string, reason: string): Promise<ApiResponse<AdminMerchantBill>> {
    return this.post<ApiResponse<AdminMerchantBill>>(`/admin/merchants/bills/${encodeURIComponent(billId)}/cancel`, { reason });
  }

  public getMerchantProgramSettings(): Promise<ApiResponse<MerchantProgramSettings>> {
    return this.get<ApiResponse<MerchantProgramSettings>>('/admin/merchants/settings');
  }

  public updateMerchantProgramSettings(
    payload: Partial<Omit<MerchantProgramSettings, 'pointsPerRupee'>>
  ): Promise<ApiResponse<MerchantProgramSettings>> {
    return this.patch<ApiResponse<MerchantProgramSettings>>('/admin/merchants/settings', payload);
  }

  public listAdminMerchantOutlets(): Promise<ApiResponse<AdminMerchantOutlet[]>> {
    return this.get<ApiResponse<AdminMerchantOutlet[]>>('/admin/merchants/outlets');
  }

  public updateAdminMerchantOutlet(
    id: string,
    payload: { merchantProgramEnabled?: boolean; merchantCommissionPercentage?: number | null; merchantDiscountPercentage?: number | null }
  ): Promise<ApiResponse<AdminMerchantOutlet>> {
    return this.patch<ApiResponse<AdminMerchantOutlet>>(`/admin/merchants/outlets/${encodeURIComponent(id)}`, payload);
  }

  public getAdminMerchantReport(query: { from?: string; to?: string } = {}): Promise<ApiResponse<AdminMerchantReport>> {
    return this.get<ApiResponse<AdminMerchantReport>>('/admin/merchants/report', { params: { ...query } });
  }

  // --- Merchant payouts (needs the merchant-payouts page) ---------------------------------

  /** format=xlsx on the same route downloads the payout sheet. */
  public listAdminMerchantPayouts(
    query: { page?: number; limit?: number; search?: string; merchantId?: string; status?: string; from?: string; to?: string } = {}
  ): Promise<ApiResponse<AdminMerchantPayoutList>> {
    return this.get<ApiResponse<AdminMerchantPayoutList>>('/admin/merchants/payouts', { params: { ...query } });
  }

  /** "Run now": this IST week's payouts, whatever the weekday. */
  public runMerchantWeeklyPayouts(): Promise<ApiResponse<WeeklyPayoutRunResult>> {
    return this.post<ApiResponse<WeeklyPayoutRunResult>>('/admin/merchants/payouts/run', undefined, { timeoutMs: 120000 });
  }

  public uploadMerchantPayoutSheet(payload: PayoutUploadPayload): Promise<ApiResponse<PayoutUploadResult>> {
    return this.post<ApiResponse<PayoutUploadResult>>('/admin/merchants/payouts/upload', payload, { timeoutMs: 120000 });
  }

  public listMerchantPayoutUploads(): Promise<ApiResponse<PayoutUploadRecord[]>> {
    return this.get<ApiResponse<PayoutUploadRecord[]>>('/admin/merchants/payouts/upload');
  }

  /** A payout outside the weekly run: the amount given, or the whole wallet balance. */
  public createAdminMerchantPayout(merchantId: string, payload: { amount?: number; note?: string } = {}): Promise<ApiResponse<AdminMerchantPayout>> {
    return this.post<ApiResponse<AdminMerchantPayout>>(`/admin/merchants/${encodeURIComponent(merchantId)}/payouts`, payload);
  }

  /** Cancels a Pending payout; its amount goes back into the wallet. */
  public cancelAdminMerchantPayout(payoutId: string, note: string): Promise<ApiResponse<AdminMerchantPayout>> {
    return this.post<ApiResponse<AdminMerchantPayout>>(`/admin/merchants/payouts/${encodeURIComponent(payoutId)}/cancel`, { note });
  }

  // --- Outlet Admin: merchant referral bills (Bearer outlet admin token) -------------------

  /** A scanned merchant QR or typed code: the partner and the rates at this outlet. */
  public scanMerchantQr(code: string): Promise<ApiResponse<MerchantScanResult>> {
    return this.post<ApiResponse<MerchantScanResult>>('/outlet/merchant/scan', { code });
  }

  public previewMerchantBill(payload: { code: string; billAmount: number; guestMobile?: string }): Promise<ApiResponse<MerchantBillPreview>> {
    return this.post<ApiResponse<MerchantBillPreview>>('/outlet/merchant/bills/preview', payload);
  }

  /** Idempotent per idempotencyKey: a retry returns the original bill with replayed: true. */
  public createMerchantBill(payload: {
    code: string;
    billAmount: number;
    guest: { mobile: string; name: string };
    idempotencyKey: string;
  }): Promise<ApiResponse<MerchantBillCreated>> {
    return this.post<ApiResponse<MerchantBillCreated>>('/outlet/merchant/bills', payload, { timeoutMs: 30000 });
  }

  public getMerchantBillForOutlet(id: string): Promise<ApiResponse<MerchantOutletBill>> {
    return this.get<ApiResponse<MerchantOutletBill>>(`/outlet/merchant/bills/${encodeURIComponent(id)}`);
  }

  /** LMW and merchant bills of this outlet in one list, newest first. */
  public getOutletHistory(
    query: { page?: number; limit?: number; range?: 'today' | 'all'; programme?: OutletHistoryFilter } = {}
  ): Promise<ApiResponse<OutletHistoryPage>> {
    return this.get<ApiResponse<OutletHistoryPage>>('/outlet/history', { params: { ...query } });
  }

  public listMerchantBillsForOutlet(query: { page?: number; limit?: number; range?: 'today' | 'all' } = {}): Promise<ApiResponse<MerchantOutletBillList>> {
    return this.get<ApiResponse<MerchantOutletBillList>>('/outlet/merchant/bills', { params: { ...query } });
  }

  /** Sends a test notification to the partner's phones and reports the delivery outcome. */
  public sendAdminTestPush(id: string): Promise<ApiResponse<AdminTestPushResult>> {
    return this.post<ApiResponse<AdminTestPushResult>>(`/admin/partners/${encodeURIComponent(id)}/test-push`);
  }

  public getAdminPartnerReferralHistory(id: string, page = 1, limit = 25): Promise<ApiResponse<PartnerReferralHistory>> {
    return this.get<ApiResponse<PartnerReferralHistory>>(`/admin/partners/${encodeURIComponent(id)}/referral-history`, {
      params: { page, limit },
    });
  }

  public getAdminDiwaliLeaderboard(page = 1, limit = 25): Promise<ApiResponse<DiwaliLeaderboard>> {
    return this.get<ApiResponse<DiwaliLeaderboard>>('/admin/diwali-leaderboard', { params: { page, limit } });
  }

  public getAdminDiwaliRegistrationLeaderboard(page = 1, limit = 25): Promise<ApiResponse<DiwaliRegistrationLeaderboard>> {
    return this.get<ApiResponse<DiwaliRegistrationLeaderboard>>('/admin/diwali-leaderboard', { params: { board: 'registrations', page, limit }, timeoutMs: 30000 });
  }

  public getAdminPartnerActivity(id: string, query: AdminPartnerActivityQuery = {}): Promise<ApiResponse<AdminPartnerActivityPage>> {
    return this.get<ApiResponse<AdminPartnerActivityPage>>(`/admin/partners/${encodeURIComponent(id)}/activity`, {
      params: { ...query },
    });
  }

  public listAdminTransactions(query: AdminTransactionListQuery = {}): Promise<ApiResponse<AdminTransactionPage>> {
    return this.get<ApiResponse<AdminTransactionPage>>('/admin/transactions', {
      params: { ...query },
    });
  }

  public uploadMedia(payload: MediaUploadPayload): Promise<ApiResponse<MediaUploadResponse>> {
    return this.post<ApiResponse<MediaUploadResponse>>('/media', payload, {
      timeoutMs: 60000,
    });
  }

  // ==========================================================================
  // Phase 3: Outlet Admin (Bearer token)
  // ==========================================================================

  public outletLogin(payload: LoginPayload): Promise<ApiResponse<OutletAdminSession>> {
    return this.post<ApiResponse<OutletAdminSession>>('/outlet/auth/login', payload);
  }

  public getOutletProfile(): Promise<ApiResponse<Outlet>> {
    return this.get<ApiResponse<Outlet>>('/outlet/profile');
  }

  public updateOutletProfile(payload: UpdateOutletProfilePayload): Promise<ApiResponse<Outlet>> {
    return this.patch<ApiResponse<Outlet>>('/outlet/profile', payload);
  }

  public scanQr(qrCode: string): Promise<ApiResponse<ScanResult>> {
    return this.post<ApiResponse<ScanResult>>('/outlet/scan', { qrCode });
  }

  public previewBill(payload: BillPreviewPayload): Promise<ApiResponse<BillCalculation>> {
    return this.post<ApiResponse<BillCalculation>>('/outlet/bills/preview', payload);
  }

  /** Also sends the bill message before responding, hence the longer timeout. Safe to retry with the same key. */
  public createBill(payload: BillCreatePayload): Promise<ApiResponse<BillCreateResponse>> {
    return this.post<ApiResponse<BillCreateResponse>>('/outlet/bills', payload, { timeoutMs: 45000 });
  }

  public lookupCustomer(mobile: string): Promise<ApiResponse<CustomerLookup | null>> {
    return this.get<ApiResponse<CustomerLookup | null>>('/outlet/customers/lookup', { params: { mobile } });
  }

  public getOutletTransactions(
    page = 1,
    limit = 20,
    range: BillHistoryRange = 'all'
  ): Promise<
    PaginatedResponse<BillRecord> & {
      meta: { range: BillHistoryRange; summary: BillHistorySummary };
    }
  > {
    return this.get('/outlet/transactions', { params: { page, limit, range } });
  }

  /** This outlet's discounts, GST and cash reward, and the change log. */
  public getOutletSettings(): Promise<ApiResponse<OutletSettingsView>> {
    return this.get<ApiResponse<OutletSettingsView>>('/outlet/settings');
  }

  /** Allowed only when the Super Admin turned on "Outlet can edit offers"; every change is audit-logged. */
  public updateOutletSettings(payload: UpdateOutletOffersPayload): Promise<ApiResponse<OutletSettingsView>> {
    return this.patch<ApiResponse<OutletSettingsView>>('/outlet/settings', payload);
  }

  public getOutletBill(id: string): Promise<ApiResponse<BillRecord>> {
    return this.get<ApiResponse<BillRecord>>(`/outlet/bills/${encodeURIComponent(id)}`);
  }

  public resendBillNotification(id: string): Promise<ApiResponse<BillRecord>> {
    return this.post<ApiResponse<BillRecord>>(`/outlet/bills/${encodeURIComponent(id)}/notify`, undefined, {
      timeoutMs: 30000,
    });
  }

  // --- Outlet coupons (Outlet Admin app) -------------------------------------------------

  public listOutletCoupons(): Promise<ApiResponse<OutletCouponRecord[]>> {
    return this.get<ApiResponse<OutletCouponRecord[]>>('/outlet/coupons');
  }

  public getOutletCoupon(couponId: string): Promise<ApiResponse<OutletCouponDetail>> {
    return this.get<ApiResponse<OutletCouponDetail>>(`/outlet/coupons/${encodeURIComponent(couponId)}`);
  }

  public createOutletCoupon(payload: CreateOutletCouponPayload): Promise<ApiResponse<OutletCouponRecord>> {
    return this.post<ApiResponse<OutletCouponRecord>>('/outlet/coupons', payload, { timeoutMs: 30000 });
  }

  public updateOutletCoupon(couponId: string, payload: UpdateOutletCouponPayload): Promise<ApiResponse<OutletCouponRecord>> {
    return this.patch<ApiResponse<OutletCouponRecord>>(`/outlet/coupons/${encodeURIComponent(couponId)}`, payload);
  }

  public deleteOutletCoupon(couponId: string): Promise<ApiResponse<{ deleted: boolean }>> {
    return this.delete<ApiResponse<{ deleted: boolean }>>(`/outlet/coupons/${encodeURIComponent(couponId)}`);
  }

  public validateOutletCoupon(payload: ValidateCouponPayload): Promise<ApiResponse<ValidatedCoupon>> {
    return this.post<ApiResponse<ValidatedCoupon>>('/outlet/coupons/validate', payload);
  }

  // ==========================================================================
  // Partner wallet (Bearer partner token)
  // ==========================================================================

  public getPartnerWallet(): Promise<ApiResponse<PartnerWallet>> {
    return this.get<ApiResponse<PartnerWallet>>('/partner/wallet');
  }

  /** @deprecated UPI payouts ended; returns the empty retired cash wallet. */
  public getPartnerPayouts(): Promise<ApiResponse<CashWallet>> {
    return this.get<ApiResponse<CashWallet>>('/partner/payouts');
  }

  /** @deprecated UPI payouts ended; the server answers 410 PAYOUTS_ENDED. */
  public requestPayout(): Promise<ApiResponse<PayoutRequestResponse>> {
    return this.post<ApiResponse<PayoutRequestResponse>>('/partner/payouts', {});
  }

  /** A fresh, short-lived, single-use QR worth up to half the wallet, for paying part of a bill at an outlet. */
  /** Wallet page history, filtered by kind and IST date range (YYYY-MM-DD, inclusive). */
  public getPartnerTransactions(query: PartnerTransactionsQuery = {}): Promise<ApiResponse<PartnerTransactionsPage>> {
    const params: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params[key] = value;
    return this.get<ApiResponse<PartnerTransactionsPage>>('/partner/transactions', { params });
  }

  /** One transaction (id as listed) for its details page. */
  public getPartnerTransaction(id: string): Promise<ApiResponse<PartnerTransaction>> {
    return this.get<ApiResponse<PartnerTransaction>>(`/partner/transactions/${encodeURIComponent(id)}`);
  }

  /** A redeem QR; with an outlet it works at that outlet only. */
  public createRedeemQr(payload?: CreateRedeemQrPayload): Promise<ApiResponse<RedeemQr>> {
    return this.post<ApiResponse<RedeemQr>>('/partner/wallet/redeem-qr', payload);
  }

  /** The partner's newest own bill (discount or redeem QR), or null. */
  public getPartnerLatestBill(): Promise<ApiResponse<PartnerLatestBill | null>> {
    return this.get<ApiResponse<PartnerLatestBill | null>>('/partner/bills/latest');
  }

  /** The partner registered with this mobile number, to confirm before sending points. */
  public findTransferRecipient(mobile: string): Promise<ApiResponse<WalletTransferRecipient>> {
    return this.get<ApiResponse<WalletTransferRecipient>>(`/partner/wallet/transfer/recipient?mobile=${encodeURIComponent(mobile)}`);
  }

  /** Sends the one-time code that confirms a transfer (on the Super Admin's messaging channel). */
  public requestTransferOtp(payload: WalletTransferOtpPayload): Promise<ApiResponse<WalletTransferOtpResponse>> {
    return this.post<ApiResponse<WalletTransferOtpResponse>>('/partner/wallet/transfer/otp', payload, { timeoutMs: 30000 });
  }

  /** Sends points to another partner's wallet. Idempotent per idempotencyKey. */
  public sendWalletTransfer(payload: WalletTransferPayload): Promise<ApiResponse<WalletTransferResponse>> {
    return this.post<ApiResponse<WalletTransferResponse>>('/partner/wallet/transfer', payload, { timeoutMs: 30000 });
  }

  // ==========================================================================
  // Outlet Admin: wallet redemption (Bearer outlet admin token)
  // ==========================================================================

  /**
   * Resolves a scanned redeem QR to the partner, their live balance and what the QR is worth. The
   * bill is then previewed and completed with previewBill / createBill using the redeem QR.
   */
  public scanRedeemQr(qrCode: string): Promise<ApiResponse<RedeemScanResult>> {
    return this.post<ApiResponse<RedeemScanResult>>('/outlet/redemptions/scan', { qrCode });
  }

  /** @deprecated Redeeming is part of a bill now (previewBill / createBill); the server answers 426. */
  public redeemPoints(payload: RedeemPayload): Promise<ApiResponse<RedemptionReceipt>> {
    return this.post<ApiResponse<RedemptionReceipt>>('/outlet/redemptions', payload, { timeoutMs: 30000 });
  }

  /** Resolves an API-hosted asset path (/api/media/...) against the API origin. */
  public resolveAssetUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    if (/^https?:\/\//i.test(url)) return url;
    const origin = this.baseUrl.replace(/\/api$/, '');
    return `${origin}${url}`;
  }
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  return new ApiClient(config);
}

/** Merchant partner fields the Super Admin sets when adding or editing one. */
export interface AdminMerchantPayload {
  name: string;
  contactName?: string | null;
  mobile: string;
  /** The merchant signs in with it. */
  email: string;
  businessType?: string | null;
  address?: string | null;
  city?: string | null;
  pincode?: string | null;
  upiId?: string | null;
  status?: MerchantStatus;
  commissionOverride?: number | null;
  discountOverride?: number | null;
  referredByText?: string | null;
}
