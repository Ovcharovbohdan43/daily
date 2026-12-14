import { occurrencesAfter } from '@/features/tasks/recurrence';
import { preRemindLabel, type Task } from '@/features/tasks/types';
import { tr } from '@/i18n';
import { addDays, atTime, formatTime, formatWhen, MINUTE, startOfDay } from '@/lib/dates';

import type { ReminderSettings } from './settings';

/**
 * PURE planning: which notifications should exist right now. No native imports,
 * so it is unit-testable on a computer. Budget: 56 task fires + 7 digests + 1 refill warning = 64.
 */
export const WINDOW = 56;
export const DIGEST_DAYS = 7;
/** «Не отстану»: how many follow-ups after a missed reminder. */
export const NAG_COUNT = 6;
export const IOS_LIMIT = 64;
export const REMINDER_PREFIX = 'r_';
export const WARNING_PREFIX = 'w_';
export const DIGEST_PREFIX = 'd_';
export const OUR_PREFIXES = [REMINDER_PREFIX, WARNING_PREFIX, DIGEST_PREFIX];

export interface PlannedFire {
  id: string;
  taskId: string;
  fireAt: number;
  /** The real due time (differs from fireAt for early reminders). */
  dueAt: number;
  early: boolean;
  /** Time Sensitive (breaks through Focus): the due-time fire and nags, when the setting is on. */
  urgent: boolean;
  title: string;
  body: string;
  /** App-icon badge after this fire: tasks overdue by then. */
  badge: number;
}

export interface PlannedDigest {
  id: string;
  fireAt: number;
  title: string;
  body: string;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Pure: which notifications should exist right now. Exported for diagnostics/tests. */
export function planFires(
  tasks: Task[],
  now: number,
  settings: ReminderSettings,
): { fires: PlannedFire[]; digests: PlannedDigest[]; overflow: boolean; overdueNow: number } {
  const all: PlannedFire[] = [];
  const dueByDay = new Map<number, { at: number; title: string }[]>();
  const digestHorizon = addDays(startOfDay(now), DIGEST_DAYS + 1).getTime();

  for (const t of tasks) {
    const due = new Set<number>();
    if (t.remindAt != null) {
      // Look a little past «now» so an early reminder for a near occurrence is not lost.
      for (const ts of occurrencesAfter(t.remindAt, t.repeatRule, now, WINDOW + 1)) due.add(ts);
    }
    if (t.snoozeAt != null && t.snoozeAt > now) due.add(t.snoozeAt);

    const notes = t.notes.trim() ? t.notes.trim().slice(0, 150) : '';
    for (const dueAt of due) {
      const body = notes || tr().notif.reminder;
      all.push({
        id: `${REMINDER_PREFIX}${t.id}_${dueAt}_${hash(t.title + '|' + body)}`,
        taskId: t.id,
        fireAt: dueAt,
        dueAt,
        early: false,
        urgent: false,
        badge: 0,
        title: t.priority > 0 ? `${tr().notif.importantPrefix}: ${t.title}` : t.title,
        body,
      });
      if (dueAt < digestHorizon && dueAt !== t.snoozeAt) {
        const day = startOfDay(dueAt).getTime();
        if (!dueByDay.has(day)) dueByDay.set(day, []);
        dueByDay.get(day)!.push({ at: dueAt, title: t.title });
      }
    }
    // Early reminder for every regular occurrence (not for snoozes).
    if (t.preRemindMin && t.remindAt != null) {
      for (const dueAt of due) {
        if (dueAt === t.snoozeAt) continue;
        const fireAt = dueAt - t.preRemindMin * MINUTE;
        if (fireAt <= now) continue;
        const body = tr().notif.early(preRemindLabel(t.preRemindMin), formatWhen(dueAt, fireAt));
        all.push({
          id: `${REMINDER_PREFIX}${t.id}_${fireAt}_${hash('pre|' + t.title + '|' + body)}`,
          taskId: t.id,
          fireAt,
          dueAt,
          early: true,
          urgent: false,
          badge: 0,
          title: t.title,
          body,
        });
      }
    }
  }
  // «Не отстану»: follow-ups after each due time, also for times that just passed (the task is still open).
  for (const t of tasks) {
    if (!t.nagMin || t.nagMin <= 0) continue;
    const step = t.nagMin * MINUTE;
    const since = now - step * NAG_COUNT;
    const bases = new Set<number>();
    if (t.remindAt != null) for (const ts of occurrencesAfter(t.remindAt, t.repeatRule, since, NAG_COUNT + 2)) bases.add(ts);
    if (t.snoozeAt != null) {
      // A snooze answers every earlier occurrence: stop nagging about those.
      for (const b of bases) if (b < t.snoozeAt) bases.delete(b);
      if (t.snoozeAt > since) bases.add(t.snoozeAt);
    }
    const title = t.priority > 0 ? `${tr().notif.importantPrefix}: ${t.title}` : t.title;
    for (const base of bases) {
      for (let k = 1; k <= NAG_COUNT; k++) {
        const fireAt = base + k * step;
        if (fireAt <= now) continue;
        const body = tr().notif.nag(formatTime(base));
        all.push({
          id: `${REMINDER_PREFIX}${t.id}_${fireAt}_${hash('nag|' + title + '|' + body)}`,
          taskId: t.id,
          fireAt,
          dueAt: base,
          early: false,
          urgent: false,
          badge: 0,
          title,
          body,
        });
      }
    }
  }
  all.sort((a, b) => a.fireAt - b.fireAt);

  // Badge = open tasks already overdue + tasks whose due fire has passed by that moment.
  const counted = new Set<string>();
  for (const t of tasks) if (t.remindAt != null && t.remindAt <= now) counted.add(t.id);
  const overdueNow = counted.size;
  for (const f of all) {
    if (!f.early) counted.add(f.taskId);
    f.badge = counted.size;
  }

  // Morning digest for each of the next days that has something planned.
  const digests: PlannedDigest[] = [];
  if (settings.digestEnabled) {
    for (let i = 0; i <= DIGEST_DAYS; i++) {
      const fireAt = atTime(addDays(now, i), settings.digestHour, settings.digestMinute).getTime();
      if (fireAt <= now) continue;
      const items = (dueByDay.get(startOfDay(fireAt).getTime()) ?? []).sort((a, b) => a.at - b.at);
      if (items.length === 0) continue;
      const n = items.length;
      const title = tr().notif.digestTitle(n);
      const shown = items.slice(0, 4).map((x) => `${formatTime(x.at)} ${x.title}`);
      const body = shown.join('\n') + (n > 4 ? `\n${tr().notif.digestMore(n - 4)}` : '');
      digests.push({ id: `${DIGEST_PREFIX}${fireAt}_${hash(title + body)}`, fireAt, title, body });
      if (digests.length >= DIGEST_DAYS) break;
    }
  }

  // The level is part of the id, so switching the setting reschedules what iOS already holds.
  const urgent = settings.timeSensitive !== false;
  for (const f of all) {
    f.urgent = urgent && !f.early;
    f.id = `${f.id}_${f.badge}${f.urgent ? '_u' : ''}`;
  }
  return { fires: all.slice(0, WINDOW), digests, overflow: all.length > WINDOW, overdueNow };
}
