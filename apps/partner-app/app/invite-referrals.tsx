import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import type { PartnerRegistrationReferral } from '@lotmorewins/types';
import { Button, Divider, Glass, ListSkeleton, SectionLabel, StateView, TopBar, Txt } from '../components/ui';
import * as Haptics from '../lib/haptics';
import { loadInviteImage, shareInvite } from '../lib/invite';
import { describeError, useHome, useRegistrationReferrals } from '../lib/queries';
import { formatDate, formatDateTimeFull } from '../lib/format';
import { useAuthStore } from '../store/auth-store';
import { canvasFill, colors, fonts, GUTTER, radius, space } from '../theme/tokens';

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Txt variant="small" tone="secondary" style={styles.lineLabel}>
        {label}
      </Txt>
      <Txt variant="small" selectable style={styles.lineValue}>
        {value}
      </Txt>
    </View>
  );
}

function StepRow({ number, title, body }: { number: number; title: string; body: string }) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepBadge}>
        <Txt style={styles.stepNum}>{number}</Txt>
      </View>
      <View style={styles.stepText}>
        <Txt variant="bodyMedium">{title}</Txt>
        <Txt variant="caption" tone="secondary" style={styles.stepBody}>
          {body}
        </Txt>
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Txt style={styles.statValue} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Txt>
      <Txt variant="caption" tone="secondary" align="center">
        {label}
      </Txt>
    </View>
  );
}

