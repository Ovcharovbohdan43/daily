import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Slides } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { markOnboarded, seedStarterTasks } from '@/features/onboarding/state';
import { requestPermission } from '@/features/reminders';
import { setMeta } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { LANGS, useLang, useT } from '@/i18n';
import { setLang } from '@/i18n/persist';
import { addDays, atTime, formatDayHeader, formatWhen } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';

type IconName = Parameters<typeof Icon>[0]['name'];

/** First-launch intro: 3 short slides, then the notification permission with an explanation. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  /** Height of one page, measured: each slide gets it explicitly, so the picture has room to shrink into. */
  const [pageH, setPageH] = useState(0);
  const scroller = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const [granted, setGranted] = useState(false);

  const slides: { title: string; body: string; demo?: 'parse' | 'bell' | 'swipe' }[] = [
    { title: t.onboarding.s1Title, body: t.onboarding.s1Body, demo: 'parse' },
    { title: t.onboarding.s2Title, body: t.onboarding.s2Body, demo: 'bell' },
    { title: t.onboarding.s3Title, body: t.onboarding.s3Body, demo: 'swipe' },
    { title: t.onboarding.s4Title, body: t.onboarding.s4Body },
  ];
  const last = slides.length - 1;

  /** «Пропустить» jumps to the permission slide: the one choice the user still has to make. */
  const goTo = (i: number) => {
    Haptics.selectionAsync();
    scroller.current?.scrollTo({ x: i * width, animated: true });
    setPage(i);
  };

  const finish = async () => {
    await seedStarterTasks(t.onboarding.starter).catch((e) => console.warn('[onboarding] starter tasks', e));
    await markOnboarded();
    await setMeta('asked_notifications', '1');
    onDone();
  };

  const allow = async () => {
    const state = await requestPermission();
    await setMeta('asked_notifications', '1');
    if (state === 'granted') {
      setGranted(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(finish, 600);
    } else {
      finish();
    }
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== page) Haptics.selectionAsync();
    setPage(i);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.md }]}>
      <View style={styles.top}>
        <View style={[styles.langs, { backgroundColor: theme.surfaceMuted }]}>
          {LANGS.map((l) => (
            <Pressable key={l.id} onPress={() => setLang(l.id)} style={[styles.lang, lang === l.id && { backgroundColor: theme.surface }]}>
              <AppText variant="caption" color={lang === l.id ? 'text' : 'textSecondary'} style={styles.bold}>
                {l.id.toUpperCase()}
              </AppText>
            </Pressable>
          ))}
        </View>
        {page < last ? (
          <Pressable onPress={() => goTo(last)} hitSlop={12}>
            <AppText color="textSecondary">{t.onboarding.skip}</AppText>
          </Pressable>
        ) : null}
      </View>

      <ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll}
        onLayout={(e) => setPageH(e.nativeEvent.layout.height)}
        style={styles.flex}>
        {slides.map((s, i) => (
          <View key={i} style={[styles.slide, { width, height: pageH || undefined }]}>
            {/* The picture takes whatever height the text and demo leave, so it shrinks on small
                screens instead of being pushed above the page and clipped. */}
            <View style={styles.art}>
              <Image source={Slides.onboarding[i]} style={styles.artImage} contentFit="contain" transition={0} />
            </View>
            <AppText variant="largeTitle" style={styles.center}>
              {i === last && granted ? t.onboarding.granted : s.title}
            </AppText>
            <AppText color="textSecondary" style={[styles.center, styles.body]}>
              {s.body}
            </AppText>
            {s.demo ? <Demo kind={s.demo} /> : null}
          </View>
        ))}
      </ScrollView>

      <View style={styles.dots}>
        {slides.map((_, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: i === page ? theme.accent : theme.border, width: i === page ? 20 : 8 }]} />
        ))}
      </View>

      {/* Slides are swiped; buttons appear only for the permission choice on the last one.
          The block keeps its height, so the dots don't jump. */}
      <View style={styles.actions} pointerEvents={page === last ? 'auto' : 'none'}>
        <View style={[styles.actionsInner, { opacity: page === last ? 1 : 0 }]}>
          <Pressable onPress={allow} style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}>
            <AppText variant="bodyStrong" color="accentText">
              {t.onboarding.allow}
            </AppText>
          </Pressable>
          <Pressable onPress={finish} hitSlop={10} style={styles.secondary}>
            <AppText color="textSecondary">{t.onboarding.later}</AppText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Small live illustrations under the text. */
