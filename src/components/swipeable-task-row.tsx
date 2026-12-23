import * as Haptics from 'expo-haptics';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Swipeable, { SwipeDirection, type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Radius, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sounds/sounds';
import { completeWithUndo, reopenWithUndo } from '@/features/tasks/actions';
import { askSnooze } from '@/features/tasks/snooze-options';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';
import { TaskRow } from './task-row';

/**
 * Swipe right → done (or back to work), swipe left → snooze sheet.
 * Opening the panel past the threshold triggers the action — no extra tap needed.
 */
export function SwipeableTaskRow(props: { task: Task; now: number; timeOnly?: boolean; plain?: boolean }) {
  const { task } = props;
  const theme = useTheme();
  const t = useT();
  const ref = useRef<SwipeableMethods>(null);
  const done = task.doneAt != null;
  // Completed occurrences of repeating tasks are history: no swipe actions.
  if (done && task.repeatRule !== 'none') return <TaskRow {...props} />;

  const onOpen = async (direction: SwipeDirection) => {
    if (direction === SwipeDirection.RIGHT) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      ref.current?.close();
      if (done) await reopenWithUndo(task.id);
      else {
        playSound('task-done');
        await completeWithUndo(task.id);
      }
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await askSnooze(task.id, task.title);
      ref.current?.close();
    }
  };

  return (
    <Swipeable
      ref={ref}
      friction={1.6}
      leftThreshold={70}
      rightThreshold={70}
      overshootLeft={false}
      overshootRight={false}
      onSwipeableWillOpen={onOpen}
      renderLeftActions={() => (
        <View style={[styles.action, styles.left, { backgroundColor: done ? theme.accent : theme.success }]}>
          <Icon name={done ? 'arrow.uturn.backward' : 'checkmark'} size={20} color="accentText" />
          <AppText variant="caption" color="accentText" style={styles.label}>
            {done ? t.swipe.reopen : t.swipe.done}
          </AppText>
        </View>
      )}
      renderRightActions={
        done
          ? undefined
          : () => (
              <View style={[styles.action, styles.right, { backgroundColor: theme.warning }]}>
                <Icon name="clock.arrow.circlepath" size={20} color="accentText" />
                <AppText variant="caption" color="accentText" style={styles.label}>
                  {t.swipe.snooze}
                </AppText>
              </View>
            )
      }>
      <TaskRow {...props} />
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  action: { width: 96, justifyContent: 'center', alignItems: 'center', gap: 2, borderRadius: Radius.md },
  left: { marginRight: Spacing.sm },
  right: { marginLeft: Spacing.sm },
  label: { fontWeight: '600' },
});
