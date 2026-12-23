import { db } from '@/db/client';
import { startOfDay } from '@/lib/dates';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';

import type { Change } from '@/features/planner/schedule';

import { overdueCutoff } from './lateness';
import { atMovedTime, hasMovedOccurrence, nextAfterMove } from './moved';
import { moveTime, type MoveTarget } from './move-time';
import { nextOccurrence } from './recurrence';
import { matchCount, matchesQuery, taskHaystack } from './search';
import { rowToTask, type RepeatRule, type Task, type TaskList, type TaskRow } from './types';

const ALIVE = 'deleted_at IS NULL';

/** Columns for list screens: the task plus checklist/attachment counts. */
const WITH_COUNTS = `tasks.*,
  (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = tasks.id) AS checklist_total,
  (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = tasks.id AND c.done = 1) AS checklist_done,
  (SELECT COUNT(*) FROM attachments a WHERE a.task_id = tasks.id) AS attachment_count,
  (SELECT name FROM lists l WHERE l.id = tasks.list) AS list_name,
  (SELECT color FROM lists l WHERE l.id = tasks.list) AS list_color`;

export interface NewTask {
  title: string;
  notes?: string;
  list?: TaskList;
  remindAt?: number | null;
  repeatRule?: RepeatRule;
  preRemindMin?: number | null;
  priority?: number;
  nagMin?: number | null;
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'notes' | 'list' | 'remindAt' | 'repeatRule' | 'priority' | 'preRemindMin' | 'nagMin'>>;

export async function createTask(input: NewTask): Promise<Task> {
  const now = Date.now();
  const id = newId();
  await db.runAsync(
    `INSERT INTO tasks (id, title, notes, list, remind_at, repeat_rule, pre_remind_min, nag_min, priority, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.title.trim(),
    input.notes ?? '',
    input.list ?? 'inbox',
    input.remindAt ?? null,
    input.repeatRule ?? 'none',
    input.preRemindMin ?? null,
    input.nagMin ?? null,
    input.priority ?? 0,
    now,
    now,
  );
  emit('tasks:changed');
  return (await getTask(id))!;
}

export async function getTask(id: string): Promise<Task | null> {
  const row = await db.getFirstAsync<TaskRow>(`SELECT ${WITH_COUNTS} FROM tasks WHERE id = ? AND ${ALIVE}`, id);
  return row ? rowToTask(row) : null;
}

const COLUMN: Record<keyof TaskPatch, string> = {
  title: 'title',
  notes: 'notes',
  list: 'list',
  remindAt: 'remind_at',
  repeatRule: 'repeat_rule',
  priority: 'priority',
  preRemindMin: 'pre_remind_min',
  nagMin: 'nag_min',
};

export async function updateTask(id: string, patch: TaskPatch): Promise<void> {
  const keys = Object.keys(patch) as (keyof TaskPatch)[];
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${COLUMN[k]} = ?`);
  const values = keys.map((k) => (patch[k] ?? null) as string | number | null);
  // Changing the time cancels any pending snooze — the user set a new explicit time.
  const clearSnooze = 'remindAt' in patch ? ', snooze_at = NULL' : '';
  await db.runAsync(
    `UPDATE tasks SET ${sets.join(', ')}${clearSnooze}, updated_at = ? WHERE id = ?`,
    ...values,
    Date.now(),
    id,
  );
  emit('tasks:changed');
}

/**
 * Done: a one-off task is completed; a repeating task jumps to its next occurrence
 * (so «каждый год» никогда не теряется).
 */
export async function completeTask(id: string, occurrence?: number): Promise<void> {
  const task = await getTask(id);
  if (!task) return;
  const now = Date.now();
  if (hasMovedOccurrence(task, now) && (occurrence == null || occurrence === task.snoozeAt)) {
    // One moved occurrence is done; the series already stands on its next time.
    await db.runAsync('UPDATE tasks SET snooze_at = NULL, updated_at = ? WHERE id = ?', now, id);
  } else if (task.repeatRule !== 'none' && task.remindAt != null) {
    // Skip past the occurrence being completed (now, the current anchor, or an explicit one).
    const after = Math.max(now, task.remindAt, occurrence ?? 0);
    const next = nextOccurrence(task.remindAt, task.repeatRule, after);
    if (next == null) {
      // The series has reached its end date: this was the last time, the task is done.
      await db.runAsync('UPDATE tasks SET done_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', now, now, id);
    } else {
      await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', next, now, id);
    }
  } else {
    await db.runAsync('UPDATE tasks SET done_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', now, now, id);
  }
  // History for statistics (repeating tasks never get done_at, so this is the only record).
  await db.runAsync('INSERT INTO completions (id, task_id, done_at) VALUES (?, ?, ?)', newId(), id, now);
  emit('tasks:changed');
}

/**
 * «Пропустить этот раз»: a repeating task jumps to its next occurrence WITHOUT a completion record
 * (statistics stay honest). Returns the next time, or null when that was the last one (then it is closed).
 */
export async function skipOccurrence(id: string, now = Date.now()): Promise<number | null> {
  const task = await getTask(id);
  if (!task || task.repeatRule === 'none' || task.remindAt == null) return null;
  const next = nextAfterMove(task, now);
  if (next == null) await db.runAsync('UPDATE tasks SET done_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', now, now, id);
  else await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', next, now, id);
  emit('tasks:changed');
  return next;
}

export async function reopenTask(id: string): Promise<void> {
  await db.runAsync('UPDATE tasks SET done_at = NULL, updated_at = ? WHERE id = ?', Date.now(), id);
  await db.runAsync(
    'DELETE FROM completions WHERE id = (SELECT id FROM completions WHERE task_id = ? ORDER BY done_at DESC LIMIT 1)',
    id,
  );
  emit('tasks:changed');
}

/** Snooze: one-off tasks move their time; repeating tasks get an extra one-off fire. */
export async function snoozeTask(id: string, until: number): Promise<void> {
  const task = await getTask(id);
  if (!task) return;
  const now = Date.now();
  if (task.repeatRule === 'none') {
    await db.runAsync(
      'UPDATE tasks SET remind_at = ?, snooze_at = NULL, done_at = NULL, updated_at = ? WHERE id = ?',
      until,
      now,
      id,
    );
  } else {
    await db.runAsync('UPDATE tasks SET snooze_at = ?, updated_at = ? WHERE id = ?', until, now, id);
  }
  emit('tasks:changed');
}

/** Soft delete (kept for future sync); hidden everywhere. */
export async function deleteTask(id: string): Promise<void> {
  const now = Date.now();
  await db.runAsync('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, id);
  emit('tasks:changed');
}

export async function restoreTask(id: string): Promise<void> {
  await db.runAsync('UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?', Date.now(), id);
  emit('tasks:changed');
}

// ---------- Queries ----------

async function query(sql: string, ...params: (string | number)[]): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(sql, params);
  return rows.map(rowToTask);
}

/** Overdue + today + tasks without a time (inbox), open only. */
export async function listToday(endOfToday: number): Promise<Task[]> {
  const rows = await query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL
       AND (remind_at IS NULL OR remind_at <= ? OR (snooze_at >= ? AND snooze_at <= ?))
     ORDER BY priority DESC, remind_at IS NULL, remind_at, created_at`,
    endOfToday,
    startOfDay(endOfToday).getTime(),
    endOfToday,
  );
  // A repeating task moved to today comes with its moved time; one only snoozed early stays out.
  const tasks = rows.map((t) => atMovedTime(t, endOfToday)).filter((t) => t.remindAt == null || t.remindAt <= endOfToday);
  // Moved ones take their place among the times (the sort is stable, so the rest keeps its order).
  return tasks.sort((a, b) => b.priority - a.priority || Number(a.remindAt == null) - Number(b.remindAt == null) || (a.remindAt ?? 0) - (b.remindAt ?? 0));
}

export function listUpcoming(endOfToday: number): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL AND remind_at > ?
     ORDER BY remind_at`,
    endOfToday,
  );
}

