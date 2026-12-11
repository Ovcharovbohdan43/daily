import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { AppText } from './app-text';
import { Icon } from './icon';

const ICON = 17;

/**
 * A folded settings row: title and current value; a tap unfolds its controls.
 * The body's height is animated frame by frame, so everything around it re-lays out together
 * and glides, instead of one block jumping while another animates.
 * `wrap` (default) lays the children out as wrapping chips; off, they stack (pickers, hints).
 */
export function OptionRow({
  icon,
  title,
  value,
  accent,
  open,
  onPress,
  wrap = true,
  children,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  title: string;
  value: string;
  accent?: boolean;
  open: boolean;
  onPress: () => void;
  wrap?: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(open ? 1 : 0);
  const content = useSharedValue(0);
  useEffect(() => {
    progress.value = reduced ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [open, reduced, progress]);
  const bodyStyle = useAnimatedStyle(() => ({ height: content.value * progress.value, opacity: interpolate(progress.value, [0, 0.6, 1], [0, 0.4, 1]) }));
  const chevronStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 180}deg` }] }));
  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
        <Icon name={icon} size={ICON} color="textSecondary" />
        <AppText style={styles.title}>{title}</AppText>
        <AppText variant="caption" color={accent ? 'accent' : 'textSecondary'} numberOfLines={1} style={styles.value}>
          {value}
        </AppText>
        <Animated.View style={chevronStyle}>
          <Icon name="chevron.down" size={13} color="textSecondary" />
        </Animated.View>
      </Pressable>
      <Animated.View
        style={[styles.clip, bodyStyle]}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
        {/* Laid out at full size off-flow, so its height is known before it opens. */}
        <View style={[styles.body, wrap ? styles.wrap : styles.stack]} onLayout={(e) => (content.value = e.nativeEvent.layout.height)}>
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

/** Hairline between rows of one group, starting under the titles. */
export function OptionSeparator() {
  const theme = useTheme();
  return <View style={[styles.sep, { backgroundColor: theme.border }]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: 50 },
  title: { flexShrink: 0 },
  value: { flex: 1, textAlign: 'right' },
  clip: { overflow: 'hidden' },
  body: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  stack: { gap: Spacing.sm },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.lg + ICON + Spacing.md },
});
