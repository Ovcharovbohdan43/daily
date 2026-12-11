import { nextOccurrence, occurrencesAfter, rule, untilForCount, withUntil } from '@/features/tasks/recurrence';
import type { RepeatRule } from '@/features/tasks/types';
import { addDays, addMonths, atTime, DAY, endOfDay, HOUR, MINUTE } from '@/lib/dates';

/**
 * Natural-language date parsing for quick add (Russian + English).
 *   «позвонить Ивану завтра в 15»            → «Позвонить Ивану», завтра 15:00
 *   «напомни купить цветы в полвосьмого»     → «Купить цветы», 19:30 (filler cut, «пол-» time)
 *   «отчёт к следующей пятнице, напомни за день»     → пятница следующей недели, напоминание за день
 *   «планёрка каждый понедельник в 10 #работа» → еженедельно, пн 10:00, список «Работа»
 * Works on a lowercase copy with identical indices, so matched fragments can be cut from the title.
 * No lookbehind / \p{..} — keeps regexes portable to Hermes.
 */
export interface ParsedInput {
  title: string;
  remindAt: number | null;
  repeatRule: RepeatRule;
  /** Fragments recognised as date/time, for UI highlighting. */
  matched: string[];
  /** «важно», «срочно», «обязательно», «!!» → flagged as important. */
  important: boolean;
  /** True when a time of day was said; false when only a date was (the time is a 09:00 placeholder). */
  timeExplicit: boolean;
  /** «напомни за час», «за 2 дня», «a day before»: early reminder in minutes (only with a time). */
  preRemindMin: number | null;
  /** «#работа» → «работа»: the caller matches it against list names. */
  listTag: string | null;
}

const W = 'a-zа-яё0-9';
/** Leading boundary group — every pattern starts with it; real match begins after group 1. */
const B = `(^|[^${W}])`;
/** Trailing boundary. */
const E = `(?![${W}])`;

const NUM_WORDS: Record<string, number> = {
  один: 1, одну: 1, одна: 1, два: 2, две: 2, пару: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7,
  восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, пятнадцать: 15, двадцать: 20,
  тридцать: 30, сорок: 40,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};
const NUM = `(\\d{1,3}|${Object.keys(NUM_WORDS).join('|')})`;
/** Clock hour said as digits or as a word: «в 7», «в семь», «at seven». */
const HOUR_WORDS = Object.keys(NUM_WORDS).filter((w) => NUM_WORDS[w] >= 1 && NUM_WORDS[w] <= 12 && w !== 'пару');
const HOUR_DIGITS = '(\\d{1,2})';
const HOUR_ANY = `(\\d{1,2}|${HOUR_WORDS.join('|')})`;
/** «половина восьмого», «четверть девятого»: the genitive ordinal names the NEXT hour. */
const ORD_GEN: Record<string, number> = {
  первого: 1, второго: 2, третьего: 3, четвёртого: 4, четвертого: 4, пятого: 5, шестого: 6,
  седьмого: 7, восьмого: 8, девятого: 9, десятого: 10, одиннадцатого: 11, двенадцатого: 12,
};
const ORD = `(${Object.keys(ORD_GEN).join('|')})`;
const QUAL = '(утра|дня|вечера|ночи|am|pm|a\\.m\\.|p\\.m\\.)';

const MONTHS: [RegExp, number][] = [
  [/^янв|^jan/, 0], [/^фев|^feb/, 1], [/^мар|^mar/, 2], [/^апр|^apr/, 3], [/^ма[йя]|^may/, 4],
  [/^июн|^jun/, 5], [/^июл|^jul/, 6], [/^авг|^aug/, 7], [/^сен|^sep/, 8], [/^окт|^oct/, 9],
  [/^ноя|^nov/, 10], [/^дек|^dec/, 11],
];
const MONTH_WORD =
  '(январ[яь]|феврал[яь]|марта?|апрел[яь]|ма[йя]|июн[яь]|июл[яь]|августа?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь]|' +
  'янв|фев|мар|апр|июн|июл|авг|сент?|окт|ноя|дек|' +
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';

