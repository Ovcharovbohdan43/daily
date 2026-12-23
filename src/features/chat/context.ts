import { nextOccurrence, occurrencesAfter, parseRule, splitRule } from '@/features/tasks/recurrence';
import type { RepeatRule, Task } from '@/features/tasks/types';
import { addDays, endOfDay, startOfDay } from '@/lib/dates';

/**
 * PURE: how the assistant sees the planner. Times are local wall-clock «YYYY-MM-DDTHH:MM»,
 * the same format the parse-tasks server uses, so the model never has to think about timezones.
 */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');

export function localStamp(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ORD = ['1st', '2nd', '3rd', '4th'];

/** A repeat rule in plain English for the model: «every 2 weeks on Wednesday, until 2026-12-20». */
export function describeRule(rule: RepeatRule, anchor: number | null): string {
  const r = parseRule(rule);
  const { until } = splitRule(rule);
  const a = anchor != null ? new Date(anchor) : null;
  const wd = a ? ` on ${WEEKDAYS_LONG[a.getDay()]}` : '';
  const dom = a ? ` on day ${a.getDate()}` : '';
  let text: string;
  if (r.kind === 'none') return 'does not repeat';
  if (r.kind === 'interval') {
    const unit = { d: 'day', w: 'week', m: 'month', y: 'year' }[r.unit];
    const every = r.n === 1 ? `every ${unit}` : `every ${r.n} ${unit}s`;
    const where = r.unit === 'w' ? wd : r.unit === 'm' ? dom : r.unit === 'y' && a ? ` on ${MONTHS[a.getMonth()]} ${a.getDate()}` : '';
    text = every + where;
  } else if (r.kind === 'weekdays') {
    const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => r.days.includes(d));
    text = order.join() === '1,2,3,4,5' ? 'every weekday (Mon-Fri)' : `every ${order.map((d) => WEEKDAYS[d]).join(', ')}`;
  } else if (r.kind === 'lastday') {
    text = 'on the last day of every month';
  } else {
    text = `on the ${r.n === -1 ? 'last' : ORD[r.n - 1]} ${WEEKDAYS_LONG[r.weekday]} of every month`;
  }
  if (a) text += ` at ${localStamp(a.getTime()).slice(11)}`;
  if (until != null) text += `, until ${localStamp(until).slice(0, 10)}`;
  return text;
}

/** «2026-12-11T09:00 Fri» */
function stampWithDay(ts: number): string {
  return `${localStamp(ts)} ${WEEKDAYS[new Date(ts).getDay()]}`;
}

export interface TaskView {
  id: string;
  title: string;
  notes?: string;
  when: string | null;
  repeat?: string;
  snoozed_until?: string;
  list_id: string;
  important?: true;
  done?: string;
  checklist?: string;
  /** find_tasks only: the checklist itself, with ids for update_checklist. */
  checklist_items?: { id: string; text: string; done: boolean }[];
  /** For a repeating task found by date range: its occurrences inside the range. */
  occurrences?: string[];
  /** Repeating task: the next time it fires; «series ended» when there is none. */
  next?: string;
}

/** Compact JSON shape of one task for tool results (only fields that carry information). */
export function taskView(t: Task, occurrences?: number[], now = Date.now()): TaskView {
  const v: TaskView = { id: t.id, title: t.title, when: t.remindAt != null ? stampWithDay(t.remindAt) : null, list_id: t.list };
  if (t.notes.trim()) v.notes = t.notes.trim().slice(0, 400);
  if (t.repeatRule !== 'none') {
    v.repeat = describeRule(t.repeatRule, t.remindAt);
    if (t.doneAt == null && t.remindAt != null) {
      const next = t.remindAt > now ? t.remindAt : nextOccurrence(t.remindAt, t.repeatRule, now);
      v.next = next != null ? stampWithDay(next) : 'series ended';
    }
  }
  if (t.snoozeAt != null) v.snoozed_until = stampWithDay(t.snoozeAt);
  if (t.priority > 0) v.important = true;
  if (t.doneAt != null) v.done = localStamp(t.doneAt);
  if (t.checklistTotal > 0) v.checklist = `${t.checklistDone}/${t.checklistTotal}`;
  if (occurrences?.length) v.occurrences = occurrences.map(stampWithDay);
  return v;
}

/** Occurrences of a task in [from, to); one-off tasks give their own time if it falls inside. */
export function occurrencesIn(t: Task, from: number, to: number, limit = 10): number[] {
  if (t.remindAt == null) return [];
  if (t.repeatRule === 'none') return t.remindAt >= from && t.remindAt < to ? [t.remindAt] : [];
  const regular = occurrencesAfter(t.remindAt, t.repeatRule, from - 1, limit).filter((x) => x < to);
  // One occurrence moved to another time: the series itself is already on its next one.
  const moved = t.snoozeAt != null && t.snoozeAt < t.remindAt && t.snoozeAt >= from && t.snoozeAt < to ? [t.snoozeAt] : [];
  return [...moved, ...regular];
}

