import { parseLocal, toRepeat, type RawTask } from '@/features/ai/drafts';
import { listLists } from '@/features/lists/repository';
import { createMemory, deleteMemory, getMemory, restoreMemory, searchMemories, updateMemoryText, type Memory } from '@/features/memory/repository';
import { findConflicts } from '@/features/tasks/conflicts';
import { splitRule, withUntil } from '@/features/tasks/recurrence';
import {
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listAllOpen,
  listDone,
  reopenTask,
  rescheduleTask,
  restoreSnapshot,
  restoreTask,
  searchTasks,
  skipOccurrence,
  snapshotTask,
  updateTask,
  type TaskPatch,
  type TaskSnapshot,
} from '@/features/tasks/repository';
import type { RepeatRule, Task } from '@/features/tasks/types';
import { tr } from '@/i18n';
import { addDays, atTime, endOfDay, formatWhen } from '@/lib/dates';

import { occurrencesIn, taskView } from './context';

/** How to take a change back. Plain data, so the chat (with its Undo buttons) survives a restart. */
export type UndoData =
  | { type: 'delete'; id: string }
  | { type: 'restore'; id: string }
  | { type: 'memory_delete'; id: string }
  | { type: 'memory_restore'; id: string }
  | { type: 'memory_text'; id: string; text: string }
  | { type: 'snapshot'; snap: TaskSnapshot; fields?: Required<Pick<TaskPatch, 'title' | 'notes' | 'list' | 'repeatRule' | 'priority'>> & { preRemindMin: number | null } };

/** A change the assistant made, shown in the chat as a card with Undo. */
export interface ChatAction {
  toolUseId: string;
  kind: 'created' | 'updated' | 'completed' | 'skipped' | 'reopened' | 'deleted' | 'remembered' | 'memoryUpdated' | 'forgotten';
  /** What the card is about: a task (default) or a memory; `taskId` then holds the memory id. */
  target?: 'memory';
  taskId: string;
  title: string;
  /** «Завтра, 15:00» or «без времени»; empty when the time did not change. */
  detail: string;
  undo: UndoData;
  undone?: boolean;
}

export async function undoChatAction(a: ChatAction): Promise<void> {
  const u = a.undo;
  if (u.type === 'memory_delete') await deleteMemory(u.id);
  else if (u.type === 'memory_restore') await restoreMemory(u.id);
  else if (u.type === 'memory_text') await updateMemoryText(u.id, u.text);
  else if (u.type === 'delete') await deleteTask(u.id);
  else if (u.type === 'restore') await restoreTask(u.id);
  else {
    if (u.fields) await updateTask(u.snap.id, u.fields);
    await restoreSnapshot(u.snap);
  }
}

export interface ToolOutcome {
  /** JSON text returned to the model. */
  result: string;
  isError?: boolean;
  action?: ChatAction;
}

type Input = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const fail = (message: string): ToolOutcome => ({ result: JSON.stringify({ error: message }), isError: true });
const ok = (value: unknown, action?: ChatAction): ToolOutcome => ({ result: JSON.stringify(value), action });

function whenText(ts: number | null): string {
  return ts == null ? tr().chat.noTime : formatWhen(ts);
}

/** remind_at as given by the model: undefined = not given, null = malformed. */
function readWhen(v: unknown): number | null | undefined {
  if (v == null) return undefined;
  return parseLocal(v);
}

/** «YYYY-MM-DD» → end of that local day; null when malformed. */
function readDay(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 ? endOfDay(d).getTime() : null;
}

async function validList(id: unknown): Promise<string | null> {
  const s = str(id);
  if (!s) return null;
  const lists = await listLists();
  return lists.some((l) => l.id === s) ? s : null;
}

