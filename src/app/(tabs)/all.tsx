import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { AddButton } from '@/components/fab';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { SearchBar } from '@/components/search-bar';
import { SearchResults } from '@/components/search-results';
import { SettingsButton } from '@/components/settings-button';
import { Stagger, useIntro } from '@/components/stagger';
import { listArt } from '@/constants/images';
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme';
import { useLists } from '@/features/lists/hooks';
import { listPreviews, type List, type ListPreview } from '@/features/lists/repository';
import { SMART } from '@/features/lists/smart';
import { doneToday } from '@/features/stats/repository';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { smartCounts } from '@/features/tasks/repository';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { endOfDay, formatWhen } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';

type SmartKey = 'today' | 'important' | 'overdue' | 'all';
const SMART_CARDS: SmartKey[] = ['today', 'important', 'overdue', 'all'];

/**
 * «Списки»: four smart cards that say what the number means («всё вовремя», «осталось 3»),
 * then the user's lists as cards with what comes next in each and how far along it is,
 * and the done archive at the bottom. Long press on a list: add a task to it or edit it.
 */
export default function AllScreen() {
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const [q, setQ] = useState('');
  const searching = q.trim().length > 0;
  const lists = useLists();
  const dayEnd = endOfDay(now).getTime();
  const data = useLiveQuery(
    useCallback(async () => {
      const [counts, previews, today] = await Promise.all([smartCounts(now, dayEnd), listPreviews(), doneToday(now)]);
      return { counts, previews, today };
    }, [now, dayEnd]),
  );
  const intro = useIntro('lists', data !== undefined);
  const counts = data?.counts;

  return (
    <Screen action={<SettingsButton />} title={t.lists.title}>
      <SearchBar value={q} onChange={setQ} />

      {searching ? (
        <SearchResults query={q} now={now} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.grid}>
            {SMART_CARDS.map((key, i) => (
              <View key={key} style={styles.gridCell}>
                <Stagger index={i} active={intro}>
                  <SmartCard
                    id={key}
                    count={counts?.[key]}
                    hint={counts ? smartHint(key, counts, data.today, lists.length) : null}
                  />
                </Stagger>
              </View>
            ))}
          </View>

          <View style={styles.sectionRow}>
            <AppText variant="section" color="textSecondary">
              {t.lists.mine}
            </AppText>
            <Pressable
              onPress={() => router.push('/list-edit')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t.lists.newList}
              style={({ pressed }) => [styles.sectionAdd, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="plus" size={13} color="accent" />
            </Pressable>
          </View>

          <View style={styles.lists}>
            {lists.map((l, i) => (
              <Stagger key={l.id} index={SMART_CARDS.length + i} active={intro}>
                <ListCard list={l} preview={data?.previews.get(l.id)} now={now} />
              </Stagger>
            ))}
            <Stagger index={SMART_CARDS.length + lists.length} active={intro}>
              <Pressable
                onPress={() => router.push('/list-edit')}
                accessibilityRole="button"
                style={({ pressed }) => [styles.newList, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
                <View style={[styles.tile, { backgroundColor: theme.surfaceMuted }]}>
                  <Icon name="plus" size={16} color="accent" />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodyStrong" color="accent">
                    {t.lists.newList}
                  </AppText>
                  <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                    {t.lists.hub.newListHint}
                  </AppText>
                </View>
              </Pressable>
            </Stagger>
          </View>

          <Stagger index={SMART_CARDS.length + lists.length + 1} active={intro}>
            <Pressable
              onPress={() => router.push({ pathname: '/list/[id]', params: { id: 'done' } })}
              accessibilityRole="button"
              style={({ pressed }) => [styles.card, styles.doneCard, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
              <Glow id="glow_done" color={SMART.done.color} />
              <View style={[styles.tile, { backgroundColor: SMART.done.color }]}>
                <Icon name="checkmark" size={16} color="accentText" />
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{SMART.done.title}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {data ? (data.today > 0 ? t.lists.hub.doneToday(data.today) : t.lists.hub.doneTodayNone) : ' '}
                </AppText>
              </View>
              <AppText style={[styles.doneNumber, { color: theme.text }]}>{counts?.done ?? 0}</AppText>
              <Icon name="chevron.right" size={13} color="textSecondary" />
            </Pressable>
          </Stagger>
        </ScrollView>
      )}
      <AddButton />
    </Screen>
  );
}

type Counts = Awaited<ReturnType<typeof smartCounts>>;
type Hint = { text: string; color: keyof ThemeColors };

/** One human line under each number: what it means right now. */
function smartHint(key: SmartKey, c: Counts, doneTodayCount: number, listCount: number): Hint {
  const h = tr().lists.hub;
  switch (key) {
    case 'today':
      if (c.today > 0) return { text: h.todayLeft(c.today), color: 'textSecondary' };
      return doneTodayCount > 0 ? { text: h.todayAllDone, color: 'success' } : { text: h.todayFree, color: 'textSecondary' };
    case 'important':
      return c.important > 0 ? { text: h.importantSome, color: 'textSecondary' } : { text: h.importantNone, color: 'textSecondary' };
    case 'overdue':
      return c.overdue > 0 ? { text: h.overdueSome, color: 'danger' } : { text: h.overdueNone, color: 'success' };
    case 'all':
      return { text: h.inLists(listCount), color: 'textSecondary' };
  }
}

function SmartCard({ id, count, hint }: { id: SmartKey; count: number | undefined; hint: Hint | null }) {
  const theme = useTheme();
  const s = SMART[id];
  const n = count ?? 0;
  // Nothing overdue is good news: the card turns green and shows a check instead of the alarm.
  const calm = id === 'overdue' && n === 0;
  const color = calm ? theme.success : s.color;
  const alert = id === 'overdue' && n > 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/list/[id]', params: { id } })}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}: ${n}${hint ? `, ${hint.text}` : ''}`}
      style={({ pressed }) => [
        styles.card,
        styles.smart,
        { backgroundColor: theme.surface, transform: [{ scale: pressed ? 0.97 : 1 }] },
        alert && { borderColor: theme.danger, borderWidth: 1 },
      ]}>
      <Glow id={`glow_${id}`} color={color} strong={alert || (id === 'today' && n > 0)} />
      <View style={styles.smartTop}>
        <View style={[styles.tile, { backgroundColor: color }]}>
          <Icon name={(calm ? 'checkmark.seal.fill' : s.icon) as never} size={16} color="accentText" />
        </View>
        <AppText style={[styles.smartNumber, { color: alert ? theme.danger : n === 0 ? theme.textSecondary : theme.text }]}>
          {count == null ? ' ' : n}
        </AppText>
      </View>
      <View>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {s.title}
        </AppText>
        <AppText variant="caption" color={hint?.color ?? 'textSecondary'} numberOfLines={1}>
          {hint?.text ?? ' '}
        </AppText>
      </View>
    </Pressable>
  );
}

function ListCard({ list, preview, now }: { list: List; preview: ListPreview | undefined; now: number }) {
  const theme = useTheme();
  const t = useT();
  const next = preview?.next ?? null;
  const done = preview?.done ?? 0;
  const total = done + list.openCount;
  const overdue = next?.remindAt != null && next.remindAt < now;
  const art = listArt(list);

  const open = () => router.push({ pathname: '/list/[id]', params: { id: list.id } });
  const menu = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const c = tr();
    const options = [c.lists.hub.addTask, c.lists.hub.editList, c.common.cancel];
    showActionSheet({ title: list.name, options, cancelButtonIndex: 2 }, (i) => {
      if (i === 0) router.push({ pathname: '/add', params: { list: list.id } });
      if (i === 1) router.push({ pathname: '/list-edit', params: { id: list.id } });
    });
  };

  return (
    <Pressable
      onPress={open}
      onLongPress={menu}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${list.name}, ${t.lists.hub.tasks(list.openCount)}`}
      accessibilityHint={t.lists.hub.longPressHint}
      style={({ pressed }) => [styles.card, styles.listCard, { backgroundColor: theme.surface, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      {art ? (
        // A drawn picture instead of the icon tile; the list colour stays as a soft halo behind it.
        <View style={[styles.artWrap, { backgroundColor: `${list.color}1F` }]}>
          <Image source={art} style={styles.art} contentFit="contain" transition={0} accessibilityIgnoresInvertColors />
        </View>
      ) : (
        <View style={[styles.tile, styles.listTile, { backgroundColor: list.color }]}>
          <Icon name={list.icon as never} size={17} color="accentText" />
        </View>
      )}
      <View style={styles.flex}>
        <View style={styles.listHead}>
          <AppText variant="bodyStrong" style={styles.flex} numberOfLines={1}>
            {list.name}
          </AppText>
          {list.openCount > 0 ? (
            <View style={[styles.countPill, { backgroundColor: `${list.color}26` }]}>
              <AppText variant="caption" style={[styles.countText, { color: list.color }]}>
                {list.openCount}
              </AppText>
            </View>
          ) : null}
        </View>
        {next ? (
          <View style={styles.nextRow}>
            {next.remindAt != null ? (
              <AppText variant="caption" color={overdue ? 'danger' : 'accent'} numberOfLines={1} style={styles.nextWhen}>
                {formatWhen(next.remindAt, now)}
              </AppText>
            ) : null}
            <AppText variant="caption" color="textSecondary" numberOfLines={1} style={styles.flex}>
              {next.title}
            </AppText>
          </View>
        ) : (
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            {done > 0 ? t.lists.hub.listAllDone : t.lists.hub.listEmpty}
          </AppText>
        )}
        {total > 0 ? (
          <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
            <View style={[styles.fill, { width: `${Math.round((done / total) * 100)}%`, backgroundColor: list.color }]} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** A soft wash of the card's colour from the top-right corner: depth without another element. */
function Glow({ id, color, strong }: { id: string; color: string; strong?: boolean }) {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id={id} cx="100%" cy="0%" r="90%">
          <Stop offset="0" stopColor={color} stopOpacity={strong ? 0.3 : 0.16} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, paddingBottom: 180 },
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Spacing.md / 2 },
  gridCell: { width: '50%', padding: Spacing.md / 2 },
  card: { borderRadius: Radius.lg + 2, overflow: 'hidden' },
  smart: { padding: Spacing.md, gap: Spacing.md, minHeight: 116, justifyContent: 'space-between' },
  smartTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  smartNumber: { fontFamily: Fonts.rounded, fontSize: 30, lineHeight: 34, fontWeight: '700' },
  tile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  sectionAdd: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  lists: { gap: Spacing.sm },
  listCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md },
  listTile: { width: 40, height: 40, borderRadius: 12 },
  artWrap: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginVertical: -4 },
  art: { width: 54, height: 54 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  countPill: { minWidth: 26, paddingHorizontal: 8, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  countText: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  nextWhen: { flexShrink: 0, maxWidth: '55%', fontWeight: '600' },
  track: { height: 3, borderRadius: 1.5, marginTop: Spacing.sm, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 1.5 },
  newList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg + 2,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  doneCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, marginTop: Spacing.lg },
  doneNumber: { fontFamily: Fonts.rounded, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
