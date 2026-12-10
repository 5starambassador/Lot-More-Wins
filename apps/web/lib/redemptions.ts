import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import type { Outlet as OutletRow, Partner } from '@prisma/client';
import type {
  BillCalculation,
  BillRecord,
  RedeemQr,
  RedeemScanResult,
  RedemptionReceipt,
  ScannedPartner,
} from '@lotmorewins/types';
import prisma from './prisma';
import { HttpError, signToken, verifyToken } from './auth';
import {
  assertOutletCanTransact,
  billInclude,
  calculateRedeemBill,
  outletBillTerms,
  pricingVersion,
  serializeBill,
} from './billing';
import { getProgramSettings, requireConfiguredSettings } from './settings';
import { availablePoints, lockWallet, redeemQrWorth, rupeeValueOf, spendWalletPoints } from './points';
import { redeemedNotificationRow } from './partner-notifications';
import { checkOtherProgramme, lockPersonAtOutlet } from './cross-programme';

/**
 * Wallet redemption. The partner generates a short-lived, single-use redeem QR in the app, worth
 * their whole wallet. It is one of the three QRs a bill can take (with the Personal Discount
 * QR and a Referral QR, never together): the Outlet Admin scans it, enters the bill, and the
 * wallet pays up to the outlet's maximum wallet redemption (half the bill by default; never more
 * than the QR is worth or the live balance). The
 * customer pays the rest. Nothing is held when the QR is generated, so whatever the QR was worth
 * beyond what the bill used simply stays in the wallet. A redeem bill gets no discount and earns
 * no rewards. Points are spent from the soonest-expiring entries first. The QR carries only a
 * signed token: the partner and balance are always read from the database.
 */

const Decimal = Prisma.Decimal;

export const REDEEM_QR_PREFIX = 'LMW-RDM.';
export const REDEEM_QR_TTL_SEC = 10 * 60;

export function isRedeemQr(raw: string): boolean {
  return raw.trim().startsWith(REDEEM_QR_PREFIX);
}

// ============================================================================
// Short redeem codes: typed at the outlet in place of scanning the QR
// ============================================================================

/** No look-alikes (0/O, 1/I/L), so a code read aloud or off a screen is typed right. */
const SHORT_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SHORT_CODE_LENGTH = 8;
const SHORT_CODE_PATTERN = new RegExp('^[' + SHORT_CODE_ALPHABET + ']{' + SHORT_CODE_LENGTH + '}$');

/**
 * The stored form of a typed short code (upper case, no spaces or dashes), or null when the input is
 * not one. "LMW-RDM." in front is allowed: Outlet Admin builds from before short codes send only
 * input starting with it down the redeem path.
 */
export function normalizeShortCode(raw: string): string | null {
  let value = raw.trim().toUpperCase();
  if (value.startsWith(REDEEM_QR_PREFIX)) value = value.slice(REDEEM_QR_PREFIX.length);
  value = value.replace(/[\s-]/g, '');
  return SHORT_CODE_PATTERN.test(value) ? value : null;
}

/** "K7Q29XPA" → "K7Q2-9XPA", as the partner sees it. */
export function formatShortCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** A redeem QR, or its short code: either goes down the redeem bill path. */
export function isRedeemInput(raw: string): boolean {
  return normalizeShortCode(raw) !== null || isRedeemQr(raw);
}

function newShortCode(): string {
  let code = '';
  for (let i = 0; i < SHORT_CODE_LENGTH; i++) code += SHORT_CODE_ALPHABET[crypto.randomInt(SHORT_CODE_ALPHABET.length)];
  return code;
}

/** Stores a short code for the redeem QR (retrying the rare clash) and prunes expired ones. */
async function createShortCode(qrCode: string, partnerId: string, expiresAt: Date): Promise<string> {
  await prisma.redeemCode.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newShortCode();
    try {
      await prisma.redeemCode.create({ data: { code, qrCode, partnerId, expiresAt } });
      return code;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
  }
  throw new HttpError(503, 'Could not create a redeem code. Please try again.', 'REDEEM_CODE_UNAVAILABLE');
}

/**
 * The full redeem QR for what the outlet entered: a scanned QR as it is, a typed short code as the
 * QR it stands for. An unknown or expired short code is refused like an expired QR.
 */
export async function resolveRedeemInput(raw: string): Promise<string> {
  const short = normalizeShortCode(raw);
  if (!short) return raw;
  const row = await prisma.redeemCode.findUnique({ where: { code: short } });
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(
      422,
      'This redeem code has expired or is not valid. Ask the partner to generate a new one.',
      'REDEEM_QR_INVALID'
    );
  }
  return row.qrCode;
}

