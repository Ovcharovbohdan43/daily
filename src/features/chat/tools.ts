import { parseLocal, toRepeat, type RawTask } from '@/features/ai/drafts';
import { saveNoteAndNotify, getNote, notesBetween } from '@/features/journal/repository';
import { loadMeetings, readCalendarState } from '@/features/calendar/calendar';
import { createList, deleteList, INBOX_ID, LIST_COLORS, LIST_ICONS, listByIdTasks, listLists, restoreList, updateList, type List } from '@/features/lists/repository';
import { createMemory, deleteMemory, getMemory, restoreMemory, searchMemories, updateMemoryText, type Memory } from '@/features/memory/repository';
import {
  addChecklistItems,
  deleteChecklistItem,
  deleteChecklistItems,
  getChecklistItems,
  listChecklist,
  restoreChecklistItems,
  setChecklistItemsDone,
} from '@/features/tasks/checklist';
import { findConflicts } from '@/features/tasks/conflicts';
import { splitRule, withUntil } from '@/features/tasks/recurrence';
import {
  applyTimes,
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listAllOpen,
  listCompletions,
  listDone,
  reopenTask,
  rescheduleTask,
  restoreSnapshot,
  restoreTask,
  revertTimes,
  searchTasks,
  skipOccurrence,
  snapshotTask,
  updateTask,
  type TaskPatch,
  type TaskSnapshot,
} from '@/features/tasks/repository';
import type { ChecklistItem, RepeatRule, Task } from '@/features/tasks/types';
import { dayWindow, freeWindows, planDay, taskBusy, type Change } from '@/features/planner/schedule';
import { cleanItems, createTemplate, deleteTemplate, listTemplates } from '@/features/templates/repository';
import { tr } from '@/i18n';
import { addDays, atTime, DAY, endOfDay, formatDayHeader, formatWhen, MINUTE, startOfDay } from '@/lib/dates';

import { localStamp, occurrencesIn, taskView } from './context';

/** How to take a change back. Plain data, so the chat (with its Undo buttons) survives a restart. */
export type UndoData =
  | { type: 'delete'; id: string }
  | { type: 'restore'; id: string }
  | { type: 'memory_delete'; id: string }
  | { type: 'memory_restore'; id: string }
  | { type: 'memory_text'; id: string; text: string }
  | { type: 'checklist_delete'; ids: string[] }
  | { type: 'template_delete'; id: string }
  | { type: 'checklist_restore'; items: ChecklistItem[] }
  | { type: 'list_delete'; id: string }
  | { type: 'journal_text'; day: string; text: string }
  | { type: 'times'; changes: Change[] }
  | { type: 'nag'; id: string; nagMin: number | null }
  | { type: 'list_fields'; list: List }
  | { type: 'list_restore'; list: List; taskIds: string[] }
  | { type: 'batch'; items: UndoData[] }
  /** Nothing was changed (a link to a screen). */
  | { type: 'none' }
  | { type: 'snapshot'; snap: TaskSnapshot; fields?: Required<Pick<TaskPatch, 'title' | 'notes' | 'list' | 'repeatRule' | 'priority'>> & { preRemindMin: number | null } };

/** A change the assistant made, shown in the chat as a card with Undo. */
export interface ChatAction {
  toolUseId: string;
  kind: 'created' | 'updated' | 'completed' | 'skipped' | 'reopened' | 'deleted' | 'remembered' | 'memoryUpdated' | 'forgotten' | 'checklistAdded' | 'checklistUpdated' | 'templateCreated' | 'listCreated' | 'journalSaved' | 'planned' | 'bulk' | 'nagging' | 'listUpdated' | 'listDeleted' | 'openScreen';
  /** What the card is about: a task (default), a memory or a checklist template; `taskId` then holds its id. */
  target?: 'memory' | 'template' | 'list' | 'journal' | 'screen';
  taskId: string;
  title: string;
  /** «Завтра, 15:00» or «без времени»; empty when the time did not change. */
  detail: string;
  undo: UndoData;
  undone?: boolean;
}

export const undoChatAction = (a: ChatAction): Promise<void> => applyUndo(a.undo);

