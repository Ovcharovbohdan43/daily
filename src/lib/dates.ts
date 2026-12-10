import { tr } from '@/i18n';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function startOfDay(d: Date | number): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d: Date | number): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function addDays(d: Date | number, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Adds months keeping the day where possible (31 Jan + 1 month → 28/29 Feb). */
export function addMonths(d: Date | number, n: number): Date {
  const x = new Date(d);
  const day = x.getDate();
  x.setDate(1);
  x.setMonth(x.getMonth() + n);
  const lastDay = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(day, lastDay));
  return x;
}

export function atTime(d: Date | number, hours: number, minutes = 0): Date {
  const x = new Date(d);
  x.setHours(hours, minutes, 0, 0);
  return x;
}

export function isSameDay(a: Date | number, b: Date | number): boolean {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

const pad = (n: number) => n.toString().padStart(2, '0');

export function formatTime(d: Date | number): string {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

/** Human label: «Сегодня, 14:30», «Завтра, 09:00», «пт, 12 декабря, 10:00», «3 марта 2027, 10:00» (localised). */
export function formatWhen(ts: number, now = Date.now()): string {
  const t = tr().dates;
  const d = new Date(ts);
  const time = formatTime(d);
  if (isSameDay(d, now)) return `${t.today}, ${time}`;
  if (isSameDay(d, addDays(now, 1))) return `${t.tomorrow}, ${time}`;
  if (isSameDay(d, addDays(now, -1))) return `${t.yesterday}, ${time}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = t.dayMonth(d.getDate(), t.monthsGen[d.getMonth()]);
  const diffDays = (startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY;
  if (diffDays > 0 && diffDays < 7) return `${t.weekdaysShort[d.getDay()]}, ${date}, ${time}`;
  return sameYear ? `${date}, ${time}` : `${t.withYear(date, d.getFullYear())}, ${time}`;
}

/** Section title for grouped lists. */
export function formatDayHeader(ts: number, now = Date.now()): string {
  const t = tr().dates;
  const d = new Date(ts);
  if (isSameDay(d, now)) return t.today;
  if (isSameDay(d, addDays(now, 1))) return t.tomorrow;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = `${t.weekdaysShort[d.getDay()]}, ${t.dayMonth(d.getDate(), t.monthsGen[d.getMonth()])}`;
  return sameYear ? date : t.withYear(date, d.getFullYear());
}

/** «Среда, 9 декабря» / «Wednesday, December 9». */
export function formatFullDate(ts: number): string {
  const t = tr().dates;
  const d = new Date(ts);
  return `${t.weekdaysLong[d.getDay()]}, ${t.dayMonth(d.getDate(), t.monthsGen[d.getMonth()])}`;
}

/** «через 25 мин», «через 3 ч 10 мин», «завтра в 09:00», «пт, 12 декабря в 10:00» (localised). */
export function formatCountdown(ts: number, now = Date.now()): string {
  const t = tr().dates;
  const diff = ts - now;
  if (diff <= 0) return t.now;
  const mins = Math.ceil(diff / MINUTE);
  if (mins < 60) return t.inMinutes(Math.max(mins, 1));
  if (isSameDay(ts, now) && diff < 6 * HOUR) return t.inHours(Math.floor(mins / 60), mins % 60);
  const time = formatTime(ts);
  let day: string;
  if (isSameDay(ts, now)) day = t.today.toLowerCase();
  else if (isSameDay(ts, addDays(now, 1))) day = t.tomorrow.toLowerCase();
  else day = formatWhen(ts, now).replace(/, \d\d:\d\d$/, '');
  return t.at(day, time);
}

export function greeting(now = Date.now()): string {
  const g = tr().dates.greeting;
  const h = new Date(now).getHours();
  if (h < 5) return g.night;
  if (h < 12) return g.morning;
  if (h < 18) return g.afternoon;
  return g.evening;
}
