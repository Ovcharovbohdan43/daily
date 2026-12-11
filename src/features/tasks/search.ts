import { en } from '@/i18n/en';
import { ru } from '@/i18n/ru';
import { stem } from '@/features/memory/search';
import { formatWhen } from '@/lib/dates';

import type { Task } from './types';

/**
 * PURE search: every word of the query must appear somewhere in the task, including
 * its date written several ways, so «март 2027», «15.03», «пятница» or «2028» find reminders
 * set far ahead. ё = е, case-insensitive.
 */
function norm(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е');
}

function dateWords(ts: number): string {
  const d = new Date(ts);
  // Month and weekday names in both languages: «март» and «March» work whatever the app language.
  const names = [ru.dates, en.dates].flatMap((t) => [t.monthsGen[d.getMonth()], t.monthsNom[d.getMonth()], t.weekdaysLong[d.getDay()]]);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return [
    formatWhen(ts, ts), // same-day base, so it never says «сегодня»: «пн, 14 декабря, 14:00»
    `${dd}.${mm}.${d.getFullYear()}`,
    `${d.getDate()}.${d.getMonth() + 1}`,
    String(d.getFullYear()),
    ...names,
  ].join(' ');
}

export function taskHaystack(task: Task, checklist: string[] = []): string {
  return norm(
    [task.title, task.notes, task.listName ?? '', ...checklist, task.remindAt != null ? dateWords(task.remindAt) : ''].join(' '),
  );
}

export function matchesQuery(haystack: string, query: string): boolean {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => haystack.includes(w));
}

/**
 * Looser match for the assistant's fallback search: how many query words appear, each by its stem
 * («записи» finds «Записаться»). 0 means none.
 */
export function matchCount(haystack: string, query: string): number {
  const words = [...new Set(norm(query).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2))];
  return words.filter((w) => haystack.includes(stem(w))).length;
}
