import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Celebration } from '@/components/celebration';
import { DayNoteCard } from '@/components/day-note-card';
import { DayTimeline } from '@/components/day-timeline';
import { DumpTip } from '@/components/dump-tip';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { AddButton } from '@/components/fab';
import { listStyles, Screen } from '@/components/screen';
import { SettingsButton } from '@/components/settings-button';
import { SwipeableTaskRow } from '@/components/swipeable-task-row';
import { ComebackCard, MeetingsList, PlanActions } from '@/components/today-plan';
import { TodaySummary } from '@/components/today-summary';
import { UpdateCard } from '@/components/update-card';
import { Illustrations, Ratio } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { getMeta, setMeta } from '@/db/client';
import { useMeetings } from '@/features/calendar/calendar';
import { endComeback, useComeback } from '@/features/comeback/comeback';
import { pickOne } from '@/features/comeback/pick';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { askMoveOverdue } from '@/features/tasks/actions';
import { lateness } from '@/features/tasks/lateness';
import { listDoneToday, listToday } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { endOfDay, formatFullDate, greeting, startOfDay } from '@/lib/dates';

type View_ = 'list' | 'timeline';

/** With more finished tasks than this, «Выполнено сегодня» starts folded (until the user opens it). */
const DONE_FOLD_AFTER = 5;


export default function TodayScreen() {
  const t = useT();
  const now = useNow();
  const dayEnd = endOfDay(now).getTime();
  const data = useLiveQuery(useCallback(() => listToday(dayEnd), [dayEnd]));
  const doneToday = useLiveQuery(useCallback(() => listDoneToday(now), [now]));
  const meetings = useMeetings(now);
  /** After two days away: only this task is shown. */
  const comeback = useComeback();
  const one = useMemo(() => (comeback && data ? pickOne(data, now) : null), [comeback, data, now]);
  useEffect(() => {
    if (comeback && data && !one) endComeback();
  }, [comeback, data, one]);
  const [view, setView] = useState<View_>('list');
  /** The user's own choice; null = automatic (open for a few, folded for many). */
  const [doneOpenPref, setDoneOpenPref] = useState<boolean | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const celebrate = useCallback(() => setCelebrating(true), []);
  const endCelebration = useCallback(() => setCelebrating(false), []);

  useEffect(() => {
    getMeta('today_view').then((v) => v === 'timeline' && setView('timeline'));
    getMeta('today_done_open').then((v) => v === '0' && setDoneOpenPref(false));
  }, []);
  const changeView = (v: View_) => {
    Haptics.selectionAsync();
    setView(v);
    setMeta('today_view', v);
  };

  const { sections, overdue, timedToday, noTime } = useMemo(() => {
    const startToday = startOfDay(now).getTime();
    const overdue: Task[] = [];
    const today: Task[] = [];
    const noTime: Task[] = [];
    for (const t of data ?? []) {
      if (t.remindAt == null) noTime.push(t);
      else if (t.remindAt < startToday) overdue.push(t);
      else today.push(t);
    }
    return {
      overdue,
      timedToday: today,
      noTime,
      sections: [
        { key: 'overdue', title: t.today.overdue, data: overdue, timeOnly: false },
        { key: 'today', title: t.today.timed, data: today, timeOnly: true },
        { key: 'notime', title: t.today.noTime, data: noTime, timeOnly: false },
      ].filter((s) => s.data.length > 0),
    };
  }, [data, now, t]);

  const done = doneToday ?? [];
  const doneOpen = doneOpenPref ?? done.length <= DONE_FOLD_AFTER;
  const toggleDone = () => {
    Haptics.selectionAsync();
    setDoneOpenPref(!doneOpen);
    // Only «folded» is remembered: opened, the list folds again on a day with many finished tasks.
    setMeta('today_done_open', doneOpen ? '0' : '1');
  };
  /** «Выполнено сегодня» closes both views; collapsed it keeps only its header. */
  const doneSection = done.length
    ? [{ key: 'done', title: t.doneToday.title(done.length), data: doneOpen ? done : [], timeOnly: false }]
    : [];
  const renderHeader = ({ section }: { section: { key: string; title: string; timeOnly?: boolean; data: readonly Task[] } }) =>
    section.key === 'done' ? (
      <DoneHeader count={done.length} open={doneOpen} onToggle={toggleDone} />
    ) : (
      <SectionHeader title={section.title} count={section.data.length} overdue={section.key === 'overdue' ? overdue : null} />
    );

  const overdueNow = (data ?? []).filter((t) => lateness(t.remindAt, now) === 'overdue').length;
  const subtitle = `${greeting(now)} · ${formatFullDate(now)}`;

  const header = (
    <View>
      <TodaySummary now={now} remaining={data?.length} overdue={overdueNow} onAllDone={celebrate} />
      <PlanActions now={now} canPlace={noTime.length > 0 || overdue.length > 0} canRescue={(data?.length ?? 0) > 1} />
      {view === 'list' ? <MeetingsList meetings={meetings} now={now} /> : null}
      <UpdateCard />
      <DumpTip />
      {/* Nothing left open, but things were done today: a small note, the day card already says it. */}
      {view === 'list' && data && data.length === 0 && done.length > 0 ? <AllDoneNote /> : null}
    </View>
  );

  if (one) {
    return (
      <Screen action={<SettingsButton />} title={t.today.title} subtitle={subtitle}>
        <ScrollView contentContainerStyle={listStyles.content}>
          <ComebackCard task={one} now={now} />
        </ScrollView>
        <AddButton />
      </Screen>
    );
  }

  return (
    <Screen
      action={
        <View style={headerStyles.actions}>
          <ViewToggle value={view} onChange={changeView} />
          <SettingsButton />
        </View>
      }
      title={t.today.title}
      subtitle={subtitle}>
      {/* One list for both views: the day card in its header stays mounted when switching, so its
          ring and bars don't replay their animations. Only the sections and the schedule change. */}
      <SectionList
        sections={
          view === 'list'
            ? [...sections, ...doneSection]
            : [
                ...(overdue.length ? [{ key: 'overdue', title: t.today.overdue, data: overdue, timeOnly: false }] : []),
                ...(noTime.length ? [{ key: 'notime', title: t.today.noTime, data: noTime, timeOnly: false }] : []),
                ...doneSection,
              ]
        }
        keyExtractor={(t) => t.id}
        contentContainerStyle={listStyles.content}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View>
            {header}
            {/* The schedule comes first, right under the switch: it is what this view is for. */}
            {view === 'timeline' ? (
              <>
                <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                  {t.today.schedule}
                </AppText>
                <DayTimeline tasks={timedToday} meetings={meetings} now={now} />
              </>
            ) : null}
          </View>
        }
        ListFooterComponent={<DayNoteCard now={now} />}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        renderSectionHeader={renderHeader}
        renderItem={({ item, section }) => <SwipeableTaskRow task={item} now={now} timeOnly={view === 'list' && section.timeOnly} />}
        ListEmptyComponent={view === 'list' ? <EmptyState image="today" title={t.today.emptyTitle} hint={t.today.emptyHint} /> : undefined}
      />
      <AddButton />
      {celebrating ? <Celebration onDone={endCelebration} /> : null}
    </Screen>
  );
}

