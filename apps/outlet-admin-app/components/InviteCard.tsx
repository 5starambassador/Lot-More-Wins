import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { inviteCopy } from '@lotmorewins/invite';
import { useInvite } from '../lib/use-invite';
import { colors, radius, space } from '../theme/tokens';
import { Txt } from './ui';

/** Bottom of Home: opens the invite page. Same card as in the Partner App. */
export function InviteCard({ onPress }: { onPress: () => void }) {
  const invite = useInvite();
  const copy = inviteCopy('OUTLET', '');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={copy.cardTitle} onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.icon}>
        <Ionicons name="heart" size={20} color={colors.gold} />
      </View>
      <View style={styles.flex}>
        <Txt variant="bodyMedium">{copy.cardTitle}</Txt>
        <Txt variant="small" tone="secondary">
          {invite.data?.joined ? copy.joined(invite.data.joined) : copy.cardBody}
        </Txt>
      </View>
      <View style={styles.go}>
        <Ionicons name="arrow-forward" size={18} color={colors.textOnGold} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfacePressed },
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
  go: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
});
