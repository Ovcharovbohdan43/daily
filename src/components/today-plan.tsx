import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useCalendarState } from '@/features/calendar/calendar';
import type { Meeting } from '@/features/calendar/meetings';
import { endComeback } from '@/features/comeback/comeback';
import { dismissPlanUndo, undoPlan, usePlanUndo } from '@/features/planner/plan-store';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatTime } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';
import { listStyles } from './screen';
import { SwipeableTaskRow } from './swipeable-task-row';

/** «Разложить день» and «День сломался» under the day card, and one tap to take the last plan back. */
export function PlanActions({ now, canPlace, canRescue }: { now: number; canPlace: boolean; canRescue: boolean }) {
  const theme = useTheme();
  const t = useT();
  const changed = usePlanUndo(now);
  const go = (mode: 'day' | 'rescue') => {
    Haptics.selectionAsync();
    router.push({ pathname: '/plan', params: { mode } });
  };
  const button = (mode: 'day' | 'rescue', icon: 'sparkles' | 'arrow.triangle.2.circlepath', label: string) => (
    <Pressable
      onPress={() => go(mode)}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={15} color="accent" />
      <AppText variant="caption" style={styles.bold} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
  return (
    <>
      {changed > 0 ? (
        <View style={[styles.undo, { backgroundColor: theme.surface }]}>
          <AppText variant="caption" style={styles.flex}>
            {t.planner.applied(changed)}
          </AppText>
          <Pressable onPress={() => void undoPlan()} hitSlop={10} accessibilityRole="button">
            <AppText variant="caption" color="accent" style={styles.bold}>
              {t.planner.undo}
            </AppText>
          </Pressable>
          <Pressable onPress={dismissPlanUndo} hitSlop={10} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={12} color="textSecondary" />
          </Pressable>
        </View>
      ) : null}
      {canPlace || canRescue ? (
        <View style={styles.row}>
          {canPlace ? button('day', 'sparkles', t.planner.dayTitle) : null}
          {canRescue ? button('rescue', 'arrow.triangle.2.circlepath', t.planner.rescueTitle) : null}
        </View>
      ) : null}
    </>
  );
}

/** Today's meetings from the iPhone's calendar, read only. Says so when iOS took the access away. */
export function MeetingsList({ meetings, now }: { meetings: Meeting[]; now: number }) {
  const theme = useTheme();
  const t = useT();
  const state = useCalendarState();
  if (state === 'denied') {
    return (
      <Pressable onPress={() => Linking.openSettings()} style={[styles.undo, { backgroundColor: theme.surface }]} accessibilityRole="button">
        <Icon name="calendar" size={16} color="textSecondary" />
        <AppText variant="caption" style={styles.flex}>
          {t.calendar.denied}
        </AppText>
        <AppText variant="caption" color="accent" style={styles.bold}>
          {t.common.openSettings}
        </AppText>
      </Pressable>
    );
  }
  if (meetings.length === 0) return null;
  return (
    <View>
      <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
        {t.calendar.title}
      </AppText>
      <View style={[styles.meetings, { backgroundColor: theme.surface }]}>
        {meetings.map((m) => (
          <View key={m.key} style={[styles.meeting, !m.allDay && m.end <= now && styles.past]}>
            <View style={[styles.bar, { backgroundColor: m.color ?? theme.accent }]} />
            <AppText style={styles.flex} numberOfLines={2}>
              {m.title}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {m.allDay ? t.calendar.allDay : `${formatTime(m.start)}–${formatTime(m.end)}`}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

/** After two days away: one thing to do; the rest waits behind a tap. */
export function ComebackCard({ task, now }: { task: Task; now: number }) {
  const theme = useTheme();
  const t = useT();
  return (
    <View style={styles.comeback}>
      <AppText variant="title">{t.comeback.title}</AppText>
      <AppText color="textSecondary">{t.comeback.body}</AppText>
      <SwipeableTaskRow task={task} now={now} plain />
      <Pressable
        onPress={endComeback}
        accessibilityRole="button"
        style={({ pressed }) => [styles.rest, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}>
        <AppText variant="bodyStrong">{t.comeback.showAll}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  row: { flexDirection: 'row', gap: Spacing.sm },
  button: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: Spacing.sm, borderRadius: Radius.md },
  undo: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md, marginBottom: Spacing.sm },
  meetings: { borderRadius: Radius.md, paddingVertical: Spacing.xs },
  meeting: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: 10 },
  past: { opacity: 0.5 },
  bar: { width: 4, alignSelf: 'stretch', minHeight: 20, borderRadius: 2 },
  comeback: { gap: Spacing.md, paddingTop: Spacing.lg },
  rest: { height: 50, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
});