/** Runs one tool call against the local database. Never throws: errors go back to the model. */
export async function runTool(name: string, input: unknown, toolUseId: string): Promise<ToolOutcome> {
  const args = (input && typeof input === 'object' ? input : {}) as Input;
  try {
    switch (name) {
      case 'find_tasks':
        return await findTasks(args);
      case 'create_task':
        return await create(args, toolUseId);
      case 'update_task':
        return await update(args, toolUseId);
      case 'complete_task':
        return await simple(args, toolUseId, 'completed');
      case 'skip_occurrence':
        return await simple(args, toolUseId, 'skipped');
      case 'reopen_task':
        return await simple(args, toolUseId, 'reopened');
      case 'delete_task':
        return await simple(args, toolUseId, 'deleted');
      case 'remember':
        return await remember(args, toolUseId);
      case 'recall':
        return await recall(args);
      case 'update_memory':
        return await updateMemory(args, toolUseId);
      case 'forget':
        return await forget(args, toolUseId);
      default:
        return fail(`unknown tool ${name}`);
    }
  } catch (e) {
    console.warn('[chat] tool failed', name, e);
    return fail(e instanceof Error ? e.message : 'tool failed');
  }
}

async function findTasks(a: Input): Promise<ToolOutcome> {
  const status = a.status === 'done' || a.status === 'all' ? a.status : 'open';
  const query = str(a.query);
  const from = readWhen(a.from);
  const to = readWhen(a.to);
  if (from === null || to === null) return fail('from/to must be YYYY-MM-DDTHH:MM');
  const limit = Math.min(100, Math.max(1, typeof a.limit === 'number' ? Math.round(a.limit) : 30));
  const listId = str(a.list_id);

  const keep = (list: Task[]) =>
    list.filter(
      (t) =>
        (status === 'open' ? t.doneAt == null : status === 'done' ? t.doneAt != null : true) &&
        (!listId || t.list === listId) &&
        (a.repeating_only !== true || t.repeatRule !== 'none'),
    );
  let tasks: Task[];
  /** No task had every word: the results come from the any-word fallback. */
  let loose = false;
  if (query) {
    tasks = keep(await searchTasks(query));
    if (tasks.length === 0) {
      tasks = keep(await searchTasks(query, Date.now(), { anyWord: true }));
      loose = tasks.length > 0;
    }
  } else if (status === 'open') tasks = keep(await listAllOpen());
  else if (status === 'done') tasks = keep(await listDone(200));
  else tasks = keep([...(await listAllOpen()), ...(await listDone(200))]);

  const ranged = from !== undefined || to !== undefined;
  const views = [];
  for (const t of tasks) {
    if (!ranged) {
      views.push(taskView(t));
      continue;
    }
    const occ = occurrencesIn(t, from ?? -Infinity, to ?? Infinity);
    if (occ.length) views.push(taskView(t, t.repeatRule !== 'none' ? occ : undefined));
  }
  return ok({
    count: views.length,
    tasks: views.slice(0, limit),
    truncated: views.length > limit || undefined,
    note: loose && views.length ? 'No task has every word; these match some of them, best first.' : undefined,
  });
}

/**
 * Other open tasks at (or within half an hour of) the new time. The app asks before saving such a
 * time by hand; here the task is already saved, so the note tells the model to say so and offer a move.
 */
async function clashes(at: number | null, selfId: string) {
  if (at == null) return {};
  const found = findConflicts(await listAllOpen(), at, { excludeId: selfId });
  if (found.length === 0) return {};
  return {
    time_conflicts: found.slice(0, 5).map((c) => ({ id: c.task.id, title: c.task.title, when: taskView({ ...c.task, remindAt: c.at }).when })),
    note: 'Another task is already set at or within 30 minutes of this time. Tell the user which one, and offer to move one of them.',
  };
}

