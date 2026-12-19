import { rule, untilForCount, withUntil } from '@/features/tasks/recurrence';
import type { RepeatRule } from '@/features/tasks/types';
import { addDays, atTime, endOfDay } from '@/lib/dates';
import type { PickedFile } from '@/features/attachments/types';

/**
 * PURE: turns the server's JSON into tasks the app can save. Never trusts the input:
 * every field is checked, anything odd falls back to a safe default. Unit-tested.
 */
export interface RawTask {
  title?: unknown;
  notes?: unknown;
  remind_at?: unknown;
  time_said?: unknown;
  repeat?: {
    kind?: unknown;
    every_n?: unknown;
    every_unit?: unknown;
    weekdays?: unknown;
    /** monthly_nth: 1…4, or -1 for the last. */
    nth?: unknown;
    /** Last day of the series, YYYY-MM-DD (inclusive). */
    until?: unknown;
    /** Total number of times; turned into an end date from the anchor. */
    count?: unknown;
  } | null;
  list_id?: unknown;
  important?: unknown;
  pre_remind_min?: unknown;
  checklist?: unknown;
}

export interface DraftTask {
  key: string;
  include: boolean;
  title: string;
  notes: string;
  remindAt: number | null;
  /** False when only a date was said: the time is a placeholder and must be asked. */
  timeOfDayKnown: boolean;
  repeatRule: RepeatRule;
  list: string;
  important: boolean;
  preRemindMin: number | null;
  checklist: string[];
  /** Photos and files added on the review screen with the paperclip. */
  attachments: PickedFile[];
  /** Clarifying questions already answered on the review screen (not asked twice). */
  timeAsked?: boolean;
  preAsked?: boolean;
  /** The user already agreed to keep this time despite another task nearby (asked again if the time changes). */
  clashOkAt?: number;
  /** Title of the open task (or an earlier card) this one repeats; such cards start unticked. */
  duplicateOf?: string;
}

const PRE_REMIND = new Set([15, 60, 1440, 4320, 10080, 43200]);
const MAX_TASKS = 30;
const MAX_ITEMS = 40;

/** «2026-12-10T15:00» as local wall-clock time; null if malformed or impossible (31 Feb). */
export function parseLocal(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(y, mo - 1, d, h, mi, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59) return null;
  return date.getTime();
}

/** Server repeat object → app rule, with its end date. `anchor` (the first time) is needed for `count`. */
export function toRepeat(r: RawTask['repeat'], anchor: number | null = null): RepeatRule {
  const base = baseRepeat(r);
  if (base === 'none' || !r) return base;
  if (typeof r.until === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.until.trim());
    const until = m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    if (until && until.getMonth() === +m![2] - 1 && (anchor == null || endOfDay(until).getTime() >= anchor)) {
      return withUntil(base, endOfDay(until).getTime());
    }
  }
  if (typeof r.count === 'number' && r.count >= 1 && anchor != null) {
    const last = untilForCount(anchor, base, Math.round(r.count));
    if (last != null) return withUntil(base, endOfDay(last).getTime());
  }
  return base;
}

function baseRepeat(r: RawTask['repeat']): RepeatRule {
  if (!r || typeof r.kind !== 'string') return 'none';
  switch (r.kind) {
    case 'daily':
    case 'weekdays':
    case 'weekly':
    case 'monthly':
    case 'yearly':
      return r.kind;
    case 'last_day_of_month':
      return 'lastday';
    case 'every_n': {
      const n = typeof r.every_n === 'number' ? Math.round(r.every_n) : NaN;
      const unit = r.every_unit === 'day' ? 'd' : r.every_unit === 'week' ? 'w' : r.every_unit === 'month' ? 'm' : null;
      return n >= 1 && n <= 365 && unit ? rule.every(n, unit) : 'none';
    }
    case 'monthly_nth': {
      const wd = Array.isArray(r.weekdays) ? r.weekdays.find((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : undefined;
      const n = typeof r.nth === 'number' ? Math.round(r.nth) : NaN;
      return wd != null && (n === -1 || (n >= 1 && n <= 4)) ? rule.nth(n, wd) : 'none';
    }
    case 'on_weekdays': {
      const days = Array.isArray(r.weekdays) ? r.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
      return days.length ? rule.days(days) : 'none';
    }
    default:
      return 'none';
  }
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function toDrafts(raw: unknown, listIds: string[], now = Date.now()): DraftTask[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftTask[] = [];
  for (const [i, item] of raw.slice(0, MAX_TASKS).entries()) {
    if (!item || typeof item !== 'object') continue;
    const t = item as RawTask;
    const title = text(t.title, 300);
    if (!title) continue;
    let remindAt = parseLocal(t.remind_at);
    const hasRepeat = baseRepeat(t.repeat) !== 'none';
    // Older servers do not send time_said: treat their times as known.
    let timeOfDayKnown = t.time_said !== false;
    // A repeat needs an anchor: default to tomorrow 09:00, time to be asked.
    if (remindAt == null && hasRepeat) {
      remindAt = atTime(addDays(now, 1), 9).getTime();
      timeOfDayKnown = false;
    }
    const repeatRule = toRepeat(t.repeat, remindAt);
    const pre = typeof t.pre_remind_min === 'number' && PRE_REMIND.has(t.pre_remind_min) && remindAt != null ? t.pre_remind_min : null;
    const checklist = Array.isArray(t.checklist)
      ? t.checklist.map((c) => text(c, 200)).filter(Boolean).slice(0, MAX_ITEMS)
      : [];
    out.push({
      key: `${i}_${title}`,
      include: true,
      title: title.charAt(0).toUpperCase() + title.slice(1),
      notes: text(t.notes, 2000),
      remindAt,
      timeOfDayKnown: remindAt == null ? true : timeOfDayKnown,
      repeatRule,
      list: typeof t.list_id === 'string' && listIds.includes(t.list_id) ? t.list_id : 'inbox',
      important: t.important === true,
      preRemindMin: pre,
      checklist,
      attachments: [],
    });
  }
  return out;
}

/** Context the server needs to resolve «завтра в 3» correctly. */
export function buildContext(now: number, lists: { id: string; name: string; icon?: string; examples?: string[] }[]) {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];
  let timezone = 'local';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  } catch {
    // Intl may be unavailable; the local time above is what matters.
  }
  return { now: local, weekday, timezone, lists };
}