function Demo({ kind }: { kind: 'parse' | 'bell' | 'swipe' }) {
  const theme = useTheme();
  const t = useT();
  const card = [styles.card, { backgroundColor: theme.surface }];

  // Keyed by the phrase: switching the language on the first slide starts typing it afresh.
  if (kind === 'parse') return <DumpDemo key={t.onboarding.s1Dump} />;

  if (kind === 'bell') {
    const items: { icon: IconName; text: string }[] = [
      { icon: 'calendar', text: t.presets.inYear },
      { icon: 'clock.badge', text: t.preRemind.d1 },
      { icon: 'sun.max.fill', text: t.settings.digestToggle },
      { icon: 'bell.badge.fill', text: t.nag.every(10) },
    ];
    return (
      <View style={card}>
        {items.map((x) => (
          <View key={x.text} style={styles.row}>
            <Icon name={x.icon} size={15} color="accent" />
            <AppText style={styles.flex}>{x.text}</AppText>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.swipeDemo}>
      <View style={[styles.swipeSide, { backgroundColor: theme.success }]}>
        <Icon name="checkmark" size={18} color="textOnLight" />
      </View>
      <View style={[styles.swipeRow, { backgroundColor: theme.surface }]}>
        <Icon name="arrow.left.and.right" size={14} color="textSecondary" />
        <AppText style={styles.flex} numberOfLines={1}>
          {t.onboarding.s1Example}
        </AppText>
      </View>
      <View style={[styles.swipeSide, { backgroundColor: theme.warning }]}>
        <Icon name="clock.fill" size={18} color="textOnLight" />
      </View>
    </View>
  );
}

/** Typing speed of the example, ms per letter; how long the tasks stay before the next round. */
const TYPE_MS = 38;
const HOLD_MS = 3200;
/** The tasks appear one after another, this far apart. */
const STAGGER_MS = 180;

/**
 * One rambling phrase types itself, then falls apart into the three tasks it holds, each with its
 * time or list: the brain dump in four seconds. Loops while the intro is open; with Reduce Motion
 * it is shown finished and still.
 */
function DumpDemo() {
  const theme = useTheme();
  const t = useT();
  const reduce = useReducedMotion();
  const phrase = t.onboarding.s1Dump;
  const [typed, setTyped] = useState(reduce ? phrase.length : 0);
  const [round, setRound] = useState(0);
  const done = typed >= phrase.length;

  useEffect(() => {
    if (reduce) return;
    const timer = done
      ? setTimeout(() => {
          setTyped(0);
          setRound((r) => r + 1);
        }, HOLD_MS)
      : setTimeout(() => setTyped((n) => n + 1), typed === 0 ? 500 : TYPE_MS);
    return () => clearTimeout(timer);
  }, [typed, done, reduce]);

  const [now] = useState(() => Date.now());
  const friday = addDays(now, (5 - new Date(now).getDay() + 7) % 7 || 7).getTime();
  const [call, batteries, report] = t.onboarding.s1Tasks;
  const tasks: { title: string; when?: string; list: string; color: string }[] = [
    { title: call, when: formatWhen(atTime(addDays(now, 1), 10).getTime(), now), list: t.lists.defaults.personal, color: theme.success },
    { title: batteries, list: t.lists.defaults.personal, color: theme.success },
    { title: report, when: formatDayHeader(friday, now), list: t.lists.defaults.work, color: theme.accent },
  ];

  const rows = (animate: boolean) =>
    tasks.map((task, i) => (
      <Animated.View
        key={`${round}_${i}`}
        entering={animate && !reduce ? FadeInDown.delay(i * STAGGER_MS).duration(300) : undefined}
        style={styles.task}>
        <Icon name="circle" size={16} color="textSecondary" />
        <View style={styles.flex}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {task.title}
          </AppText>
          <View style={styles.row}>
            {task.when ? (
              <>
                <Icon name="bell.fill" size={11} color="accent" />
                <AppText variant="caption" color="accent">
                  {task.when}
                </AppText>
              </>
            ) : null}
            <View style={[styles.listDot, { backgroundColor: task.color }]} />
            <AppText variant="caption" color="textSecondary">
              {task.list}
            </AppText>
          </View>
        </View>
      </Animated.View>
    ));

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.row}>
        <Icon name="mic.fill" size={14} color="textSecondary" />
        <AppText color="textSecondary" style={styles.flex} numberOfLines={3}>
          {phrase.slice(0, typed)}
          {done ? '' : '▍'}
        </AppText>
      </View>
      <View style={[styles.hr, { backgroundColor: theme.border }]} />
      {/* The tasks keep their space while hidden, so the card does not jump when they appear. */}
      {done ? <View style={styles.result}>{rows(true)}</View> : <View style={[styles.result, styles.hidden]}>{rows(false)}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, height: 36 },
  langs: { flexDirection: 'row', borderRadius: Radius.sm, padding: 2 },
  lang: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.sm - 2 },
  bold: { fontWeight: '600' },
  slide: { paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md, alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  art: { flexGrow: 0, flexShrink: 1, flexBasis: 220, minHeight: 96, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  artImage: { width: '100%', height: '100%', maxWidth: 240 },
  center: { textAlign: 'center' },
  body: { maxWidth: 340 },
  card: { alignSelf: 'stretch', borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm, marginTop: Spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  result: { gap: Spacing.sm },
  task: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  listDot: { width: 7, height: 7, borderRadius: 4, marginLeft: 4 },
  hidden: { opacity: 0 },
  swipeDemo: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'stretch', marginTop: Spacing.lg, gap: 6 },
  swipeSide: { width: 52, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  swipeRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg, borderRadius: Radius.md },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: Spacing.lg },
  dot: { height: 8, borderRadius: 4 },
  actions: { paddingHorizontal: Spacing.lg },
  actionsInner: { gap: Spacing.sm },
  primary: { height: 54, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  secondary: { height: 36, alignItems: 'center', justifyContent: 'center' },
});
