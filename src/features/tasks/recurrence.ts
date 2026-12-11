import { addDays, addMonths } from '@/lib/dates';

import type { RepeatRule } from './types';

/**
 * Repeat rules (stored as text in tasks.repeat_rule):
 *   none | daily | weekdays | weekly | monthly | yearly      — classic
 *   every_<N>_d | every_<N>_w | every_<N>_m                  — every N days / weeks / months
 *   days_<0-6>[_<0-6>…]                                      — chosen weekdays (0 = Sunday), e.g. days_1_3_5
 *   lastday                                                  — last day of every month
 *   nth_<1-4|-1>_<0-6>                                       — N-th (or last) weekday of every month: nth_1_1 = first Monday
 * Any rule may end on a date: «<rule>;until=YYYYMMDD» (inclusive, local day). Because the end date
 * lives inside the rule, every place that walks occurrences respects it without knowing about it.
 */
export type ParsedRule =
  | { kind: 'none' }
  | { kind: 'interval'; n: number; unit: 'd' | 'w' | 'm' | 'y' }
  | { kind: 'weekdays'; days: number[] }
  | { kind: 'lastday' }
  | { kind: 'nth'; n: number; weekday: number };

const UNTIL = /;until=(\d{4})(\d{2})(\d{2})$/;

/** The rule without its end date, and the end as the last millisecond of that local day (or null). */
export function splitRule(r: RepeatRule): { base: RepeatRule; until: number | null } {
  const m = UNTIL.exec(r);
  if (!m) return { base: r, until: null };
  const until = new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999).getTime();
  return { base: r.slice(0, m.index) as RepeatRule, until };
}

/** Attaches (or with null removes) an end date. 'none' never carries one. */
export function withUntil(r: RepeatRule, until: number | null): RepeatRule {
  const { base } = splitRule(r);
  if (until == null || base === 'none') return base;
  const d = new Date(until);
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${base};until=${stamp}` as RepeatRule;
}

export function parseRule(full: RepeatRule): ParsedRule {
  const { base: rule } = splitRule(full);
  switch (rule) {
    case 'none':
      return { kind: 'none' };
    case 'daily':
      return { kind: 'interval', n: 1, unit: 'd' };
    case 'weekly':
      return { kind: 'interval', n: 1, unit: 'w' };
    case 'monthly':
      return { kind: 'interval', n: 1, unit: 'm' };
    case 'yearly':
      return { kind: 'interval', n: 1, unit: 'y' };
    case 'weekdays':
      return { kind: 'weekdays', days: [1, 2, 3, 4, 5] };
    case 'lastday':
      return { kind: 'lastday' };
  }
  const every = /^every_(\d{1,3})_([dwm])$/.exec(rule);
  if (every && +every[1] > 0) return { kind: 'interval', n: +every[1], unit: every[2] as 'd' | 'w' | 'm' };
  const days = /^days_([0-6](?:_[0-6])*)$/.exec(rule);
  if (days) return { kind: 'weekdays', days: [...new Set(days[1].split('_').map(Number))].sort() };
  const nth = /^nth_(-1|[1-4])_([0-6])$/.exec(rule);
  if (nth) return { kind: 'nth', n: +nth[1], weekday: +nth[2] };
  return { kind: 'none' };
}

/** Builders used by the UI and the text parser. */
export const rule = {
  every: (n: number, unit: 'd' | 'w' | 'm'): RepeatRule =>
    n === 1 ? ({ d: 'daily', w: 'weekly', m: 'monthly' } as const)[unit] : (`every_${n}_${unit}` as RepeatRule),
  days: (days: number[]): RepeatRule => {
    const set = [...new Set(days)].sort();
    if (set.join() === '1,2,3,4,5') return 'weekdays';
    if (set.length === 7) return 'daily';
    if (set.length === 0) return 'none';
    return `days_${set.join('_')}` as RepeatRule;
  },
  /** n = 1…4, or -1 for the last such weekday of the month. */
  nth: (n: number, weekday: number): RepeatRule => `nth_${n}_${weekday}` as RepeatRule,
};

/** Which «N-th weekday» a date is: { n: 1…5, last: true when it is the month's last such weekday }. */
export function nthOfMonth(ts: number): { n: number; weekday: number; last: boolean } {
  const d = new Date(ts);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { n: Math.ceil(d.getDate() / 7), weekday: d.getDay(), last: d.getDate() + 7 > daysInMonth };
}

/** Day of month of the N-th (or last, n = -1) `weekday` in that month. */
function nthWeekdayDate(year: number, month: number, n: number, weekday: number): number {
  if (n === -1) {
    const last = new Date(year, month + 1, 0);
    return last.getDate() - ((last.getDay() - weekday + 7) % 7);
  }
  const first = new Date(year, month, 1).getDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

function lastDayOfMonth(base: number, monthOffset: number): number {
  const d = new Date(base);
  const target = new Date(d.getFullYear(), d.getMonth() + monthOffset + 1, 0, d.getHours(), d.getMinutes(), 0, 0);
  return target.getTime();
}

/**
 * Up to `limit` occurrences strictly after `after`, starting from anchor and ending at the rule's
 * end date, if it has one. Month-based rules are computed from the anchor (not chained), so the
 * 31st stays the 31st where possible.
 */
export function occurrencesAfter(anchor: number, repeat: RepeatRule, after: number, limit: number): number[] {
  const r = parseRule(repeat);
  const { until } = splitRule(repeat);
  const out: number[] = [];
  if (r.kind === 'none') {
    if (anchor > after) out.push(anchor);
    return out;
  }
  const a = new Date(anchor);
  // Safety cap: 100k steps covers ~270 years of daily repeats.
  for (let i = 0; out.length < limit && i < 100_000; i++) {
    let current: number;
    if (r.kind === 'interval') {
      if (r.unit === 'd') current = addDays(anchor, i * r.n).getTime();
      else if (r.unit === 'w') current = addDays(anchor, i * 7 * r.n).getTime();
      else if (r.unit === 'm') current = addMonths(anchor, i * r.n).getTime();
      else current = addMonths(anchor, i * 12 * r.n).getTime();
    } else if (r.kind === 'lastday') {
      current = lastDayOfMonth(anchor, i);
      if (current < anchor) continue;
    } else if (r.kind === 'nth') {
      const month = new Date(a.getFullYear(), a.getMonth() + i, 1); // normalises the year
      const day = nthWeekdayDate(month.getFullYear(), month.getMonth(), r.n, r.weekday);
      current = new Date(month.getFullYear(), month.getMonth(), day, a.getHours(), a.getMinutes()).getTime();
      if (current < anchor) continue;
    } else {
      current = addDays(anchor, i).getTime();
      if (!r.days.includes(new Date(current).getDay())) continue;
    }
    if (until != null && current > until) break;
    if (current > after) out.push(current);
  }
  return out;
}

/** First occurrence strictly after `after` (used when a repeating task is marked done); null when the series is over. */
export function nextOccurrence(anchor: number, repeat: RepeatRule, after: number): number | null {
  return occurrencesAfter(anchor, repeat, after, 1)[0] ?? null;
}

/** End date that gives exactly `count` occurrences starting at the anchor (for «10 раз»). */
export function untilForCount(anchor: number, repeat: RepeatRule, count: number): number | null {
  const { base } = splitRule(repeat);
  const occ = occurrencesAfter(anchor, base, anchor - 1, Math.max(1, Math.min(count, 1000)));
  return occ.length ? occ[occ.length - 1] : null;
}