async function create(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const title = str(a.title);
  if (!title) return fail('title is required');
  let remindAt = readWhen(a.remind_at);
  if (remindAt === null) return fail('remind_at must be YYYY-MM-DDTHH:MM');
  const repeatRaw = a.repeat as RawTask['repeat'];
  // A repeat needs an anchor.
  if (remindAt === undefined && toRepeat(repeatRaw) !== 'none') remindAt = atTime(addDays(Date.now(), 1), 9).getTime();
  const repeatRule = remindAt == null ? 'none' : toRepeat(repeatRaw, remindAt);
  const pre = typeof a.pre_remind_min === 'number' && a.pre_remind_min > 0 && remindAt != null ? Math.round(a.pre_remind_min) : null;
  const task = await createTask({
    title: title.slice(0, 300),
    notes: str(a.notes)?.slice(0, 2000) ?? '',
    list: (await validList(a.list_id)) ?? 'inbox',
    remindAt: remindAt ?? null,
    repeatRule,
    priority: a.important === true ? 1 : 0,
    preRemindMin: pre,
  });
  return ok(
    { created: taskView(task), ...(await clashes(task.remindAt, task.id)) },
    { toolUseId, kind: 'created', taskId: task.id, title: task.title, detail: whenText(task.remindAt), undo: { type: 'delete', id: task.id } },
  );
}

async function update(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.id);
  const before = id ? await getTask(id) : null;
  if (!before) return fail(`no task with id ${a.id}`);
  const snap = await snapshotTask(before.id);
  if (!snap) return fail(`no task with id ${a.id}`);

  const patch: TaskPatch = {};
  const title = str(a.title);
  if (title) patch.title = title.slice(0, 300);
  if (typeof a.notes === 'string') patch.notes = a.notes.trim().slice(0, 2000);
  if (a.list_id != null) {
    const list = await validList(a.list_id);
    if (!list) return fail(`unknown list_id ${a.list_id}`);
    patch.list = list;
  }
  if (typeof a.important === 'boolean') patch.priority = a.important ? 1 : 0;
  if (typeof a.pre_remind_min === 'number') patch.preRemindMin = a.pre_remind_min > 0 ? Math.round(a.pre_remind_min) : null;

  const at = readWhen(a.remind_at);
  if (at === null) return fail('remind_at must be YYYY-MM-DDTHH:MM');
  const repeatGiven = a.repeat != null;
  /** One occurrence of a series moves; the schedule stays. */
  const occurrenceOnly = a.only_this_occurrence === true && at !== undefined && before.repeatRule !== 'none' && !repeatGiven;

  if (a.clear_reminder === true) {
    patch.remindAt = null;
    patch.repeatRule = 'none';
  } else {
    if (at !== undefined && !occurrenceOnly) patch.remindAt = at;
    let anchor = patch.remindAt ?? before.remindAt;
    let rule: RepeatRule = before.repeatRule;
    if (repeatGiven) {
      if (anchor == null && toRepeat(a.repeat as RawTask['repeat']) !== 'none') anchor = patch.remindAt = atTime(addDays(Date.now(), 1), 9).getTime();
      rule = toRepeat(a.repeat as RawTask['repeat'], anchor);
    }
    const end = str(a.repeat_until);
    if (end) {
      if (splitRule(rule).base === 'none') return fail('repeat_until needs a repeating task');
      if (end === 'never') rule = withUntil(rule, null);
      else {
        const until = readDay(end);
        if (until == null) return fail('repeat_until must be YYYY-MM-DD or "never"');
        if (anchor != null && until < anchor) return fail('repeat_until is before the next occurrence');
        rule = withUntil(rule, until);
      }
    }
    if (rule !== before.repeatRule) patch.repeatRule = rule;
  }

  await updateTask(before.id, patch);
  if (occurrenceOnly) {
    const fresh = await getTask(before.id);
    if (fresh) await rescheduleTask(fresh, at!);
  }
  const after = (await getTask(before.id))!;
  const timeChanged = after.remindAt !== before.remindAt || after.snoozeAt !== before.snoozeAt || after.repeatRule !== before.repeatRule;
  const shown = occurrenceOnly ? at! : after.remindAt;
  return ok(
    {
      updated: taskView(after),
      moved_occurrence_to: occurrenceOnly ? taskView({ ...after, remindAt: at! }).when : undefined,
      ...(timeChanged ? await clashes(shown, after.id) : {}),
    },
    {
      toolUseId,
      kind: 'updated',
      taskId: after.id,
      title: after.title,
      detail: timeChanged ? whenText(shown) : '',
      undo: {
        type: 'snapshot',
        snap,
        fields: {
          title: before.title,
          notes: before.notes,
          list: before.list,
          repeatRule: before.repeatRule,
          priority: before.priority,
          preRemindMin: before.preRemindMin,
        },
      },
    },
  );
}

