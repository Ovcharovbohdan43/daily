import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { DateTimeSheet } from '@/components/date-time-sheet';
import { Icon } from '@/components/icon';
import { KeyboardBar } from '@/components/keyboard-bar';
import { RITUAL_SCENE_RATIO, RitualScene } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { parseQuickInput } from '@/features/quick-add/parse';
import { confirmFreeTime, confirmMove } from '@/features/tasks/ask';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { LATE_COLOR, lateness } from '@/features/tasks/lateness';
import { completeTask, createTask, deleteTask, listToday, moveTasks, rescheduleTask, updateTask } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { addDays, atTime, endOfDay, formatFullDate, formatTime, formatWhen, greeting, startOfDay } from '@/lib/dates';

const KEYBOARD_BAR = 'morning-keyboard-bar';

/**
 * «Доброе утро»: the plan for today, editable in place. Titles are text fields, times open
 * the calendar, a tap on the circle closes a task, and new tasks are added at the bottom.
 */
export default function MorningScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const dayEnd = endOfDay(now).getTime();
  const tasks = useLiveQuery(useCallback(() => listToday(dayEnd), [dayEnd]));
  const [picking, setPicking] = useState<Task | null>(null);
  const [draft, setDraft] = useState('');

  const startToday = startOfDay(now).getTime();
  const all = tasks ?? [];
  const overdue = all.filter((x) => x.remindAt != null && x.remindAt < startToday);
  const timed = all.filter((x) => x.remindAt != null && x.remindAt >= startToday);
  const noTime = all.filter((x) => x.remindAt == null);
  const important = all.filter((x) => x.priority > 0).length;
  const firstTimed = timed.find((x) => x.remindAt! >= now) ?? timed[0];

  const addDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    const p = parseQuickInput(text);
    await createTask({
      title: p.title,
      remindAt: p.remindAt,
      repeatRule: p.remindAt != null ? p.repeatRule : 'none',
      priority: p.important ? 1 : 0,
      preRemindMin: p.preRemindMin,
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setDraft('');
  };

  const setTime = async (task: Task, at: number) => {
    if (!(await confirmFreeTime(at, task.id))) return;
    Haptics.selectionAsync();
    // A repeating task moves for today only; its schedule stays.
    if (task.remindAt != null && (task.repeatRule !== 'none' || task.remindAt < startToday)) await rescheduleTask(task, at);
    else await updateTask(task.id, { remindAt: at });
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets>
        <View style={styles.top}>
          <Image source={RitualScene.morning} style={[styles.hero, { aspectRatio: RITUAL_SCENE_RATIO.morning }]} contentFit="contain" transition={0} />
          <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>
        <AppText variant="largeTitle">{greeting(now)}</AppText>
        <AppText color="textSecondary">{formatFullDate(now)}</AppText>

        <View style={styles.pills}>
          <Pill icon="list.bullet" text={t.rituals.morning.plan(all.length)} />
          {firstTimed?.remindAt ? <Pill icon="clock" text={t.rituals.morning.first(formatTime(firstTimed.remindAt))} /> : null}
          {important > 0 ? <Pill icon="flag.fill" text={t.rituals.morning.important(important)} tint="warning" /> : null}
        </View>

        {all.length > 0 ? (
          <AppText variant="caption" color="textSecondary" style={styles.hint}>
            {t.rituals.morning.editHint}
          </AppText>
        ) : tasks ? (
          <AppText color="textSecondary" style={styles.hint}>
            {t.rituals.morning.emptyHint}
          </AppText>
        ) : null}

        {overdue.length > 0 ? (
          <Group
            title={t.rituals.morning.overdue}
            action={{
              label: t.rituals.morning.allToday,
              onPress: async () => {
                if (!(await confirmMove(overdue, 'today'))) return;
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                moveTasks(overdue, 'today');
              },
            }}>
            {overdue.map((x) => (
              <PlanRow key={x.id} task={x} now={now} onPickTime={() => setPicking(x)} />
            ))}
          </Group>
        ) : null}
        {timed.length > 0 ? (
          <Group title={t.rituals.morning.timed}>
            {timed.map((x) => (
              <PlanRow key={x.id} task={x} now={now} onPickTime={() => setPicking(x)} />
            ))}
          </Group>
        ) : null}
        {noTime.length > 0 ? (
          <Group title={t.rituals.morning.noTime}>
            {noTime.map((x) => (
              <PlanRow key={x.id} task={x} now={now} onPickTime={() => setPicking(x)} />
            ))}
          </Group>
        ) : null}

        <View style={[styles.addRow, { backgroundColor: theme.surface }]}>
          <Icon name="plus.circle.fill" size={24} color="accent" />
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={t.rituals.morning.addPlaceholder}
            placeholderTextColor={theme.textSecondary}
            style={[styles.addInput, { color: theme.text }]}
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={addDraft}
            inputAccessoryViewID={KEYBOARD_BAR}
          />
          {draft.trim() ? (
            <Pressable onPress={addDraft} hitSlop={8} accessibilityLabel={t.common.add}>
              <Icon name="arrow.up.circle.fill" size={26} color="accent" />
            </Pressable>
          ) : null}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, backgroundColor: theme.background }]}>
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.back();
          }}
          style={({ pressed }) => [styles.start, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
          <Icon name="sun.max.fill" size={18} color="accentText" />
          <AppText variant="bodyStrong" color="accentText">
            {t.rituals.morning.start}
          </AppText>
        </Pressable>
      </View>

      <KeyboardBar id={KEYBOARD_BAR} />
      <DateTimeSheet
        visible={picking != null}
        initial={picking?.remindAt && picking.remindAt > now ? picking.remindAt : nextRoundHour(now)}
        onCancel={() => setPicking(null)}
        onConfirm={(ts) => {
          const task = picking;
          setPicking(null);
          if (task) setTime(task, ts);
        }}
      />
    </View>
  );
}

