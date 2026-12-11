import { useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { inviteCopy, inviteMessage } from '@lotmorewins/invite';
import { Button, Glass, Group, ListSkeleton, Screen, SectionLabel, StateView, TopBar, Txt } from '../components/ui';
import { errorMessage } from '../lib/api';
import { notify } from '../lib/confirm';
import { loadInviteImage, shareInvite } from '../lib/invite';
import { useInvite } from '../lib/queries';
import { colors, fonts, radius, space } from '../theme/tokens';

/** The Partner App's invite page for this app: own code and link, share with picture, steps, count. */
export default function InviteScreen() {
  const invite = useInvite();
  const own = invite.data;
  const [sharing, setSharing] = useState(false);
  // Loaded ahead of the tap: browsers only share a file within the tap itself.
  const image = useQuery({
    queryKey: ['invite-image', own?.imageUrl ?? null],
    queryFn: () => loadInviteImage(own?.imageUrl),
    enabled: !!own,
    staleTime: Infinity,
  });

  if (!own) {
    return (
      <Screen>
        <TopBar title={inviteCopy('MERCHANT', '').pageTitle} />
        {invite.error ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Could not load your invite"
            message={errorMessage(invite.error)}
            actionLabel="Try again"
            onAction={() => invite.refetch()}
          />
        ) : (
          <View style={styles.section}>
            <ListSkeleton rows={4} />
          </View>
        )}
      </Screen>
    );
  }

  const copy = inviteCopy('MERCHANT', own.code);
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    const message = inviteMessage({ type: 'MERCHANT', inviterName: own.inviterName, code: own.code, url: own.url });
    try {
      // Browsers without a share sheet (most computers): copied, ready to paste.
      if (Platform.OS === 'web' && !navigator.share) {
        await navigator.clipboard.writeText(message);
        notify('Invitation copied', 'Paste it into WhatsApp, an email or any chat.');
        return;
      }
      await shareInvite({
        message,
        imageUrl: own.imageUrl,
        image: image.data,
      });
    } catch {
      // The share sheet was closed or is unavailable.
    } finally {
      setSharing(false);
    }
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={invite.isRefetching} onRefresh={() => void invite.refetch()} tintColor={colors.gold} />}>
      <TopBar title={copy.pageTitle} />
      <Glass style={styles.panel}>
        <View style={styles.codeRow}>
          <View style={styles.icon}>
            <Ionicons name="heart" size={20} color={colors.gold} />
          </View>
          <View style={styles.flex}>
            <Txt variant="overline" tone="gold">
              {copy.codeLabel}
            </Txt>
            <Txt style={styles.code} selectable>
              {own.code}
            </Txt>
          </View>
        </View>
        <Txt variant="small" tone="secondary">
          {own.eligible ? copy.intro : copy.notEligible}
        </Txt>
        {own.eligible ? (
          <>
            <Txt variant="small" tone="gold" selectable>
              {own.url}
            </Txt>
            <Button
              label={copy.shareLabel}
              icon={<Ionicons name="share-social-outline" size={18} color={colors.textOnGold} />}
              onPress={share}
              loading={sharing}
            />
          </>
        ) : null}
      </Glass>

      <View style={styles.section}>
        <SectionLabel label="How it works" />
        <Group>
          {copy.steps.map((step, i) => (
            <View key={step.title} style={styles.step}>
              <View style={styles.badge}>
                <Txt style={styles.number}>{i + 1}</Txt>
              </View>
              <View style={styles.flex}>
                <Txt variant="bodyMedium">{step.title}</Txt>
                <Txt variant="caption" tone="secondary">
                  {step.body}
                </Txt>
              </View>
            </View>
          ))}
        </Group>
      </View>

      <View style={styles.section}>
        <View style={styles.count}>
          <Txt style={styles.countValue}>{own.joined.toLocaleString('en-IN')}</Txt>
          <Txt variant="caption" tone="secondary">
            {copy.countLabel}
          </Txt>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { marginTop: space.md, padding: space.lg, gap: space.md },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.goldLine,
    backgroundColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  code: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 28, color: colors.gold, letterSpacing: 0.6 },
  section: { marginTop: space.xl },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  badge: {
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
  number: { fontFamily: fonts.bold, fontSize: 13, color: colors.gold },
  count: {
    alignItems: 'center',
    gap: 2,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.goldLine,
  },
  countValue: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, color: colors.gold },
});