export function listAllOpen(): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL
     ORDER BY priority DESC, remind_at IS NULL, remind_at, created_at DESC`,
  );
}

export function listDone(limit = 50): Promise<Task[]> {
  return query(`SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NOT NULL ORDER BY done_at DESC LIMIT ?`, limit);
}

/** Everything the reminder engine needs to consider. */
export function listWithReminders(): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL
       AND (remind_at IS NOT NULL OR snooze_at IS NOT NULL)`,
  );
}

/**
 * Search in title + notes. SQLite LIKE is case-insensitive only for ASCII,
 * so Cyrillic matching is done in JS (a personal diary stays well within memory).
 */
/**
 * Search over every task (any year, done included): title, notes, list, checklist and the date
 * in several spellings. Filtering is in JS because SQLite LOWER() does not handle Cyrillic.
 * Order: upcoming first (soonest on top), then without time, then overdue, then done.
 */
export async function searchTasks(q: string, now = Date.now(), { anyWord = false }: { anyWord?: boolean } = {}): Promise<Task[]> {
  if (!q.trim()) return [];
  if (anyWord) return searchTasksAnyWord(q);
  const all = await query(`SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE}`);
  const items = await db.getAllAsync<{ task_id: string; text: string }>('SELECT task_id, text FROM checklist_items');
  const checklists = new Map<string, string[]>();
  for (const i of items) checklists.set(i.task_id, [...(checklists.get(i.task_id) ?? []), i.text]);
  const rank = (t: Task) => (t.doneAt != null ? 3 : t.remindAt == null ? 1 : t.remindAt < now ? 2 : 0);
  return all
    .filter((t) => matchesQuery(taskHaystack(t, checklists.get(t.id)), q))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? (b.remindAt ?? 0) - (a.remindAt ?? 0) : (a.remindAt ?? 0) - (b.remindAt ?? 0)))
    .slice(0, 200);
}

