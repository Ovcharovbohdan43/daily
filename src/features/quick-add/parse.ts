import { rule } from '@/features/tasks/recurrence';
import type { RepeatRule } from '@/features/tasks/types';
import { addDays, addMonths, atTime, DAY, HOUR, MINUTE } from '@/lib/dates';

/**
 * Natural-language date parsing for quick add (Russian + basic English).
 *   «позвонить Ивану завтра в 15»      → «Позвонить Ивану», завтра 15:00
 *   «продлить страховку через год»     → через год, 09:00
 *   «планёрка каждый понедельник в 10» → еженедельно, ближайший пн 10:00
 * Works on a lowercase copy with identical indices, so matched fragments can be cut from the title.
 * No lookbehind / \p{..} — keeps regexes portable to Hermes.
 */
export interface ParsedInput {
  title: string;
  remindAt: number | null;
  repeatRule: RepeatRule;
  /** Fragments recognised as date/time, for UI highlighting. */
  matched: string[];
  /** «важно», «срочно», «!!» → flagged as important. */
  important: boolean;
  /** True when a time of day was said; false when only a date was (the time is a 09:00 placeholder). */
  timeExplicit: boolean;
}

const W = 'a-zа-яё0-9';
/** Leading boundary group — every pattern starts with it; real match begins after group 1. */
const B = `(^|[^${W}])`;
/** Trailing boundary. */
const E = `(?![${W}])`;

const NUM_WORDS: Record<string, number> = {
  один: 1, одну: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7,
  восемь: 8, девять: 9, десять: 10, пятнадцать: 15, двадцать: 20, тридцать: 30, сорок: 40,
  one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30,
};
const NUM = `(\\d{1,3}|${Object.keys(NUM_WORDS).join('|')})`;

const MONTHS: [RegExp, number][] = [
  [/^янв|^jan/, 0], [/^фев|^feb/, 1], [/^мар|^mar/, 2], [/^апр|^apr/, 3], [/^ма[йя]|^may/, 4],
  [/^июн|^jun/, 5], [/^июл|^jul/, 6], [/^авг|^aug/, 7], [/^сен|^sep/, 8], [/^окт|^oct/, 9],
  [/^ноя|^nov/, 10], [/^дек|^dec/, 11],
];
const MONTH_WORD =
  '(январ[яь]|феврал[яь]|марта?|апрел[яь]|ма[йя]|июн[яь]|июл[яь]|августа?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь]|' +
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

// JS getDay(): 0 = Sunday
const WEEKDAYS: [string, number][] = [
  ['понедельник', 1], ['вторник', 2], ['среду', 3], ['среда', 3], ['четверг', 4], ['пятницу', 5], ['пятница', 5],
  ['субботу', 6], ['суббота', 6], ['воскресенье', 0],
  ['monday', 1], ['tuesday', 2], ['wednesday', 3], ['thursday', 4], ['friday', 5], ['saturday', 6], ['sunday', 0],
];
const WEEKDAY_WORD = `(${WEEKDAYS.map(([w]) => w).join('|')})`;

/** Forms used in sets: «по понедельникам и пятницам», «по пн, ср», «on mondays and fridays». */
const DAY_FORMS: [string, number][] = [
  ['понедельникам', 1], ['вторникам', 2], ['средам', 3], ['четвергам', 4], ['пятницам', 5], ['субботам', 6], ['воскресеньям', 0],
  ['пн', 1], ['вт', 2], ['ср', 3], ['чт', 4], ['пт', 5], ['сб', 6], ['вс', 0],
  ['mondays', 1], ['tuesdays', 2], ['wednesdays', 3], ['thursdays', 4], ['fridays', 5], ['saturdays', 6], ['sundays', 0],
  ['mon', 1], ['tue', 2], ['wed', 3], ['thu', 4], ['fri', 5], ['sat', 6], ['sun', 0],
  ...WEEKDAYS,
];
const DAY_ANY = `(?:${DAY_FORMS.map(([w]) => w).sort((a, b) => b.length - a.length).join('|')})`;
const DAY_PLURAL = '(?:понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)';
const DAY_SEP = '(?:\\s*,\\s*|\\s+и\\s+|\\s+and\\s+)(?:(?:каждый|каждую|каждое|every)\\s+)?';

