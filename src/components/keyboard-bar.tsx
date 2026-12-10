import type { ReactNode } from 'react';
import { InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { Icon } from './icon';

/**
 * Bar glued to the top of the iOS keyboard: a «hide keyboard» button on the right and
 * optional quick controls on the left (e.g. time chips), so nothing hides behind the keyboard.
 * Attach it to inputs with `inputAccessoryViewID={id}`.
 */
export function KeyboardBar({ id, children }: { id: string; children?: ReactNode }) {
  const theme = useTheme();
  const t = useT();
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={id}>
      <View style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <View style={styles.left}>{children}</View>
        <Pressable
          onPress={() => Keyboard.dismiss()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t.keyboard.hide}
          style={({ pressed }) => [styles.hide, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="keyboard.chevron.compact.down" size={20} color="text" />
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 6,
    paddingRight: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  left: { flex: 1 },
  hide: { width: 44, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
