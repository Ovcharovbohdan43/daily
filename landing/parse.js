/*
 * A small phrase reader for the live demo on the landing page: "позвонить Ивану завтра в 15 #работа",
 * "dentist on March 15 at 10am". Not the app's parser: it only has to show what Daily finds in a phrase,
 * so it covers the common shapes in Russian and English and leaves the rest as the task title.
 *
 * DailyParse.parse(text, uiLang, now?) → { title, when, repeat, list, pre } (missing parts are '' / false).
 */
(function () {
  'use strict';

  const B = '(?<![\\p{L}\\p{N}])'; // word start that also works for Cyrillic
  const E = '(?![\\p{L}\\p{N}])';
  const rx = (src) => new RegExp(B + src + E, 'iu');

  // ---------------------------------------------------------------- words
  const RU_WD = 'понедельник[аиу]?|вторник[аиу]?|сред[аыуе]|четверг[аиу]?|пятниц[аыуе]|суббот[аыуе]|воскресень[еяю]';
  const RU_WD_PL = 'понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям';
  const ruDay = (w) => ({ пон: 1, вто: 2, сре: 3, чет: 4, пят: 5, суб: 6, вос: 0 })[w.toLowerCase().slice(0, 3)];
  const RU_MON = 'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря';
  const ruMonth = (w) => ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'].indexOf(w.toLowerCase().slice(0, 3));

  const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const EN_WD = EN_DAYS.join('|');
  const enDay = (w) => EN_DAYS.indexOf(w.toLowerCase().replace(/s$/, ''));
  const EN_MON = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
  const enMonth = (w) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(w.toLowerCase().slice(0, 3));

  const num = (s) => (s == null || s === '' ? null : /^(an?|one)$/i.test(s) ? 1 : parseInt(s, 10));

  /** Minutes in a unit word, either language: "минут", "часа", "days", "полчаса"… */
  function unitMinutes(u) {
    u = u.toLowerCase();
    if (u.startsWith('полчас')) return 30;
    if (u.startsWith('мин') || u.startsWith('min')) return 1;
    if (u.startsWith('час') || u.startsWith('hour')) return 60;
    if (u.startsWith('д') || u.startsWith('сут') || u.startsWith('day')) return 1440;
    if (u.startsWith('нед') || u.startsWith('week')) return 10080;
    if (u.startsWith('мес') || u.startsWith('month')) return 43200;
    return 0;
  }

  /** "в 3" means 15:00: people rarely plan things for 3 at night. */
  const dayHour = (h) => (h >= 1 && h <= 6 ? h + 12 : h);
  function withPart(h, part) {
    if (!part) return dayHour(h);
    part = part.toLowerCase().replace(/\./g, '');
    if (/^(утра|am)$/.test(part)) return h === 12 ? 0 : h;
    if (part === 'ночи') return h === 12 ? 0 : h;
    if (/^(дня|вечера|pm)$/.test(part)) return h < 12 ? h + 12 : h;
    return h;
  }

  // ---------------------------------------------------------------- rules
  // Each rule finds one part of the phrase; what it matched is cut out, and what is left becomes the title.
  // Order matters: tags and "15 minutes before" first, dates before times ("15 марта в 10").
  const RULES = [
    // #list
    [/#([\p{L}\p{N}_-]+)/u, (m, s) => { s.list = m[1]; }],

    // reminder ahead: "за 15 минут", "за час до", "15 minutes before"
    [rx('за\\s+(?:(\\d+)\\s*)?(минут[уы]?|мин|час(?:а|ов)?|полчаса|дн(?:я|ей)|день|сутки|недел[юи])(?:\\s+до)?'),
      (m, s) => { s.pre = m[0]; }],
    [rx('(\\d+|an?|one)\\s+(min(?:ute)?s?|hours?|days?|weeks?)\\s+(?:before|ahead|early|in advance)'),
      (m, s) => { s.pre = m[0]; }],

    // repeats
    [rx('каждый\\s+день|ежедневно|every\\s+day|each\\s+day|daily'), (m, s) => { s.repeat = 'day'; }],
    [rx('по\\s+будням|каждый\\s+будний\\s+день|every\\s+weekday|on\\s+weekdays|weekdays'), (m, s) => { s.repeat = 'weekdays'; }],
    [rx('каждую\\s+неделю|еженедельно|every\\s+week|weekly'), (m, s) => { s.repeat = 'week'; }],
    [rx('каждый\\s+месяц|ежемесячно|every\\s+month|monthly'), (m, s) => { s.repeat = 'month'; }],
    [rx('каждый\\s+год|ежегодно|every\\s+year|yearly|annually'), (m, s) => { s.repeat = 'year'; }],
    [rx('кажд(?:ый|ую|ое)\\s+(' + RU_WD + ')'), (m, s) => { s.repeat = 'wd' + ruDay(m[1]); }],
    [rx('по\\s+(' + RU_WD_PL + ')'), (m, s) => { s.repeat = 'wd' + ruDay(m[1]); }],
    [rx('(?:every|each)\\s+(' + EN_WD + ')'), (m, s) => { s.repeat = 'wd' + enDay(m[1]); }],
    [rx('on\\s+(' + EN_WD + ')s'), (m, s) => { s.repeat = 'wd' + enDay(m[1]); }],

    // in N hours / через 2 дня
    [rx('через\\s+(?:(\\d+)\\s*)?(минут[уы]?|мин|час(?:а|ов)?|полчаса|дн(?:я|ей)|день|недел[юи]|месяц(?:а|ев)?)'),
      (m, s) => { s.inMin = (num(m[1]) ?? 1) * unitMinutes(m[2]); }],
    [rx('in\\s+(\\d+|an?|one)\\s+(min(?:ute)?s?|hours?|days?|weeks?|months?)'),
      (m, s) => { s.inMin = num(m[1]) * unitMinutes(m[2]); }],

    // times with a word in front, before numeric dates: "в 10.30" is a time, "10.03" a date
    [rx('(?:в|к)\\s+(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*(?:ч|час(?:а|ов)?))?(?:\\s+(утра|дня|вечера|ночи))?'),
      (m, s) => { const h = +m[1]; if (h > 23) return false; s.time = [withPart(h, m[3]), +(m[2] || 0)]; }],
    [rx('(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)'),
      (m, s) => { const h = +m[1]; if (h > 12) return false; s.time = [withPart(h, m[3]), +(m[2] || 0)]; }],
    [rx('at\\s+(\\d{1,2})(?::(\\d{2}))?'),
      (m, s) => { const h = +m[1]; if (h > 23) return false; s.time = [dayHour(h), +(m[2] || 0)]; }],

    // dates
    [rx('(?:на\\s+)?(\\d{1,2})\\s+(' + RU_MON + ')(?:\\s+(\\d{4}))?'), (m, s) => setDate(s, +m[1], ruMonth(m[2]), m[3])],
    [rx('(?:on\\s+)?(' + EN_MON + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?'), (m, s) => setDate(s, +m[2], enMonth(m[1]), m[3])],
    [rx('(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + EN_MON + ')(?:,?\\s+(\\d{4}))?'), (m, s) => setDate(s, +m[1], enMonth(m[2]), m[3])],
    [rx('(?:на\\s+)?(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{2,4}))?'), (m, s) => setDate(s, +m[1], +m[2] - 1, m[3])],
    [rx('(?:on\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?'), (m, s) => setDate(s, +m[2], +m[1] - 1, m[3])],
    [rx('послезавтра|day\\s+after\\s+tomorrow'), (m, s) => { s.dayOffset = 2; }],
    [rx('завтра|tomorrow'), (m, s) => { s.dayOffset = 1; }],
    [rx('сегодня|today'), (m, s) => { s.dayOffset = 0; }],
    [rx('tonight'), (m, s) => { s.dayOffset = 0; if (!s.time) s.time = [20, 0]; }],
    [rx('(?:в|во)\\s+(?:следующ(?:ий|ую|ее)\\s+)?(' + RU_WD + ')'), (m, s) => { s.weekday = ruDay(m[1]); }],
    [rx('(?:on\\s+|next\\s+|this\\s+)?(' + EN_WD + ')'), (m, s) => { s.weekday = enDay(m[1]); }],

    // bare times and parts of the day
    [rx('(\\d{1,2}):(\\d{2})'), (m, s) => { const h = +m[1]; if (h > 23 || s.time) return false; s.time = [h, +m[2]]; }],
    [rx('в\\s+полдень|at\\s+noon|noon'), (m, s) => { s.time = [12, 0]; }],
    [rx('в\\s+полночь|at\\s+midnight|midnight'), (m, s) => { s.time = [23, 59]; }],
    [rx('утром|in\\s+the\\s+morning'), (m, s) => { if (!s.time) s.time = [9, 0]; }],
    [rx('дн[её]м(?!\\s+рожд)|in\\s+the\\s+afternoon'), (m, s) => { if (!s.time) s.time = [14, 0]; }],
    [rx('вечером|in\\s+the\\s+evening'), (m, s) => { if (!s.time) s.time = [19, 0]; }],
  ];

  function setDate(s, day, month, year) {
    if (month < 0 || month > 11 || day < 1 || day > 31) return false;
    s.date = { day, month, year: year ? (year.length === 2 ? 2000 + +year : +year) : null };
  }

  // ---------------------------------------------------------------- labels
  const L = {
    ru: {
      today: 'Сегодня', tomorrow: 'Завтра', after: 'Послезавтра',
      day: 'Каждый день', weekdays: 'По будням', week: 'Каждую неделю', month: 'Каждый месяц', year: 'Каждый год',
      wd: ['Каждое воскресенье', 'Каждый понедельник', 'Каждый вторник', 'Каждую среду', 'Каждый четверг', 'Каждую пятницу', 'Каждую субботу'],
    },
    en: {
      today: 'Today', tomorrow: 'Tomorrow', after: 'Day after tomorrow',
      day: 'Every day', weekdays: 'Weekdays', week: 'Every week', month: 'Every month', year: 'Every year',
      wd: ['Every Sunday', 'Every Monday', 'Every Tuesday', 'Every Wednesday', 'Every Thursday', 'Every Friday', 'Every Saturday'],
    },
  };

  const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

  function timeLabel(lang, h, m) {
    if (lang === 'ru') return `${h}:${String(m).padStart(2, '0')}`;
    return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  function dayLabel(lang, date, now) {
    const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((start(date) - start(now)) / 86400000);
    const l = L[lang];
    if (diff === 0) return l.today;
    if (diff === 1) return l.tomorrow;
    if (diff === 2) return l.after;
    const opts = { day: 'numeric', month: 'long' };
    if (date.getFullYear() !== now.getFullYear() && diff > 300) opts.year = 'numeric';
    return date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', opts);
  }

  // ---------------------------------------------------------------- parse
  function parse(text, uiLang, now) {
    const lang = uiLang === 'en' ? 'en' : 'ru';
    now = now || new Date();
    const s = {};
    let rest = ' ' + String(text || '') + ' ';
    for (const [re, apply] of RULES) {
      const m = re.exec(rest);
      if (!m) continue;
      if (apply(m, s) === false) continue;
      rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
    }

    let when = '';
    const l = L[lang];
    const time = s.time ? timeLabel(lang, s.time[0], s.time[1]) : '';
    if (s.repeat) {
      when = s.repeat.startsWith('wd') ? l.wd[+s.repeat.slice(2)] : l[s.repeat];
      if (time) when += ', ' + time;
    } else if (s.inMin != null) {
      const at = new Date(now.getTime() + s.inMin * 60000);
      when = dayLabel(lang, at, now);
      if (s.inMin < 1440) when += ', ' + timeLabel(lang, at.getHours(), at.getMinutes());
      else if (time) when += ', ' + time;
    } else if (s.date || s.dayOffset != null || s.weekday != null || s.time) {
      let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (s.date) {
        d = new Date(s.date.year || now.getFullYear(), s.date.month, s.date.day);
        if (!s.date.year && d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setFullYear(d.getFullYear() + 1);
      } else if (s.dayOffset != null) {
        d.setDate(d.getDate() + s.dayOffset);
      } else if (s.weekday != null) {
        d.setDate(d.getDate() + ((s.weekday - d.getDay() + 7) % 7));
      } else if (s.time && (s.time[0] * 60 + s.time[1] <= now.getHours() * 60 + now.getMinutes())) {
        d.setDate(d.getDate() + 1); // only a time, and it has passed today: tomorrow
      }
      when = dayLabel(lang, d, now);
      if (time) when += ', ' + time;
    }

    const title = rest.replace(/\s+/g, ' ').replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '');
    return {
      title: cap(title),
      when,
      repeat: !!s.repeat,
      list: s.list ? cap(s.list) : '',
      pre: s.pre ? cap(s.pre.trim()) : '',
    };
  }

  window.DailyParse = { parse };
})();
