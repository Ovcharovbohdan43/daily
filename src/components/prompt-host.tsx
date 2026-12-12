import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { subscribePrompt, type PromptRequest } from '@/lib/prompt';

import { AppText } from './app-text';

/** Android / web stand-in for Alert.prompt: a small dialog with one field. Driven by showPrompt(). */
export function PromptHost() {
  const theme = useTheme();
  const t = useT();
  const [req, setReq] = useState<PromptRequest | null>(null);
  const [value, setValue] = useState('');

  useEffect(
    () =>
      subscribePrompt((r) => {
        setValue(r?.defaultValue ?? '');
        setReq(r);
      }),
    [],
  );

  const close = () => setReq(null);
  const submit = () => {
    const r = req;
    setReq(null);
    r?.onSubmit(value);
  };

  return (
    <Modal visible={req != null} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityRole="button" accessibilityLabel={t.common.cancel} />
        <View style={[styles.dialog, { backgroundColor: theme.surface }]}>
          {req ? (
            <>
              <AppText variant="bodyStrong">{req.title}</AppText>
              {req.message ? (
                <AppText variant="caption" color="textSecondary">
                  {req.message}
                </AppText>
              ) : null}
              <TextInput
                key={req.id}
                autoFocus
                selectTextOnFocus
                value={value}
                onChangeText={setValue}
                keyboardType={req.keyboardType}
                onSubmitEditing={submit}
                returnKeyType="done"
                style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceMuted }]}
                placeholderTextColor={theme.textSecondary}
              />
              <View style={styles.buttons}>
                <Pressable onPress={close} hitSlop={8} style={styles.button}>
                  <AppText color="textSecondary">{t.common.cancel}</AppText>
                </Pressable>
                <Pressable onPress={submit} hitSlop={8} style={styles.button}>
                  <AppText variant="bodyStrong" color="accent">
                    {t.common.done}
                  </AppText>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', padding: Spacing.xl },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.4)' },
  dialog: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm },
  input: { borderRadius: Radius.sm, paddingHorizontal: Spacing.md, paddingVertical: 10, fontSize: 17, marginTop: Spacing.xs },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.lg, marginTop: Spacing.xs },
  button: { paddingVertical: Spacing.xs, paddingHorizontal: Spacing.xs },
});
