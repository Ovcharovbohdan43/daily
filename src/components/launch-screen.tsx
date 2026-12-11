import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Brand, Ratio } from '@/constants/images';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useT } from '@/i18n';
import { greeting } from '@/lib/dates';

/**
 * Must match the native splash in app.json (backgroundColor / dark.backgroundColor, imageWidth and
 * the same mascot picture), so the hand-over from the native splash is invisible.
 */
export const LAUNCH_BG = { light: '#FFFFFF', dark: '#000000' } as const;
export const LAUNCH_LOGO_WIDTH = 160;
/** The intro plays at least this long, even when the app is ready sooner. */
const MIN_MS = 1100;

/**
 * Animated launch screen over the app. Starts exactly like the native splash (Daily the dog on
 * white, or on black in dark mode), gives the dog a small bounce, shows the name and a greeting under it, then
 * the logo lifts and the whole layer fades away once `ready` is true. Works in Expo Go too, where
 * there is no custom native splash.
 */
export function LaunchScreen({ ready, langReady, onDone }: { ready: boolean; /** Saved language applied: the greeting may appear. */ langReady: boolean; onDone: () => void }) {
  const reduced = useReducedMotion();
  const dark = useColorScheme() === 'dark';
  const [startedAt] = useState(() => Date.now());
  // Re-renders when the saved language loads, a moment after start.
  const t = useT();
  const hello = greeting(startedAt);
  const logo = useSharedValue(1);
  const text = useSharedValue(0);
  const exit = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    logo.value = withSequence(withTiming(0.94, { duration: 140 }), withSpring(1, { damping: 8, stiffness: 150 }));
  }, [reduced, logo]);

  // The greeting waits for the saved language, so it never flashes in the wrong one.
  useEffect(() => {
    if (!langReady) return;
    const wait = reduced ? 0 : Math.max(0, 380 - (Date.now() - startedAt));
    text.value = withDelay(wait, withTiming(1, { duration: reduced ? 150 : 420, easing: Easing.out(Easing.cubic) }));
  }, [langReady, reduced, startedAt, text]);

  useEffect(() => {
    if (!ready) return;
    const wait = reduced ? 0 : Math.max(0, MIN_MS - (Date.now() - startedAt));
    const timer = setTimeout(() => {
      exit.value = withTiming(1, { duration: reduced ? 200 : 480, easing: Easing.in(Easing.cubic) });
      setTimeout(onDone, reduced ? 220 : 500);
    }, wait);
    return () => clearTimeout(timer);
  }, [ready, reduced, startedAt, exit, onDone]);

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logo.value * (1 + exit.value * 0.25) }, { translateY: -exit.value * 24 }],
    opacity: 1 - exit.value,
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: text.value * (1 - exit.value),
    transform: [{ translateY: (1 - text.value) * 14 }],
  }));
  const rootStyle = useAnimatedStyle(() => ({ opacity: 1 - exit.value }));

  const height = LAUNCH_LOGO_WIDTH / Ratio.mascot;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: dark ? LAUNCH_BG.dark : LAUNCH_BG.light }, rootStyle]}
      pointerEvents={ready ? 'none' : 'auto'}
      // The native splash is still on screen; hide it only once this identical layer is drawn.
      onLayout={() => SplashScreen.hide()}>
      <Animated.View style={logoStyle}>
        <Image source={Brand.mascot} style={{ width: LAUNCH_LOGO_WIDTH, height }} contentFit="contain" transition={0} />
      </Animated.View>
      <Animated.View style={[styles.texts, { marginTop: height / 2 + 20 }, textStyle]}>
        <Animated.Text style={[styles.name, { color: dark ? '#FFFFFF' : '#111114' }]}>{t.launch.name}</Animated.Text>
        <Animated.Text style={[styles.hello, { color: dark ? 'rgba(255,255,255,0.75)' : 'rgba(17,17,20,0.6)' }]}>{hello}</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  texts: { position: 'absolute', top: '50%', alignItems: 'center', gap: 4 },
  name: { fontSize: 30, fontWeight: '800', letterSpacing: 0.5 },
  hello: { fontSize: 17, fontWeight: '600' },
});