/** One referred partner registration; tapping opens the recorded registration details. */
function RegistrationRow({ item }: { item: PartnerRegistrationReferral }) {
  const [open, setOpen] = useState(false);
  const location = [item.city, item.state].filter(Boolean).join(', ');

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${item.name}, registered on ${formatDate(item.createdAt)}`}
        onPress={() => {
          Haptics.selectionAsync();
          setOpen((v) => !v);
        }}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfacePressed }]}
      >
        <View style={styles.icon}>
          <Ionicons name="person-add-outline" size={18} color={colors.gold} />
        </View>
        <View style={styles.rowText}>
          <Txt variant="bodyMedium" numberOfLines={1}>
            {item.name}
          </Txt>
          <Txt variant="small" tone="secondary" numberOfLines={1}>
            {item.partnerCode} · {formatDate(item.createdAt)}
          </Txt>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </Pressable>

      {open ? (
        <View style={styles.details}>
          <Line label="Partner ID" value={item.partnerCode} />
          <Line label="Registered on" value={formatDateTimeFull(item.createdAt)} />
          {item.mobile ? <Line label="Mobile" value={item.mobile} /> : null}
          {item.email ? <Line label="Email" value={item.email} /> : null}
          {location ? <Line label="Location" value={location} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Invite & Partner Registration Referrals:
 * - Top share panel with the partner's profile code (Partner ID) & Share button
 * - Step-by-step guide explaining how friends enter the Partner ID in "Referred by"
 * - Total partner registration referral counts & paginated history
 */
export default function InviteReferralsScreen() {
  const { partner } = useAuthStore();
  const home = useHome();
  const referrals = useRegistrationReferrals();
  const [sharing, setSharing] = useState(false);

  const imageUrl = home.data?.inviteImageUrl;
  // Preload ahead of tap so web share starts synchronously inside the click handler.
  const image = useQuery({
    queryKey: ['invite-image', imageUrl ?? null],
    queryFn: () => loadInviteImage(imageUrl),
    enabled: imageUrl !== undefined,
    staleTime: Infinity,
  });

  const partnerCode = partner?.partnerCode ?? '';
  const registrations = useMemo(() => referrals.data?.pages.flatMap((p) => p.registrations) ?? [], [referrals.data]);
  const summary = referrals.data?.pages[0]?.summary;

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      Haptics.selectionAsync();
      await shareInvite({
        partnerName: partner?.name,
        partnerCode,
        downloadUrl: home.data?.appDownloadUrl,
        imageUrl,
        image: image.data,
      });
    } catch {
      // Share sheet was unavailable or dismissed.
    } finally {
      setSharing(false);
    }
  };

  const listHeader = (
    <View style={styles.header}>
      {/* Top Share & Partner ID Card */}
      <Glass rounded={radius.lg} style={styles.shareCard}>
        <View style={styles.codeHeader}>
          <View style={styles.codeIcon}>
            <Ionicons name="heart" size={20} color={colors.gold} />
          </View>
          <View style={styles.flex}>
            <Txt variant="overline" tone="gold">
              Your Partner ID (Profile Code)
            </Txt>
            <Txt style={styles.partnerCode} selectable>
              {partnerCode || '—'}
            </Txt>
          </View>
        </View>
        <Txt variant="small" tone="secondary">
          Invite family and friends to join the Lot More Partner app and ask them to enter your Partner ID while registering.
        </Txt>
        <Button
          label="Share Lot More Wins app"
          icon={<Ionicons name="share-social-outline" size={18} color={colors.textOnGold} />}
          onPress={handleShare}
          loading={sharing}
        />
      </Glass>

      {/* Steps Card */}
      <View style={styles.section}>
        <SectionLabel label="How to refer a registration" />
        <Glass rounded={radius.lg} style={styles.stepsCard}>
          <StepRow
            number={1}
            title="Share the Lot More Wins app"
            body="Tap Share above to send the app download link along with your Partner ID to your friend."
          />
          <Divider />
          <StepRow
            number={2}
            title='Select "Partner" in Referred by'
            body='While creating their new account, ask them to tap "Partner" under the "Referred by" input field.'
          />
          <Divider />
          <StepRow
            number={3}
            title="Enter your Profile Code"
            body={`Have them enter your Partner ID (${partnerCode || 'your profile code'}) in the Partner ID box and finish registering. Their signup will be counted below.`}
          />
        </Glass>
      </View>

      {/* Counts */}
      <View style={styles.section}>
        <SectionLabel label="Partner registration counts" />
        <View style={styles.stats}>
          <Stat value={(summary?.totalRegistrations ?? 0).toLocaleString('en-IN')} label="Total partner registrations" />
          <Stat value={(summary?.thisMonthRegistrations ?? 0).toLocaleString('en-IN')} label="Joined this month" />
        </View>
        <Txt variant="caption" tone="muted" align="center" style={styles.note}>
          Counts every active partner who registered by entering your Partner ID in the Referred by field.
        </Txt>
      </View>

      {registrations.length > 0 ? <SectionLabel label="Registration history" /> : null}
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
      <TopBar title="Invite & referrals" />
      {referrals.isLoading ? (
        <ScrollView contentContainerStyle={[styles.pad, styles.grow]}>
          {listHeader}
          <ListSkeleton rows={4} />
        </ScrollView>
      ) : referrals.isError ? (
        <ScrollView contentContainerStyle={[styles.pad, styles.grow]}>
          {listHeader}
          <StateView
            tone="error"
            icon="cloud-offline-outline"
            title="Couldn’t load registration referrals"
            message={describeError(referrals.error)}
            actionLabel="Try again"
            onAction={() => referrals.refetch()}
          />
        </ScrollView>
      ) : (
        <FlatList
          data={registrations}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.pad, styles.grow]}
          renderItem={({ item }) => <RegistrationRow item={item} />}
          ItemSeparatorComponent={() => <Divider />}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (referrals.hasNextPage && !referrals.isFetchingNextPage) referrals.fetchNextPage();
          }}
          refreshControl={
            <RefreshControl
              refreshing={referrals.isRefetching && !referrals.isFetchingNextPage}
              onRefresh={() => {
                void referrals.refetch();
                void home.refetch();
              }}
              tintColor={colors.gold}
            />
          }
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <StateView
              icon="people-outline"
              title="No partner registrations yet"
              message={`Share the app above and ask friends to enter ${partnerCode || 'your Partner ID'} under "Referred by" when they register.`}
            />
          }
          ListFooterComponent={
            referrals.isFetchingNextPage ? <ActivityIndicator color={colors.gold} style={styles.more} /> : undefined
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, ...canvasFill },
  flex: { flex: 1 },
  pad: { paddingHorizontal: GUTTER, paddingBottom: space.xl },
  grow: { flexGrow: 1 },
  more: { paddingVertical: space.lg },
  header: { paddingTop: space.md, paddingBottom: space.sm },
  shareCard: {
    padding: space.lg,
    gap: space.md,
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  codeIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.goldLine,
    backgroundColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partnerCode: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    color: colors.gold,
    letterSpacing: 0.6,
  },
  section: { marginTop: space.xl },
  stepsCard: {
    padding: space.md,
    gap: space.md,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
  },
  stepBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.goldLine,
    backgroundColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  stepNum: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.gold,
  },
  stepText: { flex: 1, gap: 2 },
  stepBody: { lineHeight: 18 },
  stats: { flexDirection: 'row', gap: space.xs },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: space.md,
    paddingHorizontal: space.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.goldLine,
    backgroundColor: colors.maroonSoft,
  },
  statValue: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, color: colors.gold, textAlign: 'center' },
  note: { marginTop: space.sm, marginBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.goldLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, gap: 1 },
  details: {
    gap: space.xs,
    padding: space.md,
    marginBottom: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  line: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.md },
  lineLabel: { flex: 1 },
  lineValue: { flexShrink: 1, textAlign: 'right' },
});
