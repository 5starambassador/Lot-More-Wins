import { Children, isValidElement, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from '../../theme/tokens';
import { Txt } from './Txt';
import { Divider } from './Parts';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Quiet panel that groups related rows, with a hairline between them. Glass is kept for the one hero card of a screen. */
export function Group({ children, inset = 0, style }: { children: ReactNode; inset?: number; style?: StyleProp<ViewStyle> }) {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.group, style]}>
      {rows.map((row, i) => (
        <View key={row.key ?? i}>
          {i > 0 && <Divider inset={inset} />}
          {row}
        </View>
      ))}
    </View>
  );
}

const DOT = {
  gold: { bg: colors.goldSoft, fg: colors.gold },
  success: { bg: colors.successSoft, fg: colors.success },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  muted: { bg: colors.hairline, fg: colors.textMuted },
} as const;

export type DotTone = keyof typeof DOT;

/** Round tinted icon at the start of a row; the colour says what kind of entry it is. */
export function IconDot({ icon, tone = 'gold' }: { icon: IconName; tone?: DotTone }) {
  return (
    <View style={[styles.dot, { backgroundColor: DOT[tone].bg }]}>
      <Ionicons name={icon} size={18} color={DOT[tone].fg} />
    </View>
  );
}

/** Initials in a circle, for people and for outlets without a logo. */
export function Initials({ name, size = 40 }: { name: string; size?: number }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2 }]}>
      <Txt variant={size > 48 ? 'heading' : 'smallMedium'} tone="gold">
        {letters || '?'}
      </Txt>
    </View>
  );
}

/** Figures side by side in one panel, split by hairlines. */
export function StatRow({ items }: { items: { label: string; value: string }[] }) {
  return (
    <View style={[styles.group, styles.stats]}>
      {items.map((s, i) => (
        <View key={s.label} style={[styles.stat, i > 0 && styles.statLine]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Txt variant="heading" numberOfLines={1} adjustsFontSizeToFit>
            {s.value}
          </Txt>
          <Txt variant="caption" tone="muted">
            {s.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** How far a value is towards its target, 0 to 1. */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const share = Math.min(1, Math.max(0, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
      style={styles.track}
    >
      <View style={[styles.fill, { width: `${share * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    paddingHorizontal: space.md,
    overflow: 'hidden',
  },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  initials: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft, borderWidth: 1, borderColor: colors.goldLine },
  stats: { flexDirection: 'row', paddingHorizontal: 0, paddingVertical: space.md },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: space.xs },
  statLine: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.line },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.14)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.gold },
});