function daysFrom(list: string): number[] {
  const words = list.split(/[\s,]+/).filter(Boolean);
  return words.map((w) => DAY_FORMS.find(([f]) => f === w)?.[1]).filter((d): d is number => d != null);
}

function num(s: string): number {
  return NUM_WORDS[s] ?? parseInt(s, 10);
}

function monthIndex(word: string): number {
  return MONTHS.find(([re]) => re.test(word))![1];
}

interface Hit {
  start: number;
  end: number;
}

export function parseQuickInput(text: string, now = Date.now()): ParsedInput {
  const lower = text.toLowerCase();
  const hits: Hit[] = [];

  /** Finds the first match, records its span, returns the groups after the boundary group. */
  const take = (pattern: string): string[] | null => {
    const re = new RegExp(B + pattern + E, 'i');
    const m = re.exec(lower);
    if (!m) return null;
    const start = m.index + m[1].length;
    const end = m.index + m[0].length;
    if (hits.some((h) => start < h.end && end > h.start)) return null;
    hits.push({ start, end });
    return m.slice(2).map((g) => g ?? '');
  };

  let repeatRule: RepeatRule = 'none';
  let day: Date | null = null; // date part (time ignored)
  let relative: number | null = null; // exact timestamp from «через N часов»
  let hour: number | null = null;
  let minute = 0;
  let weekdayForRepeat: number | null = null;

  // ---- importance ----
  const important = take('(важно|срочно|важное|срочное|important|urgent|asap)') != null || /!!/.test(text);
  if (/!!+/.test(text)) {
    const m = /!!+/.exec(text)!;
    hits.push({ start: m.index, end: m.index + m[0].length });
  }

  // ---- repeats ----
  let g: string[] | null;
  let daySet: number[] | null = null;
  let lastDay = false;
  if ((g = take(`(?:каждые|every)\\s+${NUM}\\s+(дн(?:я|ей)|недел[иь]|месяц(?:а|ев)|days|weeks|months)`))) {
    const unit = /^д|^day/.test(g[1]) ? 'd' : /^н|^week/.test(g[1]) ? 'w' : 'm';
    repeatRule = rule.every(Math.max(1, num(g[0])), unit);
  } else if ((g = take('(?:раз в|every other)\\s+(?:(\\d{1,3}|две|два|три)\\s+)?(недел[июьи]|weeks?|месяц(?:а|ев)?|months?)'))) {
    const n = g[0] ? num(g[0]) : /every other/.test(lower) ? 2 : 1;
    repeatRule = rule.every(n, /^н|^week/.test(g[1]) ? 'w' : 'm');
  } else if (take('(?:в\\s+)?(?:последний день месяца|конце месяца|конец месяца|last day of (?:the |every )?month|end of (?:the |every )?month)')) {
    repeatRule = 'lastday';
    lastDay = true;
  } else if (
    (g = take(`(?:по|on|every|каждый|каждую|каждое)\\s+(${DAY_ANY}(?:${DAY_SEP}${DAY_ANY})+)`)) ||
    (g = take(`(?:по|on)\\s+(${DAY_PLURAL})`))
  ) {
    const days = [...new Set(daysFrom(g[0]))];
    if (days.length === 1) {
      repeatRule = 'weekly';
      weekdayForRepeat = days[0];
    } else {
      daySet = days;
      repeatRule = rule.days(days);
    }
  } else if ((g = take(`(?:каждый|каждую|каждое|every)\\s+${WEEKDAY_WORD}`))) {
    repeatRule = 'weekly';
    weekdayForRepeat = WEEKDAYS.find(([w]) => w === g![0])![1];
  } else if (take('(каждый день|ежедневно|every day|daily)')) repeatRule = 'daily';
  else if (take('(по будням|каждый будний день|on weekdays|every weekday|weekdays)')) repeatRule = 'weekdays';
  else if (take('(каждую неделю|еженедельно|every week|weekly)')) repeatRule = 'weekly';
  else if (take('(каждый месяц|ежемесячно|every month|monthly)')) repeatRule = 'monthly';
  else if (take('(каждый год|ежегодно|every year|yearly|annually)')) repeatRule = 'yearly';

  // ---- relative: «через 2 часа», «через полчаса», «in 3 days» ----
  if ((g = take('(?:через|in)\\s+(полчаса|half an hour)'))) relative = now + 30 * MINUTE;
  else if ((g = take(`(?:через|in)\\s+(?:${NUM}\\s+)?(минут[уы]?|мин|час(?:а|ов)?|дн(?:я|ей)|день|сутки|недел[юиь]|месяц(?:а|ев)?|год(?:а)?|лет|minutes?|mins?|hours?|days?|weeks?|months?|years?)`))) {
    const n = g[0] ? num(g[0]) : 1;
    const unit = g[1];
    if (/^мин|^min/.test(unit)) relative = now + n * MINUTE;
    else if (/^час|^hour/.test(unit)) relative = now + n * HOUR;
    else if (/^д|^сут|^day/.test(unit)) day = addDays(now, n);
    else if (/^нед|^week/.test(unit)) day = addDays(now, 7 * n);
    else if (/^мес|^month/.test(unit)) day = addMonths(now, n);
    else day = addMonths(now, 12 * n);
  }

  // ---- day words ----
  if (!day && relative == null) {
    if (take('(послезавтра|day after tomorrow)')) day = addDays(now, 2);
    else if (take('(завтра|tomorrow)')) day = addDays(now, 1);
    else if (take('(сегодня|today|tonight)')) day = new Date(now);
  }

  // ---- weekday: «в пятницу», «on friday» ----
  if (!day && relative == null && weekdayForRepeat == null && (g = take(`(?:(?:во?|on)\\s+)?${WEEKDAY_WORD}`))) {
    const target = WEEKDAYS.find(([w]) => w === g![0])![1];
    let diff = (target - new Date(now).getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    day = addDays(now, diff);
  }

  // ---- exact time first, so «в 15.30» is not read as a date ----
  if (relative == null) {
    if ((g = take('(?:в|at|к)\\s*(\\d{1,2})[:.](\\d{2})')) || (g = take('(\\d{1,2}):(\\d{2})'))) {
      hour = +g[0];
      minute = +g[1];
    }
  }

  // ---- explicit date: «15 марта 2027», «15.03», «15.03.2027», «march 15» ----
  if (!day && relative == null) {
    if ((g = take(`(\\d{1,2})\\s+${MONTH_WORD}(?:\\s+(\\d{4}))?`))) {
      day = buildDate(now, +g[0], monthIndex(g[1]), g[2] ? +g[2] : null);
    } else if ((g = take(`${MONTH_WORD}\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?`))) {
      day = buildDate(now, +g[1], monthIndex(g[0]), g[2] ? +g[2] : null);
    } else if ((g = take('(\\d{1,2})[./](0?[1-9]|1[0-2])(?:[./](\\d{4}|\\d{2}))?'))) {
      const y = g[2] ? (g[2].length === 2 ? 2000 + +g[2] : +g[2]) : null;
      day = buildDate(now, +g[0], +g[1] - 1, y);
    }
  }

  // ---- remaining time forms ----
  if (relative == null && hour == null) {
    const hasContext = day != null || repeatRule !== 'none';
    if ((g = take('(?:в|at|к)\\s+(\\d{1,2})\\s*(?:час(?:а|ов|ам|у)?\\s*)?(утра|дня|вечера|ночи|am|pm)'))) {
      hour = adjustHour(+g[0], g[1]);
    } else if ((g = take('(?:в|at|к)\\s+(\\d{1,2})\\s*час(?:а|ов|ам|у)?'))) {
      hour = adjustHour(+g[0], '');
    } else if (
      // Bare «в 15» only next to a date («завтра в 15») or at the very end («позвонить в 15»),
      // so «отвезти в 2 офиса» stays untouched.
      (g = take(hasContext ? '(?:в|at|к)\\s+(\\d{1,2})' : '(?:в|at|к)\\s+(\\d{1,2})(?=\\s*[,.!?;]?\\s*$)'))
    ) {
      hour = adjustHour(+g[0], '');
    } else if ((g = take('(\\d{1,2})\\s*(am|pm)'))) {
      hour = adjustHour(+g[0], g[1]);
    } else if (take('(в полдень|at noon|noon)')) hour = 12;
    else if (take('(утром|in the morning)')) hour = 9;
    else if (take('(днём|днем|in the afternoon)')) hour = 14;
    else if (take('(вечером|in the evening|tonight)')) hour = 19;
  }
  if (hour != null && (hour > 23 || minute > 59)) {
    hour = null;
    minute = 0;
  }

  // ---- assemble ----
  let remindAt: number | null = null;
  if (relative != null) {
    remindAt = Math.ceil(relative / MINUTE) * MINUTE;
  } else if (daySet && !day) {
    // First chosen weekday whose time is still ahead.
    for (let i = 0; i < 8; i++) {
      const candidate = atTime(addDays(now, i), hour ?? 9, minute);
      if (daySet.includes(candidate.getDay()) && candidate.getTime() > now) {
        remindAt = candidate.getTime();
        break;
      }
    }
  } else if (lastDay && !day) {
    const d = new Date(now);
    remindAt = new Date(d.getFullYear(), d.getMonth() + 1, 0, hour ?? 9, minute).getTime();
    if (remindAt <= now) remindAt = new Date(d.getFullYear(), d.getMonth() + 2, 0, hour ?? 9, minute).getTime();
  } else if (weekdayForRepeat != null) {
    let diff = (weekdayForRepeat - new Date(now).getDay() + 7) % 7;
    let candidate = atTime(addDays(now, diff), hour ?? 9, minute).getTime();
    if (candidate <= now) candidate = atTime(addDays(now, diff + 7), hour ?? 9, minute).getTime();
    remindAt = candidate;
  } else if (day) {
    remindAt = atTime(day, hour ?? 9, minute).getTime();
    if (remindAt <= now && repeatRule !== 'none') remindAt = nextFuture(remindAt, now);
  } else if (hour != null) {
    remindAt = atTime(now, hour, minute).getTime();
    if (remindAt <= now) remindAt += DAY;
  } else if (repeatRule !== 'none') {
    remindAt = atTime(addDays(now, 1), 9).getTime();
  }
  // «по будням» must start on a weekday, otherwise the first fire would land on a weekend.
  if (remindAt != null && repeatRule === 'weekdays') {
    while ([0, 6].includes(new Date(remindAt).getDay())) remindAt = addDays(remindAt, 1).getTime();
  }

  // ---- title: cut matched fragments ----
  hits.sort((a, b) => b.start - a.start);
  let title = text;
  const matched: string[] = [];
  for (const h of hits) {
    matched.unshift(text.slice(h.start, h.end).trim());
    title = title.slice(0, h.start) + ' ' + title.slice(h.end);
  }
  title = title
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
    .trim();
  if (!title) title = text.trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);

  const timeExplicit = remindAt == null || relative != null || hour != null;
  if (remindAt == null && !important) return { title: text.trim(), remindAt: null, repeatRule: 'none', matched: [], important: false, timeExplicit: true };
  return { title, remindAt, repeatRule: remindAt == null ? 'none' : repeatRule, matched, important, timeExplicit };
}

/** Date with year inference: if the day already passed this year → next year. */
function buildDate(now: number, d: number, month: number, year: number | null): Date | null {
  if (d < 1 || d > 31) return null;
  const today = new Date(now);
  const y = year ?? today.getFullYear();
  let date = new Date(y, month, d);
  if (date.getMonth() !== month) return null; // 31 февраля
  if (year == null && date.getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) {
    date = new Date(y + 1, month, d);
  }
  return date;
}

/** «в 3» in a work diary almost always means 15:00; qualifiers win. */
function adjustHour(h: number, qualifier: string): number {
  if (qualifier === 'вечера' || qualifier === 'дня' || qualifier === 'pm') return h < 12 ? h + 12 : h;
  if (qualifier === 'утра' || qualifier === 'am') return h === 12 ? 0 : h;
  if (qualifier === 'ночи') return h === 12 ? 0 : h;
  return h >= 1 && h <= 6 ? h + 12 : h;
}

function nextFuture(ts: number, now: number): number {
  let t = ts;
  while (t <= now) t = addDays(t, 1).getTime();
  return t;
}
