import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** One cycle: the sweep takes SWEEP ms, then the card rests; the whole loop is 5 s. */
const CYCLE = 5000;
const SWEEP = 1100;
const GLINT_W = 110;

/**
 * Light in `color` (yellow when just late, red when overdue) that runs across a late card every 5 seconds. Sits under the card's
 * content (touch-transparent). Off when the system asks for reduced motion.
 */
export function OverdueGlint({ color }: { color: string }) {
  const reduced = useReducedMotion();
  // Each colour needs its own gradient id: rows of both colours are on screen together.
  const id = `glint_${color.replace('#', '')}`;
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);

  useEffect(() => {
    if (reduced || width === 0) return;
    x.value = 0;
    x.value = withRepeat(
      withSequence(withTiming(1, { duration: SWEEP, easing: Easing.inOut(Easing.quad) }), withDelay(CYCLE - SWEEP, withTiming(0, { duration: 0 }))),
      -1,
    );
    return () => cancelAnimation(x);
  }, [reduced, width, x]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: -GLINT_W + x.value * (width + GLINT_W * 2) }, { skewX: '-20deg' }],
  }));

  if (reduced) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.glint, style]}>
        <Svg width={GLINT_W} height="100%">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={color} stopOpacity={0} />
              <Stop offset="0.5" stopColor={color} stopOpacity={0.22} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width={GLINT_W} height="100%" fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * Small «nudge» of its child (the check circle) in step with the glint: a quick
 * left-right wiggle at the start of each 5-second cycle.
 */
export function OverdueNudge({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const r = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    const d = 70;
    r.value = withRepeat(
      withSequence(
        withTiming(-1, { duration: d }),
        withTiming(1, { duration: d * 2 }),
        withTiming(-1, { duration: d * 2 }),
        withTiming(0, { duration: d }),
        withDelay(CYCLE - d * 6, withTiming(0, { duration: 0 })),
      ),
      -1,
    );
    return () => cancelAnimation(r);
  }, [reduced, r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value * 12}deg` }, { translateX: r.value * 1.5 }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  glint: { position: 'absolute', top: 0, bottom: 0, left: 0, width: GLINT_W },
});
