import { AppState } from 'react-native';

import { onLangChange } from '@/i18n';
import { on } from '@/lib/events';

import { configureNotifications } from './notifications';
import { subscribeToNotificationResponses } from './responses';
import { syncReminders } from './scheduler';

export * from './notifications';
export { handleNotificationResponse } from './responses';
export { DIGEST_DAYS, IOS_LIMIT, planFires, syncReminders, WINDOW } from './scheduler';
export * from './settings';

let started = false;

/** Boot the reminder engine: config, listeners, and re-sync on every change / foreground. */
export async function startReminderEngine(): Promise<void> {
  if (started) return;
  started = true;
  subscribeToNotificationResponses();
  await configureNotifications();
  on('tasks:changed', () => void syncReminders());
  // New language → re-register action buttons and reschedule with translated texts.
  onLangChange(() => {
    configureNotifications().then(syncReminders);
  });
  AppState.addEventListener('change', (s) => s === 'active' && void syncReminders());
  await syncReminders();
}
