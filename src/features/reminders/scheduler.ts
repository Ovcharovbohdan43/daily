import * as Notifications from 'expo-notifications';

import { listWithReminders } from '@/features/tasks/repository';
import { tr } from '@/i18n';
import { MINUTE } from '@/lib/dates';

import { TASK_CATEGORY } from './notifications';
import { OUR_PREFIXES, planFires, WARNING_PREFIX } from './plan';
import { getReminderSettings } from './settings';

export { DIGEST_DAYS, IOS_LIMIT, planFires, WINDOW } from './plan';

/**
 * SLIDING-WINDOW SCHEDULER
 *
 * iOS keeps at most 64 pending local notifications per app and silently drops the rest.
 * The database is the source of truth; iOS only ever holds the nearest fires (see plan.ts).
 * Every sync diffs desired vs. scheduled by identifier, so it is idempotent and cheap.
 */
let running: Promise<void> | null = null;
let rerun = false;

/** Coalesces bursts of calls: at most one sync in flight + one queued. */
export function syncReminders(): Promise<void> {
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        rerun = false;
        await doSync();
      } while (rerun);
    } catch (e) {
      console.warn('[reminders] sync failed', e);
    } finally {
      running = null;
    }
  })();
  return running;
}

const dateTrigger = (date: number): Notifications.NotificationTriggerInput => ({
  type: Notifications.SchedulableTriggerInputTypes.DATE,
  date,
});

async function doSync(): Promise<void> {
  const now = Date.now();
  const [tasks, settings] = await Promise.all([listWithReminders(), getReminderSettings()]);
  const { fires, digests, overflow, overdueNow } = planFires(tasks, now, settings);
  await Notifications.setBadgeCountAsync(overdueNow).catch(() => {});

  const desired = new Map<string, Notifications.NotificationRequestInput>();
  for (const f of fires) {
    desired.set(f.id, {
      identifier: f.id,
      content: {
        title: f.early ? `${tr().notif.earlyPrefix}: ${f.title}` : f.title,
        body: f.body,
        sound: 'default',
        badge: f.badge,
        categoryIdentifier: TASK_CATEGORY,
        // Needs the time-sensitive entitlement (app.json); without it iOS delivers as «active».
        interruptionLevel: f.urgent ? 'timeSensitive' : 'active',
        data: { taskId: f.taskId, fireAt: f.fireAt, dueAt: f.dueAt },
      },
      trigger: dateTrigger(f.fireAt),
    });
  }
  for (const d of digests) {
    desired.set(d.id, {
      identifier: d.id,
      content: { title: d.title, body: d.body, sound: 'default', data: { kind: 'digest' } },
      trigger: dateTrigger(d.fireAt),
    });
  }

  // Window full → ask the user to open the app right after the last scheduled fire,
  // so the queue is refilled even if they never open the app on their own.
  if (overflow && fires.length > 0) {
    const at = fires[fires.length - 1].fireAt + MINUTE;
    const id = `${WARNING_PREFIX}${at}`;
    desired.set(id, {
      identifier: id,
      content: {
        title: tr().notif.refillTitle,
        body: tr().notif.refillBody,
        sound: 'default',
        data: { kind: 'refill' },
      },
      trigger: dateTrigger(at),
    });
  }

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const ours = scheduled.filter((n) => OUR_PREFIXES.some((p) => n.identifier.startsWith(p)));
  const existing = new Set(ours.map((n) => n.identifier));

  for (const n of ours) {
    if (!desired.has(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const [id, req] of desired) {
    if (!existing.has(id)) await Notifications.scheduleNotificationAsync(req);
  }
}