function scannedPartner(partner: Partner): ScannedPartner {
  return {
    id: partner.id,
    partnerCode: partner.partnerCode,
    name: partner.name,
    mobile: partner.mobile,
    email: partner.email,
  };
}

/**
 * The redeem QR is behind two Super Admin settings: the redeem QR itself (off by default) and the
 * whole wallet. 422, not 403: Outlet Admin apps sign out on 403s.
 */
function assertRedeemEnabled(settings: { redeemQrEnabled: boolean; walletEnabled: boolean }) {
  if (!settings.walletEnabled) {
    throw new HttpError(422, 'The wallet is temporarily not available', 'WALLET_DISABLED');
  }
  if (!settings.redeemQrEnabled) {
    throw new HttpError(422, 'Wallet redemption is turned off', 'REDEEM_DISABLED');
  }
}

/**
 * The outlet takes redeem QRs (its wallet redemption switch on and a maximum wallet redemption above
 * 0), and the QR was made for it (when it names one).
 */
function assertOutletRedeems(
  outlet: Pick<OutletRow, 'id' | 'walletRedemptionEnabled' | 'walletRedeemCapValue'>,
  qrOutletId: string | null
) {
  if (!outlet.walletRedemptionEnabled || outlet.walletRedeemCapValue.lte(0)) {
    throw new HttpError(422, 'Wallet redemption is not available at this outlet', 'OUTLET_REDEEM_DISABLED');
  }
  if (qrOutletId && qrOutletId !== outlet.id) {
    throw new HttpError(
      422,
      'This redeem QR was generated for another outlet. Ask the partner to generate one for this outlet.',
      'REDEEM_QR_OTHER_OUTLET'
    );
  }
}

/**
 * A redeem QR for the partner's whole wallet. With an outlet (current apps) only that outlet can
 * scan it, and the outlet must be active with wallet redemption on; older apps send none.
 */
export async function createRedeemQr(partnerId: string, outletId?: string): Promise<RedeemQr> {
  const settings = await getProgramSettings();
  assertRedeemEnabled(settings);
  const partner = await prisma.partner.findUnique({ where: { id: partnerId } });
  if (!partner) throw new HttpError(404, 'Partner account not found', 'PARTNER_NOT_FOUND');
  if (partner.status !== 'ACTIVE') {
    throw new HttpError(403, 'This partner account is not active', 'PARTNER_INACTIVE');
  }
  const outlet = outletId
    ? await prisma.outlet.findUnique({ where: { id: outletId }, select: { id: true, name: true, status: true, walletRedemptionEnabled: true, walletRedeemCapType: true, walletRedeemCapValue: true } })
    : null;
  if (outletId && (!outlet || outlet.status !== 'ACTIVE')) {
    throw new HttpError(404, 'This outlet is not available', 'OUTLET_NOT_FOUND');
  }
  if (outlet) assertOutletRedeems(outlet, null);

  const balance = await availablePoints(prisma, partnerId);
  const maxPoints = redeemQrWorth(balance);
  if (maxPoints.lte(0) || rupeeValueOf(maxPoints, settings.pointsToRupees).lte(0)) {
    throw new HttpError(422, 'Your wallet has nothing to redeem yet', 'NO_POINTS');
  }

  // The QR's worth is signed into it, so the outlet can never take more than the wallet held then.
  const token = signToken(
    { typ: 'redeem', partnerId, jti: crypto.randomUUID(), maxPoints: maxPoints.toString(), ...(outlet && { outletId: outlet.id }) },
    REDEEM_QR_TTL_SEC
  );
  const code = `${REDEEM_QR_PREFIX}${token}`;
  const expiresAt = new Date(Date.now() + REDEEM_QR_TTL_SEC * 1000);
  // The same QR as a short text code, for the outlet to type when the QR will not scan.
  const shortCode = await createShortCode(code, partnerId, expiresAt);
  return {
    code,
    shortCode: formatShortCode(shortCode),
    expiresAt: expiresAt.toISOString(),
    partner: {
      id: partner.id,
      partnerCode: partner.partnerCode,
      name: partner.name,
      mobile: partner.mobile,
    },
    balancePoints: balance.toNumber(),
    rupeeValue: rupeeValueOf(balance, settings.pointsToRupees).toNumber(),
    maxPoints: maxPoints.toNumber(),
    maxRupees: rupeeValueOf(maxPoints, settings.pointsToRupees).toNumber(),
    pointsRatio: { ...settings.pointsToRupees },
    outlet: outlet ? { id: outlet.id, name: outlet.name } : null,
    ...(outlet && { walletRedeemCapType: outlet.walletRedeemCapType, walletRedeemCapValue: outlet.walletRedeemCapValue.toNumber() }),
  };
}

