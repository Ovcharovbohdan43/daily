import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';

/**
 * Bottom sheet with the iOS inline calendar + time. Any year is allowed (long-term reminders).
 * Android has no inline date-and-time picker: there the system date dialog opens, then the time dialog.
 */
export function DateTimeSheet(props: Props) {
  return Platform.OS === 'android' ? <AndroidDateTime {...props} /> : <IosDateTimeSheet {...props} />;
}

interface Props {
  visible: boolean;
  initial: number;
  onCancel: () => void;
  onConfirm: (ts: number) => void;
}

/** Date dialog → time dialog; closing either one cancels. Renders nothing itself. */
function AndroidDateTime({ visible, initial, onCancel, onConfirm }: Props) {
  // Latest callbacks without reopening the dialogs when the parent re-renders.
  const cb = useRef({ onCancel, onConfirm });
  useEffect(() => {
    cb.current = { onCancel, onConfirm };
  });
  useEffect(() => {
    if (!visible) return;
    const start = new Date(Math.max(initial, Date.now()));
    DateTimePickerAndroid.open({
      value: start,
      mode: 'date',
      minimumDate: new Date(),
      onDismiss: () => cb.current.onCancel(),
      onValueChange: (_, day) => {
        // Keep the chosen day, take the time from the initial value; the time dialog adjusts it.
        const withTime = new Date(day);
        withTime.setHours(start.getHours(), start.getMinutes(), 0, 0);
        DateTimePickerAndroid.open({
          value: withTime,
          mode: 'time',
          onDismiss: () => cb.current.onCancel(),
          onValueChange: (_e, time) => {
            const at = new Date(withTime);
            at.setHours(time.getHours(), time.getMinutes(), 0, 0);
            cb.current.onConfirm(at.getTime());
          },
        });
      },
    });
  }, [visible, initial]);
  return null;
}

function IosDateTimeSheet({
  visible,
  initial,
  onCancel,
  onConfirm,
}: Props) {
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