async function simple(a: Input, toolUseId: string, kind: 'completed' | 'skipped' | 'reopened' | 'deleted'): Promise<ToolOutcome> {
  const id = str(a.id);
  const task = id ? await getTask(id) : null;
  if (!task) return fail(`no task with id ${a.id}`);
  if (kind === 'skipped' && (task.repeatRule === 'none' || task.remindAt == null)) return fail('skip_occurrence is only for repeating tasks; use update_task to move a one-off task');
  const snap = await snapshotTask(task.id);
  if (kind === 'completed') await completeTask(task.id);
  else if (kind === 'skipped') await skipOccurrence(task.id);
  else if (kind === 'reopened') await reopenTask(task.id);
  else await deleteTask(task.id);
  const after = kind === 'deleted' ? null : await getTask(task.id);
  const repeating = (kind === 'completed' || kind === 'skipped') && task.repeatRule !== 'none';
  const next = repeating && after && after.doneAt == null ? after.remindAt : null;
  return ok(
    {
      ok: true,
      task: after ? taskView(after) : { id: task.id, title: task.title, deleted: true },
      next_occurrence: next != null ? whenText(next) : undefined,
      series_ended: repeating && after?.doneAt != null ? true : undefined,
    },
    {
      toolUseId,
      kind,
      taskId: task.id,
      title: task.title,
      detail: next != null ? whenText(next) : repeating ? tr().task.seriesEnded : '',
      undo: kind === 'deleted' || !snap ? { type: 'restore', id: task.id } : { type: 'snapshot', snap },
    },
  );
}

// ---------- memory ----------

/** «2026-12-11»: when a fact was saved or last changed, so the model can tell old from new. */
function day(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const memoryView = (m: Memory) => ({ id: m.id, text: m.text, saved: day(m.updatedAt) });
const short = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}...` : text);

/** How many older facts like the new one remember reports, so the model can drop a replaced one. */
const SIMILAR = 3;

async function remember(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const text = str(a.text);
  if (!text) return fail('text is required');
  // Searched before saving, so the new fact is not among them. Saves the model a recall round.
  const similar = await searchMemories(text, SIMILAR);
  const m = await createMemory(text);
  return ok(
    { remembered: memoryView(m), similar: similar.length ? similar.map(memoryView) : undefined },
    { toolUseId, kind: 'remembered', target: 'memory', taskId: m.id, title: short(m.text), detail: '', undo: { type: 'memory_delete', id: m.id } },
  );
}

async function recall(a: Input): Promise<ToolOutcome> {
  const query = typeof a.query === 'string' ? a.query : '';
  const limit = Math.min(30, Math.max(1, typeof a.limit === 'number' ? Math.round(a.limit) : 10));
  const found = await searchMemories(query, limit);
  return ok({ count: found.length, memories: found.map(memoryView) });
}

async function updateMemory(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.id);
  const before = id ? await getMemory(id) : null;
  if (!before) return fail(`no memory with id ${a.id}`);
  const text = str(a.text);
  if (!text) return fail('text is required');
  await updateMemoryText(before.id, text);
  const after = (await getMemory(before.id))!;
  return ok(
    { updated: memoryView(after) },
    {
      toolUseId,
      kind: 'memoryUpdated',
      target: 'memory',
      taskId: after.id,
      title: short(after.text),
      detail: '',
      undo: { type: 'memory_text', id: before.id, text: before.text },
    },
  );
}

async function forget(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.id);
  const m = id ? await getMemory(id) : null;
  if (!m) return fail(`no memory with id ${a.id}`);
  await deleteMemory(m.id);
  return ok(
    { ok: true, forgotten: m.id },
    { toolUseId, kind: 'forgotten', target: 'memory', taskId: m.id, title: short(m.text), detail: '', undo: { type: 'memory_restore', id: m.id } },
  );
}
