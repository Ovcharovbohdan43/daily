import * as Notifications from 'expo-notifications';

import { tr } from '@/i18n';

/**
 * Daily's own reminder sound: assets/sounds/notification.wav, bundled by the expo-notifications plugin
 * (app.json), so it needs a native build. On a build without the file iOS plays its default sound.
 * Changing it: also bump SOUND_VERSION in scheduler.ts, so reminders already queued are rescheduled.
 */
export const REMINDER_SOUND = 'notification.wav';

/** Category + action ids. iOS forbids ':' and '-' in category identifiers. */
export const TASK_CATEGORY = 'task_reminder';
export const ACTION = {
  done: 'done',
  snooze10: 'snooze_10',
  snooze60: 'snooze_60',
  tomorrow: 'snooze_tomorrow',
} as const;

let handlerSet = false;

/** Foreground presentation + localised action buttons. Called at startup and on language change. */
export async function configureNotifications(): Promise<void> {
  if (!handlerSet) {
    handlerSet = true;
    Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
      }),
    });
  }

  const t = tr().notif;
  const background = { opensAppToForeground: false };
  await Notifications.setNotificationCategoryAsync(TASK_CATEGORY, [
    { identifier: ACTION.done, buttonTitle: t.done, options: background },
    { identifier: ACTION.snooze10, buttonTitle: t.snooze10, options: background },
    { identifier: ACTION.snooze60, buttonTitle: t.snooze60, options: background },
    { identifier: ACTION.tomorrow, buttonTitle: t.tomorrow, options: background },
  ]);
}

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export async function getPermission(): Promise<PermissionState> {
  const s = await Notifications.getPermissionsAsync();
  // eslint-disable-next-line import/namespace -- re-exported via `export *`, lint resolver misses it
  if (s.granted || s.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  return s.canAskAgain ? 'undetermined' : 'denied';
}

export async function requestPermission(): Promise<PermissionState> {
  const current = await getPermission();
  if (current !== 'undetermined') return current;
  const s = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return s.granted ? 'granted' : 'denied';
}
