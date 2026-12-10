import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { AddButton } from '@/components/fab';
import { listStyles, Screen } from '@/components/screen';
import { SearchBar } from '@/components/search-bar';
import { SearchResults } from '@/components/search-results';
import { SettingsButton } from '@/components/settings-button';
import { Stagger } from '@/components/stagger';
import { SwipeableTaskRow } from '@/components/swipeable-task-row';
import { Radius, Spacing } from '@/constants/theme';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { occurrencesAfter } from '@/features/tasks/recurrence';
import { listAllOpen } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { addDays, endOfDay, formatDayHeader, startOfDay } from '@/lib/dates';

const STRIP_DAYS = 21;
/** Beyond this many days the list groups by month instead of by day. */
const DAILY_DAYS = 14;

export default function UpcomingScreen() {
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const [selected, setSelected] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const searching = q.trim().length > 0;
  const tasks = useLiveQuery(useCallback(() => listAllOpen(), []));
  // Bumped every time the tab opens: remounts the lists so the cards fill in one by one again.
  const [run, setRun] = useState(0);
  useFocusEffect(useCallback(() => setRun((n) => n + 1), []));

  const today = startOfDay(now).getTime();
  const days = useMemo(() => Array.from({ length: STRIP_DAYS }, (_, i) => addDays(today, i).getTime()), [today]);

  /** Repeat-aware: every occurrence in the strip range, as display copies with remindAt = occurrence. */
  const byDay = useMemo(() => {
    const map = new Map<number, Task[]>();
    const rangeEnd = addDays(today, STRIP_DAYS).getTime();
    for (const t of tasks ?? []) {
      if (t.remindAt == null) continue;
      const times =
        t.repeatRule === 'none' ? [t.remindAt] : occurrencesAfter(t.remindAt, t.repeatRule, today - 1, 400).filter((x) => x < rangeEnd);
      for (const ts of times) {
        if (ts < today || ts >= rangeEnd) continue;
        const key = startOfDay(ts).getTime();
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(ts === t.remindAt ? t : { ...t, remindAt: ts });
      }
    }
    for (const list of map.values()) list.sort((a, b) => a.remindAt! - b.remindAt!);
    return map;
  }, [tasks, today]);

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
          <ScrollView key={`strip_${run}`} horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.strip}>
            {days.map((d, di) => {
              const date = new Date(d);
              const isSel = selected === d;
              const isToday = d === today;
              const count = byDay.get(d)?.length ?? 0;
              const weekend = date.getDay() === 0 || date.getDay() === 6;
              return (
                <Stagger key={d} index={di} horizontal>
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
              key={`day_${selected}_${run}`}
              data={selectedTasks}
              keyExtractor={(t) => `${t.id}_${t.remindAt}`}
              contentContainerStyle={listStyles.content}
              ListHeaderComponent={
                <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                  {formatDayHeader(selected, now)}
                </AppText>
              }
              renderItem={({ item, index }) => (
                <Stagger index={index}>
                  <SwipeableTaskRow task={item} now={now} timeOnly />
                </Stagger>
              )}
              ListEmptyComponent={<EmptyState icon="sun.max" title={t.upcoming.freeDay} hint={t.upcoming.freeDayHint} />}
            />
          ) : (
            <SectionList
              key={`all_${run}`}
              sections={sections}
              keyExtractor={(t) => t.id}
              contentContainerStyle={listStyles.content}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => (
                <Stagger index={order.get(section.data[0]?.id) ?? 0}>
                  <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                    {section.title}
                  </AppText>
                </Stagger>
              )}
              renderItem={({ item, section }) => (
                <Stagger index={order.get(item.id) ?? 0}>
                  <SwipeableTaskRow task={item} now={now} timeOnly={!section.monthly} />
                </Stagger>
              )}
              ListEmptyComponent={<EmptyState icon="calendar" title={t.upcoming.emptyTitle} hint={t.upcoming.emptyHint} />}
            />
          )}
        </>
      )}
      <AddButton />
    </Screen>
  );
}

const styles = StyleSheet.create({
  stripScroll: { flexGrow: 0, flexShrink: 0 },
  strip: { gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md, alignItems: 'flex-start' },
  day: { width: 48, paddingVertical: Spacing.sm, alignItems: 'center', borderRadius: Radius.md, gap: 2 },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