/** Verifies the signature and expiry of a scanned redeem QR. */
function parseRedeemQr(raw: string) {
  const value = raw.trim();
  const payload = value.startsWith(REDEEM_QR_PREFIX) ? verifyToken(value.slice(REDEEM_QR_PREFIX.length)) : null;
  if (
    !payload ||
    payload.typ !== 'redeem' ||
    typeof payload.partnerId !== 'string' ||
    typeof payload.jti !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    throw new HttpError(
      422,
      'This redeem QR has expired or is not valid. Ask the partner to generate a new one.',
      'REDEEM_QR_INVALID'
    );
  }
  // QRs generated before redeem bills carry no worth: the live balance applies to them.
  const maxPoints = typeof payload.maxPoints === 'string' ? new Decimal(payload.maxPoints) : null;
  return {
    partnerId: payload.partnerId,
    tokenId: payload.jti,
    // QRs from older apps name no outlet: any outlet with wallet redemption on can take them.
    outletId: typeof payload.outletId === 'string' ? payload.outletId : null,
    maxPoints,
    expiresAt: new Date(payload.exp * 1000),
  };
}

async function activePartner(db: Prisma.TransactionClient | typeof prisma, partnerId: string) {
  const partner = await db.partner.findUnique({ where: { id: partnerId } });
  if (!partner || partner.status !== 'ACTIVE') {
    throw new HttpError(422, 'The partner linked to this QR code is not active', 'PARTNER_INACTIVE');
  }
  return partner;
}

async function assertQrUnused(db: Prisma.TransactionClient | typeof prisma, tokenId: string) {
  if (await db.pointsRedemption.findUnique({ where: { tokenId }, select: { id: true } })) {
    throw new HttpError(409, 'This redeem QR has already been used. Ask the partner to generate a new one.', 'REDEEM_QR_USED');
  }
}

/** The QR's worth, capped by the live balance. */
function usableWorth(qrMaxPoints: Prisma.Decimal | null, balance: Prisma.Decimal) {
  const worth = qrMaxPoints ?? redeemQrWorth(balance);
  return Decimal.max(0, Decimal.min(worth, balance));
}

export async function scanRedeemQr(outlet: OutletRow, rawValue: string): Promise<RedeemScanResult> {
  assertOutletCanTransact(outlet);
  const { partnerId, tokenId, maxPoints, expiresAt, outletId } = parseRedeemQr(await resolveRedeemInput(rawValue));
  assertOutletRedeems(outlet, outletId);
  await assertQrUnused(prisma, tokenId);

  const [partner, settings, balance] = await Promise.all([
    activePartner(prisma, partnerId),
    requireConfiguredSettings(),
    availablePoints(prisma, partnerId),
  ]);
  assertRedeemEnabled(settings);
  const worth = usableWorth(maxPoints, balance);
  const terms = outletBillTerms(settings, outlet);
  return {
    partner: scannedPartner(partner),
    balancePoints: balance.toNumber(),
    rupeeValue: rupeeValueOf(balance, settings.pointsToRupees).toNumber(),
    maxPoints: worth.toNumber(),
    maxRupees: rupeeValueOf(worth, settings.pointsToRupees).toNumber(),
    pointsRatio: { ...settings.pointsToRupees },
    walletRedeemCapType: terms.walletRedeemCap.type,
    walletRedeemCapValue: terms.walletRedeemCap.value,
    gstPercentage: terms.gstPercentage,
    serviceChargeType: terms.serviceChargeType,
    serviceChargeValue: terms.serviceChargeValue,
    expiresAt: expiresAt.toISOString(),
    settingsVersion: pricingVersion(settings.updatedAt, terms.version),
  };
}

/** Bill preview for a redeem QR: what the wallet pays and what the customer pays. */
export async function previewRedeemBill(
  outlet: OutletRow,
  input: { qrCode: string; billAmount: number; customer?: unknown }
): Promise<BillCalculation> {
  assertOutletCanTransact(outlet);
  if (input.customer) {
    throw new HttpError(400, 'Customer details apply only to referral QR codes', 'CUSTOMER_NOT_ALLOWED');
  }
  const { partnerId, tokenId, maxPoints, outletId } = parseRedeemQr(await resolveRedeemInput(input.qrCode));
  assertOutletRedeems(outlet, outletId);
  await assertQrUnused(prisma, tokenId);
  const [partner, settings, balance] = await Promise.all([
    activePartner(prisma, partnerId),
    requireConfiguredSettings(),
    availablePoints(prisma, partnerId),
  ]);
  assertRedeemEnabled(settings);
  const calc = calculateRedeemBill(
    settings,
    { qrMaxPoints: usableWorth(maxPoints, balance), balancePoints: balance, partnerCategory: partner.category },
    input.billAmount,
    outletBillTerms(settings, outlet)
  );
  return { ...calc, otherProgrammeBill: await checkOtherProgramme(prisma, 'LMW', outlet.id, partner.mobile, input.billAmount) };
}