/**
 * The assistant's fallback when no task has every word: tasks with any word of the query (by stem),
 * most matched words first, then open before done, newest first.
 */
async function searchTasksAnyWord(q: string): Promise<Task[]> {
  const all = await query(`SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE}`);
  const items = await db.getAllAsync<{ task_id: string; text: string }>('SELECT task_id, text FROM checklist_items');
  const checklists = new Map<string, string[]>();
  for (const i of items) checklists.set(i.task_id, [...(checklists.get(i.task_id) ?? []), i.text]);
  return all
    .map((t) => ({ t, n: matchCount(taskHaystack(t, checklists.get(t.id)), q) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || Number(a.t.doneAt != null) - Number(b.t.doneAt != null) || b.t.createdAt - a.t.createdAt)
    .slice(0, 200)
    .map((x) => x.t);
}

// ---------- Undo support ----------

export interface TaskSnapshot {
  id: string;
  remindAt: number | null;
  snoozeAt: number | null;
  doneAt: number | null;
  deletedAt: number | null;
  takenAt: number;
}

/** Captures the fields that complete / snooze / delete can change. */
export async function snapshotTask(id: string): Promise<TaskSnapshot | null> {
  const row = await db.getFirstAsync<{ remind_at: number | null; snooze_at: number | null; done_at: number | null; deleted_at: number | null }>(
    'SELECT remind_at, snooze_at, done_at, deleted_at FROM tasks WHERE id = ?',
    id,
  );
  return row
    ? { id, remindAt: row.remind_at, snoozeAt: row.snooze_at, doneAt: row.done_at, deletedAt: row.deleted_at, takenAt: Date.now() }
    : null;
}

export async function restoreSnapshot(s: TaskSnapshot): Promise<void> {
  await db.runAsync(
    'UPDATE tasks SET remind_at = ?, snooze_at = ?, done_at = ?, deleted_at = ?, updated_at = ? WHERE id = ?',
    s.remindAt,
    s.snoozeAt,
    s.doneAt,
    s.deletedAt,
    Date.now(),
    s.id,
  );
  // Undo also removes any completion recorded after the snapshot.
  await db.runAsync('DELETE FROM completions WHERE task_id = ? AND done_at >= ?', s.id, s.takenAt);
  emit('tasks:changed');
}

/** Open tasks of one list. */
export function listByList(listId: string): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL AND list = ?
     ORDER BY priority DESC, remind_at IS NULL, remind_at, created_at DESC`,
    listId,
  );
}

export function listImportant(): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL AND priority > 0
     ORDER BY remind_at IS NULL, remind_at, created_at DESC`,
  );
}

