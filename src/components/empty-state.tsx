import type { SymbolViewProps } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { AppText } from './app-text';
import { Icon } from './icon';

export function EmptyState({ icon, title, hint }: { icon: SymbolViewProps['name']; title: string; hint?: string }) {
  return (
    <View style={styles.wrap}>
      <Icon name={icon} size={44} color="textSecondary" />
      <AppText variant="bodyStrong" style={styles.title}>
        {title}
      </AppText>
      {hint ? (
        <AppText variant="caption" color="textSecondary" style={styles.hint}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 40, gap: 8 },
  title: { marginTop: 8, textAlign: 'center' },
  hint: { textAlign: 'center' },
});
