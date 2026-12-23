import * as Haptics from 'expo-haptics';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { EmptyState } from '@/components/empty-state';
import { AddButton } from '@/components/fab';
import { listStyles, Screen } from '@/components/screen';
import { SearchBar } from '@/components/search-bar';
import { SearchResults } from '@/components/search-results';
import { SettingsButton } from '@/components/settings-button';
import { Stagger, useIntro } from '@/components/stagger';
import { SwipeableTaskRow } from '@/components/swipeable-task-row';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { occurrencesAfter } from '@/features/tasks/recurrence';
import { listAllOpen } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { addDays, endOfDay, formatDayHeader, startOfDay } from '@/lib/dates';

/** Beyond this many days the list groups by month instead of by day. */
const DAILY_DAYS = 14;

export default function UpcomingScreen() {
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const [selected, setSelected] = useState<number | null>(null);
  /** Month shown in the day strip: 0 = this month, 1 = next one, and so on, without an upper limit. */
  const [monthOffset, setMonthOffset] = useState(0);
  const [q, setQ] = useState('');
  const searching = q.trim().length > 0;
  const tasks = useLiveQuery(useCallback(() => listAllOpen(), []));
  // Cards fill in one by one only on the first visit after the app starts; later the tab just shows them.
  const intro = useIntro('upcoming', tasks !== undefined);

  const today = startOfDay(now).getTime();
  const { monthKey, month, year, sameYear, rangeStart, rangeEnd } = monthRange(now, monthOffset);
  const days = monthDays(rangeStart, rangeEnd);
  const monthTitle = sameYear ? t.dates.monthsNom[month] : `${t.dates.monthsNom[month]} ${year}`;

  const goMonth = (offset: number) => {
    Haptics.selectionAsync();
    setSelected(null);
    setMonthOffset(Math.max(0, offset));
  };

  /** Repeat-aware: every occurrence in the strip's month, as display copies with remindAt = occurrence. */
  const byDay = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const t of tasks ?? []) {
      if (t.remindAt == null) continue;
      // A month holds at most a few hundred occurrences even for the densest rules.
      const times = occurrencesAfter(t.remindAt, t.repeatRule, rangeStart - 1, 400).filter((x) => x < rangeEnd);
      // One occurrence of a series moved to another day.
      if (t.repeatRule !== 'none' && t.snoozeAt != null && t.snoozeAt < t.remindAt) times.push(t.snoozeAt);
      for (const ts of times) {
        if (ts < rangeStart || ts >= rangeEnd) continue;
        const key = startOfDay(ts).getTime();
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(ts === t.remindAt ? t : { ...t, remindAt: ts });
      }
    }
    for (const list of map.values()) list.sort((a, b) => a.remindAt! - b.remindAt!);
    return map;
  }, [tasks, rangeStart, rangeEnd]);

  /** Another month picked, no day selected: everything in that month, day by day. */
  const monthSections = useMemo(
    () =>
      [...byDay.entries()]
        .sort((x, y) => x[0] - y[0])
        .map(([day, data]) => ({ title: formatDayHeader(day, now), monthly: false, data })),
    [byDay, now],
  );

  /**
   * Default view: each task once, at its next date, after today. The next two weeks go day by day;
   * later reminders (months or years ahead) are grouped by month: «Январь 2027».
   */
  const sections = useMemo(() => {
    const dayEnd = endOfDay(now).getTime();
    const dailyEnd = addDays(today, DAILY_DAYS + 1).getTime();
    const thisYear = new Date(now).getFullYear();
    const grouped = new Map<number, { title: string; monthly: boolean; data: Task[] }>();
    for (const task of tasks ?? []) {
      if (task.remindAt == null || task.remindAt <= dayEnd) continue;
      const monthly = task.remindAt >= dailyEnd;
      let key: number;
      let title: string;
      if (!monthly) {
        key = startOfDay(task.remindAt).getTime();
        title = formatDayHeader(key, now);
      } else {
        const d = new Date(task.remindAt);
        key = new Date(d.getFullYear(), d.getMonth(), 1).getTime() + 1; // +1: never collides with a day key
        const month = t.dates.monthsNom[d.getMonth()];
        title = d.getFullYear() === thisYear ? month : `${month} ${d.getFullYear()}`;
      }
      if (!grouped.has(key)) grouped.set(key, { title, monthly, data: [] });
      grouped.get(key)!.data.push(task);
    }
    return [...grouped.entries()]
      .sort((x, y) => x[0] - y[0])
      .map(([, g]) => ({ ...g, data: g.data.sort((x, y) => x.remindAt! - y.remindAt!) }));
  }, [tasks, now, today, t]);

  const selectedTasks = selected != null ? (byDay.get(selected) ?? []) : [];

  /** Position of each card in the whole list (headers take the position of their first card). */
  const order = useMemo(() => {
    const m = new Map<string, number>();
    let i = 0;
    for (const s of sections) for (const x of s.data) m.set(x.id, i++);
    return m;
  }, [sections]);

  return (
    <Screen action={<SettingsButton />} title={t.upcoming.title}>
      <SearchBar value={q} onChange={setQ} />
      {searching ? (
        <SearchResults query={q} now={now} />
      ) : (
        <>
          <View style={styles.monthBar}>
            <Pressable
              onPress={() => goMonth(monthOffset - 1)}
              disabled={monthOffset === 0}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t.upcoming.prevMonth}
              style={[styles.monthArrow, { opacity: monthOffset === 0 ? 0.3 : 1 }]}>
              <Icon name="chevron.left" size={16} color="accent" />
            </Pressable>
            <Pressable
              onPress={() => monthOffset !== 0 && goMonth(0)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityHint={monthOffset !== 0 ? t.upcoming.backToToday : undefined}
              style={styles.monthTitle}>
              <AppText variant="bodyStrong">{monthTitle}</AppText>
              {monthOffset !== 0 ? (
                <AppText variant="caption" color="accent">
                  {t.upcoming.backToToday}
                </AppText>
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => goMonth(monthOffset + 1)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t.upcoming.nextMonth}
              style={styles.monthArrow}>
              <Icon name="chevron.right" size={16} color="accent" />
            </Pressable>
          </View>
          <ScrollView
            key={monthKey}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.stripScroll}
            contentContainerStyle={styles.strip}>
            {days.map((d, di) => {
              const date = new Date(d);
              const isSel = selected === d;
              const isToday = d === today;
              const count = byDay.get(d)?.length ?? 0;
              const weekend = date.getDay() === 0 || date.getDay() === 6;
              return (
                <Stagger key={d} index={di} horizontal active={intro}>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelected(isSel ? null : d);
                  }}
                  style={[styles.day, { backgroundColor: isSel ? theme.accent : theme.surface }]}>
                  <AppText variant="caption" color={isSel ? 'accentText' : weekend ? 'danger' : 'textSecondary'}>
                    {isToday ? t.dates.todayShort : t.dates.weekdaysShort[date.getDay()]}
                  </AppText>
                  <AppText variant="bodyStrong" color={isSel ? 'accentText' : isToday ? 'accent' : 'text'}>
                    {date.getDate()}
                  </AppText>
                  <View style={styles.dots}>
                    {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                      <View key={i} style={[styles.dot, { backgroundColor: isSel ? theme.accentText : theme.accent }]} />
                    ))}
                  </View>
                </Pressable>
                </Stagger>
              );
            })}
          </ScrollView>

          {selected != null ? (
            <FlatList
              key={`day_${selected}`}
              data={selectedTasks}
              keyExtractor={(t) => `${t.id}_${t.remindAt}`}
              contentContainerStyle={listStyles.content}
              ListHeaderComponent={
                <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                  {formatDayHeader(selected, now)}
                </AppText>
              }
              renderItem={({ item, index }) => (
                <Stagger index={index} active={intro}>
                  <SwipeableTaskRow task={item} now={now} timeOnly />
                </Stagger>
              )}
              ListEmptyComponent={<EmptyState image="today" compact title={t.upcoming.freeDay} hint={t.upcoming.freeDayHint} />}
            />
          ) : monthOffset !== 0 ? (
            <SectionList
              key={`month_${monthKey}`}
              sections={monthSections}
              keyExtractor={(t) => `${t.id}_${t.remindAt}`}
              contentContainerStyle={listStyles.content}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => (
                <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                  {section.title}
                </AppText>
              )}
              renderItem={({ item }) => <SwipeableTaskRow task={item} now={now} timeOnly />}
              ListEmptyComponent={<EmptyState image="upcoming" compact title={t.upcoming.freeMonth(monthTitle)} hint={t.upcoming.freeMonthHint} />}
            />
          ) : (
            <SectionList
              sections={sections}
              keyExtractor={(t) => t.id}
              contentContainerStyle={listStyles.content}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => (
                <Stagger index={order.get(section.data[0]?.id) ?? 0} active={intro}>
                  <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                    {section.title}
                  </AppText>
                </Stagger>
              )}
              renderItem={({ item, section }) => (
                <Stagger index={order.get(item.id) ?? 0} active={intro}>
                  <SwipeableTaskRow task={item} now={now} timeOnly={!section.monthly} />
                </Stagger>
              )}
              ListEmptyComponent={<EmptyState image="upcoming" title={t.upcoming.emptyTitle} hint={t.upcoming.emptyHint} />}
            />
          )}
        </>
      )}
      <AddButton />
    </Screen>
  );
}

/**
 * The month `offset` months from now. This month starts today (past days are history);
 * later months cover every day.
 */
function monthRange(now: number, offset: number) {
  const n = new Date(now);
  const first = new Date(n.getFullYear(), n.getMonth() + offset, 1);
  const monthKey = first.getTime();
  return {
    monthKey,
    month: first.getMonth(),
    year: first.getFullYear(),
    sameYear: first.getFullYear() === n.getFullYear(),
    rangeStart: offset === 0 ? startOfDay(now).getTime() : monthKey,
    rangeEnd: new Date(first.getFullYear(), first.getMonth() + 1, 1).getTime(),
  };
}

/** Midnight of every day in [start, end). */
function monthDays(start: number, end: number): number[] {
  const out: number[] = [];
  for (let d = start; d < end; d = addDays(d, 1).getTime()) out.push(d);
  return out;
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm },
  monthArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { alignItems: 'center' },
  stripScroll: { flexGrow: 0, flexShrink: 0 },
  strip: { gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md, alignItems: 'flex-start' },
  day: { width: 48, paddingVertical: Spacing.sm, alignItems: 'center', borderRadius: Radius.md, gap: 2 },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
