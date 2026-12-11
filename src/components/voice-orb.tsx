import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { DAILY } from '@/constants/images';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Points on each blob's outline; more = smoother but busier. */
const POINTS = 9;

/**
 * Closed smooth outline through POINTS points around (c, c). Each point's radius wobbles on two
 * sine waves; `amp` sets how far (voice level makes it bigger), `seed` keeps the layers apart.
 * Catmull-Rom through the points, written as cubic Béziers.
 */
function blobPath(c: number, r: number, amp: number, time: number, seed: number): string {
  'worklet';
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2;
    const wobble = Math.sin(time * 1.3 + i * 1.7 + seed) * 0.6 + Math.sin(time * 2.1 - i * 2.3 + seed * 2) * 0.4;
    const rr = r * (1 + amp * wobble);
    xs.push(c + Math.cos(a) * rr);
    ys.push(c + Math.sin(a) * rr);
  }
  let d = `M${xs[0].toFixed(2)},${ys[0].toFixed(2)}`;
  for (let i = 0; i < POINTS; i++) {
    const p0 = (i - 1 + POINTS) % POINTS;
    const p1 = i;
    const p2 = (i + 1) % POINTS;
    const p3 = (i + 2) % POINTS;
    const c1x = xs[p1] + (xs[p2] - xs[p0]) / 6;
    const c1y = ys[p1] + (ys[p2] - ys[p0]) / 6;
    const c2x = xs[p2] - (xs[p3] - xs[p1]) / 6;
    const c2y = ys[p2] - (ys[p3] - ys[p1]) / 6;
    d += `C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${xs[p2].toFixed(2)},${ys[p2].toFixed(2)}`;
  }
  return `${d}Z`;
}

/**
 * The «listening» orb: three soft liquid blobs in Daily the dog's colours (pink spots, golden
 * collar, cream fur, the yellow backdrop), morphing
 * all the time and swelling with the voice. While processing it calms down and slowly turns.
 * `children` sits in the middle (the mic icon or a spinner).
 */
export function VoiceOrb({
  level,
  size,
  processing,
  children,
}: {
  /** 0…1, the current loudness (already smoothed). */
  level: SharedValue<number>;
  size: number;
  processing: boolean;
  children?: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const time = useSharedValue(0);
  const calm = useSharedValue(processing ? 1 : 0);
  const appear = useSharedValue(0);

  useEffect(() => {
    appear.value = withSpring(1, { damping: 14, stiffness: 120 });
  }, [appear]);
  useEffect(() => {
    calm.value = withTiming(processing ? 1 : 0, { duration: 600, easing: Easing.inOut(Easing.cubic) });
  }, [processing, calm]);

  // A clock for the wobble. Faster when loud, so speech looks lively and silence looks like breathing.
  useFrameCallback((f) => {
    if (reduced) return;
    const dt = (f.timeSincePreviousFrame ?? 16) / 1000;
    time.value += dt * (0.8 + level.value * 2.2 - calm.value * 0.3);
  });

  const c = size / 2;
  const base = size * 0.27;

  const outer = useAnimatedProps(() => ({
    d: blobPath(c, base * (1.45 + level.value * 0.45) * appear.value, 0.07 + level.value * 0.16 - calm.value * 0.04, time.value, 0),
  }));
  const middle = useAnimatedProps(() => ({
    d: blobPath(c, base * (1.2 + level.value * 0.28) * appear.value, 0.06 + level.value * 0.12 - calm.value * 0.03, time.value * 1.15, 2.4),
  }));
  const core = useAnimatedProps(() => ({
    d: blobPath(c, base * (1 + level.value * 0.1) * appear.value, 0.035 + level.value * 0.05 - calm.value * 0.02, time.value * 0.9, 4.1),
  }));
  // The whole orb turns slowly; the outer layers drift the other way for depth.
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${time.value * 12}deg` }] }));
  const counter = useAnimatedStyle(() => ({ transform: [{ rotate: `${-time.value * 20}deg` }] }));

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, counter]}>
        <Svg width={size} height={size}>
          <Defs>
            {/* Outer glow: the yellow backdrop the dog sits on. */}
            <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
              <Stop offset="0.5" stopColor={DAILY.gold} stopOpacity={0.45} />
              <Stop offset="1" stopColor={DAILY.yellow} stopOpacity={0.1} />
            </RadialGradient>
            {/* Middle: cream fur warming into pink. */}
            <LinearGradient id="mid" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={DAILY.cream} stopOpacity={0.9} />
              <Stop offset="1" stopColor={DAILY.pink} stopOpacity={0.55} />
            </LinearGradient>
          </Defs>
          <AnimatedPath animatedProps={outer} fill="url(#halo)" />
          <AnimatedPath animatedProps={middle} fill="url(#mid)" />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, spin]}>
        <Svg width={size} height={size}>
          <Defs>
            {/* Core: the pink spots, lighter at the top, deeper below. */}
            <LinearGradient id="core" x1="0.15" y1="0" x2="0.85" y2="1">
              <Stop offset="0" stopColor="#FF7A9C" />
              <Stop offset="0.55" stopColor={DAILY.pink} />
              <Stop offset="1" stopColor={DAILY.pinkDeep} />
            </LinearGradient>
          </Defs>
          <AnimatedPath animatedProps={core} fill="url(#core)" />
        </Svg>
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
