import { occurrencesAfter } from '@/features/tasks/recurrence';
import { listWithReminders } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';

/** The nearest upcoming reminder across all open tasks (repeat- and snooze-aware). */
export async function nextReminder(now = Date.now()): Promise<{ task: Task; at: number } | null> {
  const tasks = await listWithReminders();
  let best: { task: Task; at: number } | null = null;
  for (const t of tasks) {
    const candidates: number[] = [];
    if (t.remindAt != null) candidates.push(...occurrencesAfter(t.remindAt, t.repeatRule, now, 1));
    if (t.snoozeAt != null && t.snoozeAt > now) candidates.push(t.snoozeAt);
    for (const at of candidates) if (!best || at < best.at) best = { task: t, at };
  }
  return best;
}
