import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sounds/sounds';
import { completeWithUndo, dropWithUndo, moveWithUndo, reopenWithUndo } from '@/features/tasks/actions';
import { LATE_COLOR, lateness } from '@/features/tasks/lateness';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatTime, formatWhen } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';
import { OverdueGlint, OverdueNudge } from './overdue-glint';

/** `plain`: no «Не успел» label and buttons (the one task shown after a break). */
export const TaskRow = memo(function TaskRow({ task, now, timeOnly, plain }: { task: Task; now: number; timeOnly?: boolean; plain?: boolean }) {
  const theme = useTheme();
  const t = useT();
  const done = task.doneAt != null;
  const late = done ? null : lateness(task.remindAt, now);
  const missed = late === 'overdue' && !plain;
  /** Yellow once the time has come, a neutral grey hours later. */
  const lateColor = late ? LATE_COLOR[late] : null;
  const when = task.remindAt != null ? (timeOnly ? formatTime(task.remindAt) : formatWhen(task.remindAt, now)) : null;

  // A repeating task «done today» has already moved on to its next time: nothing to reopen.
  const locked = done && task.repeatRule !== 'none';

  const toggle = () => {
    if (locked) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (done) reopenWithUndo(task.id);
    else {
      playSound('task-done');
      completeWithUndo(task.id);
    }
  };

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
      style={({ pressed }) => [styles.row, late === 'late' && styles.clip, { backgroundColor: theme.surface, opacity: pressed ? 0.75 : 1 }]}>
      {late === 'late' ? <OverdueGlint color={theme[LATE_COLOR.late]} /> : null}
      <Pressable onPress={toggle} disabled={locked} hitSlop={12} accessibilityLabel={done ? t.swipe.reopen : t.swipe.done} style={done && styles.dim}>
        {late === 'late' ? (
          <OverdueNudge>
            <Icon name="circle" size={26} color={LATE_COLOR.late} />
          </OverdueNudge>
        ) : (
          <Icon name={done ? 'checkmark.circle.fill' : 'circle'} size={26} color={done ? 'success' : 'textSecondary'} />
        )}
      </Pressable>
      {/* Finished tasks step back. Only the content fades: the row's own background stays solid,
          or the swipe actions under it would show through. */}
      <View style={[styles.body, done && styles.dim]}>
        <View style={styles.titleRow}>
          {task.priority > 0 && !done ? <Icon name="flag.fill" size={13} color="warning" /> : null}
          <AppText
            numberOfLines={2}
            style={[styles.title, done ? { textDecorationLine: 'line-through', color: theme.textSecondary } : undefined]}>
            {task.title}
          </AppText>
        </View>
        {when || task.list !== 'inbox' || task.checklistTotal > 0 || task.attachmentCount > 0 ? (
          <View style={styles.meta}>
            {missed ? (
              <View style={[styles.missed, { backgroundColor: theme.surfaceMuted }]}>
                <AppText variant="caption" color="textSecondary" style={styles.strong}>
                  {t.today.missed}
                </AppText>
              </View>
            ) : null}
            {when ? (
              <>
                <Icon name="bell.fill" size={12} color={lateColor ?? 'accent'} />
                <AppText variant="caption" color={lateColor ?? 'textSecondary'}>
                  {when}
                </AppText>
              </>
            ) : null}
            {task.repeatRule !== 'none' ? <Icon name="repeat" size={12} color="textSecondary" /> : null}
            {task.snoozeAt && task.snoozeAt > now ? (
              <AppText variant="caption" color="warning">
                · {t.task.snoozedUntil(formatTime(task.snoozeAt))}
              </AppText>
            ) : null}
            {task.list !== 'inbox' && task.listName ? (
              <>
                <View style={[styles.listDot, { backgroundColor: task.listColor ?? theme.textSecondary }]} />
                <AppText variant="caption" color="textSecondary">
                  {task.listName}
                </AppText>
              </>
            ) : null}
            {task.checklistTotal > 0 ? (
              <>
                <Icon name="checklist" size={12} color="textSecondary" />
                <AppText variant="caption" color={task.checklistDone === task.checklistTotal ? 'success' : 'textSecondary'}>
                  {task.checklistDone}/{task.checklistTotal}
                </AppText>
              </>
            ) : null}
            {task.attachmentCount > 0 ? (
              <>
                <Icon name="paperclip" size={12} color="textSecondary" />
                <AppText variant="caption" color="textSecondary">
                  {task.attachmentCount}
                </AppText>
              </>
            ) : null}
          </View>
        ) : null}
        {missed ? (
          <View style={styles.actions}>
            <RowButton label={t.today.toToday} onPress={() => void moveWithUndo(task, 'today')} />
            <RowButton label={t.today.toTomorrow} onPress={() => void moveWithUndo(task, 'tomorrow')} />
            <RowButton label={t.today.drop} onPress={() => void dropWithUndo(task)} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

function RowButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
      <AppText variant="caption" style={styles.strong} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.55 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.md,
    minHeight: 56,
  },
  strong: { fontWeight: '600' },
  missed: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: Radius.pill },
  actions: { flexDirection: 'row', gap: 6, marginTop: 6 },
  action: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm },
  clip: { overflow: 'hidden' },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1 },
  listDot: { width: 7, height: 7, borderRadius: 3.5, marginLeft: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
});
