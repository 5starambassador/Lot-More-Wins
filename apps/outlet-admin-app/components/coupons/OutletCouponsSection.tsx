import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_COUPON_BATCH_SIZE,
  couponCreateSchema,
  couponUpdateSchema,
} from '@lotmorewins/validation';
import type {
  CouponType,
  CreateOutletCouponPayload,
  DiscountType,
  OutletCouponDetail,
  OutletCouponRecord,
  UpdateOutletCouponPayload,
} from '@lotmorewins/types';
import * as Haptics from '../../lib/haptics';
import { Badge, Button, Divider, Field, Notice, Panel, SectionLabel, Txt } from '../ui';
import apiClient, { describeError, isAuthError } from '../../lib/api';
import { formatDateTime, formatINR, formatPercent } from '../../lib/format';
import { colors, fonts, radius, space } from '../../theme/tokens';

const TYPE_LABEL: Record<CouponType, string> = {
  SINGLE: 'Single',
  UNIQUE_SERIAL: 'Unique · Serial',
  UNIQUE_RANDOM: 'Unique · Random',
};

const RANDOM_LENGTHS = [4, 5, 6, 7, 8] as const;

function istDateAfterDays(days: number): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + days * 86_400_000);
  return ist.toISOString().slice(0, 10);
}

interface FormState {
  name: string;
  type: CouponType;
  code: string;
  tag: string;
  serialStart: string;
  serialEnd: string;
  randomLength: number;
  quantity: string;
  discountType: DiscountType;
  discountValue: string;
  minBillAmount: string;
  validTill: string;
  isActive: boolean;
}

const emptyForm = (): FormState => ({
  name: '',
  type: 'SINGLE',
  code: '',
  tag: '',
  serialStart: '001',
  serialEnd: '150',
  randomLength: 6,
  quantity: '50',
  discountType: 'PERCENTAGE',
  discountValue: '10',
  minBillAmount: '0',
  validTill: istDateAfterDays(30),
  isActive: true,
});

const formFromCoupon = (c: OutletCouponRecord): FormState => ({
  name: c.name,
  type: c.type,
  code: c.code ?? '',
  tag: c.tag ?? '',
  serialStart: c.serialStart !== null ? String(c.serialStart).padStart(c.serialWidth ?? 3, '0') : '001',
  serialEnd: c.serialEnd !== null ? String(c.serialEnd).padStart(c.serialWidth ?? 3, '0') : '150',
  randomLength: c.randomLength ?? 6,
  quantity: c.quantity !== null ? String(c.quantity) : '50',
  discountType: c.discountType,
  discountValue: String(c.discountValue),
  minBillAmount: String(c.minBillAmount),
  validTill: c.validTill,
  isActive: c.isActive,
});

function statusBadge(c: OutletCouponRecord): { label: string; tone: 'success' | 'danger' | 'muted' | 'gold' } {
  if (c.isExpired) return { label: 'Expired', tone: 'muted' };
  if (!c.isActive) return { label: 'Inactive', tone: 'danger' };
  if (c.type !== 'SINGLE' && c.totalCodes > 0 && c.redeemedCount >= c.totalCodes) {
    return { label: 'Exhausted', tone: 'muted' };
  }
  return { label: 'Active', tone: 'success' };
}

function serialPreview(tag: string, startStr: string, endStr: string) {
  const cleanTag = tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TAG';
  const start = Number(startStr);
  const end = Number(endStr);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) return null;
  const width = Math.max(startStr.trim().length, endStr.trim().length);
  return {
    first: `LMW-${cleanTag}-${String(start).padStart(width, '0')}`,
    last: `LMW-${cleanTag}-${String(end).padStart(width, '0')}`,
    count: end - start + 1,
    width,
  };
}

