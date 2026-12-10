import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SearchBar } from '@/components/search-bar';
import { SearchResults } from '@/components/search-results';
import { AddButton } from '@/components/fab';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { SettingsButton } from '@/components/settings-button';
import { Radius, Spacing } from '@/constants/theme';
import { useLists } from '@/features/lists/hooks';
import { SMART } from '@/features/lists/smart';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { smartCounts } from '@/features/tasks/repository';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { endOfDay } from '@/lib/dates';

const SMART_CARDS = ['today', 'important', 'overdue', 'all'] as const;

export default function AllScreen() {
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const [q, setQ] = useState('');
  const searching = q.trim().length > 0;
  const lists = useLists();
  const dayEnd = endOfDay(now).getTime();
  const counts = useLiveQuery(useCallback(() => smartCounts(now, dayEnd), [now, dayEnd]));

  return (
    <Screen action={<SettingsButton />} title={t.lists.title}>
      <SearchBar value={q} onChange={setQ} />

      {searching ? (
        <SearchResults query={q} now={now} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.grid}>
            {SMART_CARDS.map((key) => {
              const s = SMART[key];
              const n = counts?.[key] ?? 0;
              return (
                <Pressable
                  key={key}
                  onPress={() => router.push({ pathname: '/list/[id]', params: { id: key } })}
                  style={({ pressed }) => [styles.smart, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
                  <View style={styles.smartTop}>
                    <View style={[styles.badge, { backgroundColor: s.color }]}>
                      <Icon name={s.icon as never} size={16} color="accentText" />
                    </View>
                    <AppText variant="title" color={key === 'overdue' && n > 0 ? 'danger' : 'text'}>
                      {n}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong" color="textSecondary">
                    {s.title}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
            {t.lists.mine}
          </AppText>
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            {lists.map((l, i) => (
              <Pressable
                key={l.id}
                onPress={() => router.push({ pathname: '/list/[id]', params: { id: l.id } })}
                style={({ pressed }) => [styles.row, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}>
                <View style={[styles.badge, { backgroundColor: l.color }]}>
                  <Icon name={l.icon as never} size={15} color="accentText" />
                </View>
                <AppText style={styles.flex}>{l.name}</AppText>
                <AppText color="textSecondary">{l.openCount}</AppText>
                <Icon name="chevron.right" size={13} color="textSecondary" />
              </Pressable>
            ))}
            <Pressable
              onPress={() => router.push('/list-edit')}
              style={({ pressed }) => [styles.row, { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth, opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.badge, { backgroundColor: theme.surfaceMuted }]}>
                <Icon name="plus" size={15} color="accent" />
              </View>
              <AppText color="accent">{t.lists.newList}</AppText>
            </Pressable>
          </View>

          <Pressable
            onPress={() => router.push({ pathname: '/list/[id]', params: { id: 'done' } })}
            style={({ pressed }) => [styles.card, styles.row, { backgroundColor: theme.surface, marginTop: Spacing.lg, opacity: pressed ? 0.6 : 1 }]}>
            <View style={[styles.badge, { backgroundColor: SMART.done.color }]}>
              <Icon name="checkmark" size={15} color="accentText" />
            </View>
            <AppText style={styles.flex}>{SMART.done.title}</AppText>
            <AppText color="textSecondary">{counts?.done ?? 0}</AppText>
            <Icon name="chevron.right" size={13} color="textSecondary" />
          </Pressable>
        </ScrollView>
      )}
      <AddButton />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, paddingBottom: 180 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  smart: { flexBasis: '47%', flexGrow: 1, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  smartTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { paddingTop: Spacing.xl, paddingBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  card: { borderRadius: Radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: 12 },
  flex: { flex: 1 },
});
