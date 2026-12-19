/**
 * PURE (no Deno, no imports): when the server-side Daily has a reason to write first, and which.
 * Rules only, no AI: the model is called just for the wording, and only once a reason is found.
 * The same file runs in the edge function and in the app's unit tests (tests/agent-occasions.test.ts).
 *
 * Reasons, by time slot of the user's local day:
 *   morning (8:00):  event   - a birthday, trip, doctor, exam... from tomorrow to 5 days ahead;
 *                    deadline - an important task due within 2 days and nothing prepared (no checklist);
 *   evening (19:00): stuck   - a one-off task overdue for 2+ days;
 *                    stale   - a task without a time, open for 10+ days;
 *   weekly (Sunday 18:00): the week in review.
 * Every reason has a key; a key already used (written about or turned down) is never used again.
 */

export interface AgentTask {
  id: string;
  title: string;
  remind_at: number | null;
  repeat_rule: string;
  priority: number;
  done_at: number | null;
  created_at: number;
  deleted_at: number | null;
}

export interface AgentInput {
  tasks: AgentTask[];
  /** Task ids that have at least one checklist item. */
  withChecklist: Set<string>;
  /** Completion times (ms) of the last weeks. */
  completions: number[];
  now: number;
  timeZone: string;
}

export type Slot = 'morning' | 'evening' | 'weekly';

export interface Occasion {
  kind: 'event' | 'deadline' | 'stuck' | 'stale' | 'weekly';
  key: string;
  task?: AgentTask;
  /** Plain facts for the model, already in the user's local time. */
  facts: Record<string, unknown>;
}

const DAY = 86_400_000;

/** Words that mark something worth preparing for (Russian and English, by stem). */
const EVENT = /(рожден|днюх|(?<!\p{L})др(?!\p{L})|юбиле|свадьб|годовщин|поездк|отпуск|перел[её]т|самол[её]т|(?<!\p{L})рейс|поезд|вокзал|аэропорт|врач|доктор|стоматолог|дантист|клиник|анализ|собеседован|экзамен|защит|презентац|конференц|переезд|birthday|anniversar|wedding|trip|vacation|holiday|flight|airport|train|doctor|dentist|clinic|interview|exam|presentation|conference|moving)/iu;

/** From the 8:00 message, anything tomorrow still leaves time to prepare; today is too late. */
const EVENT_MIN_AHEAD = 16 * 3_600_000;

const MORNING_HOUR = 8;
const EVENING_HOUR = 19;
const WEEKLY_HOUR = 18;

/** The user's local wall clock for `ms`. */
export function localParts(ms: number, timeZone: string): { year: number; month: number; day: number; hour: number; weekday: number } {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(new Date(ms))) p[part.type] = part.value;
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, weekday };
}

/** «2026-12-19»: the user's local date, the key of «one message a day». */
export function localDate(ms: number, timeZone: string): string {
  const p = localParts(ms, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** «2026-12-19T15:00» in the user's time zone, how the model reads and writes times. */
export function localStamp(ms: number, timeZone: string): string {
  const p = localParts(ms, timeZone);
  const min = new Intl.DateTimeFormat('en-US', { timeZone, minute: '2-digit' }).format(new Date(ms)).padStart(2, '0');
  return `${localDate(ms, timeZone)}T${String(p.hour).padStart(2, '0')}:${min}`;
}

/** Which slot this hour is for the user, if any. The schedule runs every hour. */
export function slotAt(now: number, timeZone: string): Slot | null {
  const p = localParts(now, timeZone);
  if (p.weekday === 0 && p.hour === WEEKLY_HOUR) return 'weekly';
  if (p.hour === MORNING_HOUR) return 'morning';
  if (p.hour === EVENING_HOUR) return 'evening';
  return null;
}

const open = (t: AgentTask) => t.done_at == null && t.deleted_at == null && t.title.trim() !== '';

export function findOccasion(input: AgentInput, slot: Slot, used: Set<string>): Occasion | null {
  const { tasks, withChecklist, now, timeZone } = input;
  const fresh = (o: Occasion | null) => (o && !used.has(o.key) ? o : null);
  const when = (t: AgentTask) => (t.remind_at != null ? localStamp(t.remind_at, timeZone) : null);

  if (slot === 'weekly') {
    const p = localParts(now, timeZone);
    const weekAgo = now - 7 * DAY;
    const done = input.completions.filter((c) => c >= weekAgo && c <= now);
    const openTasks = tasks.filter(open);
    if (!done.length && !openTasks.length) return null;
    const byDay: Record<string, number> = {};
    for (const c of done) {
      const d = localDate(c, timeZone);
      byDay[d] = (byDay[d] ?? 0) + 1;
    }
    const overdue = openTasks.filter((t) => t.remind_at != null && t.remind_at < now).length;
    const nextWeek = openTasks.filter((t) => t.remind_at != null && t.remind_at >= now && t.remind_at < now + 7 * DAY).length;
    return fresh({
      kind: 'weekly',
      key: `weekly:${p.year}-${p.month}-${p.day}`,
      facts: { done_this_week: done.length, done_by_day: byDay, overdue_now: overdue, planned_next_7_days: nextWeek },
    });
  }

  const candidates: Occasion[] = [];
  const openTasks = tasks.filter(open);

  if (slot === 'morning') {
    for (const t of openTasks) {
      if (t.remind_at == null) continue;
      const ahead = t.remind_at - now;
      if (ahead >= EVENT_MIN_AHEAD && ahead <= 5 * DAY && EVENT.test(t.title)) {
        candidates.push({ kind: 'event', key: `event:${t.id}:${t.remind_at}`, task: t, facts: { title: t.title, at: when(t), has_checklist: withChecklist.has(t.id) } });
      }
    }
    for (const t of openTasks) {
      if (t.remind_at == null || t.priority <= 0 || withChecklist.has(t.id)) continue;
      const ahead = t.remind_at - now;
      if (ahead > 0 && ahead <= 2 * DAY && !EVENT.test(t.title)) {
        candidates.push({ kind: 'deadline', key: `deadline:${t.id}:${t.remind_at}`, task: t, facts: { title: t.title, at: when(t) } });
      }
    }
    // The nearest first.
    candidates.sort((a, b) => (a.task?.remind_at ?? 0) - (b.task?.remind_at ?? 0));
  } else {
    const stuck = openTasks
      .filter((t) => t.repeat_rule === 'none' && t.remind_at != null && t.remind_at < now - 2 * DAY)
      .sort((a, b) => (a.remind_at ?? 0) - (b.remind_at ?? 0));
    for (const t of stuck) {
      candidates.push({
        kind: 'stuck',
        key: `stuck:${t.id}`,
        task: t,
        facts: { title: t.title, was_due: when(t), days_overdue: Math.floor((now - (t.remind_at ?? now)) / DAY) },
      });
    }
    const stale = openTasks.filter((t) => t.remind_at == null && t.created_at < now - 10 * DAY).sort((a, b) => a.created_at - b.created_at);
    for (const t of stale) {
      candidates.push({ kind: 'stale', key: `stale:${t.id}`, task: t, facts: { title: t.title, open_days: Math.floor((now - t.created_at) / DAY) } });
    }
  }

  for (const c of candidates) {
    const f = fresh(c);
    if (f) return f;
  }
  return null;
}
