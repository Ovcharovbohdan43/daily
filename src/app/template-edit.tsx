import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { cleanItems, createTemplate, deleteTemplate, getTemplate, updateTemplate } from '@/features/templates/repository';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

interface Row {
  key: number;
  text: string;
}

/** Stable keys for the item inputs, so typing never jumps between rows. */
let lastKey = 0;
const row = (text = ''): Row => ({ key: ++lastKey, text });

/** Create or edit a checklist template: a name and its items. */
export default function TemplateEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const theme = useTheme();
  const t = useT();
  const editing = !!id;
  const [name, setName] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [row()]);
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState<number | null>(null);

  useEffect(() => {
    if (!id) return;
    getTemplate(id).then((tpl) => {
      if (!tpl) return;
      setName(tpl.name);
      setRows(tpl.items.map((text) => row(text)));
    });
  }, [id]);

  const items = cleanItems([...rows.map((r) => r.text), draft]);
  const canSave = name.trim().length > 0 && items.length > 0;

  const save = async () => {
    if (!canSave) return;
    const ok = id ? await updateTemplate(id, name, items) : (await createTemplate(name, items)) != null;
    if (!ok) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const addDraft = () => {
    const text = draft.trim();
    if (!text) return;
    setRows((r) => [...r.filter((x) => x.text.trim()), row(text)]);
    setDraft('');
  };

  const remove = () =>
    Alert.alert(t.settings.deleteTemplate(name), undefined, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          await deleteTemplate(id!);
          router.back();
        },
      },
    ]);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </Pressable>
        <AppText variant="bodyStrong">{editing ? t.templateEdit.title : t.templateEdit.newTitle}</AppText>
        <Pressable onPress={save} disabled={!canSave} hitSlop={10}>
          <AppText variant="bodyStrong" color={canSave ? 'accent' : 'textSecondary'}>
            {t.common.save}
          </AppText>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextInput
          autoFocus={!editing}
          value={name}
          onChangeText={setName}
          placeholder={t.templateEdit.name}
          placeholderTextColor={theme.textSecondary}
          style={[styles.name, { color: theme.text, backgroundColor: theme.surface }]}
          returnKeyType="next"
          maxLength={100}
        />

        <AppText variant="section" color="textSecondary">
          {t.templateEdit.items}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          {rows.map((r) => (
            <View key={r.key} style={styles.row}>
              <Icon name="square" size={20} color="textSecondary" />
              <TextInput
                value={r.text}
                autoFocus={focusKey === r.key}
                onChangeText={(text) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, text } : x)))}
                placeholder={t.templateEdit.item}
                placeholderTextColor={theme.textSecondary}
                style={[styles.itemInput, { color: theme.text }]}
                maxLength={300}
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => {
                  const fresh = row();
                  setRows((all) => {
                    const i = all.findIndex((x) => x.key === r.key);
                    return [...all.slice(0, i + 1), fresh, ...all.slice(i + 1)];
                  });
                  setFocusKey(fresh.key);
                }}
              />
              <Pressable
                hitSlop={10}
                accessibilityLabel={t.templateEdit.removeItem}
                onPress={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                <Icon name="xmark.circle.fill" size={18} color="textSecondary" />
              </Pressable>
            </View>
          ))}
          <View style={styles.row}>
            <Icon name="plus" size={18} color="accent" />
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={t.templateEdit.addItem}
              placeholderTextColor={theme.textSecondary}
              style={[styles.itemInput, { color: theme.text }]}
              maxLength={300}
              returnKeyType="done"
              blurOnSubmit={false}
              onSubmitEditing={addDraft}
            />
          </View>
        </View>
        <AppText variant="caption" color="textSecondary">
          {t.templateEdit.hint}
        </AppText>

        {editing ? (
          <Pressable onPress={remove} style={styles.delete} hitSlop={6}>
            <AppText color="danger">{t.templateEdit.delete}</AppText>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.lg },
  content: { padding: Spacing.lg, gap: Spacing.md, alignItems: 'stretch' },
  name: { fontSize: 20, fontWeight: '600', padding: Spacing.lg, borderRadius: Radius.md },
  card: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 },
  itemInput: { flex: 1, fontSize: 17, paddingVertical: Spacing.sm },
  delete: { alignItems: 'center', padding: Spacing.md },
});
