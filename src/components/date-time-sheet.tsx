import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';

/** Bottom sheet with the iOS inline calendar + time. Any year is allowed (long-term reminders). */
export function DateTimeSheet({
  visible,
  initial,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  initial: number;
  onCancel: () => void;
  onConfirm: (ts: number) => void;
}) {
  const theme = useTheme();
  const t = useT();
  const [value, setValue] = useState(() => new Date(initial));
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setValue(new Date(initial));
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} />
      <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
        <View style={styles.header}>
          <Pressable onPress={onCancel} hitSlop={10}>
            <AppText color="textSecondary">{t.common.cancel}</AppText>
          </Pressable>
          <AppText variant="bodyStrong">{t.task.reminder}</AppText>
          <Pressable onPress={() => onConfirm(value.getTime())} hitSlop={10}>
            <AppText variant="bodyStrong" color="accent">
              {t.common.done}
            </AppText>
          </Pressable>
        </View>
        <DateTimePicker
          value={value}
          mode="datetime"
          display="inline"
          locale={t.locale}
          minuteInterval={5}
          minimumDate={new Date()}
          accentColor={theme.accent}
          onChange={(_, d) => d && setValue(d)}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: 36,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.lg,
  },
});
