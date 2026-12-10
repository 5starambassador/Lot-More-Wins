import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { merchantBillCreateSchema } from '@lotmorewins/validation';
import type { MerchantBillPreview, MerchantOutletBill, MerchantScanResult } from '@lotmorewins/types';
import * as Haptics from '../../lib/haptics';
import { Badge, Button, Divider, Field, IconMark, InfoRow, Notice, Panel, Txt } from '../ui';
import apiClient, { describeError, errorCode, isAuthError } from '../../lib/api';
import { formatDateTime, formatINR, formatPercent, newIdempotencyKey, normalizeMobileInput } from '../../lib/format';
import { colors, space } from '../../theme/tokens';
import { OtherProgrammeNotice } from './OtherProgrammeNotice';

const PREVIEW_DEBOUNCE_MS = 450;

/** The scanned merchant partner and what their guests get here. */
export function MerchantCard({ scan, compact = false }: { scan: MerchantScanResult; compact?: boolean }) {
  const m = scan.merchant;
  return (
    <Panel accent style={styles.card}>
      <View style={styles.cardHead}>
        <IconMark name="storefront-outline" size={compact ? 40 : 48} />
        <View style={styles.flex}>
          <Txt variant={compact ? 'bodyMedium' : 'heading'} numberOfLines={1}>
            {m.name}
          </Txt>
          <Txt variant="small" tone="secondary" numberOfLines={1}>
            {[m.merchantCode, m.contactName, m.city].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        {!compact && <Badge label="Merchant partner" tone="gold" />}
      </View>
      {!compact && (
        <>
          <Divider />
          <View style={styles.cardRates}>
            <InfoRow label="Guest discount" value={formatPercent(scan.discountPercentage)} tone="success" />
            <Txt variant="caption" tone="muted">
              Off the guest&apos;s total bill. The merchant partner earns {formatPercent(scan.commissionPercentage)} commission on it.
            </Txt>
          </View>
        </>
      )}
    </Panel>
  );
}

/** The bill laid out like an LMW one: discount, the outlet's service charge and GST, then the whole-rupee total. */
export function MerchantBreakdown({ bill }: { bill: MerchantBillPreview | MerchantOutletBill }) {
  return (
    <View style={styles.lines}>
      <InfoRow label="Bill amount" value={formatINR(bill.billAmount)} />
      <InfoRow
        label={bill.belowMinimumBill ? 'Merchant discount' : `Merchant discount (${formatPercent(bill.discountPercentage)})`}
        value={`− ${formatINR(bill.discountAmount)}`}
        tone="success"
      />
      {bill.belowMinimumBill && (
        <Txt variant="caption" tone="muted">
          Below this outlet&apos;s minimum bill: no discount.
        </Txt>
      )}
      <InfoRow label="After discount" value={formatINR(bill.taxableAmount)} />
      {bill.serviceChargeAmount > 0 && <InfoRow label="Service charge" value={`+ ${formatINR(bill.serviceChargeAmount)}`} />}
      <InfoRow
        label={bill.gstPercentage > 0 ? `GST (${formatPercent(bill.gstPercentage)})` : 'GST'}
        value={bill.gstPercentage > 0 ? `+ ${formatINR(bill.gstAmount)}` : 'Not charged'}
      />
      {bill.roundOffAmount !== 0 && (
        <InfoRow label="Round off" value={`${bill.roundOffAmount > 0 ? '+' : '−'} ${formatINR(Math.abs(bill.roundOffAmount))}`} />
      )}
      <View style={styles.totalGap}>
        <Divider />
      </View>
      <InfoRow label="Guest pays" value={formatINR(bill.finalAmount)} strong tone="gold" />
    </View>
  );
}

/**
 * Merchant referral bill: the guest a merchant partner sent gets the merchant discount, and the
 * partner earns commission. The guest's mobile and name, then the total bill; the server works out
 * every figure and the bill is idempotent per attempt (a retry after a dropped connection returns
 * the same bill).
 */
export function MerchantBillStep({
  qrCode,
  scan,
  onCompleted,
  onCancel,
  onSignedOut,
}: {
  qrCode: string;
  scan: MerchantScanResult;
  onCompleted: (bill: MerchantOutletBill, replayed: boolean) => void;
  onCancel: () => void;
  onSignedOut: () => void;
}) {
  const [mobileText, setMobileText] = useState('');
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<MerchantBillPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const idempotencyKey = useRef(newIdempotencyKey());
  const seq = useRef(0);

  const amount = Number(amountText.replace(/,/g, ''));
  const amountValid = amountText.trim() !== '' && Number.isFinite(amount) && amount > 0;
  // Once the number is complete the server also checks today's LMW bills for this guest.
  const guestMobile = normalizeMobileInput(mobileText) ?? undefined;
  const previewMatches = preview !== null && amountValid && preview.billAmount === Math.round(amount * 100) / 100;

  // A changed bill is a new attempt; the key only survives retries of the same bill.
  useEffect(() => {
    idempotencyKey.current = newIdempotencyKey();
  }, [amountText, mobileText, name]);

  useEffect(() => {
    if (!amountValid) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    const mine = ++seq.current;
    setPreviewing(true);
    const timer = setTimeout(() => {
      apiClient
        .previewMerchantBill({ code: qrCode, billAmount: amount, guestMobile })
        .then((res) => {
          if (mine !== seq.current) return;
          setPreview(res.data);
          setPreviewError(null);
        })
        .catch((err) => {
          if (mine !== seq.current) return;
          if (isAuthError(err)) return onSignedOut();
          setPreview(null);
          setPreviewError(describeError(err, 'Could not work out this bill'));
        })
        .finally(() => {
          if (mine === seq.current) setPreviewing(false);
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountText, qrCode, guestMobile]);

  const submit = async () => {
    if (submitting) return;
    const mobile = normalizeMobileInput(mobileText);
    const parsed = merchantBillCreateSchema.safeParse({
      code: qrCode,
      billAmount: amountValid ? amount : 0,
      guest: { mobile: mobile ?? mobileText, name },
      idempotencyKey: idempotencyKey.current,
    });
    const errs: Record<string, string> = {};
    if (!mobile) errs.mobile = 'Enter a 10-digit Indian mobile number';
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === 'guest' ? String(issue.path[1]) : String(issue.path[0]);
        errs[key === 'billAmount' ? 'amount' : key] ??= issue.message;
      }
    }
    if (Object.keys(errs).length > 0 || !parsed.success) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await apiClient.createMerchantBill(parsed.data);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onCompleted(res.data.bill, res.data.replayed);
    } catch (err) {
      if (isAuthError(err)) return onSignedOut();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const code = errorCode(err);
      if (code === 'MERCHANT_SELF_REFERRAL') setErrors({ mobile: describeError(err) });
      else setSubmitError(describeError(err, 'Could not complete this bill'));
      // A refused bill is final for this attempt; anything else may be retried with the same key.
      if (code === 'DUPLICATE_BILL' || code === 'IDEMPOTENCY_CONFLICT') idempotencyKey.current = newIdempotencyKey();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View>
      <MerchantCard scan={scan} compact />

      <Txt variant="heading" style={styles.sectionTitle}>
        Guest &amp; bill
      </Txt>
      <Txt variant="small" tone="secondary" style={styles.intro}>
        The guest {scan.merchant.name} sent here. Their mobile number keeps them linked to this merchant partner.
      </Txt>

      <Field
        label="Guest mobile number"
        prefix="+91"
        value={mobileText}
        onChangeText={setMobileText}
        error={errors.mobile}
        keyboardType="phone-pad"
        maxLength={14}
        placeholder="98765 43210"
        autoFocus
      />
      <Field
        label="Guest name"
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoCapitalize="words"
        placeholder="Full name"
      />
      <Field
        label="Total bill"
        prefix="₹"
        value={amountText}
        onChangeText={(v) => setAmountText(v.replace(/[^0-9.,]/g, ''))}
        error={errors.amount}
        keyboardType="decimal-pad"
        placeholder="0.00"
        hint="The guest's full bill before the discount, service charge and GST."
        accessory={previewing ? <ActivityIndicator size="small" color={colors.gold} style={styles.spinner} /> : null}
      />

      {previewError && <Notice tone="error" title="Bill not accepted" message={previewError} />}

      {preview && previewMatches && (
        <>
          <OtherProgrammeNotice bill={preview.otherProgrammeBill} />
          <Panel style={styles.breakdown}>
            <MerchantBreakdown bill={preview} />
          </Panel>
        </>
      )}

      {submitError && <Notice tone="error" title="Bill not completed" message={submitError} onDismiss={() => setSubmitError(null)} />}

      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" onPress={onCancel} style={styles.back} disabled={submitting} />
        <Button
          label={previewMatches && preview ? `Confirm ${formatINR(preview.finalAmount)}` : 'Confirm bill'}
          onPress={submit}
          loading={submitting}
          disabled={!previewMatches || previewing}
          style={styles.next}
        />
      </View>
    </View>
  );
}

/** A completed merchant referral bill. */
export function MerchantBillDone({ bill, replayed, onNext }: { bill: MerchantOutletBill; replayed: boolean; onNext: () => void }) {
  return (
    <View>
      <Panel accent style={styles.doneHead}>
        <IconMark name="checkmark" size={56} tone="success" />
        <Txt variant="caption" tone="muted" style={styles.doneLabel}>
          Guest pays
        </Txt>
        <Txt variant="figure" tone="gold">
          {formatINR(bill.finalAmount)}
        </Txt>
        <Txt variant="small" tone="secondary" align="center">
          {bill.guestName} · referred by {bill.merchantName}
        </Txt>
      </Panel>

      {replayed && (
        <Notice tone="info" title="Already recorded" message="This bill was completed earlier; nothing was billed twice." />
      )}

      <Panel style={styles.breakdown}>
        <InfoRow label="Bill number" value={bill.billNumber} />
        <MerchantBreakdown bill={bill} />
        <Txt variant="caption" tone="muted" style={styles.doneMeta}>
          {formatDateTime(bill.createdAt)} · {bill.merchantCode} · guest +91 {bill.guestMobile}
        </Txt>
      </Panel>

      <Button label="Scan next" onPress={onNext} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginBottom: space.lg },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
  cardRates: { marginTop: space.sm, gap: space.xs },
  sectionTitle: { marginTop: space.xs },
  intro: { marginTop: space.xxs, marginBottom: space.lg },
  spinner: { marginRight: space.md },
  lines: { gap: space.xs },
  breakdown: { marginBottom: space.lg, gap: space.xs },
  totalGap: { marginVertical: space.xs },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  back: { flex: 1 },
  next: { flex: 2 },
  doneHead: { alignItems: 'center', paddingVertical: space.xl, marginBottom: space.lg, gap: space.xxs },
  doneLabel: { marginTop: space.md },
  doneMeta: { marginTop: space.xs },
});
