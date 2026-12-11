import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Slides } from '@/constants/images';
import { Spacing } from '@/constants/theme';
import { markAssistantIntroSeen } from '@/features/onboarding/state';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

/**
 * What the assistant is, shown the first time the assistant tab opens and from its «?» button:
 * who Daily is, tasks, memory, privacy and what it will not do. Each slide ends with an example
 * phrase in a chat bubble, so the user sees how to talk to it.
 * No buttons: the user swipes through, and swiping past the last slide closes the screen
 * (an empty page after it, while the content fades out under the finger).
 */
export default function AssistantIntroScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const art = Math.round(Math.min(260, height * 0.3));
  const [page, setPage] = useState(0);
  const slides = t.assistantIntro.slides;
  const last = slides.length - 1;
  const closing = useRef(false);
  const x = useSharedValue(0);

  const finish = async () => {
    if (closing.current) return;
    closing.current = true;
    Haptics.selectionAsync();
    await markAssistantIntroSeen().catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace('/assistant');
  };

  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i > last) finish();
    else if (i !== page) {
      Haptics.selectionAsync();
      setPage(i);
    }
  };
  // Past the last slide everything fades out, so the close feels like part of the swipe.
  const fade = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [last * width, (last + 0.8) * width], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: theme.background,
          paddingTop: insets.top + Spacing.sm,
          paddingBottom: insets.bottom + Spacing.md,
        },
      ]}>
      {/* Only the content fades: under a full-screen modal there is nothing to show through. */}
      <Animated.View style={[styles.flex, fade]}>
        <View style={styles.top}>
          <Pressable onPress={finish} hitSlop={12}>
            <AppText color="textSecondary">{page < last ? t.assistantIntro.skip : t.assistantIntro.close}</AppText>
          </Pressable>
        </View>

        <Animated.ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={onSettle}
          style={styles.flex}>
          {slides.map((s, i) => (
            <View key={i} style={[styles.slide, { width }]}>
              <Image source={Slides.assistant[i]} style={{ width: art, height: art }} contentFit="contain" transition={0} />
              <AppText variant="largeTitle" style={styles.center}>
                {s.title}
              </AppText>
              <AppText color="textSecondary" style={[styles.center, styles.body]}>
                {s.body}
              </AppText>
              <View style={[styles.bubble, { backgroundColor: theme.accent }]}>
                <AppText color="accentText">{s.example}</AppText>
              </View>
            </View>
          ))}
          <View style={{ width }} />
        </Animated.ScrollView>

        <View style={styles.dots}>
          {slides.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                {
                  backgroundColor: i === page ? theme.accent : theme.border,
                  width: i === page ? 20 : 8,
                },
              ]}
            />
          ))}
        </View>
        <AppText variant="caption" color="textSecondary" style={[styles.center, styles.hint, { opacity: page === last ? 1 : 0 }]}>
          {t.assistantIntro.swipeToStart}
        </AppText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: {
    height: 32,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    gap: Spacing.lg,
  },
  center: { textAlign: 'center' },
  body: { maxWidth: 360 },
  bubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderBottomRightRadius: 6,
    maxWidth: 320,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Spacing.lg,
  },
  dot: { height: 8, borderRadius: 4 },
  hint: { height: 18 },
});
