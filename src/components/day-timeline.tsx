import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatTime, isSameDay } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';

const HOUR_H = 56;
const BLOCK_H = 44;
const LABEL_W = 44;

/**
 * Vertical hour rail for today's timed tasks. Free windows are visible at a glance,
 * the red line marks «now». Overlapping tasks split into side-by-side columns.
 */
export function DayTimeline({ tasks, now }: { tasks: Task[]; now: number }) {
  const theme = useTheme();
  const t = useT();
  const timed = tasks.filter((x) => x.remindAt != null && isSameDay(x.remindAt, now)).sort((a, b) => a.remindAt! - b.remindAt!);

  const hours = timed.map((x) => new Date(x.remindAt!).getHours());
  const nowHour = new Date(now).getHours();
  const startHour = Math.min(8, nowHour, ...hours);
  const endHour = Math.max(20, Math.min(23, nowHour + 1), ...hours.map((h) => Math.min(h + 1, 23)));
  const span = endHour - startHour + 1;

  const topOf = (ts: number) => {
    const d = new Date(ts);
    return (d.getHours() - startHour + d.getMinutes() / 60) * HOUR_H;
  };

  // Greedy column assignment for overlapping blocks.
  const placed: { task: Task; top: number; col: number }[] = [];
  const colEnds: number[] = [];
  for (const x of timed) {
    const top = topOf(x.remindAt!);
    let col = colEnds.findIndex((end) => end <= top);
    if (col === -1) col = colEnds.length;
    colEnds[col] = top + BLOCK_H + 2;
    placed.push({ task: x, top, col });
  }
  const cols = Math.max(1, colEnds.length);
  const nowTop = topOf(now);

  return (
    <View style={[styles.wrap, { height: span * HOUR_H, backgroundColor: theme.surface }]}>
      {Array.from({ length: span }, (_, i) => (
        <View key={i} style={[styles.hourRow, { top: i * HOUR_H }]}>
          <AppText variant="caption" color="textSecondary" style={styles.hourLabel}>
            {String(startHour + i).padStart(2, '0')}:00
          </AppText>
          <View style={[styles.hourLine, { backgroundColor: theme.border }]} />
        </View>
      ))}

      {placed.map(({ task, top, col }) => {
        const done = task.doneAt != null;
        const color = task.listColor && task.list !== 'inbox' ? task.listColor : theme.accent;
        return (
          <Pressable
            key={task.id}
            onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
            style={({ pressed }) => [
              styles.block,
              {
                top: top + 2,
                left: `${(col / cols) * 100}%`,
                width: `${100 / cols}%`,
                opacity: pressed ? 0.7 : done ? 0.5 : 1,
              },
            ]}>
            <View style={[styles.blockInner, { backgroundColor: theme.surfaceMuted, borderLeftColor: color }]}>
              <View style={styles.blockTitle}>
                {task.priority > 0 ? <Icon name="flag.fill" size={11} color="warning" /> : null}
                <AppText variant="caption" style={styles.title} numberOfLines={1}>
                  {task.title}
                </AppText>
              </View>
              <AppText variant="caption" color="textSecondary" style={styles.time}>
                {formatTime(task.remindAt!)}
                {task.remindAt! < now && !done ? ` · ${t.today.overdueSuffix}` : ''}
              </AppText>
            </View>
          </Pressable>
        );
      })}

      {nowTop >= 0 && nowTop <= span * HOUR_H ? (
        <View style={[styles.now, { top: nowTop }]} pointerEvents="none">
          <View style={[styles.nowDot, { backgroundColor: theme.danger }]} />
          <View style={[styles.nowLine, { backgroundColor: theme.danger }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: Radius.lg, paddingLeft: LABEL_W + Spacing.sm, paddingRight: Spacing.sm, overflow: 'hidden' },
  hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start' },
  hourLabel: { width: LABEL_W, textAlign: 'right', fontSize: 11, marginTop: -7, paddingTop: 0 },
  hourLine: { flex: 1, height: StyleSheet.hairlineWidth, marginLeft: Spacing.sm },
  block: { position: 'absolute', height: BLOCK_H, paddingRight: 3 },
  blockInner: { flex: 1, borderRadius: Radius.sm, borderLeftWidth: 3, paddingHorizontal: 8, justifyContent: 'center' },
  blockTitle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { fontWeight: '600', fontSize: 13, flexShrink: 1 },
  time: { fontSize: 11 },
  now: { position: 'absolute', left: LABEL_W, right: 0, flexDirection: 'row', alignItems: 'center' },
  nowDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 2 },
  nowLine: { flex: 1, height: 1.5 },
});