/** Red ones only: a task whose time has just come is not overdue yet (lateness.ts). */
export function listOverdue(now: number): Promise<Task[]> {
  return query(
    `SELECT ${WITH_COUNTS} FROM tasks WHERE ${ALIVE} AND done_at IS NULL AND remind_at IS NOT NULL AND remind_at < ?
     ORDER BY remind_at`,
    overdueCutoff(now),
  );
}

/** Counts for the smart cards on the «Все» tab. */
export async function smartCounts(now: number, endOfToday: number): Promise<{ today: number; important: number; overdue: number; all: number; done: number }> {
  const row = await db.getFirstAsync<{ today: number; important: number; overdue: number; all_open: number; done: number }>(
    `SELECT
       SUM(CASE WHEN done_at IS NULL AND (remind_at IS NULL OR remind_at <= ?) THEN 1 ELSE 0 END) AS today,
       SUM(CASE WHEN done_at IS NULL AND priority > 0 THEN 1 ELSE 0 END) AS important,
       SUM(CASE WHEN done_at IS NULL AND remind_at IS NOT NULL AND remind_at < ? THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN done_at IS NULL THEN 1 ELSE 0 END) AS all_open,
       SUM(CASE WHEN done_at IS NOT NULL THEN 1 ELSE 0 END) AS done
     FROM tasks WHERE ${ALIVE}`,
    endOfToday,
    overdueCutoff(now),
  );
  return {
    today: row?.today ?? 0,
    important: row?.important ?? 0,
    overdue: row?.overdue ?? 0,
    all: row?.all_open ?? 0,
    done: row?.done ?? 0,
  };
}

export { moveTime, type MoveTarget } from './move-time';

/**
 * Bulk move of overdue tasks in one transaction.
 * One-off: the time itself moves. Repeating: the missed occurrence is skipped and,
 * for today/tomorrow, a one-off snooze fire is added, so the series keeps its schedule.
 */
export async function moveTasks(tasks: Task[], target: MoveTarget, now = Date.now()): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of tasks) {
      // Lists show a moved occurrence at its own time; the series is read from the database.
      const saved = await getTask(t.id);
      if (t.remindAt == null || !saved) continue;
      const at = target === 'notime' ? null : moveTime(t.remindAt, target, now);
      const next = nextAfterMove(saved, now);
      if (next == null) {
        // One-off, or a series with nothing left: the time itself moves.
        await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ?', at, now, t.id);
      } else {
        await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = ?, updated_at = ? WHERE id = ?', next, at, now, t.id);
      }
    }
  });
  emit('tasks:changed');
}

/**
 * Sets the times of a plan in one transaction. A task that changed since the plan was shown is
 * skipped. Returns what was applied.
 */
