import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { GrowBar } from '@/components/grow-bar';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { reportWeek } from '@/features/rituals/schedule';
import { streak, weekReport } from '@/features/stats/repository';
import { useLiveQuery } from '@/features/tasks/hooks';
import { listOverdue } from '@/features/tasks/repository';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { addDays } from '@/lib/dates';

const CHART_H = 120;
const ITEMS_SHOWN = 8;

/**
 * Weekly report: hero number with the change against last week, done per day (Mon-Sun),
 * active days, best day, streak, split by list and the list of what was done.
 * Opens on its own on Sunday evening; `?start=<monday ms>` shows any week.
 */
export default function WeekScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ start?: string }>();
  const [opened] = useState(() => Date.now());
  const start = params.start ? Number(params.start) : reportWeek(opened).start;
  const data = useLiveQuery(
    useCallback(async () => {
      const [report, s, open] = await Promise.all([weekReport(start), streak(), listOverdue(Date.now())]);
      return { report, streak: s, open: open.length };
    }, [start]),
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);

  const r = data?.report;
  const td = t.dates;
  const fmt = (ts: number) => {
    const d = new Date(ts);
    return td.dayMonth(d.getDate(), td.monthsGen[d.getMonth()]);
  };
  const days = r?.days ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  const best = days.reduce<(typeof days)[number] | null>((b, d) => (d.count > 0 && (!b || d.count > b.count) ? d : b), null);
  const listMax = Math.max(1, ...(r?.lists ?? []).map((l) => l.count));
  const items = r?.items ?? [];
  const shownItems = showAll ? items : items.slice(0, ITEMS_SHOWN);
  const sel = selected != null ? days[selected] : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 110 }]}>
        <View style={styles.top}>
          <View style={[styles.badge, { backgroundColor: theme.success }]}>
            <Icon name="trophy.fill" size={26} color="accentText" />
          </View>
          <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>
        <AppText variant="largeTitle">{t.rituals.week.title}</AppText>
        <AppText color="textSecondary">{t.rituals.week.range(fmt(start), fmt(addDays(start, 6).getTime()))}</AppText>

        {r ? (
          <Animated.View entering={FadeInDown.duration(400)} style={styles.body}>
            <View style={[styles.card, styles.hero, { backgroundColor: theme.surface }]}>
              <AppText style={styles.heroNum}>{r.total}</AppText>
              <AppText variant="bodyStrong">{r.total > 0 ? `${t.rituals.week.doneLabel(r.total)}. ${t.rituals.week.praise(r.total)}` : t.rituals.week.empty}</AppText>
              {r.total > 0 || r.prevTotal > 0 ? (
                <View style={styles.delta}>
                  <Icon
                    name={r.total > r.prevTotal ? 'arrow.up.right' : r.total < r.prevTotal ? 'arrow.down.right' : 'equal'}
                    size={12}
                    color={r.total >= r.prevTotal ? 'success' : 'textSecondary'}
                  />
                  <AppText variant="caption" color="textSecondary">
                    {t.rituals.week.vsPrev(r.total - r.prevTotal)}
                  </AppText>
                </View>
              ) : null}
            </View>

            <View style={styles.tiles}>
              <Tile icon="calendar" value={`${r.activeDays}/7`} label={t.rituals.week.activeDays} />
              <Tile icon="star.fill" value={best ? td.weekdaysShort[new Date(best.day).getDay()] : '0'} label={t.rituals.week.bestDay} />
              <Tile icon="flame.fill" value={String(data.streak)} label={t.stats.streak(data.streak)} />
            </View>

            <AppText variant="section" color="textSecondary" style={styles.section}>
              {t.rituals.week.byDay}
            </AppText>
            <View style={[styles.card, { backgroundColor: theme.surface }]}>
              <AppText variant="caption" color="textSecondary" style={styles.selLine}>
                {sel ? `${td.weekdaysLong[new Date(sel.day).getDay()]}: ${sel.count}` : ' '}
              </AppText>
              <View style={styles.chart}>
                {days.map((d, i) => {
                  const h = d.count === 0 ? 3 : Math.max(8, (d.count / max) * CHART_H);
                  const active = selected === i;
                  return (
                    <Pressable
                      key={d.day}
                      style={styles.col}
                      hitSlop={4}
                      accessibilityLabel={`${td.weekdaysLong[new Date(d.day).getDay()]}: ${d.count}`}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setSelected(active ? null : i);
                      }}>
                      <AppText variant="caption" color="textSecondary" style={styles.colValue}>
                        {d.count > 0 && (d === best || active) ? d.count : ''}
                      </AppText>
                      <GrowBar
                        size={h}
                        index={i + 2}
                        style={[
                          styles.bar,
                          {
                            backgroundColor: d.count === 0 ? theme.surfaceMuted : theme.accent,
                            opacity: selected == null || active ? 1 : 0.45,
                          },
                        ]}
                      />
                      <AppText variant="caption" color={active ? 'text' : 'textSecondary'} style={styles.colLabel}>
                        {td.weekdaysShort[new Date(d.day).getDay()]}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {r.lists.length > 1 ? (
              <>
                <AppText variant="section" color="textSecondary" style={styles.section}>
                  {t.rituals.week.byList}
                </AppText>
                <View style={[styles.card, styles.lists, { backgroundColor: theme.surface }]}>
                  {r.lists.map((l, li) => (
                    <View key={l.name} style={styles.listRow}>
                      <View style={styles.listHead}>
                        <View style={[styles.dot, { backgroundColor: l.color }]} />
                        <AppText style={styles.flex}>{l.name}</AppText>
                        <AppText variant="bodyStrong">{l.count}</AppText>
                      </View>
                      <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
                        <GrowBar horizontal size={(l.count / listMax) * 100} index={li + 6} style={[styles.fill, { backgroundColor: l.color }]} />
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            {items.length > 0 ? (
              <>
                <AppText variant="section" color="textSecondary" style={styles.section}>
                  {t.rituals.week.items}
                </AppText>
                <View style={[styles.card, styles.itemsCard, { backgroundColor: theme.surface }]}>
                  {shownItems.map((it, i) => (
                    <View key={it.taskId} style={[styles.item, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
                      <Icon name="checkmark.circle.fill" size={18} color="success" />
                      <AppText style={styles.flex} numberOfLines={1}>
                        {it.title}
                      </AppText>
                      {it.count > 1 ? (
                        <AppText variant="caption" color="textSecondary">
                          ×{it.count}
                        </AppText>
                      ) : null}
                    </View>
                  ))}
                  {items.length > ITEMS_SHOWN && !showAll ? (
                    <Pressable onPress={() => setShowAll(true)} style={[styles.item, { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
                      <AppText color="accent" style={styles.flex}>
                        {t.rituals.week.more(items.length - ITEMS_SHOWN)}
                      </AppText>
                      <Icon name="chevron.down" size={12} color="accent" />
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}

            {data.open > 0 ? (
              <Pressable
                onPress={() => {
                  router.back();
                  router.push({ pathname: '/list/[id]', params: { id: 'overdue' } });
                }}
                style={({ pressed }) => [styles.card, styles.openRow, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
                <Icon name="clock.arrow.circlepath" size={18} color="textSecondary" />
                <AppText style={styles.flex}>{t.rituals.week.leftOpen(data.open)}</AppText>
                <Icon name="chevron.right" size={13} color="textSecondary" />
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, backgroundColor: theme.background }]}>
        <Pressable onPress={() => router.back()} style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
          <AppText variant="bodyStrong" color="accentText">
            {t.rituals.week.close}
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

function Tile({ icon, value, label }: { icon: Parameters<typeof Icon>[0]['name']; value: string; label: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.surface }]}>
      <Icon name={icon} size={14} color="accent" />
      <AppText variant="title">{value}</AppText>
      <AppText variant="caption" color="textSecondary" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.xs },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: Spacing.md },
  badge: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  body: { gap: Spacing.sm, marginTop: Spacing.lg },
  card: { borderRadius: Radius.lg, padding: Spacing.md },
  hero: { gap: 4 },
  heroNum: { fontSize: 56, lineHeight: 62, fontWeight: '800' },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: Spacing.sm },
  tile: { flex: 1, borderRadius: Radius.lg, padding: Spacing.md, gap: 2 },
  section: { paddingTop: Spacing.md, paddingHorizontal: Spacing.xs },
  selLine: { height: 18 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm, height: CHART_H + 44 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: '100%' },
  colValue: { fontWeight: '700', height: 16 },
  bar: { width: '70%', maxWidth: 28, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  colLabel: { fontSize: 12 },
  lists: { gap: Spacing.md },
  listRow: { gap: 6 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  itemsCard: { paddingVertical: 0 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 12 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.md },
  flex: { flex: 1 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  primary: { height: 54, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
});
