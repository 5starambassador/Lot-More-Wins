import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { colors, fonts, goldFrame } from '../../theme/tokens';
import { Txt } from '../ui/Txt';

const LOGO = require('../../assets/brand/logo.png');

const RING = 2;
/** Corner rounding as a share of the size: the shape Google Play gives the store icon. */
const CORNER = 0.22;

/** The Play Store icon, whole, with rounded corners inside the gradient gold frame. */
export function BrandLogo({ size = 64 }: { size?: number }) {
  const art = size - RING * 2;
  const radius = size * CORNER;
  return (
    <View style={[styles.ring, goldFrame, { width: size, height: size, borderRadius: radius }]}>
      <Image source={LOGO} accessibilityLabel="Lot More" contentFit="cover" style={[styles.art, { width: art, height: art, borderRadius: radius - RING }]} />
    </View>
  );
}

/** Horizontal wordmark with the "Wins" accent in gold. */
export function Wordmark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const fontSize = size === 'sm' ? 15 : 18;
  return (
    <Txt style={{ fontFamily: fonts.semibold, fontSize, lineHeight: fontSize * 1.4, letterSpacing: 2.4, color: colors.text }}>
      LOT MORE <Txt style={{ fontFamily: fonts.semibold, fontSize, color: colors.gold, letterSpacing: 2.4 }}>WINS</Txt>
    </Txt>
  );
}

const styles = StyleSheet.create({
  ring: { alignItems: 'center', justifyContent: 'center' },
  art: { backgroundColor: '#FFFFFF' },
});
