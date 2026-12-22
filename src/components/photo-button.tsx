import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { usePhotoAccess } from '@/features/account/photo-access';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

/**
 * «Задачи из фото»: a round camera button, quieter than the microphone it sits by. On the free plan a
 * line under it tells what a tap costs: one photo is free, then it is Pro.
 * `compact`: just the button, for the bar above the keyboard.
 */
export function PhotoButton({ onPress, disabled, compact }: { onPress: () => void; disabled?: boolean; compact?: boolean }) {
  const theme = useTheme();
  const t = useT();
  const access = usePhotoAccess();
  const note = access === 'trial' ? t.aiPhoto.badgeFree : access === 'locked' ? t.aiPhoto.badgePro : null;
  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={note ? `${t.aiPhoto.title}, ${note}` : t.aiPhoto.title}
        style={({ pressed }) => [
          styles.button,
          compact && styles.compact,
          { backgroundColor: compact ? theme.surfaceMuted : theme.surface, opacity: pressed ? 0.7 : 1 },
        ]}>
        <Icon name="camera.fill" size={compact ? 16 : 20} color="accent" />
      </Pressable>
      {note && !compact ? (
        <AppText variant="caption" color="textSecondary" style={styles.note} accessible={false}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: Spacing.xs },
  button: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  compact: { width: 36, height: 36, borderRadius: 18 },
  note: { fontSize: 12, lineHeight: 15, textAlign: 'center' },
});
