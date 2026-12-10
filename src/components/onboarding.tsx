import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing } from '@/constants/theme';
import { markOnboarded } from '@/features/onboarding/state';
import { parseQuickInput } from '@/features/quick-add/parse';
import { requestPermission } from '@/features/reminders';
import { setMeta } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { LANGS, useLang, useT } from '@/i18n';
import { setLang } from '@/i18n/persist';
import { formatWhen } from '@/lib/dates';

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
  const scroller = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const [granted, setGranted] = useState(false);

  const slides: { icon: IconName; title: string; body: string; demo?: 'parse' | 'bell' | 'swipe' }[] = [
    { icon: 'mic.fill', title: t.onboarding.s1Title, body: t.onboarding.s1Body, demo: 'parse' },
    { icon: 'bell.fill', title: t.onboarding.s2Title, body: t.onboarding.s2Body, demo: 'bell' },
    { icon: 'hand.draw.fill', title: t.onboarding.s3Title, body: t.onboarding.s3Body, demo: 'swipe' },
    { icon: 'bell.badge.fill', title: t.onboarding.s4Title, body: t.onboarding.s4Body },
  ];
  const last = slides.length - 1;

  const goTo = (i: number) => {
    Haptics.selectionAsync();
    scroller.current?.scrollTo({ x: i * width, animated: true });
    setPage(i);
  };

  const finish = async () => {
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

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));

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

      <ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll} style={styles.flex}>
        {slides.map((s, i) => (
          <View key={i} style={[styles.slide, { width }]}>
            <View style={[styles.badge, { backgroundColor: theme.accent }]}>
              <Icon name={i === last && granted ? 'checkmark' : s.icon} size={44} color="accentText" />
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

      <View style={styles.actions}>
        <Pressable
          onPress={page < last ? () => goTo(page + 1) : allow}
          style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}>
          <AppText variant="bodyStrong" color="accentText">
            {page < last ? t.onboarding.next : t.onboarding.allow}
          </AppText>
        </Pressable>
        {page === last ? (
          <Pressable onPress={finish} hitSlop={10} style={styles.secondary}>
            <AppText color="textSecondary">{t.onboarding.later}</AppText>
          </Pressable>
        ) : (
          <View style={styles.secondary} />
        )}
      </View>
    </View>
  );
}

/** Small live illustrations under the text. */
function Demo({ kind }: { kind: 'parse' | 'bell' | 'swipe' }) {
  const theme = useTheme();
  const t = useT();
  const card = [styles.card, { backgroundColor: theme.surface }];

  if (kind === 'parse') {
    const example = t.onboarding.s1Example;
    const parsed = parseQuickInput(example);
    return (
      <View style={card}>
        <View style={styles.row}>
          <Icon name="mic.fill" size={14} color="textSecondary" />
          <AppText color="textSecondary" style={styles.flex}>
            {example}
          </AppText>
        </View>
        <View style={[styles.hr, { backgroundColor: theme.border }]} />
        <AppText variant="bodyStrong">{parsed.title}</AppText>
        {parsed.remindAt ? (
          <View style={styles.row}>
            <Icon name="bell.fill" size={13} color="accent" />
            <AppText variant="caption" color="accent">
              {formatWhen(parsed.remindAt)}
            </AppText>
          </View>
        ) : null}
      </View>
    );
  }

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


const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, height: 36 },
  langs: { flexDirection: 'row', borderRadius: Radius.sm, padding: 2 },
  lang: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.sm - 2 },
  bold: { fontWeight: '600' },
  slide: { paddingHorizontal: Spacing.xl, alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  badge: { width: 96, height: 96, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.md },
  center: { textAlign: 'center' },
  body: { maxWidth: 340 },
  card: { alignSelf: 'stretch', borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm, marginTop: Spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  swipeDemo: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'stretch', marginTop: Spacing.lg, gap: 6 },
  swipeSide: { width: 52, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  swipeRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg, borderRadius: Radius.md },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: Spacing.lg },
  dot: { height: 8, borderRadius: 4 },
  actions: { paddingHorizontal: Spacing.lg, gap: Spacing.sm },
  primary: { height: 54, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  secondary: { height: 36, alignItems: 'center', justifyContent: 'center' },
});
