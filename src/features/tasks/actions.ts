import { tr } from '@/i18n';
import { showToast } from '@/lib/toast';
import { formatWhen } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';
import { maybeAskReview } from '@/features/review/ask';


import { completeTask, deleteTask, getTask, moveTasks, reopenTask, restoreSnapshot, skipOccurrence, snapshotTask, snoozeTask, type MoveTarget } from './repository';
import { confirmMove } from './ask';
import type { Task } from './types';

/**
 * User-facing actions = repository call + «Отменить» toast.
 * Screens use these instead of raw repository calls so every destructive tap is reversible.
 */
async function withUndo(id: string, run: () => Promise<void>, message: (after: Awaited<ReturnType<typeof getTask>>) => string) {
  const before = await snapshotTask(id);
  await run();
  const after = await getTask(id);
  showToast(message(after), before ? () => restoreSnapshot(before) : undefined);
}

export async function completeWithUndo(id: string) {
  await withUndo(
    id,
    () => completeTask(id),
    (after) => (after && after.doneAt == null && after.remindAt ? tr().toast.doneNext(formatWhen(after.remindAt)) : tr().toast.done),
  );
  void maybeAskReview();
}

/** Repeating task: skip the current occurrence (no completion recorded). */
export function skipWithUndo(id: string) {
  return withUndo(
    id,
    async () => {
      await skipOccurrence(id);
    },
    (after) => (after && after.doneAt == null && after.remindAt ? tr().task.skipped(formatWhen(after.remindAt)) : tr().task.seriesEnded),
  );
}

export function reopenWithUndo(id: string) {
  return withUndo(id, () => reopenTask(id), () => tr().toast.reopened);
}

export function snoozeWithUndo(id: string, until: number) {
  return withUndo(id, () => snoozeTask(id, until), () => tr().toast.snoozed(formatWhen(until)));
}

export function deleteWithUndo(id: string) {
  return withUndo(id, () => deleteTask(id), () => tr().toast.deleted);
}

/** «Сегодня» / «Завтра» on a task that was not done in time. */
export async function moveWithUndo(task: Task, target: 'today' | 'tomorrow') {
  if (!(await confirmMove([task], target))) return;
  await withUndo(task.id, () => moveTasks([task], target), () => tr().triage.done(1));
}

/** «Убрать»: the task goes away; a repeating one only skips the missed time. */
export const dropWithUndo = (task: Task) => (task.repeatRule === 'none' ? deleteWithUndo(task.id) : skipWithUndo(task.id));

/** «Перенести» for a group of overdue tasks: one sheet, one transaction, one undo. */
export function askMoveOverdue(tasks: Task[]) {
  const t = tr();
  if (tasks.length === 0) return;
  const targets: MoveTarget[] = ['today', 'tomorrow', 'notime'];
  const options = [t.triage.today, t.triage.tomorrow, t.triage.noTime, t.common.cancel];
  showActionSheet(
    { title: t.triage.title(tasks.length), options, cancelButtonIndex: options.length - 1 },
    async (i) => {
      const target = targets[i];
      if (!target) return;
      if (!(await confirmMove(tasks, target))) return;
      const before = (await Promise.all(tasks.map((x) => snapshotTask(x.id)))).filter((s) => s != null);
      await moveTasks(tasks, target);
      showToast(tr().triage.done(tasks.length), async () => {
        for (const s of before) await restoreSnapshot(s);
      });
    },
  );
}
