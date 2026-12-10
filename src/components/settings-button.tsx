import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { Icon } from './icon';

/** Round button next to the large title that opens Settings. */
export function SettingsButton() {
  const theme = useTheme();
  const t = useT();
  return (
    <Pressable
      onPress={() => router.push('/settings')}
      hitSlop={10}
      accessibilityLabel={t.common.settings}
      style={({ pressed }) => [styles.btn, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name="slider.horizontal.3" size={18} color="text" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
