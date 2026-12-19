import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';

import { getMeta, initDatabase, setMeta } from '@/db/client';
import { refreshInbox } from '@/features/agent/agent';
import { completeTask, snoozeTask } from '@/features/tasks/repository';
import { addDays, atTime, HOUR, MINUTE } from '@/lib/dates';

import { markShown } from '@/features/rituals/runner';

import { ACTION } from './notifications';
import { syncReminders } from './scheduler';

/**
 * Handles a tap or an action button. Idempotent: the same response can arrive both from the
 * listener and from getLastNotificationResponse on cold start — it is applied only once.
 */
export async function handleNotificationResponse(
  response: Notifications.NotificationResponse,
  { navigate }: { navigate: boolean },
): Promise<void> {
  const { notification, actionIdentifier } = response;
  const key = `${notification.request.identifier}|${actionIdentifier}|${notification.date}`;

  await initDatabase();
  if ((await getMeta('last_response')) === key) return;
  await setMeta('last_response', key);

  const data = notification.request.content.data as { taskId?: string; dueAt?: number; kind?: string } | undefined;
  const taskId = data?.taskId;

  if (taskId) {
    const now = Date.now();
    switch (actionIdentifier) {
      case ACTION.done:
        // «Готово» on an early reminder closes THAT occurrence, not the one after it.
        await completeTask(taskId, data?.dueAt);
        break;
      case ACTION.snooze10:
        await snoozeTask(taskId, now + 10 * MINUTE);
        break;
      case ACTION.snooze60:
        await snoozeTask(taskId, now + HOUR);
        break;
      case ACTION.tomorrow:
        await snoozeTask(taskId, atTime(addDays(now, 1), 9).getTime());
        break;
      case Notifications.DEFAULT_ACTION_IDENTIFIER:
        if (navigate) router.push({ pathname: '/task/[id]', params: { id: taskId } });
        break;
    }
  } else if (data?.kind === 'agent') {
    // A message from the server-side Daily: it waits in the chat.
    await refreshInbox();
    if (navigate && actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) router.navigate('/assistant');
    return;
  } else if (data?.kind === 'digest' && navigate && actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    // The morning summary opens the morning plan, where the day can be adjusted at once.
    await markShown('morning');
    router.push('/morning');
  }
  await syncReminders();
}

let subscribed = false;

/** Subscribe as early as possible so background action presses are not missed. */
export function subscribeToNotificationResponses(): void {
  if (subscribed) return;
  subscribed = true;
  Notifications.addNotificationResponseReceivedListener((response) => {
    handleNotificationResponse(response, { navigate: true }).catch((e) =>
      console.warn('[reminders] response failed', e),
    );
  });
}
