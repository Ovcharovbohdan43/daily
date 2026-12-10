import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { createList, deleteList, getList, INBOX_ID, LIST_COLORS, LIST_ICONS, updateList } from '@/features/lists/repository';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

/** Create or edit a list: name, colour, icon. */
export default function ListEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const theme = useTheme();
  const t = useT();
  const [name, setName] = useState('');
  const [color, setColor] = useState(LIST_COLORS[0]);
  const [icon, setIcon] = useState<string>(LIST_ICONS[6]);
  const editing = !!id;

  useEffect(() => {
    if (!id) return;
    getList(id).then((l) => {
      if (!l) return;
      setName(l.name);
      setColor(l.color);
      setIcon(l.icon);
    });
  }, [id]);

  const canSave = name.trim().length > 0;

  const save = async () => {
    if (!canSave) return;
    if (id) await updateList(id, { name, color, icon });
    else await createList({ name, color, icon });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const remove = () =>
    Alert.alert(t.lists.deleteConfirm(name), t.lists.deleteHint, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          await deleteList(id!);
          router.dismissAll();
        },
      },
    ]);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </Pressable>
        <AppText variant="bodyStrong">{editing ? t.lists.list : t.lists.newList}</AppText>
        <Pressable onPress={save} disabled={!canSave} hitSlop={10}>
          <AppText variant="bodyStrong" color={canSave ? 'accent' : 'textSecondary'}>
            {t.common.save}
          </AppText>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.preview, { backgroundColor: color }]}>
          <Icon name={icon as never} size={36} color="accentText" />
        </View>
        <TextInput
          autoFocus={!editing}
          value={name}
          onChangeText={setName}
          placeholder={t.lists.name}
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text, backgroundColor: theme.surface }]}
          returnKeyType="done"
          onSubmitEditing={save}
        />

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.grid}>
            {LIST_COLORS.map((c) => (
              <Pressable key={c} onPress={() => setColor(c)} hitSlop={4} accessibilityLabel={t.lists.color(c)}>
                <View style={[styles.swatch, { backgroundColor: c, borderColor: c === color ? theme.text : 'transparent' }]} />
              </Pressable>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.grid}>
            {LIST_ICONS.map((i) => (
              <Pressable
                key={i}
                onPress={() => setIcon(i)}
                style={[styles.iconCell, { backgroundColor: i === icon ? color : theme.surfaceMuted }]}>
                <Icon name={i} size={20} color={i === icon ? 'accentText' : 'textSecondary'} />
              </Pressable>
            ))}
          </View>
        </View>

        {editing && id !== INBOX_ID ? (
          <Pressable onPress={remove} style={styles.delete} hitSlop={6}>
            <AppText color="danger">{t.lists.deleteList}</AppText>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.lg },
  content: { padding: Spacing.lg, gap: Spacing.lg, alignItems: 'stretch' },
  preview: { width: 80, height: 80, borderRadius: 40, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  input: { fontSize: 20, fontWeight: '600', textAlign: 'center', padding: Spacing.lg, borderRadius: Radius.md },
  card: { borderRadius: Radius.md, padding: Spacing.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center' },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  iconCell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  delete: { alignItems: 'center', padding: Spacing.md },
});