/** Section title; the overdue one gets a «Перенести» action for the whole group. */
function SectionHeader({ title, count, overdue }: { title: string; count: number; overdue: Task[] | null }) {
  const t = useT();
  const theme = useTheme();
  return (
    <View style={[listStyles.sectionHeader, headerStyles.row]}>
      <AppText variant="section" color="textSecondary">
        {title}
      </AppText>
      <View style={[headerStyles.count, { backgroundColor: theme.surfaceMuted }]}>
        <AppText variant="caption" color="textSecondary" style={headerStyles.countText}>
          {count}
        </AppText>
      </View>
      <View style={headerStyles.flex} />
      {overdue && overdue.length > 0 ? (
        <Pressable onPress={() => askMoveOverdue(overdue)} hitSlop={10} style={headerStyles.action}>
          <Icon name="calendar.badge.clock" size={13} color="accent" />
          <AppText variant="caption" color="accent" style={headerStyles.actionText}>
            {t.triage.move}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** «Выполнено сегодня»: a quiet card row; tap folds the finished tasks away or back. */
function DoneHeader({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  const theme = useTheme();
  const t = useT();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = withSpring(open ? 1 : 0, { damping: 20, stiffness: 240, overshootClamping: true });
  }, [open, turn]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [headerStyles.done, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
      <View style={[headerStyles.doneIcon, { backgroundColor: `${theme.success}26` }]}>
        <Icon name="checkmark" size={13} color="success" />
      </View>
      <AppText variant="bodyStrong" style={headerStyles.flex}>
        {t.doneToday.label}
      </AppText>
      <View style={[headerStyles.count, { backgroundColor: `${theme.success}26` }]}>
        <AppText variant="caption" color="success" style={headerStyles.countText}>
          {count}
        </AppText>
      </View>
      <Animated.View style={chevron}>
        <Icon name="chevron.down" size={13} color="textSecondary" />
      </Animated.View>
    </Pressable>
  );
}

const headerStyles = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.lg, marginBottom: Spacing.xs, paddingHorizontal: Spacing.lg, minHeight: 52, borderRadius: Radius.md },
  doneIcon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  count: { marginLeft: 6, minWidth: 20, paddingHorizontal: 6, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionText: { fontWeight: '600' },
  actions: { flexDirection: 'row', gap: Spacing.sm },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  allDone: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.lg, marginTop: Spacing.xs },
});

/** Round button beside Settings: list or day schedule. The icon shows where a tap leads. */
function ViewToggle({ value, onChange }: { value: View_; onChange: (v: View_) => void }) {
  const theme = useTheme();
  const t = useT();
  const toTimeline = value === 'list';
  return (
    <Pressable
      onPress={() => onChange(toTimeline ? 'timeline' : 'list')}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={toTimeline ? t.today.viewTimeline : t.today.viewList}
      style={({ pressed }) => [headerStyles.round, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={toTimeline ? 'clock' : 'list.bullet'} size={18} color="text" />
    </Pressable>
  );
}

/** «Всё на сегодня сделано» as one quiet row with a small picture, under the day card. */
function AllDoneNote() {
  const theme = useTheme();
  const t = useT();
  return (
    <View style={[headerStyles.allDone, { backgroundColor: theme.surface }]}>
      <Image source={Illustrations.done} style={{ width: 64, height: 64 / Ratio.done }} contentFit="contain" transition={0} />
      <View style={headerStyles.flex}>
        <AppText variant="bodyStrong">{t.today.allDoneTitle}</AppText>
        <AppText variant="caption" color="textSecondary">
          {t.today.allDoneHint}
        </AppText>
      </View>
    </View>
  );
}
