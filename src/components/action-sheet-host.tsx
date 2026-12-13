import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { subscribeActionSheet, type ActionSheetRequest } from '@/lib/action-sheet';

import { AppText } from './app-text';

/**
 * Android / web stand-in for the iOS action sheet: a bottom sheet with the options, the cancel
 * button apart at the bottom. Mounted once in the root layout; driven by showActionSheet().
 */
export function ActionSheetHost() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [req, setReq] = useState<ActionSheetRequest | null>(null);
  /** Guards against reporting twice (tap + the close animation's dismiss). */
  const answered = useRef(false);

  useEffect(
    () =>
      subscribeActionSheet((r) => {
        answered.current = false;
        setReq(r);
      }),
    [],
  );

  const answer = (index: number) => {
    if (!req || answered.current) return;
    answered.current = true;
    const { onSelect } = req;
    setReq(null);
    onSelect(index);
  };
  const cancel = () => answer(req?.cancelButtonIndex ?? -1);

  const items = req ? req.options.map((label, i) => ({ label, i })).filter(({ i }) => i !== req.cancelButtonIndex) : [];
  const cancelLabel = req?.cancelButtonIndex != null ? req.options[req.cancelButtonIndex] : null;

  return (
    <Modal visible={req != null} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={cancel}>
      <Pressable style={styles.backdrop} onPress={cancel} accessibilityRole="button" accessibilityLabel={cancelLabel ?? undefined} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.sm }]}>
        <View style={[styles.group, { backgroundColor: theme.surface }]}>
          {req?.title || req?.message ? (
            <View style={[styles.header, { borderBottomColor: theme.border }]}>
              {req.title ? (
                <AppText variant="bodyStrong" style={styles.center}>
                  {req.title}
                </AppText>
              ) : null}
              {req.message ? (
                <AppText variant="caption" color="textSecondary" style={styles.center}>
                  {req.message}
                </AppText>
              ) : null}
            </View>
          ) : null}
          <ScrollView bounces={false} style={styles.list}>
            {items.map(({ label, i }, n) => (
              <Pressable
                key={i}
                onPress={() => answer(i)}
                accessibilityRole="button"
                android_ripple={{ color: theme.border }}
                style={[styles.option, n > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
                <AppText color={i === req?.destructiveButtonIndex ? 'danger' : 'accent'} style={styles.center}>
                  {label}
                </AppText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        {cancelLabel ? (
          <Pressable
            onPress={cancel}
            accessibilityRole="button"
            android_ripple={{ color: theme.border }}
            style={[styles.group, styles.option, { backgroundColor: theme.surface, marginTop: Spacing.sm }]}>
            <AppText variant="bodyStrong" color="accent" style={styles.center}>
              {cancelLabel}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.sm },
  group: { borderRadius: Radius.lg, overflow: 'hidden' },
  header: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  list: { maxHeight: 420 },
  option: { minHeight: 54, justifyContent: 'center', paddingHorizontal: Spacing.lg },
  center: { textAlign: 'center' },
});
