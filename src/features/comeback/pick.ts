import type { Task } from '@/features/tasks/types';
import { DAY, startOfDay } from '@/lib/dates';

/** This long without opening the app counts as an absence. */
export const AWAY_MS = 2 * DAY;

export function wasAway(lastSeen: number | null, now: number): boolean {
  return lastSeen != null && now - lastSeen >= AWAY_MS;
}

/**
 * PURE. The one thing to show after a break: something doable now, not the oldest debt. Next today,
 * else flagged, else without a time, else the most recent leftover. Null when nothing is open.
 */
export function pickOne(today: readonly Task[], now: number): Task | null {
  const day = startOfDay(now).getTime();
  const best = (list: Task[], by: (t: Task) => number) => list.sort((a, b) => by(a) - by(b))[0];
  return (
    best(today.filter((t) => t.remindAt != null && t.remindAt >= now), (t) => t.remindAt!) ??
    best(today.filter((t) => t.priority > 0), (t) => -(t.remindAt ?? t.createdAt)) ??
    best(today.filter((t) => t.remindAt == null), (t) => -t.createdAt) ??
    best(today.filter((t) => t.remindAt! >= day), (t) => -t.remindAt!) ??
    best([...today], (t) => -(t.remindAt ?? 0)) ??
    null
  );
}
