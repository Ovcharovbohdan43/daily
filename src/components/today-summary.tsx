import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { nextReminder } from '@/features/reminders/next';
import { doneToday } from '@/features/stats/repository';
import { useLiveQuery } from '@/features/tasks/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useT, type Dict } from '@/i18n';
import { formatTime } from '@/lib/dates';

import { AppText } from './app-text';
import { Countdown } from './countdown';
import { Icon } from './icon';
import { ProgressRing } from './progress-ring';

/** Day dashboard: progress ring, next reminder with a live countdown, overdue alert. */
export function TodaySummary({
  now,
  remaining,
  overdue,
  onAllDone,
}: {
  now: number;
  /** Open tasks for today; undefined while loading. */
  remaining: number | undefined;
  overdue: number;
  /** Fired when the ring closes while the screen is open (not when it opens already full). */
  onAllDone?: () => void;
}) {
  const theme = useTheme();
  const t = useT();
  const doneLoaded = useLiveQuery(useCallback(() => doneToday(now), [now]));
  const done = doneLoaded ?? 0;
  // Bumped when the countdown reaches zero, so the card moves on to the next reminder at once.
  const [elapsedTick, setElapsedTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-query when the clock or the countdown ticks
  const next = useLiveQuery(useCallback(() => nextReminder(), [now, elapsedTick]));
  const onElapsed = useCallback(() => setElapsedTick((n) => n + 1), []);
  const total = done + (remaining ?? 0);
  const complete = total > 0 && done >= total;

  // Celebrate only the moment the last task is closed: the first loaded state is the baseline.
  const wasComplete = useRef<boolean | null>(null);
  const loaded = doneLoaded !== undefined && remaining !== undefined;
  useEffect(() => {
    if (!loaded) return;
    if (wasComplete.current === false && complete) onAllDone?.();
    wasComplete.current = complete;
  }, [loaded, complete, onAllDone]);

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => router.push('/stats')}
        style={({ pressed }) => [styles.card, styles.progress, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
        <ProgressRing done={done} total={total} />
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{progressText(t, done, total)}</AppText>
          <View style={styles.link}>
            <Icon name="chart.bar.fill" size={11} color="textSecondary" />
            <AppText variant="caption" color="textSecondary">
              {t.today.stats}
            </AppText>
          </View>
        </View>
        <Icon name="chevron.right" size={13} color="textSecondary" />
      </Pressable>

      {next ? (
        <Pressable
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: next.task.id } })}
          style={({ pressed }) => [styles.card, styles.next, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
          <View style={styles.bell}>
            <Icon name="bell.fill" size={16} color="accentText" />
          </View>
          <View style={styles.flex}>
            <Countdown to={next.at} prefix={`${t.today.next} · `} onElapsed={onElapsed} variant="caption" color="accentText" style={styles.nextLabel} />
            <AppText variant="bodyStrong" color="accentText" numberOfLines={1}>
              {next.task.title}
            </AppText>
          </View>
          <AppText variant="bodyStrong" color="accentText">
            {formatTime(next.at)}
          </AppText>
        </Pressable>
      ) : null}

      {overdue > 0 ? (
        <Pressable
          onPress={() => router.push({ pathname: '/list/[id]', params: { id: 'overdue' } })}
          style={({ pressed }) => [styles.card, styles.alert, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="exclamationmark.circle.fill" size={18} color="danger" />
          <AppText style={styles.flex} color="danger">
            {t.today.overdueCount(overdue)}
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {t.today.review}
          </AppText>
          <Icon name="chevron.right" size={13} color="textSecondary" />
        </Pressable>
      ) : null}
    </View>
  );
}

function progressText(t: Dict, done: number, total: number): string {
  if (total === 0) return t.today.progressEmpty;
  if (done >= total) return t.today.progressAll;
  if (done === 0) return t.today.progressAhead(total);
  return t.today.progressDone(done, total);
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  card: { borderRadius: Radius.lg, padding: Spacing.md },
  progress: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  next: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 14 },
  bell: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  nextLabel: { opacity: 0.9 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1, gap: 2 },
});