function line(t: Task, at: number, listName: (id: string) => string): string {
  const bits = [`[${t.id}]`, stampWithDay(at), `«${t.title.slice(0, 120)}»`, `list: ${listName(t.list)}`];
  if (t.repeatRule !== 'none') bits.push(`repeats ${describeRule(t.repeatRule, t.remindAt)}`);
  if (t.priority > 0) bits.push('important');
  if (t.snoozeAt != null) bits.push(`snoozed until ${stampWithDay(t.snoozeAt)}`);
  if (t.checklistTotal > 0) bits.push(`checklist ${t.checklistDone}/${t.checklistTotal}`);
  return `- ${bits.join(' · ')}`;
}

const MAX_LINES = 45;

/**
 * The language of what the user typed, by script: Cyrillic is Russian, Latin is English. The model
 * otherwise drifts to the language of <context> (Russian list names and tasks) and answers an English
 * question in Russian. Null when there are no letters or both scripts are close (then the model decides).
 */
export function replyLanguage(typed: string): 'Russian' | 'English' | null {
  const cyr = (typed.match(/[\u0400-\u04FF]/g) ?? []).length;
  const lat = (typed.match(/[A-Za-z]/g) ?? []).length;
  if (cyr === 0 && lat === 0) return null;
  if (cyr >= lat * 2) return 'Russian';
  if (lat >= cyr * 2) return 'English';
  return null;
}

/**
 * The <context> block that opens every user message: time, lists, and the open tasks a person
 * usually asks about (overdue, today, next 7 days). Anything else the model fetches with find_tasks.
 * When the agenda equals `previousAgenda` (nothing changed since the last message), only the time is
 * sent: the full block from before is still in the conversation. Returns the text and the agenda.
 * `memoryCount` (facts in the assistant's memory) is only a count: the facts themselves are never
 * sent here, the model fetches the few it needs with recall, so cost does not grow with memory size.
 */
export function buildChatContext(
  now: number,
  lists: { id: string; name: string }[],
  open: Task[],
  timezone = 'local',
  previousAgenda: string | null = null,
  memoryCount: number | null = null,
  doneToday: string[] | null = null,
  typed: string | null = null,
): { text: string; agenda: string } {
  const listName = (id: string) => lists.find((l) => l.id === id)?.name ?? id;
  const today0 = startOfDay(now).getTime();
  const todayEnd = endOfDay(now).getTime() + 1;
  const weekEnd = addDays(today0, 8).getTime();

  const overdue: string[] = [];
  const today: string[] = [];
  const week: [number, string][] = [];
  let noTime = 0;
  for (const t of open) {
    if (t.remindAt == null) {
      noTime++;
      continue;
    }
    if (t.remindAt < today0) overdue.push(line(t, t.remindAt, listName));
    for (const at of occurrencesIn(t, today0, weekEnd, 8)) {
      if (at < todayEnd) today.push(line(t, at, listName));
      else week.push([at, line(t, at, listName)]);
    }
  }
  week.sort((a, b) => a[0] - b[0]);

  const out: string[] = [`Lists: ${lists.map((l) => `${l.id} = «${l.name}»`).join('; ')}`];
  let budget = MAX_LINES;
  const section = (title: string, rows: string[]) => {
    out.push(`${title}:${rows.length ? '' : ' none'}`);
    const shown = rows.slice(0, Math.max(0, budget));
    out.push(...shown);
    budget -= shown.length;
    if (rows.length > shown.length) out.push(`- …and ${rows.length - shown.length} more (use find_tasks)`);
  };
  section('Overdue (open)', overdue);
  section('Today', today);
  section('Next 7 days', week.map(([, l]) => l));
  out.push(`Open tasks without a time: ${noTime}${noTime ? ' (use find_tasks to see them)' : ''}`);
  if (doneToday != null) {
    const shown = doneToday.slice(0, 8).map((t) => `«${t.slice(0, 80)}»`);
    out.push(`Done today: ${doneToday.length}${shown.length ? ` (${shown.join(', ')}${doneToday.length > shown.length ? ', …' : ''})` : ''}`);
  }
  if (memoryCount != null) out.push(`Memory: ${memoryCount} saved fact${memoryCount === 1 ? '' : 's'}${memoryCount ? ' (use recall to look them up)' : ''}`);
  const agenda = out.join('\n');
  const lang = typed ? replyLanguage(typed) : null;
  // In the head, not the agenda: it changes with every message without resending the task list.
  const head = `<context>\nNow: ${stampWithDay(now)}, timezone ${timezone}${lang ? `\nThe user wrote in ${lang}: reply in ${lang}.` : ''}`;
  const text =
    agenda === previousAgenda
      ? `${head}\nLists and tasks unchanged since the previous <context>.\n</context>`
      : `${head}\n${agenda}\n</context>`;
  return { text, agenda };
}