function generateBillNumber() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `LMW-B-${ymd}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Completes a redeem bill: spends the wallet part (at most the outlet's maximum wallet redemption) and records the bill and
 * the redemption in one transaction. Idempotent per (outlet, idempotencyKey); each redeem QR works
 * once.
 */
export async function createRedeemBill(
  outlet: OutletRow,
  adminId: string,
  input: {
    qrCode: string;
    billAmount: number;
    customer?: unknown;
    idempotencyKey: string;
    settingsVersion?: string;
    /** Old Outlet Admin apps only: the exact wallet amount asked for; refused if the bill cannot take it. */
    requestedRupees?: number;
  }
): Promise<{ bill: BillRecord; replayed: boolean }> {
  if (input.customer) {
    throw new HttpError(400, 'Customer details apply only to referral QR codes', 'CUSTOMER_NOT_ALLOWED');
  }
  const { partnerId, tokenId, maxPoints, outletId } = parseRedeemQr(await resolveRedeemInput(input.qrCode));

  try {
    return await prisma.$transaction(
      async (tx) => {
        // Re-read the outlet inside the transaction so a just-deactivated outlet cannot bill.
        const currentOutlet = await tx.outlet.findUniqueOrThrow({ where: { id: outlet.id } });
        assertOutletCanTransact(currentOutlet);
        assertOutletRedeems(currentOutlet, outletId);

        // Serialize spends of the same wallet so the balance cannot be spent twice.
        await lockWallet(tx, partnerId);

        const replay = await tx.bill.findUnique({
          where: { outletId_idempotencyKey: { outletId: outlet.id, idempotencyKey: input.idempotencyKey } },
          include: { ...billInclude, redemption: { select: { tokenId: true } } },
        });
        if (replay) {
          const sameRequest =
            replay.redemption?.tokenId === tokenId && replay.billAmount.equals(new Decimal(input.billAmount).toDecimalPlaces(2));
          if (!sameRequest) {
            throw new HttpError(409, 'This request key was already used for a different bill', 'IDEMPOTENCY_CONFLICT');
          }
          return { bill: serializeBill(replay), replayed: true };
        }
        await assertQrUnused(tx, tokenId);

        const partner = await activePartner(tx, partnerId);
        // The same meal must not also be a merchant referral bill.
        await lockPersonAtOutlet(tx, outlet.id, partner.mobile);
        await checkOtherProgramme(tx, 'LMW', outlet.id, partner.mobile, input.billAmount);
        const settings = await requireConfiguredSettings(tx);
        assertRedeemEnabled(settings);
        const balance = await availablePoints(tx, partnerId);
        const requested = input.requestedRupees === undefined ? undefined : new Decimal(input.requestedRupees).toDecimalPlaces(2);
        const calc = calculateRedeemBill(
          settings,
          {
            qrMaxPoints: usableWorth(maxPoints, balance),
            balancePoints: balance,
            partnerCategory: partner.category,
            requestedRupees: requested,
          },
          input.billAmount,
          outletBillTerms(settings, currentOutlet)
        );
        if (requested && requested.gt(calc.walletRedeemAmount)) {
          throw new HttpError(
            422,
            `At most ₹${calc.walletRedeemAmount.toFixed(2)} can be paid from the wallet on this bill (this outlet's maximum wallet redemption). Enter that amount or less.`,
            'REDEEM_OVER_LIMIT'
          );
        }
        if (input.settingsVersion && input.settingsVersion !== calc.settingsVersion) {
          throw new HttpError(
            409,
            "Programme settings or this outlet's offers were updated. Please review the updated amounts and confirm again.",
            'SETTINGS_CHANGED',
            { calculation: calc }
          );
        }
        if (calc.walletRedeemPoints <= 0) {
          throw new HttpError(422, 'The partner has nothing in the wallet to redeem', 'INSUFFICIENT_POINTS');
        }

        const points = new Decimal(calc.walletRedeemPoints);
        await spendWalletPoints(tx, partnerId, points, 'The partner does not have enough in the wallet for this amount');

        const created = await tx.bill.create({
          data: {
            billNumber: generateBillNumber(),
            outletId: outlet.id,
            qrCodeId: null,
            transactionType: 'WALLET_REDEEM',
            partnerId,
            isFirstTime: false,
            billAmount: calc.billAmount,
            discountPercentage: 0,
            discountAmount: 0,
            taxableAmount: calc.taxableAmount,
            serviceChargeType: calc.serviceChargeType,
            serviceChargeValue: calc.serviceChargeValue,
            serviceChargeAmount: calc.serviceChargeAmount,
            gstPercentage: calc.gstPercentage,
            gstAmount: calc.gstAmount,
            walletRedeemPoints: calc.walletRedeemPoints,
            walletRedeemAmount: calc.walletRedeemAmount,
            finalAmount: calc.finalAmount,
            settingsVersion: new Date(settings.updatedAt),
            outletSettingsVersion: new Date(calc.outletSettingsVersion),
            partnerCategory: calc.partnerCategory,
            pointsRatioPoints: calc.pointsRatio.points,
            pointsRatioRupees: calc.pointsRatio.rupees,
            pointsBasis: calc.pointsBasis,
            notificationStatus: 'PENDING',
            idempotencyKey: input.idempotencyKey,
            createdByAdminId: adminId,
          },
        });
        await tx.pointsRedemption.create({
          data: {
            partnerId,
            outletId: outlet.id,
            createdByAdminId: adminId,
            points,
            rupeeValue: calc.walletRedeemAmount,
            billAmount: calc.billAmount,
            pointsRatioPoints: calc.pointsRatio.points,
            pointsRatioRupees: calc.pointsRatio.rupees,
            tokenId,
            billId: created.id,
          },
        });
        await tx.notification.create({
          data: {
            ...redeemedNotificationRow({
              partnerId,
              points,
              rupeeValue: new Decimal(calc.walletRedeemAmount),
              outletName: currentOutlet.name,
              billAmount: new Decimal(calc.billAmount),
            }),
            billId: created.id,
          },
        });

        const bill = await tx.bill.findUniqueOrThrow({ where: { id: created.id }, include: billInclude });
        return { bill: serializeBill(bill), replayed: false };
      },
      { maxWait: 10_000, timeout: 20_000 }
    );
  } catch (error) {
    // A concurrent request with the same idempotency key won the insert: replay it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.bill.findUnique({
        where: { outletId_idempotencyKey: { outletId: outlet.id, idempotencyKey: input.idempotencyKey } },
        include: billInclude,
      });
      if (existing) return { bill: serializeBill(existing), replayed: true };
      throw new HttpError(409, 'This redeem QR has already been used. Ask the partner to generate a new one.', 'REDEEM_QR_USED');
    }
    throw error;
  }
}

