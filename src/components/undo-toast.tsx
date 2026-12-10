import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { hideToast, subscribeToast, type ToastData } from '@/lib/toast';

import { AppText } from './app-text';

const DURATION = 4000;

/** Bottom toast above the tab bar with an «Отменить» button. Mounted once in the root layout. */
export function UndoToast() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastData | null>(null);

  useEffect(() => subscribeToast(setToast), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(hideToast, DURATION);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;

  return (
    <Animated.View
      key={toast.id}
      entering={FadeInDown.duration(180)}
      exiting={FadeOutDown.duration(160)}
      style={[styles.wrap, { bottom: insets.bottom + 64, backgroundColor: theme.text }]}>
      <AppText style={styles.message} numberOfLines={2} color="background">
        {toast.message}
      </AppText>
      {toast.undo ? (
        <Pressable
          hitSlop={12}
          onPress={async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            const undo = toast.undo!;
            hideToast();
            await undo();
          }}>
          <AppText variant="bodyStrong" color="accent">
            {t.toast.undo}
          </AppText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
    borderRadius: Radius.md,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  message: { flex: 1, fontSize: 15 },
});
