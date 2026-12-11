import { useEffect, useState, type ReactNode } from 'react';
import Animated, { Easing, FadeInDown, FadeInRight, useReducedMotion } from 'react-native-reanimated';

/** Each card glides in over DURATION; the next one starts STEP later. After MAX_STEPS the rest come together. */
const DURATION = 560;
const STEP = 55;
const MAX_STEPS = 10;
/** Short travel reads as «settling into place» rather than «flying in». */
const DISTANCE = 18;
/** Ease-out-quint: fast start, long soft landing, no overshoot. */
const EASING = Easing.bezier(0.22, 1, 0.36, 1);

/**
 * Appears with a soft slide-up, `index` steps after the first item. Only animates on mount and only
 * while `active` (see useIntro); later mounts — scrolling, new tasks, tab returns — appear instantly.
 * Respects reduced motion.
 */
export function Stagger({
  index,
  children,
  horizontal,
  active = true,
}: {
  index: number;
  children: ReactNode;
  horizontal?: boolean;
  active?: boolean;
}) {
  const reduced = useReducedMotion();
  if (!active || reduced) return <Animated.View>{children}</Animated.View>;
  const delay = Math.min(index, MAX_STEPS) * (horizontal ? STEP / 2 : STEP);
  const entering = horizontal
    ? FadeInRight.delay(delay)
        .duration(DURATION)
        .easing(EASING)
        .withInitialValues({ opacity: 0, transform: [{ translateX: DISTANCE }] })
    : FadeInDown.delay(delay)
        .duration(DURATION)
        .easing(EASING)
        .withInitialValues({ opacity: 0, transform: [{ translateY: DISTANCE }] });
  return <Animated.View entering={entering}>{children}</Animated.View>;
}

/** Screens whose intro has already played in this app session. */
const played = new Set<string>();
/** How long after the data arrives freshly mounted cards still take part in the intro. */
const INTRO_WINDOW = 1500;

/**
 * True for the first showing of `key` after the app starts, until shortly after `ready` (data loaded).
 * Returning to the tab later gives false, so the cards are simply there.
 */
export function useIntro(key: string, ready: boolean): boolean {
  const [active, setActive] = useState(() => !played.has(key));
  useEffect(() => {
    if (!active || !ready) return;
    played.add(key);
    const timer = setTimeout(() => setActive(false), INTRO_WINDOW);
    return () => clearTimeout(timer);
  }, [active, ready, key]);
  return active;
}
