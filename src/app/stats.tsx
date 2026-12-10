import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { GrowBar } from '@/components/grow-bar';
import { Stagger } from '@/components/stagger';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { weekStart } from '@/features/rituals/schedule';
import { completionsByDay, completionsByList, streak } from '@/features/stats/repository';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatDayHeader } from '@/lib/dates';

const DAYS = 14;
const CHART_H = 140;

export default function StatsScreen() {
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const data = useLiveQuery(
    useCallback(async () => {
      const [days, s, lists] = await Promise.all([completionsByDay(DAYS, now), streak(now), completionsByList(7, now)]);
      return { days, streak: s, lists };
    }, [now]),
  );
  const [selected, setSelected] = useState<number | null>(null);

  const days = data?.days ?? [];
  const thisWeek = days.slice(-7).reduce((a, d) => a + d.count, 0);
  const lastWeek = days.slice(0, 7).reduce((a, d) => a + d.count, 0);
  const max = Math.max(1, ...days.map((d) => d.count));
  const delta = thisWeek - lastWeek;
  const listMax = Math.max(1, ...(data?.lists ?? []).map((l) => l.count));
  const sel = selected != null ? days[selected] : null;

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <AppText variant="bodyStrong" color="accent">
                {t.common.done}
              </AppText>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}>
        <Stagger index={0}>
        <View style={styles.tiles}>
          <Tile value={String(data?.streak ?? 0)} label={t.stats.streak(data?.streak ?? 0)} hint={t.stats.streakHint} />
          <Tile
            value={String(thisWeek)}
            label={t.stats.week}
            hint={lastWeek === 0 && thisWeek === 0 ? t.stats.noData : t.stats.vsLastWeek(delta)}
          />
        </View>
        </Stagger>
        <Stagger index={1}>
        <Pressable
          onPress={() => router.push({ pathname: '/week', params: { start: String(weekStart(now)) } })}
          style={({ pressed }) => [styles.weekLink, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="trophy.fill" size={16} color="success" />
          <AppText style={styles.weekLinkText}>{t.rituals.settings.openWeek}</AppText>
          <Icon name="chevron.right" size={13} color="textSecondary" />
        </Pressable>
        </Stagger>

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.cardHead}>
            <AppText variant="bodyStrong">{t.stats.byDay}</AppText>
            <AppText variant="caption" color="textSecondary">
              {sel ? `${formatDayHeader(sel.day, now)}: ${sel.count}` : t.stats.days(DAYS)}
            </AppText>
          </View>
          <View
            style={styles.chart}
            accessible
            accessibilityLabel={`${t.stats.byDay}: ${days.map((d) => `${formatDayHeader(d.day, now)} ${d.count}`).join(', ')}`}>
            {/* recessive baseline */}
            <View style={[styles.baseline, { backgroundColor: theme.border }]} />
            {days.map((d, i) => {
              const h = d.count === 0 ? 2 : Math.max(6, (d.count / max) * CHART_H);
              const isSel = selected === i;
              const isToday = i === days.length - 1;
              return (
                <Pressable
                  key={d.day}
                  style={styles.col}
                  hitSlop={{ top: 20 }}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelected(isSel ? null : i);
                  }}>
                  {isSel ? (
                    <AppText variant="caption" style={styles.value}>
                      {d.count}
                    </AppText>
                  ) : null}
                  <GrowBar
                    size={h}
                    index={i}
                    style={[
                      styles.bar,
                      {
                        backgroundColor: d.count === 0 ? theme.surfaceMuted : theme.accent,
                        opacity: selected == null || isSel ? 1 : 0.45,
                      },
                    ]}
                  />
                  <AppText variant="caption" color={isToday ? 'accent' : 'textSecondary'} style={styles.tick}>
                    {i % 2 === (days.length - 1) % 2 ? t.dates.weekdaysShort[new Date(d.day).getDay()] : ' '}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.cardHead}>
            <AppText variant="bodyStrong">{t.stats.byList}</AppText>
            <AppText variant="caption" color="textSecondary">
              {t.stats.days(7)}
            </AppText>
          </View>
          {(data?.lists ?? []).length === 0 ? (
            <AppText color="textSecondary">{t.stats.byListEmpty}</AppText>
          ) : (
            data!.lists.map((l, li) => (
              <View key={l.name} style={styles.listRow}>
                <View style={styles.listLabel}>
                  <View style={[styles.dot, { backgroundColor: l.color }]} />
                  <AppText numberOfLines={1} style={styles.flex}>
                    {l.name}
                  </AppText>
                  <AppText variant="bodyStrong">{l.count}</AppText>
                </View>
                <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
                  <GrowBar horizontal size={(l.count / listMax) * 100} index={li + 3} style={[styles.fill, { backgroundColor: l.color }]} />
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </>
  );
}

function Tile({ value, label, hint }: { value: string; label: string; hint: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.surface }]}>
      <AppText style={styles.hero}>{value}</AppText>
      <AppText variant="bodyStrong">{label}</AppText>
      <AppText variant="caption" color="textSecondary">
        {hint}
      </AppText>
    </View>
  );
}


const styles = StyleSheet.create({
  weekLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md, marginTop: Spacing.md },
  weekLinkText: { flex: 1 },
  content: { padding: Spacing.lg, gap: Spacing.lg, paddingBottom: 60 },
  tiles: { flexDirection: 'row', gap: Spacing.md },
  tile: { flex: 1, borderRadius: Radius.lg, padding: Spacing.lg, gap: 2 },
  hero: { fontSize: 40, lineHeight: 46, fontWeight: '700' },
  card: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  chart: { height: CHART_H + 40, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  baseline: { position: 'absolute', left: 0, right: 0, bottom: 22, height: StyleSheet.hairlineWidth },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '70%', maxWidth: 16, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  value: { fontWeight: '700', marginBottom: 2 },
  tick: { height: 18, marginTop: 4, fontSize: 11 },
  listRow: { gap: 6 },
  listLabel: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  flex: { flex: 1 },
});
