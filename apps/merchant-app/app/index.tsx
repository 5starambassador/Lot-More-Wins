import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { Button, Divider, FullScreenLoader, Screen, Txt } from '../components/ui';
import { BrandLogo, Wordmark } from '../components/brand/Brand';
import { InstallPopup } from '../components/install/InstallPopup';
import { useAuthStore } from '../store/auth-store';
import { colors, space } from '../theme/tokens';

const BENEFITS = [
  { icon: 'qr-code-outline' as const, title: 'Your own referral QR', body: 'Guests show it at participating outlets and get a discount on their bill.' },
  { icon: 'cash-outline' as const, title: 'Commission on every bill', body: 'Earn a share of every bill your guests pay, straight into your wallet.' },
  { icon: 'calendar-outline' as const, title: 'Weekly UPI payouts', body: 'Your balance is paid to your UPI ID every week.' },
];

/** Welcome page for signed-out users; signed-in merchants go straight to Home. */
export default function WelcomeScreen() {
  const router = useRouter();
  const { merchant, isLoading, loadStoredSession } = useAuthStore();

  useEffect(() => {
    loadStoredSession();
  }, [loadStoredSession]);

  if (isLoading) return <FullScreenLoader />;
  if (merchant) return <Redirect href="/home" />;

  return (
    <View style={styles.flex}>
      <Screen
        footer={
          <Animated.View entering={FadeIn.delay(350).duration(400)} style={styles.actions}>
            <Button label="Become a merchant partner" onPress={() => router.push('/register')} />
            <Button label="I already have an account" variant="ghost" onPress={() => router.push('/login')} />
          </Animated.View>
        }
      >
        <Animated.View entering={FadeIn.duration(500)} style={styles.brand}>
          <BrandLogo size={80} />
          <View>
            <Wordmark size="sm" />
            <Txt variant="overline" tone="gold">
              Merchant
            </Txt>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(120).duration(500)} style={styles.hero}>
          <Txt variant="overline" tone="gold">
            Merchant partner programme
          </Txt>
          <Txt variant="display" style={styles.headline}>
            Refer guests.{'\n'}Earn on every bill.
          </Txt>
          <Txt variant="body" tone="secondary">
            For drivers, hotels, resorts, guest houses and anyone who sends guests our way.
          </Txt>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(220).duration(500)}>
          {BENEFITS.map((b, i) => (
            <View key={b.title}>
              {i > 0 && <Divider inset={52} />}
              <View style={styles.benefit}>
                <View style={styles.benefitIcon}>
                  <Ionicons name={b.icon} size={20} color={colors.gold} />
                </View>
                <View style={styles.flex}>
                  <Txt variant="bodyMedium">{b.title}</Txt>
                  <Txt variant="small" tone="secondary">
                    {b.body}
                  </Txt>
                </View>
              </View>
            </View>
          ))}
        </Animated.View>
      </Screen>
      <InstallPopup />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xl },
  hero: { marginTop: space.xxxl, marginBottom: space.xxl, gap: space.sm },
  headline: { marginBottom: space.xs },
  benefit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  benefitIcon: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.goldLine, alignItems: 'center', justifyContent: 'center' },
  actions: { gap: space.xs },
});