async function applyUndo(u: UndoData): Promise<void> {
  if (u.type === 'batch') for (const item of u.items) await applyUndo(item);
  else if (u.type === 'none') return;
  else if (u.type === 'times') await revertTimes(u.changes);
  else if (u.type === 'nag') await updateTask(u.id, { nagMin: u.nagMin });
  else if (u.type === 'list_fields') await updateList(u.list.id, u.list);
  else if (u.type === 'list_restore') await restoreList(u.list, u.taskIds);
  else if (u.type === 'memory_delete') await deleteMemory(u.id);
  else if (u.type === 'memory_restore') await restoreMemory(u.id);
  else if (u.type === 'memory_text') await updateMemoryText(u.id, u.text);
  else if (u.type === 'checklist_delete') await deleteChecklistItems(u.ids);
  else if (u.type === 'template_delete') await deleteTemplate(u.id);
  else if (u.type === 'checklist_restore') await restoreChecklistItems(u.items);
  else if (u.type === 'list_delete') await deleteList(u.id);
  else if (u.type === 'journal_text') await saveNoteAndNotify(u.day, u.text);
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

/**
 * A list id, or a list's name: the model may create a list and a task for it in one turn, before it
 * knows the new id. The phone runs the calls in order, so the list exists by the time the task does.
 */
async function validList(id: unknown): Promise<string | null> {
  const s = str(id);
  if (!s) return null;
  const lists = await listLists();
  const name = s.toLowerCase();
  return (lists.find((l) => l.id === s) ?? lists.find((l) => l.name.trim().toLowerCase() === name))?.id ?? null;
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
      case 'add_checklist':
        return await addChecklist(args, toolUseId);
      case 'list_templates':
        return await templatesList();
      case 'create_template':
        return await templateCreate(args, toolUseId);
      case 'update_checklist':
        return await updateChecklist(args, toolUseId);
      case 'create_list':
        return await listCreate(args, toolUseId);
      case 'read_journal':
        return await journalRead(args);
      case 'write_journal':
        return await journalWrite(args, toolUseId);
      case 'done_report':
        return await doneReport(args);
      case 'free_time':
        return await freeTime(args);
      case 'plan_day':
        return await arrangeDay(args, toolUseId);
      case 'bulk_change':
        return await bulkChange(args, toolUseId);
      case 'set_nagging':
        return await setNagging(args, toolUseId);
      case 'update_list':
        return await listUpdate(args, toolUseId);
      case 'delete_list':
        return await listDelete(args, toolUseId);
      case 'habit_stats':
        return await habitStats(args);
      case 'open_screen':
        return openScreen(args, toolUseId);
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
  const shown = views.slice(0, limit);
  for (const v of shown) if (v.checklist) v.checklist_items = (await listChecklist(v.id)).slice(0, 30).map((i) => ({ id: i.id, text: i.text, done: i.done }));
  return ok({
    count: views.length,
    tasks: shown,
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
  const items = Array.isArray(a.checklist) ? cleanItems(a.checklist.filter((x): x is string => typeof x === 'string')) : [];
  if (items.length) await addChecklistItems(task.id, items);
  const detail = [whenText(task.remindAt), items.length ? tr().chat.checklistCount(items.length) : ''].filter(Boolean).join(' · ');
  return ok(
    { created: { ...taskView(task), checklist: items.length ? `0/${items.length}` : undefined }, ...(await clashes(task.remindAt, task.id)) },
    { toolUseId, kind: 'created', taskId: task.id, title: task.title, detail, undo: { type: 'delete', id: task.id } },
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

// ---------- checklists ----------

const stringList = (v: unknown): string[] => (Array.isArray(v) ? cleanItems(v.filter((x): x is string => typeof x === 'string')) : []);

async function addChecklist(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.task_id);
  const task = id ? await getTask(id) : null;
  if (!task) return fail(`no task with id ${a.task_id}`);
  const items = stringList(a.items);
  if (!items.length) return fail('items must have at least one non-empty item');
  const ids = await addChecklistItems(task.id, items);
  const after = (await getTask(task.id))!;
  return ok(
    { ok: true, task: taskView(after), added: items.length },
    {
      toolUseId,
      kind: 'checklistAdded',
      taskId: task.id,
      title: task.title,
      detail: tr().chat.checklistCount(items.length),
      undo: { type: 'checklist_delete', ids },
    },
  );
}

async function templatesList(): Promise<ToolOutcome> {
  const all = await listTemplates();
  return ok({ count: all.length, templates: all.map((t) => ({ id: t.id, name: t.name, items: t.items })) });
}

async function templateCreate(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const name = str(a.name);
  if (!name) return fail('name is required');
  const items = stringList(a.items);
  if (!items.length) return fail('items must have at least one non-empty item');
  const tpl = await createTemplate(name, items);
  if (!tpl) return fail('could not save the template');
  return ok(
    { created_template: { id: tpl.id, name: tpl.name, items: tpl.items } },
    {
      toolUseId,
      kind: 'templateCreated',
      target: 'template',
      taskId: tpl.id,
      title: tpl.name,
      detail: tr().chat.checklistCount(tpl.items.length),
      undo: { type: 'template_delete', id: tpl.id },
    },
  );
}

async function updateChecklist(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.task_id);
  const task = id ? await getTask(id) : null;
  if (!task) return fail(`no task with id ${a.task_id}`);
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const own = new Map((await listChecklist(task.id)).map((i) => [i.id, i]));
  const done = ids(a.mark_done).filter((x) => own.has(x));
  const open = ids(a.mark_open).filter((x) => own.has(x));
  const remove = ids(a.remove).filter((x) => own.has(x));
  const unknown = [...ids(a.mark_done), ...ids(a.mark_open), ...ids(a.remove)].filter((x) => !own.has(x));
  if (!done.length && !open.length && !remove.length) {
    return fail(unknown.length ? `no such checklist items in this task: ${unknown.join(', ')}; call find_tasks to get item ids` : 'nothing to change');
  }
  const before = await getChecklistItems([...new Set([...done, ...open, ...remove])]);
  await setChecklistItemsDone(done, true);
  await setChecklistItemsDone(open, false);
  for (const r of remove) await deleteChecklistItem(r);
  const after = (await getTask(task.id))!;
  const c = tr().chat;
  const detail = [done.length ? c.itemsDone(done.length) : '', open.length ? c.itemsOpen(open.length) : '', remove.length ? c.itemsRemoved(remove.length) : '']
    .filter(Boolean)
    .join(' · ');
  return ok(
    {
      ok: true,
      task: taskView(after),
      checklist_items: (await listChecklist(task.id)).map((i) => ({ id: i.id, text: i.text, done: i.done })),
      unknown_ids: unknown.length ? unknown : undefined,
    },
    { toolUseId, kind: 'checklistUpdated', taskId: task.id, title: task.title, detail, undo: { type: 'checklist_restore', items: before } },
  );
}

// ---------- lists ----------

async function listCreate(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const name = str(a.name)?.slice(0, 60);
  if (!name) return fail('name is required');
  const lists = await listLists();
  const same = lists.find((l) => l.name.trim().toLowerCase() === name.toLowerCase());
  if (same) return ok({ exists: true, list: { id: same.id, name: same.name }, note: 'A list with this name already exists; use its id.' });
  const icon = typeof a.icon === 'string' && (LIST_ICONS as readonly string[]).includes(a.icon) ? a.icon : LIST_ICONS[6];
  const id = await createList({ name, color: LIST_COLORS[lists.length % LIST_COLORS.length], icon });
  return ok(
    { created_list: { id, name } },
    { toolUseId, kind: 'listCreated', target: 'list', taskId: id, title: name, detail: '', undo: { type: 'list_delete', id } },
  );
}

// ---------- journal ----------

/** «YYYY-MM-DD» when it is a real date, else null. */
function dayArg(v: unknown): string | null {
  const s = str(v);
  return s && readDay(s) != null ? s : null;
}

async function journalRead(a: Input): Promise<ToolOutcome> {
  const from = dayArg(a.from);
  const to = dayArg(a.to);
  if (!from || !to) return fail('from and to must be YYYY-MM-DD');
  const notes = await notesBetween(from <= to ? from : to, from <= to ? to : from);
  return ok({ count: notes.length, notes: notes.map((n) => ({ day: n.day, text: n.text.slice(0, 3000) })) });
}

async function journalWrite(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const day = dayArg(a.day);
  if (!day) return fail('day must be YYYY-MM-DD');
  const text = typeof a.text === 'string' ? a.text.trim().slice(0, 5000) : '';
  if (!text) return fail('text is required');
  const before = (await getNote(day))?.text ?? '';
  const next = a.mode === 'replace' || !before.trim() ? text : `${before.trimEnd()}\n${text}`;
  await saveNoteAndNotify(day, next.slice(0, 20000));
  const [y, m, d] = day.split('-').map(Number);
  return ok(
    { saved: { day, text: next.slice(0, 3000) } },
    {
      toolUseId,
      kind: 'journalSaved',
      target: 'journal',
      taskId: day,
      title: short(text),
      detail: formatWhen(new Date(y, m - 1, d, 12).getTime()).split(',')[0],
      undo: { type: 'journal_text', day, text: before },
    },
  );
}

// ---------- history ----------

async function doneReport(a: Input): Promise<ToolOutcome> {
  const from = dayArg(a.from);
  const to = dayArg(a.to);
  if (!from || !to) return fail('from and to must be YYYY-MM-DD');
  const [lo, hi] = from <= to ? [from, to] : [to, from];
  const [y1, m1, d1] = lo.split('-').map(Number);
  const start = new Date(y1, m1 - 1, d1).getTime();
  const end = readDay(hi)! + 1;
  if (end - start > 400 * 86_400_000) return fail('range is too long, at most about a year');
  const all = await listCompletions(start, end, 2000);
  const byDay: Record<string, number> = {};
  const byList: Record<string, number> = {};
  for (const c of all) {
    const k = day(c.doneAt);
    byDay[k] = (byDay[k] ?? 0) + 1;
    byList[c.list] = (byList[c.list] ?? 0) + 1;
  }
  const items = all.slice(-80).map((c) => ({ id: c.taskId, title: c.title, done: localStamp(c.doneAt) }));
  return ok({
    total: all.length,
    by_day: byDay,
    by_list: byList,
    items,
    note: all.length > items.length ? `Only the latest ${items.length} completions are listed.` : undefined,
  });
}

// ---------- planning ----------

/** The day's taken times. Meetings give only their times: titles and people never leave the phone. */
async function busyOn(at: number, open: Task[], skip?: ReadonlySet<string>) {
  const meetings = (await loadMeetings(at)).filter((m) => m.busy).map(({ start, end }) => ({ start, end }));
  return { meetings, all: [...meetings, ...taskBusy(open, at, skip)] };
}

const calendarNote = async () =>
  (await readCalendarState()) === 'on' ? 'connected, meetings are taken into account' : 'not connected: only tasks are taken into account';

async function freeTime(a: Input): Promise<ToolOutcome> {
  const from = dayArg(a.from);
  const to = dayArg(a.to);
  if (!from || !to) return fail('from and to must be YYYY-MM-DD');
  const now = Date.now();
  const first = Math.max(startOfDay(readDay(from)!).getTime(), startOfDay(now).getTime());
  const last = Math.min(readDay(to)!, addDays(first, 13).getTime());
  const min = typeof a.min_minutes === 'number' && a.min_minutes > 0 ? Math.min(720, a.min_minutes) : 30;
  const open = await listAllOpen();
  const days = [];
  for (let at = first; at <= last; at = addDays(at, 1).getTime()) {
    const { from: start, to: end } = dayWindow(at, now);
    const free = freeWindows((await busyOn(at, open)).all, start, end, min * MINUTE);
    days.push({ day: day(at), free: free.map((w) => `${localStamp(w.start).slice(11)}-${localStamp(w.end).slice(11)}`) });
  }
  return ok({ calendar: await calendarNote(), hours_checked: '09:00-21:00', days });
}

async function arrangeDay(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const target = dayArg(a.day);
  if (!target) return fail('day must be YYYY-MM-DD');
  const at = startOfDay(readDay(target)!).getTime();
  const now = Date.now();
  if (at < startOfDay(now).getTime()) return fail('the day is in the past');
  const open = await listAllOpen();
  const byId = new Map(open.map((t) => [t.id, t]));
  const minutes: Record<string, number> = {};
  const picked: Task[] = [];
  const skipped: string[] = [];
  for (const x of Array.isArray(a.tasks) ? (a.tasks as { id?: unknown; minutes?: unknown }[]).slice(0, 30) : []) {
    const task = byId.get(str(x?.id) ?? '');
    // A repeating task keeps its schedule: its time is worked around.
    if (!task || task.repeatRule !== 'none') {
      skipped.push(String(x?.id));
      continue;
    }
    if (picked.includes(task)) continue;
    picked.push(task);
    if (typeof x.minutes === 'number' && x.minutes > 0) minutes[task.id] = Math.min(480, Math.max(5, Math.round(x.minutes)));
  }
  if (!picked.length) return fail('no open one-off tasks with these ids');
  const { meetings } = await busyOn(at, open);
  const plan = planDay({ picked, open, meetings, day: at, now, minutes });
  const done = await applyTimes(plan.changes);
  const result = {
    calendar: await calendarNote(),
    placed: done.map((c) => ({ id: c.id, title: c.title, when: localStamp(c.to) })),
    did_not_fit: plan.left.length ? plan.left.map((t) => ({ id: t.id, title: t.title })) : undefined,
    skipped: skipped.length ? skipped : undefined,
  };
  if (!done.length) return ok(result);
  const first = done[0];
  return ok(result, {
    toolUseId,
    kind: 'planned',
    taskId: first.id,
    title: done.map((c) => `${localStamp(c.to).slice(11)} ${c.title}`).join('\n').slice(0, 600),
    detail: formatDayHeader(at, now),
    undo: { type: 'times', changes: done },
  });
}

const BULK = ['move_to_day', 'clear_time', 'complete', 'skip', 'delete', 'set_list', 'important', 'not_important'] as const;

async function bulkChange(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const what = BULK.find((x) => x === a.change);
  if (!what) return fail(`change must be one of ${BULK.join(', ')}`);
  const ids = [...new Set(Array.isArray(a.ids) ? a.ids.filter((x): x is string => typeof x === 'string') : [])].slice(0, 100);
  const target = dayArg(a.day);
  if (what === 'move_to_day' && !target) return fail('move_to_day needs day, YYYY-MM-DD');
  const list = what === 'set_list' ? await validList(a.list_id) : null;
  if (what === 'set_list' && !list) return fail(`unknown list_id ${a.list_id}`);

  const undo: UndoData[] = [];
  const changed: Task[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    const t = await getTask(id);
    const snap = t && (await snapshotTask(id));
    if (!t || !snap) {
      failed.push({ id, error: 'no such task' });
      continue;
    }
    if (what === 'skip' && (t.repeatRule === 'none' || t.remindAt == null)) {
      failed.push({ id, error: 'not a repeating task' });
      continue;
    }
    if (what === 'clear_time' && t.repeatRule !== 'none') {
      failed.push({ id, error: 'repeating; use update_task to change its schedule' });
      continue;
    }
    if (what === 'move_to_day') {
      const src = new Date(t.snoozeAt ?? t.remindAt ?? atTime(Date.now(), 9).getTime());
      await rescheduleTask(t, atTime(startOfDay(readDay(target!)!), src.getHours(), src.getMinutes()).getTime());
    } else if (what === 'clear_time') await updateTask(id, { remindAt: null });
    else if (what === 'complete') await completeTask(id);
    else if (what === 'skip') await skipOccurrence(id);
    else if (what === 'delete') await deleteTask(id);
    else if (what === 'set_list') await updateTask(id, { list: list! });
    else await updateTask(id, { priority: what === 'important' ? 1 : 0 });
    changed.push(t);
    undo.push({
      type: 'snapshot',
      snap,
      fields: { title: t.title, notes: t.notes, list: t.list, repeatRule: t.repeatRule, priority: t.priority, preRemindMin: t.preRemindMin },
    });
  }
  if (!changed.length) return fail(`nothing changed: ${JSON.stringify(failed.slice(0, 10))}`);
  const c = tr().chat;
  return ok(
    { changed: changed.length, failed: failed.length ? failed : undefined },
    {
      toolUseId,
      kind: 'bulk',
      taskId: changed[0].id,
      title: changed.length > 3 ? `${changed.slice(0, 3).map((t) => t.title).join(', ')}…` : changed.map((t) => t.title).join(', '),
      detail: `${c.bulkKinds[what]}: ${changed.length}`,
      undo: { type: 'batch', items: undo },
    },
  );
}

/** Steps the task screen offers (src/app/task/[id].tsx). */
const NAG = [0, 5, 10, 30];

async function setNagging(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = str(a.id);
  const task = id ? await getTask(id) : null;
  if (!task) return fail(`no task with id ${a.id}`);
  const every = Number(a.every_min);
  if (!NAG.includes(every)) return fail('every_min must be 0 (off), 5, 10 or 30');
  if (every && task.remindAt == null) return fail('the task has no time: set remind_at first');
  await updateTask(task.id, { nagMin: every || null });
  return ok(
    { ok: true, every_min: every },
    { toolUseId, kind: 'nagging', taskId: task.id, title: task.title, detail: every ? tr().nag.every(every) : tr().nag.off, undo: { type: 'nag', id: task.id, nagMin: task.nagMin } },
  );
}

async function listUpdate(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = await validList(a.list_id);
  const list = (await listLists()).find((l) => l.id === id);
  if (!list) return fail(`unknown list_id ${a.list_id}`);
  const name = str(a.name)?.slice(0, 60) ?? list.name;
  const icon = typeof a.icon === 'string' && (LIST_ICONS as readonly string[]).includes(a.icon) ? a.icon : list.icon;
  await updateList(list.id, { name, color: list.color, icon });
  return ok(
    { updated_list: { id: list.id, name } },
    { toolUseId, kind: 'listUpdated', target: 'list', taskId: list.id, title: name, detail: '', undo: { type: 'list_fields', list } },
  );
}

async function listDelete(a: Input, toolUseId: string): Promise<ToolOutcome> {
  const id = await validList(a.list_id);
  const list = (await listLists()).find((l) => l.id === id);
  if (!list) return fail(`unknown list_id ${a.list_id}`);
  if (list.id === INBOX_ID) return fail('the inbox cannot be deleted');
  const taskIds = await listByIdTasks(list.id);
  await deleteList(list.id);
  return ok(
    { deleted_list: list.name, tasks_moved_to_inbox: taskIds.length },
    { toolUseId, kind: 'listDeleted', target: 'list', taskId: list.id, title: list.name, detail: '', undo: { type: 'list_restore', list, taskIds } },
  );
}

/** How regularly repeating tasks get done: counts and streaks from the completion history. */
async function habitStats(a: Input): Promise<ToolOutcome> {
  const days = Math.min(365, Math.max(7, typeof a.days === 'number' ? Math.round(a.days) : 30));
  const now = Date.now();
  const query = str(a.query)?.toLowerCase();
  const habits = (await listAllOpen()).filter((t) => t.repeatRule !== 'none' && (!query || t.title.toLowerCase().includes(query)));
  const all = await listCompletions(startOfDay(now - (days - 1) * DAY).getTime(), now + 1, 5000);
  return ok({
    days,
    habits: habits.slice(0, 30).map((t) => {
      const done = all.filter((c) => c.taskId === t.id).map((c) => day(c.doneAt));
      const set = new Set(done);
      // Today still open does not break the run.
      let streak = 0;
      for (let d = startOfDay(now); ; d = addDays(d, -1)) {
        if (set.has(day(d.getTime()))) streak++;
        else if (day(d.getTime()) !== day(now)) break;
      }
      return { id: t.id, title: t.title, repeat: taskView(t).repeat, done: done.length, last_done: done.at(-1) ?? null, days_in_a_row: streak };
    }),
  });
}

/** Screens the assistant can offer; the chat shows a card that opens it. */
export const SCREENS = {
  today: '/',
  upcoming: '/upcoming',
  lists: '/all',
  week: '/week',
  journal: '/journal',
  stats: '/stats',
  memory: '/memory',
  settings: '/settings',
  account: '/account',
  plan_day: '/plan?mode=day',
  broken_day: '/plan?mode=rescue',
} as const;
export type ScreenName = keyof typeof SCREENS;

function openScreen(a: Input, toolUseId: string): ToolOutcome {
  const name = str(a.screen);
  if (!name || !Object.hasOwn(SCREENS, name)) return fail(`screen must be one of ${Object.keys(SCREENS).join(', ')}`);
  return ok(
    { shown: 'a card that opens this screen when tapped' },
    { toolUseId, kind: 'openScreen', target: 'screen', taskId: name, title: tr().chat.screens[name as ScreenName], detail: '', undo: { type: 'none' } },
  );
}
