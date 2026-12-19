import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sounds/sounds';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

const PIECES = 44;
const DURATION = 2200;
const COLORS = ['#2F6BFF', '#2DA44E', '#E8950C', '#E5484D', '#8B5CF6', '#14B8A6', '#F472B6'];

/** Deterministic spread (golden angle) instead of Math.random: same burst every time, pure render. */
const PARTS = Array.from({ length: PIECES }, (_, i) => {
  const spread = ((i * 7919) % 97) / 97; // 0..1, well mixed
  const fan = (i * 0.618034) % 1; // golden ratio: even fan without clumps
  return {
    // Upward fan, about 250 degrees wide.
    angle: -Math.PI / 2 + (fan - 0.5) * Math.PI * 1.4,
    speed: 260 + spread * 320,
    spin: (spread - 0.5) * 1440,
    w: 6 + (i % 3) * 3,
    h: 10 + (i % 4) * 3,
    color: COLORS[i % COLORS.length],
    delay: (i % 6) * 25,
  };
});

/**
 * «Всё сделано»: a confetti burst from the middle of the screen and a badge that pops in and
 * fades away. Touch-transparent overlay; calls onDone when finished. Reduced motion: badge only.
 */
export function Celebration({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const progress = useSharedValue(0);
  const badge = useSharedValue(0);

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    playSound('all-done');
    progress.value = withTiming(1, { duration: DURATION, easing: Easing.out(Easing.quad) });
    badge.value = withSequence(
      withSpring(1, { damping: 9, stiffness: 160 }),
      withDelay(1300, withTiming(0, { duration: 350 })),
    );
    const timer = setTimeout(onDone, DURATION + 300);
    return () => clearTimeout(timer);
  }, [progress, badge, onDone]);

  const badgeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, badge.value * 1.5),
    transform: [{ scale: 0.6 + badge.value * 0.4 }],
  }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {reduced ? null : PARTS.map((p, i) => <Piece key={i} part={p} progress={progress} originX={width / 2} originY={height * 0.38} />)}
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Animated.View style={[styles.badge, { backgroundColor: theme.surface, shadowColor: '#000' }, badgeStyle]}>
          <View style={[styles.check, { backgroundColor: theme.success }]}>
            <Icon name="checkmark" size={30} color="accentText" />
          </View>
          <AppText variant="title">{t.celebrate.title}</AppText>
          <AppText variant="caption" color="textSecondary">
            {t.celebrate.hint}
          </AppText>
        </Animated.View>
      </View>
    </View>
  );
}

function Piece({
  part,
  progress,
  originX,
  originY,
}: {
  part: (typeof PARTS)[number];
  progress: SharedValue<number>;
  originX: number;
  originY: number;
}) {
  const style = useAnimatedStyle(() => {
    const p = Math.max(0, progress.value - part.delay / DURATION);
    const x = Math.cos(part.angle) * part.speed * p;
    // Thrown up and out, then gravity pulls the piece down past the start point.
    const y = Math.sin(part.angle) * part.speed * p + 900 * p * p;
    return {
      opacity: p === 0 ? 0 : p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25,
      transform: [{ translateX: originX + x }, { translateY: originY + y }, { rotate: `${part.spin * p}deg` }, { rotateX: `${part.spin * p * 0.7}deg` }],
    };
  });
  return <Animated.View style={[styles.piece, { width: part.w, height: part.h, backgroundColor: part.color }, style]} />;
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  piece: { position: 'absolute', left: 0, top: 0, borderRadius: 2 },
  badge: {
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xxl,
    paddingVertical: Spacing.xl,
    borderRadius: Radius.lg,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  check: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm },
});