export async function applyTimes(changes: readonly Change[]): Promise<Change[]> {
  const done: Change[] = [];
  await db.withTransactionAsync(async () => {
    for (const c of changes) {
      const r = await db.runAsync(
        `UPDATE tasks SET remind_at = ?, snooze_at = NULL, updated_at = ? WHERE id = ? AND remind_at IS ? AND done_at IS NULL AND ${ALIVE}`,
        c.to,
        Date.now(),
        c.id,
        c.from.remindAt,
      );
      if (r.changes > 0) done.push(c);
    }
  });
  emit('tasks:changed');
  return done;
}

/** Takes a plan back: only tasks still open and still at the time the plan gave them. */
export async function revertTimes(changes: readonly Change[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const c of changes) {
      await db.runAsync(
        `UPDATE tasks SET remind_at = ?, snooze_at = ?, updated_at = ? WHERE id = ? AND remind_at IS ? AND done_at IS NULL AND ${ALIVE}`,
        c.from.remindAt,
        c.from.snoozeAt,
        Date.now(),
        c.id,
        c.to,
      );
    }
  });
  emit('tasks:changed');
}

/**
 * Tasks completed today, newest first. Repeating tasks never get done_at (they jump to the
 * next occurrence), so the completion time is taken from the history table instead.
 */
export async function listDoneToday(now = Date.now()): Promise<Task[]> {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const rows = await db.getAllAsync<TaskRow & { completed_at: number }>(
    `SELECT ${WITH_COUNTS}, MAX(c.done_at) AS completed_at
       FROM completions c JOIN tasks ON tasks.id = c.task_id
      WHERE c.done_at >= ? AND tasks.${ALIVE}
      GROUP BY tasks.id
      ORDER BY completed_at DESC`,
    from.getTime(),
  );
  return rows.map((r) => ({ ...rowToTask(r), doneAt: r.done_at ?? r.completed_at }));
}

export interface Completion {
  taskId: string;
  title: string;
  list: string;
  doneAt: number;
}

/** Every completion in [from, to), oldest first; a repeating task appears once per occurrence done. */
export async function listCompletions(from: number, to: number, limit = 500): Promise<Completion[]> {
  const rows = await db.getAllAsync<{ task_id: string; title: string; list: string; done_at: number }>(
    `SELECT c.task_id, tasks.title, tasks.list, c.done_at
       FROM completions c JOIN tasks ON tasks.id = c.task_id
      WHERE c.done_at >= ? AND c.done_at < ? AND tasks.${ALIVE}
      ORDER BY c.done_at
      LIMIT ?`,
    from,
    to,
    limit,
  );
  return rows.map((r) => ({ taskId: r.task_id, title: r.title, list: r.list, doneAt: r.done_at }));
}

const UNFINISHED = `${ALIVE} AND done_at IS NULL AND remind_at IS NOT NULL AND remind_at < ?
  AND (snooze_at IS NULL OR snooze_at <= ?)`;

/** Open tasks whose time has already passed (today or earlier) and that are not snoozed: the evening review asks about them. */
export function listUnfinished(now = Date.now()): Promise<Task[]> {
  return query(`SELECT ${WITH_COUNTS} FROM tasks WHERE ${UNFINISHED} ORDER BY remind_at`, now, now);
}

export async function countUnfinished(now = Date.now()): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM tasks WHERE ${UNFINISHED}`, now, now);
  return row?.n ?? 0;
}

/**
 * Moves one task to an exact time. One-off: the time itself moves. Repeating: the pending
 * occurrence is skipped and a one-off fire is added at `at`, so the series keeps its schedule.
 */
export async function rescheduleTask(task: Task, at: number, now = Date.now()): Promise<void> {
  const saved = await getTask(task.id);
  if (!saved) return;
  const next = nextAfterMove(saved, now);
  if (next == null) {
    await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = NULL, done_at = NULL, updated_at = ? WHERE id = ?', at, now, task.id);
  } else {
    await db.runAsync('UPDATE tasks SET remind_at = ?, snooze_at = ?, updated_at = ? WHERE id = ?', next, next === at ? null : at, now, task.id);
  }
  emit('tasks:changed');
}
