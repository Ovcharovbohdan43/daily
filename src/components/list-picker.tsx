import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useLists } from '@/features/lists/hooks';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

/** Horizontal chips of the user's lists, each with its colour. «+» creates a new list. */
export function ListPicker({ value, onChange, wrap }: { value: string; onChange: (id: string) => void; wrap?: boolean }) {
  const theme = useTheme();
  const t = useT();
  const lists = useLists();

  const chips = (
    <>
      {lists.map((l) => {
        const selected = l.id === value;
        return (
          <Pressable
            key={l.id}
            hitSlop={4}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(l.id);
            }}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: selected ? l.color : theme.surfaceMuted, opacity: pressed ? 0.7 : 1 },
            ]}>
            {!selected ? <View style={[styles.dot, { backgroundColor: l.color }]} /> : null}
            <AppText variant="caption" style={styles.label} color={selected ? 'accentText' : 'text'}>
              {l.name}
            </AppText>
          </Pressable>
        );
      })}
      <Pressable
        hitSlop={4}
        onPress={() => router.push('/list-edit')}
        style={[styles.chip, { backgroundColor: theme.surfaceMuted }]}
        accessibilityLabel={t.lists.newList}>
        <Icon name="plus" size={12} color="textSecondary" />
      </Pressable>
    </>
  );

  if (wrap) return <View style={styles.wrap}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.row} style={styles.scroll}>
      {chips}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { fontWeight: '600', fontSize: 14 },
});
