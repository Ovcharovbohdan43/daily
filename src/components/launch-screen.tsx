import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Polyline } from 'react-native-svg';

import { useT } from '@/i18n';
import { greeting } from '@/lib/dates';

/** Must match the native splash in app.json (background, logo width) so the hand-over is invisible. */
export const LAUNCH_BG = '#2F6BFF';
const TILE = 96;
const CHECK = '#2F6BFF';
/** Check mark in tile units, same geometry as assets/images/splash-icon.png. */
const POINTS = [
  [0.28, 0.52],
  [0.44, 0.67],
  [0.73, 0.36],
].map(([x, y]) => `${x * TILE},${y * TILE}`).join(' ');
const CHECK_LEN = TILE * (Math.hypot(0.16, 0.15) + Math.hypot(0.29, 0.31));
/** The intro plays at least this long, even when the app is ready sooner. */
const MIN_MS = 1100;

const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);

/**
 * Animated launch screen over the app. Starts exactly like the native splash (white tile on
 * blue), redraws the check mark, shows the name and a greeting, then the tile zooms and the
 * whole layer fades away once `ready` is true. Works in Expo Go too, where there is no custom splash.
 */
export function LaunchScreen({ ready, langReady, onDone }: { ready: boolean; /** Saved language applied: the name and greeting may appear. */ langReady: boolean; onDone: () => void }) {
  const reduced = useReducedMotion();
  const [startedAt] = useState(() => Date.now());
  // Re-renders when the saved language loads, a moment after start.
  const t = useT();
  const hello = greeting(startedAt);
  const draw = useSharedValue(1); // 1 = drawn (as on the native splash), animated 0 -> 1
  const tile = useSharedValue(1);
  const text = useSharedValue(0);
  const exit = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    draw.value = 0;
    draw.value = withDelay(120, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }));
    tile.value = withSequence(withTiming(0.92, { duration: 120 }), withSpring(1, { damping: 9, stiffness: 160 }));
  }, [reduced, draw, tile]);

  // The text waits for the saved language, so it never flashes in the wrong one.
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

  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LEN * (1 - draw.value) }));
  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ scale: tile.value * (1 + exit.value * 0.6) }],
    opacity: 1 - exit.value * 0.9,
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: text.value * (1 - exit.value),
    transform: [{ translateY: (1 - text.value) * 14 }],
  }));
  const rootStyle = useAnimatedStyle(() => ({ opacity: 1 - exit.value }));

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, rootStyle]}
      pointerEvents={ready ? 'none' : 'auto'}
      // The native splash is still on screen; hide it only once this identical layer is drawn.
      onLayout={() => SplashScreen.hide()}>
      <Animated.View style={[styles.tile, tileStyle]}>
        <Svg width={TILE} height={TILE}>
          <AnimatedPolyline
            points={POINTS}
            fill="none"
            stroke={CHECK}
            strokeWidth={TILE * 0.11}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${CHECK_LEN} ${CHECK_LEN}`}
            animatedProps={checkProps}
          />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.texts, textStyle]}>
        <Animated.Text style={styles.name}>{t.launch.name}</Animated.Text>
        <Animated.Text style={styles.hello}>{hello}</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: LAUNCH_BG, alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  tile: { width: TILE, height: TILE, borderRadius: TILE * 0.23, backgroundColor: '#FFFFFF' },
  texts: { position: 'absolute', top: '50%', marginTop: TILE / 2 + 28, alignItems: 'center', gap: 4 },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', letterSpacing: 0.3 },
  hello: { color: 'rgba(255,255,255,0.8)', fontSize: 16, fontWeight: '500' },
});
