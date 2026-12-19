import * as Haptics from 'expo-haptics';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { askDaily } from '@/features/chat/ask';
import { chatConfigured } from '@/features/chat/session';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Chip } from './chip';
import { DailyAvatar } from './daily-avatar';

/**
 * Questions about this task, one tap each: the assistant opens with the question already asked and
 * can act on the task itself (a checklist, a new time). Hidden when the assistant is not set up.
 */
export function AskDaily({ title }: { title: string }) {
  const theme = useTheme();
  const t = useT();
  if (!chatConfigured() || !title.trim()) return null;
  const q = t.askDaily;
  const items = [
    { label: q.steps, question: q.stepsQ(title) },
    { label: q.when, question: q.whenQ(title) },
    { label: q.start, question: q.startQ(title) },
  ];
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.head}>
        <DailyAvatar size={22} />
        <AppText variant="section" color="textSecondary">
          {q.title}
        </AppText>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {items.map((i) => (
          <Chip
            key={i.label}
            label={i.label}
            onPress={() => {
              Haptics.selectionAsync();
              askDaily(i.question);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, paddingVertical: Spacing.lg, gap: Spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  chips: { gap: Spacing.sm, paddingHorizontal: Spacing.lg },
});
