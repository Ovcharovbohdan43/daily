import { useCallback } from 'react';
import { FlatList } from 'react-native';

import { useLiveQuery } from '@/features/tasks/hooks';
import { searchTasks } from '@/features/tasks/repository';
import { useT } from '@/i18n';

import { EmptyState } from './empty-state';
import { listStyles } from './screen';
import { SwipeableTaskRow } from './swipeable-task-row';

/** Results for a query; rows show the full date so far-away reminders are recognisable. */
export function SearchResults({ query, now }: { query: string; now: number }) {
  const t = useT();
  const results = useLiveQuery(useCallback(() => searchTasks(query), [query]));
  return (
    <FlatList
      data={results}
      keyExtractor={(x) => x.id}
      contentContainerStyle={listStyles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      renderItem={({ item }) => <SwipeableTaskRow task={item} now={now} />}
      ListEmptyComponent={results ? <EmptyState icon="magnifyingglass" title={t.search.nothing} hint={t.search.hint} /> : undefined}
    />
  );
}
