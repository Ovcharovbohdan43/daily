import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { DateTimeSheet } from '@/components/date-time-sheet';
import { Icon } from '@/components/icon';
import { RITUAL_SCENE_RATIO, RitualScene } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { doneToday } from '@/features/stats/repository';
import { confirmFreeTime, confirmMove } from '@/features/tasks/ask';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import {
  completeTask,
  deleteTask,
  listUnfinished,
  moveTasks,
  rescheduleTask,
  restoreSnapshot,
  snapshotTask,
  type TaskSnapshot,
} from '@/features/tasks/repository';
import { LATE_COLOR, lateness } from '@/features/tasks/lateness';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { addDays, atTime, formatWhen } from '@/lib/dates';

interface Undo {
  label: string;
  snapshots: TaskSnapshot[];
}

/**
 * Evening review: every task whose time has passed and that is still open gets one tap:
 * tomorrow, another day, done, or delete (skip for repeating ones). The last action can be undone.
 */
export default function EveningScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const tasks = useLiveQuery(useCallback(() => listUnfinished(now), [now]));
  const doneLoaded = useLiveQuery(useCallback(() => doneToday(now), [now]));
  const done = doneLoaded ?? 0;
  const [picking, setPicking] = useState<Task | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);

  /** Runs an action with a snapshot first, so «Отменить» can put everything back. */
  const act = async (items: Task[], label: string, run: () => Promise<void>) => {
    const snapshots = (await Promise.all(items.map((x) => snapshotTask(x.id)))).filter((s): s is TaskSnapshot => s != null);
    await run();
    setUndo({ label, snapshots });
  };
  const revert = async () => {
    if (!undo) return;
    Haptics.selectionAsync();
    for (const s of undo.snapshots) await restoreSnapshot(s);
    setUndo(null);
  };

  const tomorrowLabel = (task: Task) => formatWhen(atTime(addDays(now, 1), new Date(task.remindAt!).getHours(), new Date(task.remindAt!).getMinutes()).getTime(), now);

  const list = tasks ?? [];
  const cleared = tasks !== undefined && list.length === 0;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 150 }]}>
        <View style={styles.top}>
          <Image source={RitualScene.evening} style={[styles.hero, { aspectRatio: RITUAL_SCENE_RATIO.evening }]} contentFit="contain" transition={0} />
          <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>

        {cleared ? (
          <Animated.View entering={FadeInDown.springify()} style={styles.cleared}>
            <AppText variant="largeTitle" style={styles.center}>
              {t.rituals.evening.clearTitle}
            </AppText>
            <AppText color="textSecondary" style={styles.center}>
              {t.rituals.evening.clearHint}
            </AppText>
          </Animated.View>
        ) : (
          <>
            <AppText variant="largeTitle">{t.rituals.evening.title}</AppText>
            <AppText color="textSecondary" style={styles.subtitle}>
              {t.rituals.evening.subtitle(done, list.length)}
            </AppText>
            {list.map((task) => (
              <Animated.View
                key={task.id}
                entering={FadeIn}
                exiting={FadeOut.duration(180)}
                layout={LinearTransition}
                style={[styles.card, { backgroundColor: theme.surface }]}>
                <View style={styles.cardTop}>
                  {task.priority > 0 ? <Icon name="flag.fill" size={13} color="warning" /> : null}
                  <AppText variant="bodyStrong" style={styles.flex} numberOfLines={2}>
                    {task.title}
                  </AppText>
                  {task.repeatRule !== 'none' ? <Icon name="repeat" size={13} color="textSecondary" /> : null}
                </View>
                <View style={styles.when}>
                  <Icon name="bell.fill" size={11} color={LATE_COLOR[lateness(task.remindAt, now) ?? 'late']} />
                  <AppText variant="caption" color={LATE_COLOR[lateness(task.remindAt, now) ?? 'late']}>
                    {formatWhen(task.remindAt!, now)}
                  </AppText>
                </View>
                <View style={styles.actions}>
                  <Action
                    icon="sunrise.fill"
                    label={t.rituals.evening.tomorrow}
                    primary
                    onPress={async () => (await confirmMove([task], 'tomorrow')) && act([task], tr().rituals.evening.moved(tomorrowLabel(task)), () => moveTasks([task], 'tomorrow'))}
                  />
                  <Action icon="calendar" label={t.rituals.evening.pickDay} onPress={() => setPicking(task)} />
                  <Action
                    icon="checkmark"
                    label={t.rituals.evening.done}
                    tint="success"
                    onPress={() => act([task], tr().rituals.evening.marked, () => completeTask(task.id))}
                  />
                  {task.repeatRule === 'none' ? (
                    <Action
                      icon="trash"
                      label={t.rituals.evening.delete}
                      tint="danger"
                      onPress={() => act([task], tr().rituals.evening.deleted, () => deleteTask(task.id))}
                    />
                  ) : (
                    <Action
                      icon="forward.end"
                      label={t.rituals.evening.skip}
                      onPress={() => act([task], tr().rituals.evening.skipped, () => moveTasks([task], 'notime'))}
                    />
                  )}
                </View>
              </Animated.View>
            ))}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, backgroundColor: theme.background }]}>
        {undo ? (
          <Animated.View entering={FadeIn} style={[styles.undo, { backgroundColor: theme.surface }]}>
            <AppText variant="caption" style={styles.flex} numberOfLines={1}>
              {undo.label}
            </AppText>
            <Pressable onPress={revert} hitSlop={10}>
              <AppText variant="caption" color="accent" style={styles.bold}>
                {t.rituals.evening.undo}
              </AppText>
            </Pressable>
          </Animated.View>
        ) : null}
        {cleared ? (
          <Pressable onPress={() => router.back()} style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
            <AppText variant="bodyStrong" color="accentText">
              {t.rituals.evening.close}
            </AppText>
          </Pressable>
        ) : (
          <View style={styles.footerRow}>
            <Pressable onPress={() => router.back()} style={({ pressed }) => [styles.secondary, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}>
              <AppText variant="bodyStrong">{t.rituals.evening.later}</AppText>
            </Pressable>
            <Pressable
              disabled={list.length === 0}
              onPress={async () => {
                if (!(await confirmMove(list, 'tomorrow'))) return;
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                act(list, tr().rituals.evening.allMoved(list.length), () => moveTasks(list, 'tomorrow'));
              }}
              style={({ pressed }) => [styles.primary, styles.flex, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
              <Icon name="sunrise.fill" size={16} color="accentText" />
              <AppText variant="bodyStrong" color="accentText">
                {t.rituals.evening.allTomorrow}
              </AppText>
            </Pressable>
          </View>
        )}
      </View>

      <DateTimeSheet
        visible={picking != null}
        initial={picking?.remindAt ? atTime(addDays(now, 1), new Date(picking.remindAt).getHours(), new Date(picking.remindAt).getMinutes()).getTime() : atTime(addDays(now, 1), 9).getTime()}
        onCancel={() => setPicking(null)}
        onConfirm={async (ts) => {
          const task = picking;
          setPicking(null);
          if (!task || !(await confirmFreeTime(ts, task.id))) return;
          act([task], tr().rituals.evening.moved(formatWhen(ts)), () => rescheduleTask(task, ts));
        }}
      />
    </View>
  );
}

function Action({
  icon,
  label,
  onPress,
  primary,
  tint,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  onPress: () => void;
  primary?: boolean;
  tint?: 'success' | 'danger';
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.action, { backgroundColor: primary ? theme.accent : theme.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={15} color={primary ? 'accentText' : (tint ?? 'text')} />
      <AppText variant="caption" color={primary ? 'accentText' : 'text'} style={styles.actionText} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.sm },
  top: { alignItems: 'center', marginBottom: Spacing.sm },
  hero: { height: 170 },
  close: { position: 'absolute', top: 0, right: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  subtitle: { marginBottom: Spacing.md },
  card: { borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  when: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actions: { flexDirection: 'row', gap: 6 },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 9, borderRadius: Radius.sm },
  actionText: { fontWeight: '600', fontSize: 12 },
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
  cleared: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.lg },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, gap: Spacing.sm },
  footerRow: { flexDirection: 'row', gap: Spacing.sm },
  undo: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: 10, borderRadius: Radius.md },
  primary: { height: 52, borderRadius: Radius.lg, flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.lg },
  secondary: { height: 52, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.lg },
});
