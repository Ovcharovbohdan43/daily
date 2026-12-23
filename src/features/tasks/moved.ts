import { endOfDay, startOfDay } from '@/lib/dates';

import { nextOccurrence } from './recurrence';
import type { Task } from './types';

type Series = Pick<Task, 'remindAt' | 'snoozeAt' | 'repeatRule'>;

/**
 * PURE. One occurrence of a repeating task that was moved to another time lives in `snoozeAt`, while
 * `remindAt` already holds the NEXT regular time. Such a task has two things pending: the moved one
 * and the rest of the series. (An ordinary snooze keeps `remindAt` on the occurrence it postpones.)
 */
export function hasMovedOccurrence(t: Series, now: number): boolean {
  return t.repeatRule !== 'none' && t.snoozeAt != null && t.remindAt != null && t.remindAt > endOfDay(now).getTime() && t.snoozeAt < t.remindAt;
}

/** The regular time that follows when the pending occurrence is moved away; null for a one-off or the last one. */
export function nextAfterMove(t: Series, now: number): number | null {
  if (t.repeatRule === 'none' || t.remindAt == null) return null;
  // Moving the moved one again: the series is already on its next time.
  if (hasMovedOccurrence(t, now)) return t.remindAt;
  // An occurrence still ahead is the one being moved, so the next one comes after it, not after now.
  return nextOccurrence(t.remindAt, t.repeatRule, Math.max(now, t.remindAt));
}

/** For day lists: a task moved into this day is shown at its moved time, not at its next regular one. */
export function atMovedTime(t: Task, now: number): Task {
  return hasMovedOccurrence(t, now) && t.snoozeAt! >= startOfDay(now).getTime() ? { ...t, remindAt: t.snoozeAt, snoozeAt: null } : t;
}
