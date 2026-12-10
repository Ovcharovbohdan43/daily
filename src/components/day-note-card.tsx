import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { dayKey, getNote, saveNote } from '@/features/journal/repository';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

/** «Итоги дня»: a free-text note per calendar day, autosaved. Dictation-friendly. */
export function DayNoteCard({ now }: { now: number }) {
  const theme = useTheme();
  const t = useT();
  const day = dayKey(now);
  const [text, setText] = useState('');
  const loaded = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    getNote(day).then((n) => {
      if (!alive) return;
      loaded.current = day;
      setText(n?.text ?? '');
    });
    return () => {
      alive = false;
    };
  }, [day]);

  useEffect(() => {
    if (loaded.current !== day) return;
    const t = setTimeout(() => saveNote(day, text), 600);
    return () => clearTimeout(t);
  }, [day, text]);

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.head}>
        <Icon name="book.closed.fill" size={16} color="accent" />
        <AppText variant="bodyStrong" style={styles.flex}>
          {t.journal.card}
        </AppText>
        <Pressable onPress={() => router.push('/journal')} hitSlop={10} style={styles.link}>
          <AppText variant="caption" color="accent" style={styles.linkText}>
            {t.journal.all}
          </AppText>
          <Icon name="chevron.right" size={11} color="accent" />
        </Pressable>
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        placeholder={t.journal.placeholder}
        placeholderTextColor={theme.textSecondary}
        style={[styles.input, { color: theme.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm, marginTop: Spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  input: { fontSize: 16, lineHeight: 22, minHeight: 70, textAlignVertical: 'top' },
  flex: { flex: 1 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  linkText: { fontWeight: '600' },
});
