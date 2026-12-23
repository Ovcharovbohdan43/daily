import { nextOccurrence, occurrencesAfter } from '@/features/tasks/recurrence';
import type { Task } from '@/features/tasks/types';
import { addDays, atTime, endOfDay, isSameDay, MINUTE, startOfDay } from '@/lib/dates';

/**
 * PURE: puts tasks into the free windows of a day. The AI only says what matters and how long it
 * takes; the times come from here, so two things can never land on each other and a meeting never
 * moves, whatever the AI answers.
 */

export interface Busy {
  start: number;
  end: number;
}

/** New times start on a quarter of an hour. */
const STEP = 15 * MINUTE;
/** A task has no length of its own: this much, unless the AI estimated it. */
export const DEFAULT_MINUTES = 30;
const DAY_START = 9;
const DAY_END = 21;
/** «День сломался»: at most this many things stay. */
export const KEEP_MAX = 3;

export type ChangeKind = 'place' | 'move' | 'skip';

/** One task and its new time. `from` is what it had: undo restores exactly that. */
export interface Change {
  id: string;
  title: string;
  kind: ChangeKind;
  from: { remindAt: number | null; snoozeAt: number | null };
  to: number;
}

const ceilStep = (ts: number) => {
  // Quarters of the local hour (time zones with a 30 or 45 minute offset included).
  const hour = new Date(ts).setMinutes(0, 0, 0);
  return hour + Math.ceil((ts - hour) / STEP) * STEP;
};

const overlaps = (start: number, end: number, busy: readonly Busy[]) => busy.some((b) => start < b.end && end > b.start);

/** The first start in [from, to) where `ms` fits between the busy times; null when nothing does. */
export function firstFree(busy: readonly Busy[], from: number, to: number, ms: number): number | null {
  let at = ceilStep(from);
  while (at + ms <= to) {
    const hits = busy.filter((b) => at < b.end && at + ms > b.start);
    if (hits.length === 0) return at;
    at = ceilStep(Math.max(...hits.map((b) => b.end)));
  }
  return null;
}

/** The free stretches of [from, to), at least `ms` long. */
export function freeWindows(busy: readonly Busy[], from: number, to: number, ms: number): Busy[] {
  const out: Busy[] = [];
  let at = ceilStep(from);
  for (const b of [...busy].sort((x, y) => x.start - y.start)) {
    if (b.end <= at) continue;
    if (b.start >= to) break;
    if (b.start - at >= ms) out.push({ start: at, end: b.start });
    at = Math.max(at, b.end);
  }
  if (to - at >= ms) out.push({ start: at, end: to });
  return out;
}

/** Working hours of `day`; today starts now. */
export function dayWindow(day: number, now: number): { from: number; to: number } {
  const from = atTime(day, DAY_START).getTime();
  return { from: isSameDay(day, now) ? Math.max(from, now) : from, to: atTime(day, DAY_END).getTime() };
}

/** The times of `day` already taken by Daily's own tasks (repeating ones by their occurrence), except `skip`. */
export function taskBusy(open: readonly Task[], day: number, skip: ReadonlySet<string> = new Set(), minutes: Record<string, number> = {}): Busy[] {
  const from = startOfDay(day).getTime();
  const to = endOfDay(day).getTime();
  const out: Busy[] = [];
  for (const t of open) {
    if (skip.has(t.id) || t.doneAt != null) continue;
    const starts = t.remindAt == null ? [] : occurrencesAfter(t.remindAt, t.repeatRule, from - 1, 1);
    if (t.snoozeAt != null) starts.push(t.snoozeAt);
    for (const s of starts) if (s >= from && s <= to) out.push({ start: s, end: s + (minutes[t.id] ?? DEFAULT_MINUTES) * MINUTE });
  }
  return out;
}

const change = (t: Task, kind: ChangeKind, to: number): Change => ({
  id: t.id,
  title: t.title,
  kind,
  from: { remindAt: t.remindAt, snoozeAt: t.snoozeAt },
  to,
});

export interface DayPlan {
  changes: Change[];
  /** Did not fit into the day. */
  left: Task[];
}

/** «Разложить день»: the picked tasks, in this order, into the free windows of `day`. */
export function planDay(input: {
  picked: readonly Task[];
  open: readonly Task[];
  meetings: readonly Busy[];
  day: number;
  now: number;
  minutes?: Record<string, number>;
}): DayPlan {
  const { picked, open, meetings, day, now, minutes = {} } = input;
  const { from, to } = dayWindow(day, now);
  const busy = [...meetings, ...taskBusy(open, day, new Set(picked.map((t) => t.id)), minutes)];
  const changes: Change[] = [];
  const left: Task[] = [];
  for (const t of picked) {
    const ms = (minutes[t.id] ?? DEFAULT_MINUTES) * MINUTE;
    const at = firstFree(busy, from, to, ms);
    if (at == null) {
      left.push(t);
      continue;
    }
    busy.push({ start: at, end: at + ms });
    changes.push(change(t, 'place', at));
  }
  return { changes: changes.sort((a, b) => a.to - b.to), left };
}

/** Words of an appointment with other people: such a task keeps its time even if the AI missed it. */
const APPOINTMENT =
  /встреч|созвон|звонок с|при[её]м|врач|стоматолог|собеседован|интервью|урок|занят|рейс|поезд|самол[её]т|meeting|appointment|interview|doctor|dentist|flight|train |lesson|class |standup|1:1/i;

export const looksFixed = (t: Pick<Task, 'title'>) => APPOINTMENT.test(t.title);

