/**
 * Lot More Wins — Merchant brand tokens.
 * Same structure and gold accents as the Partner App, on a deep emerald canvas so the two apps are
 * never confused on a phone that has both.
 */

import type { ViewStyle } from 'react-native';

export const colors = {
  // Canvas & surfaces (deep emerald, surfaces a step lighter)
  canvas: '#0A3A33',
  canvasDeep: '#04201C',
  surface: '#0F4A42',
  surfaceRaised: '#15574E',
  surfacePressed: '#1B635A',

  // Bright gold
  gold: '#F5C542',
  goldBright: '#FFDD75',
  goldMuted: '#B8922F',
  goldSoft: 'rgba(245, 197, 66, 0.14)',
  goldLine: 'rgba(245, 197, 66, 0.36)',

  // Lines
  hairline: 'rgba(237, 245, 240, 0.08)',
  line: 'rgba(237, 245, 240, 0.16)',

  // Text (ivory on emerald)
  text: '#F2F5EE',
  textSecondary: '#D3E6DE',
  textMuted: '#9CC2B6',
  textOnGold: '#1A0A0D',

  // Feedback
  success: '#9FE0B8',
  successSoft: 'rgba(159, 224, 184, 0.12)',
  danger: '#F09A8E',
  dangerSoft: 'rgba(240, 154, 142, 0.12)',

  // Glass panels
  glass: 'rgba(255, 255, 255, 0.08)',
  glassPressed: 'rgba(255, 255, 255, 0.16)',
  glassBorder: 'rgba(255, 255, 255, 0.24)',
  glassSheen: 'rgba(255, 255, 255, 0.07)',
  glassRimLit: 'rgba(255, 255, 255, 0.42)',
  glassRimSide: 'rgba(255, 255, 255, 0.26)',
  glassRimShade: 'rgba(255, 255, 255, 0.10)',

  scrim: 'rgba(2, 18, 15, 0.84)',
  white: '#FFFFFF',
} as const;

/** Full-screen background: the emerald canvas as a top-to-bottom gradient. */
export const canvasFill = {
  backgroundColor: colors.canvas,
  experimental_backgroundImage: 'linear-gradient(180deg, #0F4A42 0%, #0A3A33 40%, #04201C 100%)',
} as ViewStyle;

/** The gradient gold border; falls back to flat gold where gradients are not supported. */
export const goldFrame = {
  backgroundColor: colors.gold,
  experimental_backgroundImage: 'linear-gradient(125deg, #FFE9A8 0%, #B8922F 22%, #FFF6D6 45%, #F5C542 62%, #8E6B1F 82%, #FFDD75 100%)',
} as ViewStyle;

export const fonts = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
} as const;

export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
} as const;

/** Horizontal page gutter used by every screen. */
export const GUTTER = space.xl;
