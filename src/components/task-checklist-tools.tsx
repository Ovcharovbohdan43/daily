import * as Haptics from 'expo-haptics';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { pickTemplate } from '@/features/templates/pick';
import { applyTemplate, saveChecklistAsTemplate } from '@/features/templates/repository';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

export function ChecklistTools({ taskId, taskTitle, hasItems }: { taskId: string; taskTitle: string; hasItems: boolean }) {
  const t = useT();
  const insert = async () => {
    const tpl = await pickTemplate();
    if (!tpl) return;
    await applyTemplate(taskId, tpl);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const save = () =>
    Alert.prompt(
      t.checklist.saveAsTemplate,
      t.checklist.templateName,
      async (name) => {
        if (await saveChecklistAsTemplate(taskId, name)) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
      },
      'plain-text',
      taskTitle,
    );

  return (
    <View style={styles.row}>
      <Pressable onPress={insert} hitSlop={8} style={styles.btn}>
        <Icon name="doc.on.clipboard" size={14} color="accent" />
        <AppText variant="caption" color="accent" style={styles.label}>
          {t.checklist.fromTemplate}
        </AppText>
      </Pressable>
      {hasItems ? (
        <Pressable onPress={save} hitSlop={8} style={styles.btn}>
          <Icon name="square.and.arrow.down" size={14} color="accent" />
          <AppText variant="caption" color="accent" style={styles.label}>
            {t.checklist.saveAsTemplate}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.lg, paddingHorizontal: Spacing.xs },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontWeight: '600' },
});
