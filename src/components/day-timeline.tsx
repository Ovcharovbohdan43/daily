import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { LATE_COLOR, lateness } from '@/features/tasks/lateness';
import type { Meeting } from '@/features/calendar/meetings';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { endOfDay, formatTime, isSameDay, startOfDay } from '@/lib/dates';

import { AppText } from './app-text';
import { Icon } from './icon';

const HOUR_H = 56;
const BLOCK_H = 44;
const LABEL_W = 44;
/** Room above the first and below the last hour, so their labels are not cut off. */
const PAD = 12;

/**
 * Vertical hour rail for today's timed tasks. Free windows are visible at a glance,
 * the red line with the current time marks «now» and the hours already gone are shaded.
 * Overlapping tasks split into side-by-side columns. Meetings from the calendar lie under the tasks,
 * as long as they really last.
 */
export function DayTimeline({ tasks, meetings, now }: { tasks: Task[]; meetings: Meeting[]; now: number }) {
  const theme = useTheme();
  const t = useT();
  const timed = tasks.filter((x) => x.remindAt != null && isSameDay(x.remindAt, now)).sort((a, b) => a.remindAt! - b.remindAt!);

  // A meeting that runs past midnight is cut to this day.
  const day0 = startOfDay(now).getTime();
  const day1 = endOfDay(now).getTime();
  const events = meetings.filter((m) => !m.allDay).map((m) => ({ ...m, start: Math.max(m.start, day0), end: Math.min(m.end, day1) }));

  const hours = [...timed.map((x) => x.remindAt!), ...events.flatMap((m) => [m.start, Math.max(m.start, m.end - 1)])].map((x) => new Date(x).getHours());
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

  const height = span * HOUR_H;
  const showNow = nowTop >= 0 && nowTop <= height;

  return (
    <View style={[styles.wrap, { height: height + PAD * 2, backgroundColor: theme.surface }]}>
      {/* The part of the day already gone is shaded, so «what's left» reads at a glance. */}
      {showNow ? <View style={[styles.past, { height: PAD + nowTop, backgroundColor: theme.surfaceMuted }]} pointerEvents="none" /> : null}

      {Array.from({ length: span }, (_, i) => {
        const hour = startHour + i;
        const gone = hour < nowHour;
        return (
          <View key={i} style={[styles.hourRow, { top: PAD + i * HOUR_H }]}>
            <AppText variant="caption" color={gone ? 'textSecondary' : 'text'} style={[styles.hourLabel, gone && styles.hourGone]}>
              {String(hour).padStart(2, '0')}:00
            </AppText>
            <View style={[styles.hourLine, { backgroundColor: theme.border }]} />
          </View>
        );
      })}
      {/* Faint half-hour marks. */}
      {Array.from({ length: span }, (_, i) => (
        <View key={`h${i}`} style={[styles.halfLine, { top: PAD + i * HOUR_H + HOUR_H / 2, borderColor: theme.border }]} />
      ))}

      {events.map((m) => {
        const top = topOf(m.start);
        return (
          <View
            key={m.key}
            style={[styles.meeting, { top: PAD + top, height: Math.max(20, topOf(m.end) - top), backgroundColor: theme.surfaceMuted, borderColor: m.color ?? theme.border }]}>
            <AppText variant="caption" color="textSecondary" style={styles.meetingText} numberOfLines={1}>
              {`${formatTime(m.start)} ${m.title}`}
            </AppText>
          </View>
        );
      })}

      {placed.map(({ task, top, col }) => {
        const done = task.doneAt != null;
        const late = done ? null : lateness(task.remindAt, now);
        const color = late ? theme[LATE_COLOR[late]] : task.listColor && task.list !== 'inbox' ? task.listColor : theme.accent;
        return (
          <Pressable
            key={task.id}
            onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
            style={({ pressed }) => [
              styles.block,
              {
                top: PAD + top + 2,
                left: `${(col / cols) * 100}%`,
                width: `${100 / cols}%`,
                opacity: pressed ? 0.7 : done ? 0.55 : 1,
              },
            ]}>
            <View style={[styles.blockInner, { backgroundColor: `${color}24` }]}>
              <View style={[styles.blockBar, { backgroundColor: color }]} />
              <View style={styles.blockText}>
                <View style={styles.blockTitle}>
                  {done ? <Icon name="checkmark.circle.fill" size={12} color="success" /> : null}
                  {task.priority > 0 && !done ? <Icon name="flag.fill" size={11} color="warning" /> : null}
                  <AppText
                    variant="caption"
                    style={[styles.title, done && { textDecorationLine: 'line-through', color: theme.textSecondary }]}
                    numberOfLines={1}>
                    {task.title}
                  </AppText>
                </View>
                <AppText variant="caption" style={[styles.time, { color: late ? theme[LATE_COLOR[late]] : theme.textSecondary }]}>
                  {formatTime(task.remindAt!)}
                  {late ? ` · ${late === 'overdue' ? t.today.missed : t.today.lateSuffix}` : ''}
                </AppText>
              </View>
            </View>
          </Pressable>
        );
      })}

      {timed.length === 0 && events.length === 0 ? (
        <View style={[styles.empty, { top: PAD + Math.max(0, nowTop) + 12 }]} pointerEvents="none">
          <AppText variant="caption" color="textSecondary">
            {t.today.timelineEmpty}
          </AppText>
        </View>
      ) : null}

      {showNow ? (
        <View style={[styles.now, { top: PAD + nowTop - 10 }]} pointerEvents="none">
          <View style={[styles.nowPill, { backgroundColor: theme.danger }]}>
            <AppText variant="caption" color="accentText" style={styles.nowText}>
              {formatTime(now)}
            </AppText>
          </View>
          <View style={[styles.nowLine, { backgroundColor: theme.danger }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: Radius.lg, paddingLeft: LABEL_W + Spacing.sm, paddingRight: Spacing.sm, overflow: 'hidden' },
  past: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0.45 },
  hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start' },
  hourLabel: { width: LABEL_W, textAlign: 'right', fontSize: 11, marginTop: -7, fontVariant: ['tabular-nums'], fontWeight: '600' },
  hourGone: { fontWeight: '400', opacity: 0.7 },
  hourLine: { flex: 1, height: StyleSheet.hairlineWidth, marginLeft: Spacing.sm },
  halfLine: { position: 'absolute', left: LABEL_W + Spacing.sm * 2, right: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed', opacity: 0.6 },
  meeting: { position: 'absolute', left: LABEL_W + Spacing.sm * 2, right: Spacing.sm, borderLeftWidth: 3, borderRadius: Radius.sm, paddingHorizontal: 8, paddingTop: 2, overflow: 'hidden' },
  meetingText: { fontSize: 11, textAlign: 'right' },
  block: { position: 'absolute', height: BLOCK_H, paddingRight: 4 },
  blockInner: { flex: 1, flexDirection: 'row', borderRadius: Radius.sm + 2, overflow: 'hidden' },
  blockBar: { width: 4 },
  blockText: { flex: 1, paddingHorizontal: 8, justifyContent: 'center', gap: 1 },
  blockTitle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { fontWeight: '600', fontSize: 13, flexShrink: 1 },
  time: { fontSize: 11, fontVariant: ['tabular-nums'] },
  empty: { position: 'absolute', left: LABEL_W + Spacing.sm * 2, right: Spacing.sm, alignItems: 'center' },
  now: { position: 'absolute', left: 4, right: 0, height: 20, flexDirection: 'row', alignItems: 'center' },
  nowPill: { width: LABEL_W, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  nowText: { fontSize: 11, lineHeight: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  nowLine: { flex: 1, height: 2, borderRadius: 1 },
});
