import type { ReactNode } from 'react';
import Animated, { Easing, FadeInDown, FadeInRight, useReducedMotion } from 'react-native-reanimated';

/** Each card slides in over DURATION; the next one starts STEP later. After MAX_STEPS the rest come together. */
const DURATION = 650;
const STEP = 140;
const MAX_STEPS = 8;
/** How far a card travels while it fades in, px. */
const DISTANCE = 56;

/**
 * Appears with a clear slide-up, `index` steps after the first item, so you can watch the list
 * fill in card by card. Only animates on mount (remount the list to replay). Respects reduced motion.
 */
export function Stagger({ index, children, horizontal }: { index: number; children: ReactNode; horizontal?: boolean }) {
  const reduced = useReducedMotion();
  const delay = Math.min(index, MAX_STEPS) * (horizontal ? STEP / 3 : STEP);
  const entering = horizontal
    ? FadeInRight.delay(delay)
        .duration(DURATION)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ opacity: 0, transform: [{ translateX: DISTANCE }] })
    : FadeInDown.delay(delay)
        .duration(DURATION)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ opacity: 0, transform: [{ translateY: DISTANCE }] });
  return <Animated.View entering={reduced ? undefined : entering}>{children}</Animated.View>;
}