/** Without the AI: flagged first, then what had a time today, then the rest. */
export function rankTasks(tasks: readonly Task[], now: number): Task[] {
  const today = startOfDay(now).getTime();
  const group = (t: Task) => (t.priority > 0 ? 0 : t.remindAt != null && t.remindAt >= today ? 1 : t.remindAt == null ? 2 : 3);
  return [...tasks].sort((a, b) => group(a) - group(b) || (a.remindAt ?? 0) - (b.remindAt ?? 0) || a.createdAt - b.createdAt);
}

export interface Rescue {
  /** Appointments still ahead today: shown, never touched. */
  fixed: Task[];
  /** The main things that stay today, at most KEEP_MAX; `to` is null when the time does not change. */
  kept: { task: Task; at: number | null; change: Change | null }[];
  /** What is offered to move: to tomorrow, or a repeating task to its next time. */
  moved: Change[];
}

/** Which of today's tasks are appointments that must not move. */
export function fixedToday(today: readonly Task[], fixedIds: ReadonlySet<string>, now: number): Task[] {
  return today.filter((t) => t.remindAt != null && t.remindAt > now && (fixedIds.has(t.id) || looksFixed(t)));
}

/**
 * «День сломался»: `keep` (ids, the most important first) stay today inside [now, until], the other
 * tasks with a time are offered for tomorrow. Tasks without a time are not a debt and stay as they are.
 */
export function rescueDay(input: {
  today: readonly Task[];
  open: readonly Task[];
  meetings: readonly Busy[];
  meetingsTomorrow: readonly Busy[];
  keep: readonly string[];
  fixedIds: ReadonlySet<string>;
  until: number;
  now: number;
  minutes?: Record<string, number>;
}): Rescue {
  const { today, open, meetings, meetingsTomorrow, fixedIds, now, minutes = {} } = input;
  const until = Math.min(input.until, endOfDay(now).getTime());
  const fixed = fixedToday(today, fixedIds, now);
  const fixedSet = new Set(fixed.map((t) => t.id));
  const byId = new Map(today.filter((t) => !fixedSet.has(t.id)).map((t) => [t.id, t]));
  const keep = [...new Set(input.keep)].filter((id) => byId.has(id)).slice(0, KEEP_MAX);

  const busy = [...meetings, ...taskBusy(fixed, now, new Set(), minutes)];
  const kept: Rescue['kept'] = [];
  const didNotFit = new Set<string>();
  for (const id of keep) {
    const t = byId.get(id)!;
    const ms = (minutes[id] ?? DEFAULT_MINUTES) * MINUTE;
    // A repeating task keeps its schedule; one still ahead in a free moment keeps its time.
    const own = t.remindAt != null && t.remindAt >= now && t.remindAt + ms <= until && !overlaps(t.remindAt, t.remindAt + ms, busy) ? t.remindAt : null;
    if (t.repeatRule !== 'none' || own != null) {
      if (t.remindAt != null) busy.push({ start: t.remindAt, end: t.remindAt + ms });
      kept.push({ task: t, at: t.remindAt, change: null });
      continue;
    }
    const at = firstFree(busy, now, until, ms);
    if (at == null) {
      didNotFit.add(id);
      continue;
    }
    busy.push({ start: at, end: at + ms });
    kept.push({ task: t, at, change: change(t, 'place', at) });
  }

  const stays = new Set([...fixedSet, ...kept.map((k) => k.task.id)]);
  const tomorrow = addDays(startOfDay(now), 1).getTime();
  const moving = [...byId.values()].filter((t) => !stays.has(t.id) && (t.remindAt != null || didNotFit.has(t.id)));
  const later = [...meetingsTomorrow, ...taskBusy(open, tomorrow, new Set(moving.map((t) => t.id)), minutes)];
  const moved: Change[] = [];
  for (const t of moving) {
    if (t.repeatRule !== 'none') {
      const next = nextOccurrence(t.remindAt!, t.repeatRule, Math.max(now, t.remindAt!));
      if (next != null) moved.push(change(t, 'skip', next));
      continue;
    }
    const ms = (minutes[t.id] ?? DEFAULT_MINUTES) * MINUTE;
    const src = new Date(t.remindAt ?? atTime(now, DAY_START).getTime());
    const wanted = atTime(tomorrow, src.getHours(), src.getMinutes()).getTime();
    const at = overlaps(wanted, wanted + ms, later)
      ? (firstFree(later, wanted, endOfDay(tomorrow).getTime(), ms) ?? firstFree(later, atTime(tomorrow, DAY_START).getTime(), endOfDay(tomorrow).getTime(), ms))
      : wanted;
    if (at == null) continue; // tomorrow is full: leave it where it is
    later.push({ start: at, end: at + ms });
    moved.push(change(t, 'move', at));
  }
  return { fixed, kept, moved: moved.sort((a, b) => a.to - b.to) };
}

/** «осталось полтора часа», «2 hours left» → minutes; null when no length was said. */
export function minutesFromText(text: string): number | null {
  const s = text.toLowerCase().replace(',', '.');
  if (/полтора\s+час|an hour and a half|1\.5\s*h/.test(s)) return 90;
  if (/полчаса|half an hour/.test(s)) return 30;
  const WORDS: Record<string, number> = { один: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const num = `(\\d+(?:\\.\\d+)?|${Object.keys(WORDS).join('|')})`;
  const value = (m: RegExpExecArray | null) => (m ? (WORDS[m[1]] ?? Number(m[1])) : 0);
  const hours = value(new RegExp(`${num}\\s*(?:час|ч(?![а-яё])|hour|hr|h(?![a-z]))`).exec(s));
  const mins = value(new RegExp(`${num}\\s*(?:мин|min)`).exec(s));
  const total = Math.round(hours * 60 + mins);
  if (total > 0) return Math.min(total, 16 * 60);
  return /(^|[^а-яё])час([^а-яё]|$)|an hour/.test(s) ? 60 : null;
}
