import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { getMeta, setMeta } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { Icon } from './icon';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const SIZE = 60;
const RING = 76;
const STROKE = 4;
const R = (RING - STROKE) / 2;
const C = 2 * Math.PI * R;
/** How long to hold «+» before it turns into the microphone. */
const HOLD_MS = 1000;
/** The ring starts filling only after this, so an ordinary tap shows nothing. */
const RING_DELAY = 200;
/** Until voice has been used once, the plus shows the microphone for a moment this often. */
const PEEK_EVERY_MS = 3000;
const VOICE_USED_KEY = 'fab_voice_used';

/** Shared by every «+» on screen: null until read from storage. */
let voiceUsed: boolean | null = null;
const voiceUsedListeners = new Set<() => void>();
const notify = () => voiceUsedListeners.forEach((l) => l());

function markVoiceUsed() {
  if (voiceUsed) return;
  voiceUsed = true;
  notify();
  setMeta(VOICE_USED_KEY, '1').catch((e) => console.warn('[fab] save', e));
}

function subscribeVoiceUsed(listener: () => void) {
  voiceUsedListeners.add(listener);
  if (voiceUsed === null) {
    getMeta(VOICE_USED_KEY)
      .then((v) => {
        if (voiceUsed === null) voiceUsed = v === '1';
        notify();
      })
      .catch(() => {});
  }
  return () => {
    voiceUsedListeners.delete(listener);
  };
}

/** Whether the user has ever started voice from «+»; true while unknown, so nothing flashes by mistake. */
const useVoiceUsed = () => useSyncExternalStore(subscribeVoiceUsed, () => voiceUsed ?? true);

/**
 * Floating «+». Tap: quick add. Hold for a second: a ring fills around the button, the plus
 * turns into a microphone and voice recording starts at once (like switching voice/video in
 * a messenger). Releasing early cancels without side effects.
 * Until the user has done that once, the plus turns into the microphone and back every few
 * seconds while the screen is in front, so the hidden gesture can be guessed (not with Reduce Motion).
 */
export function AddButton({ list }: { list?: string } = {}) {
  const theme = useTheme();
  const t = useT();
  const hold = useSharedValue(0); // 0..1 ring progress
  const mic = useSharedValue(0); // 0 = plus, 1 = microphone
  const pop = useSharedValue(1);
  const peek = useSharedValue(0); // 0..1 the hint: microphone shown for a moment, no colour change
  const pressing = useRef(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const onPressIn = () => {
    pressing.current = true;
    cancelAnimation(peek);
    peek.value = withTiming(0, { duration: 100 });
    pop.value = withTiming(0.94, { duration: 120 });
    hold.value = withDelay(RING_DELAY, withTiming(1, { duration: HOLD_MS - RING_DELAY, easing: Easing.linear }));
  };
  const onPressOut = () => {
    pressing.current = false;
    if (mic.value > 0) return; // already switched: the reset runs after navigation
    cancelAnimation(hold);
    hold.value = withTiming(0, { duration: 180 });
    pop.value = withSpring(1);
  };
  const onLongPress = () => {
    markVoiceUsed();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    mic.value = withTiming(1, { duration: 220 });
    pop.value = withSequence(withTiming(1.18, { duration: 140 }), withSpring(1.08, { damping: 8 }));
    // Let the morph be seen, then open the add screen straight into recording.
    resetTimer.current = setTimeout(() => {
      router.push({ pathname: '/add', params: { voice: '1', ...(list ? { list } : {}) } });
      resetTimer.current = setTimeout(() => {
        hold.value = 0;
        mic.value = 0;
        pop.value = 1;
      }, 600);
    }, 260);
  };

  const buttonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value }],
    backgroundColor: interpolateColor(mic.value, [0, 1], [theme.accent, theme.danger]),
  }));
  const plusStyle = useAnimatedStyle(() => {
    const m = Math.max(mic.value, peek.value);
    return { opacity: 1 - m, transform: [{ rotate: `${m * 90}deg` }, { scale: 1 - m * 0.6 }] };
  });
  const micStyle = useAnimatedStyle(() => {
    const m = Math.max(mic.value, peek.value);
    return { opacity: m, transform: [{ scale: 0.4 + m * 0.6 }] };
  });
  const ringStyle = useAnimatedStyle(() => ({ opacity: interpolate(hold.value, [0, 0.05], [0, 1], 'clamp') }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - hold.value) }));

  const voiceUsedOnce = useVoiceUsed();
  const reduceMotion = useReducedMotion();
  useFocusEffect(
    useCallback(() => {
      if (voiceUsedOnce || reduceMotion) return;
      const timer = setInterval(() => {
        if (pressing.current || mic.value > 0) return; // the user is pressing it
        peek.value = withSequence(
          withTiming(1, { duration: 220 }),
          withDelay(700, withTiming(0, { duration: 220 })),
        );
      }, PEEK_EVERY_MS);
      return () => {
        clearInterval(timer);
        cancelAnimation(peek);
        peek.value = 0;
      };
    }, [voiceUsedOnce, reduceMotion, mic, peek]),
  );

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]}>
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={theme.surfaceMuted} strokeWidth={STROKE} fill="none" />
          <AnimatedCircle
            cx={RING / 2}
            cy={RING / 2}
            r={R}
            stroke={theme.danger}
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${C} ${C}`}
            animatedProps={ringProps}
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        </Svg>
      </Animated.View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.common.newTask}
        accessibilityHint={t.fab.holdHint}
        delayLongPress={HOLD_MS}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onLongPress={onLongPress}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push(list ? { pathname: '/add', params: { list } } : '/add');
        }}>
        <Animated.View style={[styles.fab, buttonStyle]}>
          <Animated.View style={[styles.icon, plusStyle]}>
            <Icon name="plus" size={28} color="accentText" />
          </Animated.View>
          <Animated.View style={[styles.icon, micStyle]}>
            <Icon name="mic.fill" size={26} color="accentText" />
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 20 - (RING - SIZE) / 2,
    bottom: 100 - (RING - SIZE) / 2,
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { position: 'absolute', top: 0, left: 0 },
  fab: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  icon: { position: 'absolute' },
});