/**
 * Wallet redemption from Outlet Admin app versions from before redeem bills (v1.0.0): they send the
 * bill and the rupees to take off, and expect a redemption receipt back. It becomes a redeem bill,
 * so the same rules apply (at most the outlet's maximum wallet redemption); an amount the bill cannot take is refused with
 * the most it can. The QR is the idempotency key, so a retry replays the same receipt.
 */
export async function createLegacyRedemption(
  outlet: OutletRow,
  adminId: string,
  input: { qrCode: string; rupees: number; billAmount?: number }
): Promise<{ receipt: RedemptionReceipt; bill: BillRecord }> {
  if (input.billAmount === undefined) {
    throw new HttpError(400, 'Enter the bill amount to redeem against', 'BILL_AMOUNT_REQUIRED');
  }
  const qrCode = await resolveRedeemInput(input.qrCode);
  const { partnerId, tokenId } = parseRedeemQr(qrCode);
  const { bill, replayed } = await createRedeemBill(outlet, adminId, {
    qrCode,
    billAmount: input.billAmount,
    idempotencyKey: `legacy-redeem-${tokenId}`,
    requestedRupees: input.rupees,
  });

  const [partner, settings, balance] = await Promise.all([
    prisma.partner.findUniqueOrThrow({ where: { id: partnerId } }),
    getProgramSettings(),
    availablePoints(prisma, partnerId),
  ]);
  const receipt: RedemptionReceipt = {
    id: bill.id,
    points: bill.walletRedeemPoints,
    rupeeValue: bill.walletRedeemAmount,
    billAmount: bill.billAmount,
    payableAmount: bill.finalAmount,
    partner: scannedPartner(partner),
    outlet: bill.outlet,
    balancePoints: balance.toNumber(),
    balanceRupeeValue: rupeeValueOf(balance, settings.pointsToRupees).toNumber(),
    createdAt: bill.createdAt,
    replayed,
  };
  return { receipt, bill };
}
