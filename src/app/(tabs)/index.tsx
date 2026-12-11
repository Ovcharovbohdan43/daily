import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Celebration } from '@/components/celebration';
import { DayNoteCard } from '@/components/day-note-card';
import { DayTimeline } from '@/components/day-timeline';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { AddButton } from '@/components/fab';
import { listStyles, Screen } from '@/components/screen';
import { SettingsButton } from '@/components/settings-button';
import { SwipeableTaskRow } from '@/components/swipeable-task-row';
import { TodaySummary } from '@/components/today-summary';
import { Radius, Spacing } from '@/constants/theme';
import { getMeta, setMeta } from '@/db/client';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { askMoveOverdue } from '@/features/tasks/actions';
import { listDoneToday, listToday } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { endOfDay, formatFullDate, greeting, startOfDay } from '@/lib/dates';

type View_ = 'list' | 'timeline';


export default function TodayScreen() {
  const t = useT();
  const now = useNow();
  const dayEnd = endOfDay(now).getTime();
  const data = useLiveQuery(useCallback(() => listToday(dayEnd), [dayEnd]));
  const doneToday = useLiveQuery(useCallback(() => listDoneToday(now), [now]));
  const [view, setView] = useState<View_>('list');
  const [doneOpen, setDoneOpen] = useState(true);
  const [celebrating, setCelebrating] = useState(false);
  const celebrate = useCallback(() => setCelebrating(true), []);
  const endCelebration = useCallback(() => setCelebrating(false), []);

  useEffect(() => {
    getMeta('today_view').then((v) => v === 'timeline' && setView('timeline'));
    getMeta('today_done_open').then((v) => v === '0' && setDoneOpen(false));
  }, []);
  const toggleDone = () => {
    Haptics.selectionAsync();
    setDoneOpen(!doneOpen);
    setMeta('today_done_open', doneOpen ? '0' : '1');
  };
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
  /** «Выполнено сегодня» closes both views; collapsed it keeps only its header. */
  const doneSection = done.length
    ? [{ key: 'done', title: t.doneToday.title(done.length), data: doneOpen ? done : [], timeOnly: false }]
    : [];
  const renderHeader = ({ section }: { section: { key: string; title: string; timeOnly?: boolean } }) =>
    section.key === 'done' ? (
      <DoneHeader title={section.title} open={doneOpen} onToggle={toggleDone} />
    ) : (
      <SectionHeader title={section.title} overdue={section.key === 'overdue' ? overdue : null} />
    );

  const overdueNow = (data ?? []).filter((t) => t.remindAt != null && t.remindAt < now).length;
  const subtitle = `${greeting(now)} · ${formatFullDate(now)}`;

  const header = (
    <View>
      <TodaySummary now={now} remaining={data?.length} overdue={overdueNow} onAllDone={celebrate} />
      <Segmented value={view} onChange={changeView} />
      {/* Nothing left open, but things were done today: celebrate instead of an empty screen. */}
      {data && data.length === 0 && done.length > 0 ? (
        <EmptyState image="done" compact title={t.today.allDoneTitle} hint={t.today.allDoneHint} />
      ) : null}
    </View>
  );

  return (
    <Screen action={<SettingsButton />} title={t.today.title} subtitle={subtitle}>
      {view === 'list' ? (
        <SectionList
          sections={[...sections, ...doneSection]}
          keyExtractor={(t) => t.id}
          contentContainerStyle={listStyles.content}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={header}
          ListFooterComponent={<DayNoteCard now={now} />}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          renderSectionHeader={renderHeader}
          renderItem={({ item, section }) => <SwipeableTaskRow task={item} now={now} timeOnly={section.timeOnly} />}
          ListEmptyComponent={<EmptyState image="today" title={t.today.emptyTitle} hint={t.today.emptyHint} />}
        />
      ) : (
        <SectionList
          sections={[
            ...(overdue.length ? [{ key: 'overdue', title: t.today.overdue, data: overdue }] : []),
            ...(noTime.length ? [{ key: 'notime', title: t.today.noTime, data: noTime }] : []),
            ...doneSection,
          ]}
          keyExtractor={(t) => t.id}
          contentContainerStyle={listStyles.content}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          renderSectionHeader={renderHeader}
          renderItem={({ item }) => <SwipeableTaskRow task={item} now={now} />}
          ListFooterComponent={
            <View>
              <AppText variant="section" color="textSecondary" style={listStyles.sectionHeader}>
                {t.today.schedule}
              </AppText>
              <DayTimeline tasks={timedToday} now={now} />
              <DayNoteCard now={now} />
            </View>
          }
        />
      )}
      <AddButton />
      {celebrating ? <Celebration onDone={endCelebration} /> : null}
    </Screen>
  );
}

/** Section title; the overdue one gets a «Перенести» action for the whole group. */
function SectionHeader({ title, overdue }: { title: string; overdue: Task[] | null }) {
  const t = useT();
  return (
    <View style={[listStyles.sectionHeader, headerStyles.row]}>
      <AppText variant="section" color={overdue ? 'danger' : 'textSecondary'} style={headerStyles.flex}>
        {title}
      </AppText>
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

function DoneHeader({ title, open, onToggle }: { title: string; open: boolean; onToggle: () => void }) {
  return (
    <Pressable onPress={onToggle} hitSlop={6} style={[listStyles.sectionHeader, headerStyles.row]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <Icon name="checkmark.circle.fill" size={13} color="success" />
      <AppText variant="section" color="textSecondary" style={[headerStyles.flex, headerStyles.doneTitle]}>
        {title}
      </AppText>
      <Icon name={open ? 'chevron.up' : 'chevron.down'} size={12} color="textSecondary" />
    </Pressable>
  );
}

const headerStyles = StyleSheet.create({
  doneTitle: { marginLeft: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionText: { fontWeight: '600' },
});

function Segmented({ value, onChange }: { value: View_; onChange: (v: View_) => void }) {
  const theme = useTheme();
  const t = useT();
  const items: { v: View_; label: string; icon: 'list.bullet' | 'clock' }[] = [
    { v: 'list', label: t.today.viewList, icon: 'list.bullet' },
    { v: 'timeline', label: t.today.viewTimeline, icon: 'clock' },
  ];
  return (
    <View style={[seg.wrap, { backgroundColor: theme.surfaceMuted }]}>
      {items.map((i) => {
        const active = i.v === value;
        return (
          <Pressable key={i.v} onPress={() => onChange(i.v)} style={[seg.item, active && { backgroundColor: theme.surface }]}>
            <Icon name={i.icon} size={12} color={active ? 'text' : 'textSecondary'} />
            <AppText variant="caption" style={seg.label} color={active ? 'text' : 'textSecondary'}>
              {i.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const seg = StyleSheet.create({
  wrap: { flexDirection: 'row', borderRadius: Radius.sm, padding: 2, marginTop: Spacing.xs },
  item: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 7, borderRadius: Radius.sm - 2 },
  label: { fontWeight: '600', fontSize: 13 },
});