export function OutletCouponsSection({ onSignedOut }: { onSignedOut: () => void }) {
  const queryClient = useQueryClient();
  const couponsQuery = useQuery({
    queryKey: ['outlet-coupons'],
    queryFn: async () => (await apiClient.listOutletCoupons()).data,
  });

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<OutletCouponRecord | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [codesModal, setCodesModal] = useState<OutletCouponDetail | null>(null);
  const [loadingCodesId, setLoadingCodesId] = useState<string | null>(null);
  const [codesFilter, setCodesFilter] = useState<'all' | 'available' | 'redeemed'>('all');
  const [codesSearch, setCodesSearch] = useState('');

  const createMutation = useMutation({
    mutationFn: async (payload: CreateOutletCouponPayload) => (await apiClient.createOutletCoupon(payload)).data,
    onSuccess: (created) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      queryClient.invalidateQueries({ queryKey: ['outlet-coupons'] });
      setEditorOpen(false);
      setBanner({
        tone: 'success',
        text:
          created.type === 'SINGLE'
            ? `Coupon ${created.code} created.`
            : `${created.totalCodes} unique coupon codes created.`,
      });
    },
    onError: (err) => {
      if (isAuthError(err)) return onSignedOut();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setFormError(describeError(err, 'Could not create coupon'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateOutletCouponPayload }) =>
      (await apiClient.updateOutletCoupon(id, payload)).data,
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      queryClient.invalidateQueries({ queryKey: ['outlet-coupons'] });
      setEditorOpen(false);
      setBanner({ tone: 'success', text: 'Coupon updated.' });
    },
    onError: (err) => {
      if (isAuthError(err)) return onSignedOut();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setFormError(describeError(err, 'Could not update coupon'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => (await apiClient.deleteOutletCoupon(id)).data,
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      queryClient.invalidateQueries({ queryKey: ['outlet-coupons'] });
      setBanner({ tone: 'success', text: 'Coupon deleted.' });
    },
    onError: (err) => {
      if (isAuthError(err)) return onSignedOut();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setBanner({ tone: 'error', text: describeError(err, 'Could not delete coupon') });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (coupon: OutletCouponRecord) => {
    setEditing(coupon);
    setForm(formFromCoupon(coupon));
    setFieldErrors({});
    setFormError(null);
    setEditorOpen(true);
  };

  const confirmDelete = (coupon: OutletCouponRecord) => {
    Alert.alert(
      `Delete "${coupon.name}"?`,
      coupon.type === 'SINGLE'
        ? `Code ${coupon.code} will stop working immediately. Past bills are kept.`
        : `All ${coupon.totalCodes} generated codes will be removed and unused codes will stop working. Past bills are kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(coupon.id) },
      ]
    );
  };

  const openCodes = async (coupon: OutletCouponRecord) => {
    setLoadingCodesId(coupon.id);
    setCodesFilter('all');
    setCodesSearch('');
    try {
      const res = await apiClient.getOutletCoupon(coupon.id);
      setCodesModal(res.data);
    } catch (err) {
      if (isAuthError(err)) return onSignedOut();
      setBanner({ tone: 'error', text: describeError(err, 'Could not load coupon codes') });
    } finally {
      setLoadingCodesId(null);
    }
  };

  const shareText = async (message: string, title?: string) => {
    try {
      await Share.share({ message, title });
    } catch {
      // User dismissed share sheet.
    }
  };

  const onSubmit = () => {
    setFieldErrors({});
    setFormError(null);

    if (editing) {
      const payload: UpdateOutletCouponPayload = {
        name: form.name.trim(),
        ...(editing.type === 'SINGLE' ? { code: form.code.trim().toUpperCase() } : {}),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minBillAmount: Number(form.minBillAmount || 0),
        validTill: form.validTill.trim(),
        isActive: form.isActive,
      };
      const parsed = couponUpdateSchema.safeParse(payload);
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        for (const issue of parsed.error.issues) errs[String(issue.path[0] ?? 'form')] ??= issue.message;
        setFieldErrors(errs);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return;
      }
      updateMutation.mutate({ id: editing.id, payload: parsed.data });
      return;
    }

    const serialWidth =
      form.type === 'UNIQUE_SERIAL'
        ? Math.min(8, Math.max(1, form.serialStart.trim().length, form.serialEnd.trim().length))
        : undefined;

    const payload: CreateOutletCouponPayload = {
      name: form.name.trim(),
      type: form.type,
      ...(form.type === 'SINGLE' ? { code: form.code.trim().toUpperCase() } : {}),
      ...(form.type === 'UNIQUE_SERIAL'
        ? {
            tag: form.tag.trim().toUpperCase(),
            serialStart: Number(form.serialStart),
            serialEnd: Number(form.serialEnd),
            serialWidth,
          }
        : {}),
      ...(form.type === 'UNIQUE_RANDOM'
        ? {
            tag: form.tag.trim().toUpperCase(),
            randomLength: form.randomLength,
            quantity: Number(form.quantity),
          }
        : {}),
      discountType: form.discountType,
      discountValue: Number(form.discountValue),
      minBillAmount: Number(form.minBillAmount || 0),
      validTill: form.validTill.trim(),
      isActive: form.isActive,
    };

    const parsed = couponCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[String(issue.path[0] ?? 'form')] ??= issue.message;
      setFieldErrors(errs);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    createMutation.mutate(parsed.data);
  };

  const filteredCodes = useMemo(() => {
    if (!codesModal) return [];
    const q = codesSearch.trim().toUpperCase();
    return codesModal.codes.filter((c) => {
      if (codesFilter === 'available' && c.redeemedAt) return false;
      if (codesFilter === 'redeemed' && !c.redeemedAt) return false;
      if (q && !c.code.includes(q) && !(c.billNumber ?? '').toUpperCase().includes(q)) return false;
      return true;
    });
  }, [codesModal, codesFilter, codesSearch]);

  const saving = createMutation.isPending || updateMutation.isPending;
  const coupons = couponsQuery.data ?? [];
  const sp = form.type === 'UNIQUE_SERIAL' ? serialPreview(form.tag, form.serialStart, form.serialEnd) : null;
  const cleanTag = form.tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TAG';

  return (
    <View style={styles.root}>
      <View style={styles.sectionHead}>
        <SectionLabel label="Coupons" />
        <Button label="+ Add coupon" variant="secondary" compact onPress={openCreate} />
      </View>

      {banner && <Notice tone={banner.tone} message={banner.text} onDismiss={() => setBanner(null)} />}

      <Panel style={styles.panel}>
        {couponsQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.gold} />
          </View>
        ) : couponsQuery.isError ? (
          <Notice
            tone="error"
            message={describeError(couponsQuery.error, 'Could not load coupons')}
          />
        ) : coupons.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="ticket-outline" size={28} color={colors.gold} />
            <Txt variant="bodyMedium" style={{ marginTop: space.xs }}>
              No coupons yet
            </Txt>
            <Txt variant="caption" tone="muted" align="center" style={{ marginTop: 2 }}>
              Create a reusable single code or generate unique serial / random coupon codes for billing.
            </Txt>
          </View>
        ) : (
          coupons.map((c, index) => {
            const badge = statusBadge(c);
            const discountText =
              c.discountType === 'FIXED' ? `${formatINR(c.discountValue)} off` : `${formatPercent(c.discountValue)} off`;
            return (
              <View key={c.id}>
                {index > 0 && <Divider />}
                <View style={styles.item}>
                  <View style={styles.itemTop}>
                    <View style={styles.flex}>
                      <Txt variant="bodyMedium">{c.name}</Txt>
                      <Txt variant="mono" tone="gold" style={styles.codeText}>
                        {c.codeSummary}
                      </Txt>
                    </View>
                    <Badge label={badge.label} tone={badge.tone} />
                  </View>
                  <Txt variant="caption" tone="secondary" style={styles.meta}>
                    {TYPE_LABEL[c.type]} · {discountText}
                    {c.minBillAmount > 0 ? ` · Min ${formatINR(c.minBillAmount)}` : ' · No min bill'} · Valid till {c.validTill}
                  </Txt>
                  <Txt variant="caption" tone="muted">
                    {c.type === 'SINGLE'
                      ? `${c.redeemedCount} redemptions`
                      : `${c.redeemedCount} / ${c.totalCodes} codes redeemed`}
                  </Txt>
                  <View style={styles.actions}>
                    {c.type === 'SINGLE' && c.code ? (
                      <Button
                        label="Share"
                        variant="ghost"
                        compact
                        onPress={() =>
                          shareText(
                            `Coupon code: ${c.code} (${discountText}${c.minBillAmount > 0 ? `, min bill ${formatINR(c.minBillAmount)}` : ''}, valid till ${c.validTill})`,
                            c.name
                          )
                        }
                      />
                    ) : (
                      <Button
                        label="Codes"
                        variant="ghost"
                        compact
                        loading={loadingCodesId === c.id}
                        onPress={() => openCodes(c)}
                      />
                    )}
                    <Button label="Edit" variant="ghost" compact onPress={() => openEdit(c)} />
                    <Button
                      label="Delete"
                      variant="ghost"
                      compact
                      onPress={() => confirmDelete(c)}
                    />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </Panel>

      {/* Create / Edit Modal */}
      <Modal visible={editorOpen} animationType="slide" onRequestClose={() => !saving && setEditorOpen(false)}>
        <SafeAreaView style={styles.modalRoot} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <Txt variant="heading">{editing ? 'Edit coupon' : 'Create coupon'}</Txt>
            <Pressable onPress={() => !saving && setEditorOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {formError && <Notice tone="error" message={formError} onDismiss={() => setFormError(null)} />}

            <Field
              label="Coupon name"
              value={form.name}
              onChangeText={(name) => setForm({ ...form, name })}
              error={fieldErrors.name}
              placeholder="e.g. Health Camp Offer"
              editable={!saving}
            />

            {!editing && (
              <View style={styles.block}>
                <Txt variant="smallMedium" tone="secondary" style={styles.blockLabel}>
                  Coupon type
                </Txt>
                <View style={styles.typeGrid}>
                  {(
                    [
                      ['SINGLE', 'Single code', 'Reusable'],
                      ['UNIQUE_SERIAL', 'Unique serial', 'LMW-TAG-001..150'],
                      ['UNIQUE_RANDOM', 'Unique random', 'LMW-TAG-XXXX'],
                    ] as const
                  ).map(([value, title, sub]) => {
                    const active = form.type === value;
                    return (
                      <Pressable
                        key={value}
                        disabled={saving}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setForm({ ...form, type: value });
                          setFieldErrors({});
                        }}
                        style={[styles.typeCard, active && styles.typeCardActive]}
                      >
                        <Txt variant="smallMedium" tone={active ? 'gold' : 'default'}>
                          {title}
                        </Txt>
                        <Txt variant="caption" tone="muted">
                          {sub}
                        </Txt>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {form.type === 'SINGLE' && (
              <Field
                label="Coupon code"
                value={form.code}
                onChangeText={(t) => setForm({ ...form, code: t.toUpperCase().replace(/[^A-Z0-9-]/g, '') })}
                error={fieldErrors.code}
                placeholder="e.g. LMW-SAVE20"
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!saving}
                hint="Reusable (non-unique) code valid until the expiry date."
              />
            )}

            {!editing && form.type === 'UNIQUE_SERIAL' && (
              <Panel style={styles.subPanel}>
                <Field
                  label="Coupon denoting tag"
                  prefix="LMW-"
                  value={form.tag}
                  onChangeText={(t) => setForm({ ...form, tag: t.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  error={fieldErrors.tag}
                  placeholder="HEL"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={12}
                  editable={!saving}
                />
                <View style={styles.twoCol}>
                  <View style={styles.flex}>
                    <Field
                      label="Start serial"
                      value={form.serialStart}
                      onChangeText={(t) => setForm({ ...form, serialStart: t.replace(/[^0-9]/g, '') })}
                      error={fieldErrors.serialStart}
                      keyboardType="number-pad"
                      placeholder="001"
                      maxLength={8}
                      editable={!saving}
                    />
                  </View>
                  <View style={styles.flex}>
                    <Field
                      label="End serial"
                      value={form.serialEnd}
                      onChangeText={(t) => setForm({ ...form, serialEnd: t.replace(/[^0-9]/g, '') })}
                      error={fieldErrors.serialEnd}
                      keyboardType="number-pad"
                      placeholder="150"
                      maxLength={8}
                      editable={!saving}
                    />
                  </View>
                </View>
                {sp && (
                  <Txt variant="caption" tone="gold">
                    Preview: {sp.first} to {sp.last} ({sp.count} unique codes)
                  </Txt>
                )}
              </Panel>
            )}

            {!editing && form.type === 'UNIQUE_RANDOM' && (
              <Panel style={styles.subPanel}>
                <Field
                  label="Coupon denoting tag"
                  prefix="LMW-"
                  value={form.tag}
                  onChangeText={(t) => setForm({ ...form, tag: t.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  error={fieldErrors.tag}
                  placeholder="HEL"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={12}
                  editable={!saving}
                />
                <Txt variant="smallMedium" tone="secondary" style={styles.blockLabel}>
                  Random character length (4 to 8)
                </Txt>
                <View style={styles.lenRow}>
                  {RANDOM_LENGTHS.map((n) => {
                    const active = form.randomLength === n;
                    return (
                      <Pressable
                        key={n}
                        disabled={saving}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setForm({ ...form, randomLength: n });
                        }}
                        style={[styles.lenChip, active && styles.lenChipActive]}
                      >
                        <Txt variant="smallMedium" tone={active ? 'gold' : 'secondary'}>
                          {n}
                        </Txt>
                      </Pressable>
                    );
                  })}
                </View>
                <Field
                  label="Number of unique codes"
                  value={form.quantity}
                  onChangeText={(t) => setForm({ ...form, quantity: t.replace(/[^0-9]/g, '') })}
                  error={fieldErrors.quantity}
                  keyboardType="number-pad"
                  placeholder="50"
                  editable={!saving}
                  hint={`1 to ${MAX_COUPON_BATCH_SIZE} codes. Example: LMW-${cleanTag}-${'A7K9M2P4'.slice(0, form.randomLength)}`}
                />
              </Panel>
            )}

            <View style={styles.block}>
              <Txt variant="smallMedium" tone="secondary" style={styles.blockLabel}>
                Discount type
              </Txt>
              <View style={styles.twoCol}>
                {(['PERCENTAGE', 'FIXED'] as const).map((option) => {
                  const active = form.discountType === option;
                  return (
                    <Pressable
                      key={option}
                      disabled={saving}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setForm({ ...form, discountType: option });
                      }}
                      style={[styles.typeCard, styles.flex, active && styles.typeCardActive]}
                    >
                      <Txt variant="smallMedium" tone={active ? 'gold' : 'default'}>
                        {option === 'PERCENTAGE' ? 'Percentage (%)' : 'Flat amount (₹)'}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Field
              label={form.discountType === 'FIXED' ? 'Discount amount' : 'Discount percentage'}
              prefix={form.discountType === 'FIXED' ? '₹' : '%'}
              value={form.discountValue}
              onChangeText={(t) => setForm({ ...form, discountValue: t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') })}
              error={fieldErrors.discountValue}
              keyboardType="decimal-pad"
              placeholder={form.discountType === 'FIXED' ? '100' : '15'}
              editable={!saving}
            />

            <Field
              label="Minimum bill amount"
              prefix="₹"
              value={form.minBillAmount}
              onChangeText={(t) => setForm({ ...form, minBillAmount: t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') })}
              error={fieldErrors.minBillAmount}
              keyboardType="decimal-pad"
              placeholder="0"
              editable={!saving}
              hint="0 for no minimum bill."
            />

            <Field
              label="Valid till (YYYY-MM-DD)"
              value={form.validTill}
              onChangeText={(validTill) => setForm({ ...form, validTill })}
              error={fieldErrors.validTill}
              placeholder="2026-12-31"
              autoCorrect={false}
              editable={!saving}
              hint="Inclusive until end of day (IST)."
            />
            <View style={styles.datePresets}>
              {[
                { label: '+7 days', days: 7 },
                { label: '+30 days', days: 30 },
                { label: '+90 days', days: 90 },
              ].map((p) => (
                <Pressable
                  key={p.days}
                  disabled={saving}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setForm({ ...form, validTill: istDateAfterDays(p.days) });
                  }}
                  style={styles.presetChip}
                >
                  <Txt variant="caption" tone="gold">
                    {p.label}
                  </Txt>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.flex}>
                <Txt variant="bodyMedium">Active</Txt>
                <Txt variant="caption" tone="muted">
                  Inactive coupons cannot be applied during billing.
                </Txt>
              </View>
              <Switch
                value={form.isActive}
                disabled={saving}
                onValueChange={(isActive) => setForm({ ...form, isActive })}
                trackColor={{ false: colors.line, true: colors.gold }}
                thumbColor={colors.text}
              />
            </View>

            <Txt variant="caption" tone="muted" style={styles.disclaimer}>
              Coupon bills replace regular partner/referral discounts and credit zero purchase points, cashback, or referral rewards.
            </Txt>

            <Button label={editing ? 'Save coupon' : 'Create coupon'} onPress={onSubmit} loading={saving} />
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Generated Unique Codes Modal */}
      <Modal visible={!!codesModal} animationType="slide" onRequestClose={() => setCodesModal(null)}>
        <SafeAreaView style={styles.modalRoot} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <View style={styles.flex}>
              <Txt variant="heading" numberOfLines={1}>
                {codesModal?.name}
              </Txt>
              {codesModal && (
                <Txt variant="caption" tone="muted">
                  {codesModal.redeemedCount} / {codesModal.totalCodes} redeemed · Valid till {codesModal.validTill}
                </Txt>
              )}
            </View>
            <Pressable onPress={() => setCodesModal(null)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.text} />
            </Pressable>
          </View>
          {codesModal && (
            <View style={styles.codesWrap}>
              <View style={styles.codesToolbar}>
                <View style={styles.filterPills}>
                  {(['all', 'available', 'redeemed'] as const).map((k) => {
                    const active = codesFilter === k;
                    return (
                      <Pressable
                        key={k}
                        onPress={() => setCodesFilter(k)}
                        style={[styles.presetChip, active && styles.lenChipActive]}
                      >
                        <Txt variant="caption" tone={active ? 'gold' : 'secondary'}>
                          {k === 'all' ? 'All' : k === 'available' ? 'Available' : 'Redeemed'}
                        </Txt>
                      </Pressable>
                    );
                  })}
                </View>
                <Button
                  label="Share available"
                  variant="secondary"
                  compact
                  onPress={() => {
                    const list = codesModal.codes.filter((c) => !c.redeemedAt).map((c) => c.code);
                    if (!list.length) return Alert.alert('No available codes', 'All codes in this batch have been redeemed.');
                    shareText(`${codesModal.name} (Valid till ${codesModal.validTill}):\n${list.join('\n')}`, codesModal.name);
                  }}
                />
              </View>

              <TextInput
                value={codesSearch}
                onChangeText={setCodesSearch}
                placeholder="Search code or bill number…"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="characters"
                style={styles.searchInput}
              />

              <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
                {filteredCodes.map((item, idx) => (
                  <View key={item.id}>
                    {idx > 0 && <Divider />}
                    <View style={styles.codeRow}>
                      <View style={styles.flex}>
                        <Txt variant="mono">{item.code}</Txt>
                        {item.redeemedAt && (
                          <Txt variant="caption" tone="muted">
                            {item.billNumber ? `${item.billNumber} · ` : ''}
                            {formatDateTime(item.redeemedAt)}
                          </Txt>
                        )}
                      </View>
                      <Badge label={item.redeemedAt ? 'Redeemed' : 'Available'} tone={item.redeemedAt ? 'muted' : 'success'} />
                    </View>
                  </View>
                ))}
                {filteredCodes.length === 0 && (
                  <Txt variant="small" tone="muted" align="center" style={{ paddingVertical: space.xl }}>
                    No codes match your filter.
                  </Txt>
                )}
              </ScrollView>
            </View>
          )}
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: space.xl },
  flex: { flex: 1 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.xs,
  },
  panel: { paddingVertical: space.xs },
  center: { paddingVertical: space.lg, alignItems: 'center' },
  empty: { paddingVertical: space.lg, paddingHorizontal: space.md, alignItems: 'center' },
  item: { paddingVertical: space.sm, gap: 4 },
  itemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  codeText: { marginTop: 2 },
  meta: { marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  modalRoot: { flex: 1, backgroundColor: colors.canvas },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  modalBody: { padding: space.xl, paddingBottom: space.xxl },
  block: { marginBottom: space.lg },
  blockLabel: { marginBottom: space.xs },
  typeGrid: { gap: space.xs },
  typeCard: {
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  typeCardActive: { borderColor: colors.gold, backgroundColor: colors.goldSoft },
  subPanel: { marginBottom: space.lg },
  twoCol: { flexDirection: 'row', gap: space.sm },
  lenRow: { flexDirection: 'row', gap: space.xs, marginBottom: space.md },
  lenChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  lenChipActive: { borderColor: colors.gold, backgroundColor: colors.goldSoft },
  datePresets: { flexDirection: 'row', gap: space.xs, marginTop: -space.sm, marginBottom: space.lg },
  presetChip: {
    paddingVertical: 6,
    paddingHorizontal: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    marginBottom: space.md,
  },
  disclaimer: { marginBottom: space.lg },
  codesWrap: { flex: 1, paddingHorizontal: space.xl, paddingTop: space.md },
  codesToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginBottom: space.md,
  },
  filterPills: { flexDirection: 'row', gap: space.xs },
  searchInput: {
    height: 44,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    marginBottom: space.md,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: space.sm,
  },
});
