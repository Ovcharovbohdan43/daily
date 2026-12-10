import { addDays, addMonths } from '@/lib/dates';

import type { RepeatRule } from './types';

/**
 * Repeat rules (stored as text in tasks.repeat_rule):
 *   none | daily | weekdays | weekly | monthly | yearly      — classic
 *   every_<N>_d | every_<N>_w | every_<N>_m                  — every N days / weeks / months
 *   days_<0-6>[_<0-6>…]                                      — chosen weekdays (0 = Sunday), e.g. days_1_3_5
 *   lastday                                                  — last day of every month
 */
export type ParsedRule =
  | { kind: 'none' }
  | { kind: 'interval'; n: number; unit: 'd' | 'w' | 'm' | 'y' }
  | { kind: 'weekdays'; days: number[] }
  | { kind: 'lastday' };

export function parseRule(rule: RepeatRule): ParsedRule {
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
};

function lastDayOfMonth(base: number, monthOffset: number): number {
  const d = new Date(base);
  const target = new Date(d.getFullYear(), d.getMonth() + monthOffset + 1, 0, d.getHours(), d.getMinutes(), 0, 0);
  return target.getTime();
}

/**
 * Up to `limit` occurrences strictly after `after`, starting from anchor.
 * Month-based rules are computed from the anchor (not chained), so the 31st stays the 31st where possible.
 */
export function occurrencesAfter(anchor: number, repeat: RepeatRule, after: number, limit: number): number[] {
  const r = parseRule(repeat);
  const out: number[] = [];
  if (r.kind === 'none') {
    if (anchor > after) out.push(anchor);
    return out;
  }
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
    } else {
      current = addDays(anchor, i).getTime();
      if (!r.days.includes(new Date(current).getDay())) continue;
    }
    if (current > after) out.push(current);
  }
  return out;
}

/** First occurrence strictly after `after` (used when a repeating task is marked done). */
export function nextOccurrence(anchor: number, repeat: RepeatRule, after: number): number | null {
  return occurrencesAfter(anchor, repeat, after, 1)[0] ?? null;
}
