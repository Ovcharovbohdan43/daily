import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { getMeta, setMeta } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

const KEY = 'dump_tip_done';

/** null until read from storage; true once closed, tried, or a long dictation already happened. */
let done: boolean | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (done === null) {
    getMeta(KEY)
      .then((v) => {
        if (done === null) done = v === '1';
        notify();
      })
      .catch(() => {});
  }
  return () => {
    listeners.delete(listener);
  };
}

/** The tip has done its job: never shown again. Called on close, on «Попробовать», and after a dictation of several tasks. */
export function retireDumpTip() {
  if (done === true) return;
  done = true;
  notify();
  setMeta(KEY, '1').catch((e) => console.warn('[dump-tip] save', e));
}

/**
 * «Много всего в голове?»: a card on Today telling that one long dictation becomes many tasks.
 * Shown until the user closes it, tries it, or dictates several tasks at once on their own.
 */
export function DumpTip() {
  const theme = useTheme();
  const t = useT();
  const hidden = useSyncExternalStore(subscribe, () => done ?? true);
  if (hidden) return null;

  const tryIt = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    retireDumpTip();
    router.push({ pathname: '/add', params: { voice: '1' } });
  };

  return (
    <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(200)} style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={[styles.badge, { backgroundColor: `${theme.accent}22` }]}>
        <Icon name="brain.head.profile" size={20} color="accent" />
      </View>
      <View style={styles.text}>
        <AppText variant="bodyStrong">{t.today.dumpTitle}</AppText>
        <AppText variant="caption" color="textSecondary">
          {t.today.dumpBody}
        </AppText>
        <Pressable onPress={tryIt} hitSlop={8} style={[styles.action, { backgroundColor: theme.accent }]} accessibilityRole="button">
          <Icon name="mic.fill" size={13} color="accentText" />
          <AppText variant="caption" color="accentText" style={styles.actionText}>
            {t.today.dumpAction}
          </AppText>
        </Pressable>
      </View>
      <Pressable onPress={retireDumpTip} hitSlop={10} accessibilityLabel={t.common.close}>
        <Icon name="xmark.circle.fill" size={20} color="textSecondary" />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.lg, marginTop: Spacing.md },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 4 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill, marginTop: 6 },
  actionText: { fontWeight: '600' },
});
