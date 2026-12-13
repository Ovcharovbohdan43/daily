import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { SearchBar } from '@/components/search-bar';
import { Radius, Spacing } from '@/constants/theme';
import { createMemory, listMemories, purgeMemory, searchMemories, updateMemoryText, type Memory } from '@/features/memory/repository';
import { useLiveQuery } from '@/features/tasks/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { formatWhen } from '@/lib/dates';

/**
 * Everything the assistant remembers, newest first. The user can search, add a fact by hand,
 * fix one (tap to edit) or delete it: memory the user cannot see is memory they cannot trust.
 */
export default function MemoryScreen() {
  const theme = useTheme();
  const t = useT();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const loader = useCallback(() => (query.trim() ? searchMemories(query, 100) : listMemories()), [query]);
  const memories = useLiveQuery(loader, 'memory:changed');

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    Haptics.selectionAsync();
    setDraft('');
    await createMemory(text);
  };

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
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.content}
        data={memories ?? []}
        keyExtractor={(m) => m.id}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={[styles.addRow, { backgroundColor: theme.surface }]}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={t.memory.add}
                placeholderTextColor={theme.textSecondary}
                multiline
                maxLength={1000}
                style={[styles.addInput, { color: theme.text }]}
              />
              <Pressable onPress={add} disabled={!draft.trim()} hitSlop={8} accessibilityLabel={t.common.add}>
                <Icon name="plus.circle.fill" size={26} color={draft.trim() ? 'accent' : 'textSecondary'} />
              </Pressable>
            </View>
            <View style={styles.search}>
              <SearchBar value={query} onChange={setQuery} placeholder={t.memory.search} />
            </View>
          </View>
        }
        renderItem={({ item }) => <MemoryRow memory={item} />}
        ListEmptyComponent={
          memories === undefined ? undefined : query.trim() ? (
            <AppText color="textSecondary" style={styles.center}>
              {t.memory.nothingFound}
            </AppText>
          ) : (
            <EmptyState image="mascot" compact title={t.memory.emptyTitle} hint={t.memory.emptyHint} />
          )
        }
        ListFooterComponent={
          <AppText variant="caption" color="textSecondary" style={styles.hint}>
            {t.memory.hint}
          </AppText>
        }
      />
    </>
  );
}

function MemoryRow({ memory }: { memory: Memory }) {
  const theme = useTheme();
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.text);

  const save = async () => {
    setEditing(false);
    const next = text.trim();
    if (!next) {
      setText(memory.text);
      return;
    }
    if (next !== memory.text) await updateMemoryText(memory.id, next);
  };

  const remove = () => {
    Alert.alert(t.memory.deleteConfirm, memory.text.slice(0, 200), [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          void purgeMemory(memory.id);
        },
      },
    ]);
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.flex}>
        {editing ? (
          <TextInput
            value={text}
            onChangeText={setText}
            onBlur={save}
            autoFocus
            multiline
            maxLength={1000}
            style={[styles.editInput, { color: theme.text }]}
          />
        ) : (
          <Pressable onPress={() => setEditing(true)}>
            <AppText selectable>{memory.text}</AppText>
          </Pressable>
        )}
        <AppText variant="caption" color="textSecondary">
          {t.memory.saved(formatWhen(memory.updatedAt))}
        </AppText>
      </View>
      {editing ? (
        <Pressable onPress={save} hitSlop={10} accessibilityLabel={t.common.save}>
          <Icon name="checkmark.circle.fill" size={22} color="accent" />
        </Pressable>
      ) : (
        <Pressable onPress={remove} hitSlop={10} accessibilityLabel={t.common.delete}>
          <Icon name="trash" size={18} color="textSecondary" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: Spacing.xs },
  content: { padding: Spacing.lg, gap: Spacing.sm, paddingBottom: 60 },
  header: { gap: Spacing.md, paddingBottom: Spacing.sm },
  search: { marginHorizontal: -Spacing.lg },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, borderRadius: Radius.lg, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
  addInput: { flex: 1, fontSize: 17, lineHeight: 22, minHeight: 36, maxHeight: 120, paddingVertical: 6 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, borderRadius: Radius.lg, padding: Spacing.lg },
  editInput: { fontSize: 17, lineHeight: 22, padding: 0 },
  center: { textAlign: 'center', paddingTop: Spacing.xl },
  hint: { paddingTop: Spacing.lg, paddingHorizontal: Spacing.xs },
});