// JS getDay(): 0 = Sunday. Nominative / accusative / genitive («до пятницы») / dative («к пятнице»).
const WEEKDAYS: [string, number][] = [
  ['понедельник', 1], ['понедельника', 1], ['понедельнику', 1],
  ['вторник', 2], ['вторника', 2], ['вторнику', 2],
  ['среду', 3], ['среда', 3], ['среды', 3], ['среде', 3],
  ['четверг', 4], ['четверга', 4], ['четвергу', 4],
  ['пятницу', 5], ['пятница', 5], ['пятницы', 5], ['пятнице', 5],
  ['субботу', 6], ['суббота', 6], ['субботы', 6], ['субботе', 6],
  ['воскресенье', 0], ['воскресенья', 0], ['воскресенью', 0],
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

/** «каждый ВТОРОЙ вторник месяца», «last friday of the month»: 1…4, -1 = last. */
const NTH_WORDS: [RegExp, number][] = [
  [/^(перв|first|1)/, 1], [/^(втор|second|2)/, 2], [/^(трет|third|3)/, 3], [/^(четв|fourth|4)/, 4], [/^(последн|last)/, -1],
];
const NTH_WORD =
  '(перв(?:ый|ую|ое)|втор(?:ой|ую|ое)|трет(?:ий|ью|ье)|четв[её]рт(?:ый|ую|ое)|последн(?:ий|юю|ее)|first|second|third|fourth|last|[1-4]-?(?:й|ю|е|я|st|nd|rd|th))';

/** «напомни мне», «не забыть», «remind me to» at the very start: not part of the task itself. */
const FILLER = /^\s*(?:напомни(?:те)?(?:\s+мне)?(?:\s+(?:о том,?\s+)?(?:что|чтобы))?|не\s+забыть|не\s+забудь(?:те)?|remind\s+me\s+to|remind\s+me|(?:don'?t|do not)\s+forget\s+to)\s+/i;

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

function weekdayIndex(word: string): number {
  return WEEKDAYS.find(([w]) => w === word)![1];
}

/** Minutes in one unit word: «минут», «ч», «дня», «weeks»… */
function unitMinutes(unit: string): number {
  if (/^мин|^min/.test(unit)) return 1;
  if (/^ч|^hour/.test(unit)) return 60;
  if (/^д|^сут|^day/.test(unit)) return 24 * 60;
  if (/^нед|^week/.test(unit)) return 7 * 24 * 60;
  return 30 * 24 * 60;
}

interface Hit {
  start: number;
  end: number;
}

export function parseQuickInput(text: string, now = Date.now()): ParsedInput {
  const lower = text.toLowerCase();
  const hits: Hit[] = [];
  let lastHit: Hit | null = null;

  /** Finds the first match, records its span, returns the groups after the boundary group. */
  const take = (pattern: string): string[] | null => {
    const re = new RegExp(B + pattern + E, 'gi');
    let m: RegExpExecArray | null;
    // Skip matches overlapping an earlier hit and try further along the text.
    while ((m = re.exec(lower))) {
      const start = m.index + m[1].length;
      const end = m.index + m[0].length;
      if (hits.some((h) => start < h.end && end > h.start)) {
        // Retry from the next character: a shorter match may start inside this one.
        re.lastIndex = m.index + 1;
        continue;
      }
      lastHit = { start, end };
      hits.push(lastHit);
      return m.slice(2).map((g) => g ?? '');
    }
    return null;
  };

  let repeatRule: RepeatRule = 'none';
  let day: Date | null = null; // date part (time ignored)
  let relative: number | null = null; // exact timestamp from «через N часов»
  let hour: number | null = null;
  let minute = 0;
  /** Time implied by the words themselves: «каждое утро», «tonight». Used when no time was said. */
  let impliedHour: number | null = null;
  let weekdayForRepeat: number | null = null;

  // ---- filler at the start: «напомни мне», «не забыть», «remind me to» ----
  const filler = FILLER.exec(lower);
  if (filler && filler[0].length < lower.trim().length) hits.push({ start: 0, end: filler[0].length });

  // ---- list tag: «#работа» ----
  let g: string[] | null;
  let listTag: string | null = null;
  if ((g = take('#([a-zа-яё0-9_\\-]{1,40})'))) listTag = g[0];

  // ---- importance ----
  const important =
    take('(?:очень\\s+)?(важно|срочно|важное|срочное|обязательно|important|urgent|asap|high priority)') != null || /!!/.test(text);
  if (/!!+/.test(text)) {
    const m = /!!+/.exec(text)!;
    hits.push({ start: m.index, end: m.index + m[0].length });
  }

  // ---- early reminder: «напомни за час», «за 2 дня», «за полчаса», «a day before» ----
  let preRemindMin: number | null = null;
  let preHit: Hit | null = null;
  if ((g = take('(?:напомн(?:и|ить)(?:\\s+мне)?\\s+)?за\\s+(полчаса)'))) {
    preRemindMin = 30;
    preHit = lastHit;
  } else if (
    (g = take(`(?:напомн(?:и|ить)(?:\\s+мне)?\\s+)?за\\s+(?:${NUM}\\s+)?(минут[уы]?|мин|час(?:а|ов)?|ч|дн(?:я|ей)|день|сутки|недел[юиь]|месяц(?:а|ев)?)`)) ||
    (g = take(`(?:remind me\\s+)?(?:${NUM}|an?)?\\s*(minutes?|mins?|hours?|days?|weeks?)\\s+(?:before|ahead|early)`))
  ) {
    const n = g[0] && g[0] in NUM_WORDS ? NUM_WORDS[g[0]] : g[0] && /^\d/.test(g[0]) ? +g[0] : 1;
    const min = n * unitMinutes(g[1]);
    if (min > 0 && min <= 60 * 24 * 60) {
      preRemindMin = min;
      preHit = lastHit;
    }
  }

  // ---- repeats ----
  let daySet: number[] | null = null;
  let lastDay = false;
  let nthMonthly = false;
  if ((g = take(`(?:(?:каждый|каждую|каждое|every|по|on)\\s+)?(?:the\\s+)?${NTH_WORD}\\s+${WEEKDAY_WORD}\\s+(?:каждого\\s+|of\\s+(?:the|every|each)\\s+)?(?:месяца|month)`))) {
    const n = NTH_WORDS.find(([re]) => re.test(g![0]))![1];
    repeatRule = rule.nth(n, weekdayIndex(g[1]));
    nthMonthly = true;
  } else if ((g = take(`(?:каждые|every)\\s+${NUM}\\s+(дн(?:я|ей)|недел[иь]|месяц(?:а|ев)|days|weeks|months)`))) {
    const unit = /^д|^day/.test(g[1]) ? 'd' : /^н|^week/.test(g[1]) ? 'w' : 'm';
    repeatRule = rule.every(Math.max(1, num(g[0])), unit);
  } else if (take('(?:каждые\\s+полгода|раз\\s+в\\s+полгода|every\\s+six\\s+months|every\\s+half\\s+(?:a\\s+)?year)')) {
    repeatRule = rule.every(6, 'm');
  } else if (take('(?:раз\\s+в\\s+квартал|ежеквартально|каждый\\s+квартал|quarterly|every\\s+quarter)')) {
    repeatRule = rule.every(3, 'm');
  } else if ((g = take('(?:раз в|every other)\\s+(?:(\\d{1,3}|две|два|три)\\s+)?(недел[июьи]|weeks?|месяц(?:а|ев)?|months?|дн(?:я|ей)|days?|день)'))) {
    const n = g[0] ? num(g[0]) : /every other/.test(lower) ? 2 : 1;
    repeatRule = rule.every(n, /^н|^week/.test(g[1]) ? 'w' : /^д|^day/.test(g[1]) ? 'd' : 'm');
  } else if (take('(?:раз в год)')) {
    repeatRule = 'yearly';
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
    weekdayForRepeat = weekdayIndex(g[0]);
  } else if ((g = take('(каждое утро|по утрам|every morning|каждый вечер|по вечерам|every evening|every night|каждую ночь)'))) {
    repeatRule = 'daily';
    impliedHour = /утр|morning/.test(g[0]) ? 9 : /ноч|night/.test(g[0]) ? 22 : 19;
  } else if (take('(каждый день|ежедневно|every day|daily|раз в день)')) repeatRule = 'daily';
  else if (take('(по будням|каждый будний день|on weekdays|every weekday|weekdays)')) repeatRule = 'weekdays';
  else if (take('(по выходным|каждые выходные|on weekends|every weekend)')) {
    daySet = [6, 0];
    repeatRule = rule.days(daySet);
  } else if (take('(каждую неделю|еженедельно|every week|weekly)')) repeatRule = 'weekly';
  else if (take('(каждый месяц|ежемесячно|every month|monthly)')) repeatRule = 'monthly';
  else if (take('(каждый год|ежегодно|every year|yearly|annually)')) repeatRule = 'yearly';

  // ---- end of a series: «до 20 декабря», «до конца месяца», «в течение 2 недель», «10 раз» ----
  let untilDay: Date | null = null;
  let count: number | null = null;
  if (repeatRule !== 'none') {
    const end = '(?:до|по|until|till|through)\\s+';
    if ((g = take(`${end}(\\d{1,2})(?:-?го)?\\s+${MONTH_WORD}(?:\\s+(\\d{4}))?`))) {
      untilDay = buildDate(now, +g[0], monthIndex(g[1]), g[2] ? +g[2] : null);
    } else if ((g = take(`${end}${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`))) {
      untilDay = buildDate(now, +g[1], monthIndex(g[0]), g[2] ? +g[2] : null);
    } else if ((g = take(`${end}(\\d{1,2})[./](0?[1-9]|1[0-2])(?:[./](\\d{4}|\\d{2}))?`))) {
      untilDay = buildDate(now, +g[0], +g[1] - 1, g[2] ? (g[2].length === 2 ? 2000 + +g[2] : +g[2]) : null);
    } else if ((g = take('(?:до|until|till)\\s+(?:the\\s+)?(?:конца|end\\s+of(?:\\s+the|\\s+this)?)\\s+(недели|месяца|года|week|month|year)'))) {
      const d = new Date(now);
      untilDay = /^(нед|week)/.test(g[0])
        ? addDays(now, (7 - d.getDay()) % 7) // Sunday
        : /^(мес|month)/.test(g[0])
          ? new Date(d.getFullYear(), d.getMonth() + 1, 0)
          : new Date(d.getFullYear(), 11, 31);
    } else if ((g = take(`(?:до|until|till)\\s+(?:следующ(?:его|ей)\\s+|next\\s+)?${WEEKDAY_WORD}`))) {
      untilDay = addDays(now, (weekdayIndex(g[0]) - new Date(now).getDay() + 7) % 7 || 7);
    } else if ((g = take(`(?:в\\s+течение|for(?:\\s+the\\s+next)?)\\s+(?:(${NUM.slice(1, -1)}|an?)\\s+)?(дн(?:я|ей)|день|недел[июь]|месяц(?:а|ев)?|год(?:а)?|days?|weeks?|months?|years?)`))) {
      const n = g[0] && g[0] in NUM_WORDS ? NUM_WORDS[g[0]] : g[0] && /^\d/.test(g[0]) ? +g[0] : 1;
      const u = g[1];
      // «в течение недели» = this day and the six after it.
      untilDay = /^(д|day)/.test(u) ? addDays(now, n - 1) : /^(н|week)/.test(u) ? addDays(now, 7 * n - 1) : addDays(addMonths(now, /^(м|month)/.test(u) ? n : 12 * n), -1);
    } else if ((g = take(`(${NUM.slice(1, -1)})\\s+(?:раза?|times)(?!\\s+(?:в|a|per)${E})`))) {
      count = num(g[0]);
    }
  }

  // ---- relative: «через 2 часа», «через полтора часа», «in an hour» ----
  if (take('(?:через|in)\\s+(?:полтора\\s+часа|1[.,]5\\s+(?:часа|hours?)|an?\\s+hour\\s+and\\s+a\\s+half)')) relative = now + 90 * MINUTE;
  else if (take('(?:через|in)\\s+(?:полчаса|half an hour)')) relative = now + 30 * MINUTE;
  else if ((g = take(`(?:через|in)\\s+(?:(${NUM.slice(1, -1)}|an?)\\s*)?(минут[уы]?|мин|час(?:а|ов)?|ч|дн(?:я|ей)|день|сутки|недел[юиь]|месяц(?:а|ев)?|год(?:а)?|лет|minutes?|mins?|hours?|days?|weeks?|months?|years?)`))) {
    const n = g[0] && g[0] in NUM_WORDS ? NUM_WORDS[g[0]] : g[0] && /^\d/.test(g[0]) ? +g[0] : 1;
    const unit = g[1];
    if (/^мин|^min/.test(unit)) relative = now + n * MINUTE;
    else if (/^ч|^hour/.test(unit)) relative = now + n * HOUR;
    else if (/^д|^сут|^day/.test(unit)) day = addDays(now, n);
    else if (/^нед|^week/.test(unit)) day = addDays(now, 7 * n);
    else if (/^мес|^month/.test(unit)) day = addMonths(now, n);
    else day = addMonths(now, 12 * n);
  }

  // ---- day words: «завтра», «на послезавтра», «tonight», «this morning» ----
  if (!day && relative == null) {
    if (take('(?:(?:на|до|by|for)\\s+)?(?:послезавтра|day after tomorrow)')) day = addDays(now, 2);
    else if (take('(?:(?:на|до|by|for)\\s+)?(?:завтра|tomorrow)')) day = addDays(now, 1);
    else if ((g = take('(?:(?:на|до|by|for)\\s+)?(сегодня|today|tonight|this morning|this afternoon|this evening)'))) {
      day = new Date(now);
      if (g[0] === 'tonight' || g[0] === 'this evening') impliedHour = 19;
      else if (g[0] === 'this morning') impliedHour = 9;
      else if (g[0] === 'this afternoon') impliedHour = 14;
    }
  }

  // ---- weekday: «в пятницу», «к следующей среде», «до пятницы», «this friday», «next monday» ----
  if (
    !day &&
    relative == null &&
    weekdayForRepeat == null &&
    (g = take(`(?:(?:во?|on|к|ко|до|by|until)\\s+)?(?:(следующ(?:ий|ую|ее|ей|его)|эт(?:от|у|о|ой)|ближайш(?:ий|ую|ее|ей)|next|this|coming)\\s+)?${WEEKDAY_WORD}`))
  ) {
    const target = weekdayIndex(g[1]);
    const dow = new Date(now).getDay();
    if (/^(следующ|next)/.test(g[0])) {
      // The weekday of NEXT week (Monday-based), as people mean «в следующий вторник».
      const toNextMonday = (8 - dow) % 7 || 7;
      day = addDays(now, toNextMonday + ((target + 6) % 7));
    } else {
      let diff = (target - dow + 7) % 7;
      // Plain «в среду» said on a Wednesday means next week; «в эту среду» means today.
      if (diff === 0 && !g[0]) diff = 7;
      day = addDays(now, diff);
    }
  }

  // ---- week-level words: «на следующей неделе», «на выходных», «в конце недели», «next month» ----
  if (!day && relative == null && weekdayForRepeat == null && !daySet) {
    const dow = new Date(now).getDay();
    const toNextMonday = (8 - dow) % 7 || 7;
    if (take('(?:(?:в\\s+)?начале\\s+следующей\\s+недели|на\\s+следующей\\s+неделе|(?:early\\s+)?next\\s+week)')) {
      day = addDays(now, toNextMonday);
    } else if (take('(?:на\\s+(?:этих\\s+)?выходных|в\\s+(?:эти\\s+)?выходные|(?:this|on the|over the|at the)\\s+weekend)')) {
      day = addDays(now, dow === 0 ? 0 : 6 - dow);
    } else if (take('(?:(?:в|к)\\s+конц[еу]\\s+(?:этой\\s+)?недели|(?:by\\s+)?(?:the\\s+)?end\\s+of\\s+(?:the|this)\\s+week)')) {
      day = addDays(now, dow <= 5 ? 5 - dow : 6);
    } else if (take('(?:в\\s+следующем\\s+месяце|next\\s+month)')) {
      const d = new Date(now);
      day = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    }
  }

  // ---- exact time first, so «в 15.30» is not read as a date ----
  if (relative == null) {
    // «с 10 до 12», «from 3 to 5pm»: the start is the reminder.
    if ((g = take(`(?:с|from)\\s+(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:до|по|to|till|until|-|–)\\s*\\d{1,2}(?:[:.]\\d{2})?(?:\\s*${QUAL})?(?!\\s*(?:-?го\\s+)?${MONTH_WORD})`))) {
      hour = adjustHour(+g[0], g[2]);
      minute = g[1] ? +g[1] : 0;
    } else if (
      (g = take(`(?:в|at|к)\\s*(\\d{1,2})[:.](\\d{2})(?:\\s*${QUAL})?`)) ||
      (g = take(`(\\d{1,2}):(\\d{2})(?:\\s*${QUAL})?`))
    ) {
      hour = g[2] ? adjustHour(+g[0], g[2]) : +g[0];
      minute = +g[1];
    } else if ((g = take(`(?:в\\s+)?(?:половине\\s+|пол-?\\s?)${ORD}(?:\\s+${QUAL})?`))) {
      // «в полвосьмого» = 7:30, «в половине первого» = 12:30.
      hour = adjustHour(ORD_GEN[g[0]] - 1 || 12, g[1]);
      minute = 30;
    } else if ((g = take(`(?:в\\s+)?четверть\\s+${ORD}(?:\\s+${QUAL})?`))) {
      hour = adjustHour(ORD_GEN[g[0]] - 1 || 12, g[1]);
      minute = 15;
    } else if ((g = take(`(?:в\\s+)?без\\s+(четверти|пятнадцати|двадцати|десяти|пяти)\\s+${HOUR_ANY}(?:\\s+${QUAL})?`))) {
      const before = { четверти: 15, пятнадцати: 15, двадцати: 20, десяти: 10, пяти: 5 }[g[0]]!;
      hour = adjustHour(num(g[1]) - 1 || 12, g[2]);
      minute = 60 - before;
    }
  }

  // ---- explicit date: «15 марта 2027», «10-го», «15.03», «2027-03-15», «march 15th» ----
  if (!day && relative == null) {
    const by = '(?:(?:к|до|by|on|until)\\s+)?';
    if ((g = take('(\\d{4})-(\\d{2})-(\\d{2})'))) {
      day = buildDate(now, +g[2], +g[1] - 1, +g[0]);
    } else if ((g = take(`(?:с|from)\\s+(\\d{1,2})(?:-?го)?\\s*(?:до|по|to|till|until|-|–)\\s*\\d{1,2}(?:-?го)?\\s+${MONTH_WORD}(?:\\s+(\\d{4}))?`))) {
      // «с 5 по 10 января»: the reminder goes on the first day.
      day = buildDate(now, +g[0], monthIndex(g[1]), g[2] ? +g[2] : null);
    } else if ((g = take(`${by}(\\d{1,2})(?:-?(?:го|е)|st|nd|rd|th)?(?:\\s+of)?\\s+${MONTH_WORD}(?:\\s+(\\d{4}))?(?:\\s*(?:года|г\\.?))?`))) {
      day = buildDate(now, +g[0], monthIndex(g[1]), g[2] ? +g[2] : null);
    } else if ((g = take(`${by}${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`))) {
      day = buildDate(now, +g[1], monthIndex(g[0]), g[2] ? +g[2] : null);
    } else if ((g = take(`${by}(\\d{1,2})[./](0?[1-9]|1[0-2])(?:[./](\\d{4}|\\d{2}))?`))) {
      const y = g[2] ? (g[2].length === 2 ? 2000 + +g[2] : +g[2]) : null;
      day = buildDate(now, +g[0], +g[1] - 1, y);
    } else if ((g = take(`${by}(?:the\\s+)?(\\d{1,2})(?:-?го|\\s+числа|st|nd|rd|th)`))) {
      // Day of month only: «10-го», «15 числа», «on the 3rd» → this month, or the next one if it has passed.
      day = dayOfMonth(now, +g[0]);
    }
  }

  // ---- remaining time forms ----
  if (relative == null && hour == null) {
    const hasContext = day != null || repeatRule !== 'none';
    if ((g = take(`(?:в|at|к)\\s+${HOUR_ANY}\\s*(?:(?:час(?:а|ов|ам|у)?|ч)\\s*)?${QUAL}`)) || (g = take(`${HOUR_DIGITS}\\s*(am|pm|a\\.m\\.|p\\.m\\.)`))) {
      hour = adjustHour(num(g[0]), g[1]);
    } else if ((g = take(`(?:в|at|к)\\s+${HOUR_ANY}\\s*(?:час(?:а|ов|ам|у)?|ч|o'clock)`))) {
      hour = adjustHour(num(g[0]), '');
    } else if (
      // Bare «в 15» only next to a date («завтра в 15») or at the very end («позвонить в 15»),
      // so «отвезти в 2 офиса» stays untouched. Number words («в два») only at the end.
      (g = take(hasContext ? `(?:в|at|к)\\s+${HOUR_DIGITS}` : `(?:в|at|к)\\s+${HOUR_DIGITS}(?=\\s*[,.!?;]?\\s*$)`)) ||
      (g = take(`(?:в|at|к)\\s+${HOUR_ANY}(?=\\s*[,.!?;]?\\s*$)`))
    ) {
      hour = adjustHour(num(g[0]), '');
    } else if (take('(?:в\\s+полдень|at\\s+noon|noon|midday)')) hour = 12;
    else if (take('(?:в\\s+полночь|at\\s+midnight|midnight)')) hour = 0;
    else if (take('(?:в\\s+обед|at\\s+lunch(?:time)?|lunchtime)')) hour = 13;
    else if (take('(?:после\\s+обеда)')) hour = 15;
    else if (take('(?:рано\\s+утром|early\\s+(?:in\\s+the\\s+)?morning)')) hour = 7;
    else if (take('(?:поздно\\s+вечером|late\\s+(?:in\\s+the\\s+)?evening|перед\\s+сном|before\\s+bed)')) hour = 22;
    else if (take('(утром|in the morning)')) hour = 9;
    else if (take('((?:днём|днем)(?!\\s+рожд)|in the afternoon)')) hour = 14;
    else if (take('(вечером|in the evening|tonight)')) hour = 19;
    else if (take('(ночью|at night)')) hour = 23;
    else if (impliedHour != null) hour = impliedHour;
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
  } else if (nthMonthly && !day) {
    // First «N-th weekday» of this month or the next that is still ahead.
    const d = new Date(now);
    remindAt = occurrencesAfter(new Date(d.getFullYear(), d.getMonth(), 1, hour ?? 9, minute).getTime(), repeatRule, now, 1)[0] ?? null;
  } else if (lastDay && !day) {
    const d = new Date(now);
    remindAt = new Date(d.getFullYear(), d.getMonth() + 1, 0, hour ?? 9, minute).getTime();
    if (remindAt <= now) remindAt = new Date(d.getFullYear(), d.getMonth() + 2, 0, hour ?? 9, minute).getTime();
  } else if (weekdayForRepeat != null) {
    const diff = (weekdayForRepeat - new Date(now).getDay() + 7) % 7;
    let candidate = atTime(addDays(now, diff), hour ?? 9, minute).getTime();
    if (candidate <= now) candidate = atTime(addDays(now, diff + 7), hour ?? 9, minute).getTime();
    remindAt = candidate;
  } else if (day) {
    remindAt = atTime(day, hour ?? 9, minute).getTime();
    if (remindAt <= now && repeatRule !== 'none') remindAt = nextOccurrence(remindAt, repeatRule, now) ?? nextFuture(remindAt, now);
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
  // The series end: an inclusive last day, or the date of the N-th occurrence.
  if (remindAt != null && repeatRule !== 'none') {
    const until = count != null ? untilForCount(remindAt, repeatRule, count) : untilDay ? endOfDay(untilDay).getTime() : null;
    if (until != null && until >= remindAt) repeatRule = withUntil(repeatRule, until);
  }
  // An early reminder means nothing without a time: leave «за час» in the title then.
  if (remindAt == null && preHit) {
    hits.splice(hits.indexOf(preHit), 1);
    preRemindMin = null;
  }

  // ---- title: cut matched fragments ----
  const sorted = [...hits].sort((a, b) => b.start - a.start);
  let title = text;
  const matched: string[] = [];
  for (const h of sorted) {
    matched.unshift(text.slice(h.start, h.end).trim());
    title = title.slice(0, h.start) + ' ' + title.slice(h.end);
  }
  title = title
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/([,;:])(?=[,.;:!?])/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
    .trim();
  // A preposition left dangling at the end once its date was cut: «Сдать отчёт до» → «Сдать отчёт».
  for (let prev = ''; prev !== title; ) {
    prev = title;
    title = title.replace(/(?:^|\s+)(?:в|во|на|к|ко|до|с|и|at|on|by|in|for|and)[\s,]*$/i, '').replace(/[\s,;:-]+$/, '');
  }
  if (!title) title = text.trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);

  const timeExplicit = remindAt == null || relative != null || hour != null;
  if (remindAt == null && !important && listTag == null && hits.length === 0) {
    return { title: text.trim(), remindAt: null, repeatRule: 'none', matched: [], important: false, timeExplicit: true, preRemindMin: null, listTag: null };
  }
  return { title, remindAt, repeatRule: remindAt == null ? 'none' : repeatRule, matched, important, timeExplicit, preRemindMin, listTag };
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

/** «10-го»: this month if still ahead (or today), otherwise the next month that has that day. */
function dayOfMonth(now: number, d: number): Date | null {
  if (d < 1 || d > 31) return null;
  const today = new Date(now);
  for (let i = 0; i < 13; i++) {
    const date = new Date(today.getFullYear(), today.getMonth() + i, d);
    if (date.getDate() !== d) continue; // the 31st in a 30-day month
    if (i === 0 && d < today.getDate()) continue;
    return date;
  }
  return null;
}

/** «в 3» in a work diary almost always means 15:00; qualifiers win. */
function adjustHour(h: number, qualifier: string): number {
  const q = qualifier.replace(/\./g, '');
  if (q === 'вечера' || q === 'дня' || q === 'pm') return h < 12 ? h + 12 : h;
  if (q === 'утра' || q === 'am') return h === 12 ? 0 : h;
  if (q === 'ночи') return h === 12 ? 0 : h >= 9 && h < 12 ? h + 12 : h;
  return h >= 1 && h <= 6 ? h + 12 : h;
}

function nextFuture(ts: number, now: number): number {
  let t = ts;
  while (t <= now) t = addDays(t, 1).getTime();
  return t;
}

/**
 * «#раб» → the list it most likely means: exact name first, then a name starting with the tag,
 * then a tag starting with the name («#работа» for «Работ»). Case and ё/е are ignored. PURE.
 */
export function matchListTag<L extends { id: string; name: string }>(tag: string, lists: L[]): L | null {
  const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[\s_-]+/g, '');
  const t = norm(tag);
  if (!t) return null;
  return (
    lists.find((l) => norm(l.name) === t) ??
    (t.length >= 2 ? lists.find((l) => norm(l.name).startsWith(t)) : undefined) ??
    lists.find((l) => norm(l.name).length >= 3 && t.startsWith(norm(l.name))) ??
    null
  );
}
