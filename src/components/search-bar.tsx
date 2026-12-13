import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { Icon } from './icon';

/** Search field used on «Списки» and «Предстоящее». */
export function SearchBar({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const theme = useTheme();
  const t = useT();
  return (
    <View style={[styles.search, { backgroundColor: theme.surfaceMuted }]}>
      <Icon name="magnifyingglass" size={16} color="textSecondary" />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder ?? t.search.placeholder}
        placeholderTextColor={theme.textSecondary}
        style={[styles.input, { color: theme.text }]}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10}>
          <Icon name="xmark.circle.fill" size={16} color="textSecondary" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
  },
  input: { flex: 1, fontSize: 17, paddingVertical: 10 },
});
