import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sounds/sounds';
import { completeWithUndo, reopenWithUndo } from '@/features/tasks/actions';
import { LATE_COLOR, lateness } from '@/features/tasks/lateness';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatTime, formatWhen } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';
import { OverdueGlint, OverdueNudge } from './overdue-glint';

export const TaskRow = memo(function TaskRow({ task, now, timeOnly }: { task: Task; now: number; timeOnly?: boolean }) {
  const theme = useTheme();
  const t = useT();
  const done = task.doneAt != null;
  const late = done ? null : lateness(task.remindAt, now);
  /** Yellow once the time has come, red hours later. */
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
      style={({ pressed }) => [styles.row, late && styles.clip, { backgroundColor: theme.surface, opacity: pressed ? 0.75 : 1 }]}>
      {lateColor ? <OverdueGlint color={theme[lateColor]} /> : null}
      <Pressable onPress={toggle} disabled={locked} hitSlop={12} accessibilityLabel={done ? t.swipe.reopen : t.swipe.done} style={done && styles.dim}>
        {lateColor ? (
          <OverdueNudge>
            <Icon name="circle" size={26} color={lateColor} />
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
      </View>
    </Pressable>
  );
});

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
  clip: { overflow: 'hidden' },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1 },
  listDot: { width: 7, height: 7, borderRadius: 3.5, marginLeft: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
});
