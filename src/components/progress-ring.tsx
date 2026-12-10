import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

import { AppText } from './app-text';
import { Icon } from './icon';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Day progress. The arc fills smoothly; when it closes, the ring pops and shows a check mark. */
export function ProgressRing({ done, total, size = 64 }: { done: number; total: number; size?: number }) {
  const theme = useTheme();
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(done / total, 1) : 0;
  const complete = total > 0 && done >= total;

  const progress = useSharedValue(ratio);
  const pop = useSharedValue(1);
  useEffect(() => {
    progress.value = withTiming(ratio, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [ratio, progress]);
  useEffect(() => {
    if (complete) pop.value = withSequence(withTiming(1.18, { duration: 180 }), withSpring(1, { damping: 6, stiffness: 180 }));
  }, [complete, pop]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - progress.value) }));
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  return (
    <Animated.View style={[{ width: size, height: size }, popStyle]}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.surfaceMuted} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={complete ? theme.success : theme.accent}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          animatedProps={arcProps}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        {complete ? (
          <Icon name="checkmark" size={size * 0.36} color="success" />
        ) : (
          <AppText variant="bodyStrong" style={styles.num}>
            {done}/{total}
          </AppText>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 15 },
});
