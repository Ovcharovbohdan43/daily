import { db } from '@/db/client';
import { listDisplayName } from '@/features/tasks/types';
import { tr } from '@/i18n';
import { addDays, startOfDay } from '@/lib/dates';

export interface DayCount {
  day: number; // start of day, ms
  count: number;
}

/** Completions per day for the last `days` days (oldest first, today last). */
export async function completionsByDay(days: number, now = Date.now()): Promise<DayCount[]> {
  const from = addDays(startOfDay(now), -(days - 1)).getTime();
  const rows = await db.getAllAsync<{ done_at: number }>('SELECT done_at FROM completions WHERE done_at >= ?', from);
  const out: DayCount[] = Array.from({ length: days }, (_, i) => ({ day: addDays(from, i).getTime(), count: 0 }));
  for (const r of rows) {
    const idx = Math.floor((startOfDay(r.done_at).getTime() - from) / 86_400_000 + 0.5);
    if (idx >= 0 && idx < days) out[idx].count++;
  }
  return out;
}

export async function doneToday(now = Date.now()): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM completions WHERE done_at >= ?', startOfDay(now).getTime());
  return row?.n ?? 0;
}

/** Consecutive days (ending today or yesterday) with at least one completion. */
export async function streak(now = Date.now()): Promise<number> {
  const days = await completionsByDay(366, now);
  let i = days.length - 1;
  if (days[i].count === 0) i--; // today not started yet doesn't break the streak
  let n = 0;
  while (i >= 0 && days[i].count > 0) {
    n++;
    i--;
  }
  return n;
}

export async function completionsByList(sinceDays: number, now = Date.now()): Promise<{ name: string; color: string; count: number }[]> {
  const from = addDays(startOfDay(now), -(sinceDays - 1)).getTime();
  const rows = await db.getAllAsync<{ id: string | null; name: string | null; color: string; count: number }>(
    `SELECT l.id AS id, l.name AS name, COALESCE(l.color, '#8E8E93') AS color, COUNT(*) AS count
     FROM completions c
     LEFT JOIN tasks t ON t.id = c.task_id
     LEFT JOIN lists l ON l.id = t.list
     WHERE c.done_at >= ?
     GROUP BY l.id ORDER BY count DESC`,
    from,
  );
  return rows.map((r) => ({ name: r.id && r.name ? listDisplayName(r.id, r.name) : tr().lists.noList, color: r.color, count: r.count }));
}

export interface WeekReport {
  start: number;
  /** Completions per day, Monday first. */
  days: DayCount[];
  total: number;
  prevTotal: number;
  activeDays: number;
  lists: { name: string; color: string; count: number }[];
  /** What was done, one entry per task («×3» for repeating ones), most frequent first. */
  items: { taskId: string; title: string; count: number; color: string | null }[];
}

/** Everything the weekly report shows, for the week starting at `start` (Monday 00:00). */
export async function weekReport(start: number): Promise<WeekReport> {
  const end = addDays(start, 7).getTime();
  const prevStart = addDays(start, -7).getTime();
  const rows = await db.getAllAsync<{ task_id: string; done_at: number; title: string | null; list: string | null; name: string | null; color: string | null }>(
    `SELECT c.task_id, c.done_at, t.title, t.list, l.name, l.color
       FROM completions c
       LEFT JOIN tasks t ON t.id = c.task_id
       LEFT JOIN lists l ON l.id = t.list
      WHERE c.done_at >= ? AND c.done_at < ?
      ORDER BY c.done_at`,
    start,
    end,
  );
  const prev = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM completions WHERE done_at >= ? AND done_at < ?', prevStart, start);

  const days: DayCount[] = Array.from({ length: 7 }, (_, i) => ({ day: addDays(start, i).getTime(), count: 0 }));
  const lists = new Map<string, { name: string; color: string; count: number }>();
  const items = new Map<string, { taskId: string; title: string; count: number; color: string | null }>();
  for (const r of rows) {
    const idx = Math.round((startOfDay(r.done_at).getTime() - start) / 86_400_000);
    if (idx >= 0 && idx < 7) days[idx].count++;
    const listKey = r.list ?? '';
    const listName = r.list && r.name ? listDisplayName(r.list, r.name) : tr().lists.noList;
    const l = lists.get(listKey) ?? { name: listName, color: r.color ?? '#8E8E93', count: 0 };
    l.count++;
    lists.set(listKey, l);
    const it = items.get(r.task_id) ?? { taskId: r.task_id, title: r.title ?? '', count: 0, color: r.color };
    it.count++;
    items.set(r.task_id, it);
  }
  return {
    start,
    days,
    total: rows.length,
    prevTotal: prev?.n ?? 0,
    activeDays: days.filter((d) => d.count > 0).length,
    lists: [...lists.values()].sort((a, b) => b.count - a.count),
    items: [...items.values()].filter((i) => i.title).sort((a, b) => b.count - a.count),
  };
}

export async function countCompletions(from: number, to: number): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM completions WHERE done_at >= ? AND done_at < ?', from, to);
  return row?.n ?? 0;
}