function nextRoundHour(now: number): number {
  const d = new Date(now);
  const h = d.getHours() + 1;
  return h >= 22 ? atTime(addDays(now, 1), 9).getTime() : atTime(now, h).getTime();
}

function Pill({ icon, text, tint }: { icon: Parameters<typeof Icon>[0]['name']; text: string; tint?: 'warning' }) {
  const theme = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: theme.surface }]}>
      <Icon name={icon} size={12} color={tint ?? 'accent'} />
      <AppText variant="caption" style={styles.pillText}>
        {text}
      </AppText>
    </View>
  );
}

function Group({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  return (
    <Animated.View layout={LinearTransition} style={styles.group}>
      <View style={styles.groupHeader}>
        <AppText variant="section" color="textSecondary" style={styles.flex}>
          {title}
        </AppText>
        {action ? (
          <Pressable onPress={action.onPress} hitSlop={10} style={styles.groupAction}>
            <Icon name="calendar.badge.clock" size={13} color="accent" />
            <AppText variant="caption" color="accent" style={styles.bold}>
              {action.label}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {children}
    </Animated.View>
  );
}

/** One editable line of the plan. */
function PlanRow({ task, now, onPickTime }: { task: Task; now: number; onPickTime: () => void }) {
  const theme = useTheme();
  const t = useT();
  const [title, setTitle] = useState(task.title);
  const late = lateness(task.remindAt, now);
  const lateColor = late ? LATE_COLOR[late] : null;
  const isToday = task.remindAt != null && task.remindAt >= startOfDay(now).getTime();

  const saveTitle = () => {
    const v = title.trim();
    if (!v) setTitle(task.title);
    else if (v !== task.title) updateTask(task.id, { title: v });
  };
  const remove = () =>
    Alert.alert(tr().rituals.morning.deleteConfirm, task.title, [
      { text: tr().common.cancel, style: 'cancel' },
      { text: tr().common.delete, style: 'destructive', onPress: () => deleteTask(task.id) },
    ]);

  return (
    <Animated.View entering={FadeIn} exiting={FadeOut} layout={LinearTransition} style={[styles.row, { backgroundColor: theme.surface }]}>
      <Pressable
        hitSlop={10}
        accessibilityLabel={t.swipe.done}
        onPress={() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          completeTask(task.id);
        }}>
        <Icon name="circle" size={24} color={lateColor ?? 'textSecondary'} />
      </Pressable>
      <View style={styles.flex}>
        <View style={styles.titleRow}>
          {task.priority > 0 ? <Icon name="flag.fill" size={12} color="warning" /> : null}
          <TextInput
            value={title}
            onChangeText={setTitle}
            onEndEditing={saveTitle}
            style={[styles.titleInput, { color: theme.text }]}
            multiline
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            inputAccessoryViewID={KEYBOARD_BAR}
          />
        </View>
        {task.repeatRule !== 'none' ? (
          <View style={styles.meta}>
            <Icon name="repeat" size={11} color="textSecondary" />
          </View>
        ) : null}
      </View>
      <Pressable
        onPress={() => {
          Keyboard.dismiss();
          onPickTime();
        }}
        hitSlop={6}
        style={({ pressed }) => [styles.time, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
        <Icon name={task.remindAt ? 'bell.fill' : 'plus'} size={11} color={lateColor ?? (task.remindAt ? 'accent' : 'textSecondary')} />
        <AppText variant="caption" color={lateColor ?? (task.remindAt ? 'text' : 'textSecondary')} style={styles.bold}>
          {task.remindAt == null ? t.rituals.morning.setTime : isToday ? formatTime(task.remindAt) : formatWhen(task.remindAt, now)}
        </AppText>
      </Pressable>
      <Pressable onPress={remove} hitSlop={8} accessibilityLabel={t.common.delete}>
        <Icon name="trash" size={16} color="textSecondary" />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.xs },
  top: { alignItems: 'center', marginBottom: Spacing.md },
  hero: { height: 180 },
  close: { position: 'absolute', top: 0, right: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: Spacing.md, paddingVertical: 6, borderRadius: Radius.pill },
  pillText: { fontWeight: '600' },
  hint: { marginTop: Spacing.md },
  group: { gap: Spacing.sm, marginTop: Spacing.lg },
  groupHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.xs },
  groupAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bold: { fontWeight: '600' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: 10, borderRadius: Radius.md, minHeight: 52 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  titleInput: { flex: 1, fontSize: 16, paddingVertical: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.pill },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: 12, borderRadius: Radius.md, marginTop: Spacing.lg },
  addInput: { flex: 1, fontSize: 16 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  start: { height: 54, borderRadius: Radius.lg, flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', justifyContent: 'center' },
});
