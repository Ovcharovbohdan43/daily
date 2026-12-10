import { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const DURATION = 650;
const STEP = 40;

/**
 * Chart bar that grows from the baseline when it appears, `index` steps after the first one,
 * and glides to a new value when the data changes. Vertical: animates height (px);
 * horizontal: animates width (% of the track).
 */
export function GrowBar({
  size,
  index = 0,
  horizontal,
  style,
}: {
  /** Height in px, or width in percent when horizontal. */
  size: number;
  index?: number;
  horizontal?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const v = useSharedValue(reduced ? size : 0);
  useEffect(() => {
    v.value = withDelay(v.value === 0 ? index * STEP : 0, withTiming(size, { duration: DURATION, easing: Easing.out(Easing.cubic) }));
  }, [size, index, v]);
  const animated = useAnimatedStyle(() => (horizontal ? { width: `${v.value}%` } : { height: v.value }));
  return <Animated.View style={[style, animated]} />;
}
