import { router, Stack } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { Radius, Spacing } from '@/constants/theme';
import { dayKeyToDate, listNotes } from '@/features/journal/repository';
import { useLiveQuery } from '@/features/tasks/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatDayHeader } from '@/lib/dates';

/** Archive of «Итоги дня», newest first. */
export default function JournalScreen() {
  const theme = useTheme();
  const t = useT();
  const notes = useLiveQuery(listNotes);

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
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.content}
        data={notes}
        keyExtractor={(n) => n.day}
        renderItem={({ item }) => {
          const d = dayKeyToDate(item.day);
          return (
            <View style={[styles.card, { backgroundColor: theme.surface }]}>
              <AppText variant="section" color="accent">
                {formatDayHeader(d.getTime())}
              </AppText>
              <AppText selectable>{item.text}</AppText>
            </View>
          );
        }}
        ListEmptyComponent={<EmptyState icon="book.closed" title={t.journal.emptyTitle} hint={t.journal.emptyHint} />}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 60 },
  card: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm },
});
