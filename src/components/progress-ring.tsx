import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { DAILY } from '@/constants/images';
import { useTheme } from '@/hooks/use-theme';

import { AppText } from './app-text';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Day progress. The arc (Daily's pink running into his golden collar) fills smoothly; when it
 * closes, the ring pops and shows `completeContent` (Daily's face on the Today card).
 */
export function ProgressRing({
  done,
  total,
  size = 64,
  stroke = 7,
  completeContent,
}: {
  done: number;
  total: number;
  size?: number;
  stroke?: number;
  completeContent?: ReactNode;
}) {
  const theme = useTheme();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(done / total, 1) : 0;
  const complete = total > 0 && done >= total;

  const progress = useSharedValue(ratio);
  const pop = useSharedValue(1);
  useEffect(() => {
    progress.value = withTiming(ratio, { duration: 800, easing: Easing.out(Easing.cubic) });
  }, [ratio, progress]);
  // Pop only when the ring closes while on screen, not when it mounts already full.
  const wasComplete = useRef(complete);
  useEffect(() => {
    if (complete && !wasComplete.current) pop.value = withSequence(withTiming(1.12, { duration: 180 }), withSpring(1, { damping: 7, stiffness: 180 }));
    wasComplete.current = complete;
  }, [complete, pop]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - progress.value) }));
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  return (
    <Animated.View style={[{ width: size, height: size }, popStyle]}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={DAILY.pink} />
            <Stop offset="1" stopColor={DAILY.gold} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.surfaceMuted} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="url(#ring)"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          animatedProps={arcProps}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        {complete && completeContent ? (
          completeContent
        ) : (
          <AppText variant="bodyStrong" style={{ fontSize: size * 0.22 }}>
            {total > 0 ? `${done}/${total}` : '0'}
          </AppText>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
