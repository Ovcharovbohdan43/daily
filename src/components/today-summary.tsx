import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { DAILY } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { nextReminder } from '@/features/reminders/next';
import { completionsByDay, doneToday, streak } from '@/features/stats/repository';
import { useLiveQuery } from '@/features/tasks/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useLang, useT, type Dict } from '@/i18n';
import { formatTime } from '@/lib/dates';

import { AppText } from './app-text';
import { Countdown } from './countdown';
import { DailyAvatar } from './daily-avatar';
import { Icon } from './icon';
import { ProgressRing } from './progress-ring';

/**
 * Day dashboard: the day card (progress ring, streak, this week at a glance), next reminder with a
 * live countdown, how many tasks were not done in time.
 */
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
  // Re-read when today's count changes, so today's bar and the streak move with each tick-off.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `done` is the trigger
  const week = useLiveQuery(useCallback(() => completionsByDay(7, now), [now, done]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `done` is the trigger
  const days = useLiveQuery(useCallback(() => streak(now), [now, done]));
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
        accessibilityRole="button"
        accessibilityHint={t.today.stats}
        style={({ pressed }) => [styles.card, styles.day, { backgroundColor: theme.surface, opacity: pressed ? 0.75 : 1 }]}>
        {/* A soft glow of Daily's yellow in the corner: warmth without another element. */}
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <RadialGradient id="glow" cx="100%" cy="0%" r="75%">
              <Stop offset="0" stopColor={DAILY.gold} stopOpacity={complete ? 0.28 : 0.14} />
              <Stop offset="1" stopColor={DAILY.gold} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#glow)" />
        </Svg>
        {loaded ? (
          <ProgressRing done={done} total={total} size={76} stroke={8} completeContent={<DailyAvatar size={52} />} />
        ) : (
          <View style={styles.ringSpace} />
        )}
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <AppText variant="bodyStrong" style={styles.title} numberOfLines={1}>
              {progressText(t, done, total)}
            </AppText>
            {days && days > 1 ? (
              <View style={[styles.streak, { backgroundColor: theme.surfaceMuted }]}>
                <Icon name="flame.fill" size={11} color="warning" />
                <AppText variant="caption" style={styles.streakText}>
                  {days}
                </AppText>
              </View>
            ) : null}
          </View>
          {complete ? (
            <AppText variant="caption" color="textSecondary">
              {t.today.progressDone(done, total)}
            </AppText>
          ) : null}
          <WeekBars week={week} />
        </View>
        <Icon name="chevron.right" size={13} color="textSecondary" />
      </Pressable>

      {next ? (
        <Pressable
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: next.task.id } })}
          style={({ pressed }) => [styles.card, styles.next, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
          {/* Light from the top-left and two faint rings on the right: depth on a plain colour. */}
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <RadialGradient id="nextGlow" cx="0%" cy="0%" r="90%">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.22} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#nextGlow)" />
            <Circle cx="92%" cy="50%" r="54" stroke="#FFFFFF" strokeOpacity={0.1} strokeWidth={14} fill="none" />
            <Circle cx="92%" cy="50%" r="92" stroke="#FFFFFF" strokeOpacity={0.06} strokeWidth={10} fill="none" />
          </Svg>
          <View style={styles.bell}>
            <Icon name="bell.fill" size={16} color="accentText" />
          </View>
          <View style={styles.flex}>
            <Countdown to={next.at} prefix={`${t.today.next} · `} onElapsed={onElapsed} variant="caption" color="accentText" style={styles.nextLabel} />
            <AppText variant="bodyStrong" color="accentText" numberOfLines={1}>
              {next.task.title}
            </AppText>
          </View>
          <View style={styles.timePill}>
            <AppText variant="bodyStrong" color="accentText" style={styles.time}>
              {formatTime(next.at)}
            </AppText>
          </View>
        </Pressable>
      ) : null}

      {overdue > 0 ? (
        <Pressable
          onPress={() => router.push({ pathname: '/list/[id]', params: { id: 'overdue' } })}
          style={({ pressed }) => [styles.card, styles.alert, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
          <View style={[styles.alertIcon, { backgroundColor: theme.surfaceMuted }]}>
            <Icon name="clock.arrow.circlepath" size={13} color="textSecondary" />
          </View>
          <AppText variant="bodyStrong" style={styles.flex}>
            {t.today.overdueCount(overdue)}
          </AppText>
          <View style={[styles.alertAction, { backgroundColor: theme.surfaceMuted }]}>
            <AppText variant="caption" style={styles.alertActionText}>
              {t.today.review}
            </AppText>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The last seven days as small bars (a dot for a day with nothing done); today in full accent, with the weekday letters under them. */
function WeekBars({ week }: { week: { day: number; count: number }[] | undefined }) {
  const theme = useTheme();
  const lang = useLang();
  const max = Math.max(1, ...(week ?? []).map((d) => d.count));
  return (
    <View style={styles.week}>
      {(week ?? Array.from({ length: 7 }, (_, i) => ({ day: i, count: 0 }))).map((d, i, all) => {
        const today = i === all.length - 1;
        return (
          <View key={d.day} style={styles.weekCol}>
            <View style={styles.weekTrack}>
              <View
                style={[
                  styles.weekBar,
                  {
                    height: d.count > 0 ? 6 + (d.count / max) * 22 : 4,
                    width: d.count > 0 ? 8 : 4,
                    backgroundColor: d.count === 0 ? theme.textSecondary : theme.accent,
                    opacity: d.count === 0 ? 0.35 : today ? 1 : 0.5,
                  },
                ]}
              />
            </View>
            <AppText variant="caption" color={today ? 'text' : 'textSecondary'} style={[styles.weekDay, today && styles.weekToday]}>
              {week ? new Date(d.day).toLocaleDateString(lang, { weekday: 'narrow' }) : ' '}
            </AppText>
          </View>
        );
      })}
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
  day: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg, paddingVertical: Spacing.lg, overflow: 'hidden' },
  ringSpace: { width: 76, height: 76 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { flexShrink: 1, fontSize: 19 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.pill },
  streakText: { fontWeight: '700' },
  week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.sm, maxWidth: 220 },
  weekCol: { alignItems: 'center', gap: 3, width: 18 },
  weekTrack: { height: 28, justifyContent: 'flex-end' },
  weekBar: { width: 8, borderRadius: 4 },
  weekDay: { fontSize: 11, lineHeight: 13 },
  weekToday: { fontWeight: '700' },
  next: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.lg, overflow: 'hidden' },
  bell: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  timePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill, backgroundColor: 'rgba(255,255,255,0.2)' },
  time: { fontVariant: ['tabular-nums'] },
  alertIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  alertAction: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  alertActionText: { fontWeight: '700' },
  nextLabel: { opacity: 0.9 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  flex: { flex: 1, gap: 2 },
});
