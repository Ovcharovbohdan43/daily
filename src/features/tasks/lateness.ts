import { HOUR, startOfDay } from '@/lib/dates';

/** How long a task whose time has come stays yellow before it counts as «Не успел». */
export const GRACE_MS = 3 * HOUR;

/** Tasks due before this moment are overdue: over GRACE_MS late, or left from an earlier day. */
export function overdueCutoff(now: number): number {
  return Math.max(now - GRACE_MS, startOfDay(now).getTime());
}

/**
 * PURE. 'late': the time has come and the task is not ticked off yet (yellow);
 * 'overdue': that was hours ago, or on an earlier day (a neutral grey «Не успел»); null: still ahead, or no time.
 */
export function lateness(remindAt: number | null | undefined, now: number): 'late' | 'overdue' | null {
  if (remindAt == null || remindAt >= now) return null;
  return remindAt < overdueCutoff(now) ? 'overdue' : 'late';
}

/** Theme colour of each state. A task not done in time is never red: it is not an alarm. */
export const LATE_COLOR = { late: 'warning', overdue: 'textSecondary' } as const;
