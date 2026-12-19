import * as Haptics from 'expo-haptics';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sounds/sounds';
import { addChecklistItem, deleteChecklistItem, listChecklist, toggleChecklistItem } from '@/features/tasks/checklist';
import { useLiveQuery } from '@/features/tasks/hooks';
import type { ChecklistItem } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

/** Sub-steps inside a task. Return in the input adds the next item and keeps the keyboard open. */
export function TaskChecklist({ taskId }: { taskId: string }) {
  const theme = useTheme();
  const t = useT();
  const loaded = useLiveQuery(useCallback(() => listChecklist(taskId), [taskId]));
  const items = loaded ?? NONE;
  const [draft, setDraft] = useState('');

  const add = async () => {
    if (!draft.trim()) return;
    await addChecklistItem(taskId, draft);
    setDraft('');
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      {items.map((item) => (
        <View key={item.id} style={[styles.row, { borderBottomColor: theme.border }]}>
          <Pressable
            hitSlop={10}
            onPress={() => {
              Haptics.selectionAsync();
              if (!item.done) playSound('checklist');
              toggleChecklistItem(item.id, !item.done);
            }}>
            <Icon name={item.done ? 'checkmark.square.fill' : 'square'} size={22} color={item.done ? 'success' : 'textSecondary'} />
          </Pressable>
          <AppText
            style={[styles.text, item.done && { textDecorationLine: 'line-through', color: theme.textSecondary }]}>
            {item.text}
          </AppText>
          <Pressable hitSlop={10} onPress={() => deleteChecklistItem(item.id)} accessibilityLabel={t.checklist.deleteItem}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>
      ))}
      <View style={styles.row}>
        <Icon name="plus" size={18} color="accent" />
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="next"
          placeholder={t.checklist.addItem}
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text }]}
        />
      </View>
    </View>
  );
}

const NONE: ChecklistItem[] = [];

const styles = StyleSheet.create({
  card: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'transparent' },
  text: { flex: 1, paddingVertical: Spacing.sm },
  input: { flex: 1, fontSize: 17, paddingVertical: Spacing.md },
});
