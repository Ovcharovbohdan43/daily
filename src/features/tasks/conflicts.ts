import { occurrencesAfter } from './recurrence';
import { moveTime, type MoveTarget } from './move-time';
import type { Task } from './types';
import { MINUTE } from '@/lib/dates';

/** Two reminders closer than this are «at the same time». */
export const CONFLICT_WINDOW_MIN = 30;

export interface TimeConflict {
  task: Task;
  /** The occurrence that clashes (for repeating tasks — not necessarily `task.remindAt`). */
  at: number;
}

/**
 * Open tasks whose reminder (any occurrence of a repeating one) falls within
 * `windowMin` minutes of `at`. The task being edited is skipped. Closest first.
 */
export function findConflicts(
  tasks: readonly Task[],
  at: number,
  { excludeId, windowMin = CONFLICT_WINDOW_MIN }: { excludeId?: string; windowMin?: number } = {},
): TimeConflict[] {
  const win = windowMin * MINUTE;
  const out: TimeConflict[] = [];
  for (const task of tasks) {
    if (task.id === excludeId || task.doneAt != null || task.remindAt == null) continue;
    const [hit] = occurrencesAfter(task.remindAt, task.repeatRule, at - win - 1, 1);
    if (hit != null && hit <= at + win) out.push({ task, at: hit });
  }
  return out.sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at));
}

export interface MoveClash {
  task: Task;
  /** Where the task lands. */
  at: number;
  with: TimeConflict[];
}

/**
 * Group move of overdue tasks (today / tomorrow): which moved tasks land within the window of another
 * task, the other moved ones included. Each clashing pair is reported once.
 */
export function findMoveClashes(moving: readonly Task[], target: Exclude<MoveTarget, 'notime'>, all: readonly Task[], now: number): MoveClash[] {
  const ids = new Set(moving.map((t) => t.id));
  const landed = moving
    .filter((t) => t.remindAt != null)
    .map((t) => ({ ...t, remindAt: moveTime(t.remindAt!, target, now), repeatRule: 'none' as const }));
  const universe = [...all.filter((t) => !ids.has(t.id)), ...landed];
  const seen = new Set<string>();
  const out: MoveClash[] = [];
  for (const t of landed) {
    const hits = findConflicts(universe, t.remindAt, { excludeId: t.id }).filter((c) => {
      const key = [t.id, c.task.id].sort().join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (hits.length) out.push({ task: t, at: t.remindAt, with: hits });
  }
  return out;
}
