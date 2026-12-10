import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { listStyles } from '@/components/screen';
import { SwipeableTaskRow } from '@/components/swipeable-task-row';
import { getList } from '@/features/lists/repository';
import { SMART } from '@/features/lists/smart';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { listAllOpen, listByList, listDone, listImportant, listOverdue, listToday } from '@/features/tasks/repository';
import { useTheme } from '@/hooks/use-theme';
import { askMoveOverdue } from '@/features/tasks/actions';
import { useT } from '@/i18n';
import { endOfDay } from '@/lib/dates';

export default function ListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const t = useT();
  const now = useNow();
  const smart = SMART[id];
  const dayEnd = endOfDay(now).getTime();

  const list = useLiveQuery(useCallback(() => (smart ? Promise.resolve(null) : getList(id)), [id, smart]));
  const tasks = useLiveQuery(
    useCallback(() => {
      switch (id) {
        case 'today':
          return listToday(dayEnd);
        case 'important':
          return listImportant();
        case 'overdue':
          return listOverdue(now);
        case 'all':
          return listAllOpen();
        case 'done':
          return listDone(200);
        default:
          return listByList(id);
      }
    }, [id, dayEnd, now]),
  );

  const title = smart?.title ?? list?.name ?? '';
  const color = smart?.color ?? list?.color ?? theme.accent;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title,
          headerTintColor: color,
          headerTitleStyle: { color: theme.text },
          headerStyle: { backgroundColor: theme.background },
          headerShadowVisible: false,
          headerRight: !smart
            ? () => (
                <Pressable onPress={() => router.push({ pathname: '/list-edit', params: { id } })} hitSlop={10}>
                  <AppText variant="bodyStrong" style={{ color }}>
                    {t.common.edit}
                  </AppText>
                </Pressable>
              )
            : id === 'overdue' && tasks && tasks.length > 0
              ? () => (
                  <Pressable onPress={() => askMoveOverdue(tasks)} hitSlop={10}>
                    <AppText variant="bodyStrong" style={{ color }}>
                      {t.triage.move}
                    </AppText>
                  </Pressable>
                )
              : undefined,
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={tasks}
        keyExtractor={(t) => t.id}
        contentContainerStyle={listStyles.content}
        renderItem={({ item }) => <SwipeableTaskRow task={item} now={now} />}
        ListEmptyComponent={<EmptyState icon={(smart?.icon ?? list?.icon ?? 'tray') as never} title={t.lists.emptyHere} />}
      />
      {id !== 'done' ? (
        <Pressable
          accessibilityLabel={t.common.newTask}
          onPress={() => router.push({ pathname: '/add', params: smart ? {} : { list: id } })}
          style={({ pressed }) => [styles.fab, { backgroundColor: color, transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
          <Icon name="plus" size={28} color="accentText" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 40,
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
});
