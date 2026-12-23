import { db } from '@/db/client';
import { listDisplayName as displayName } from '@/features/tasks/types';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';

export interface List {
  id: string;
  name: string;
  color: string;
  icon: string;
  position: number;
  openCount: number;
}

export const INBOX_ID = 'inbox';

export const LIST_COLORS = ['#2F6BFF', '#2DA44E', '#E5484D', '#E8950C', '#8E4EC6', '#12A594', '#D6409F', '#8E8E93'];
export const LIST_ICONS = [
  'tray.fill', 'briefcase.fill', 'house.fill', 'cart.fill', 'heart.fill', 'star.fill',
  'folder.fill', 'person.2.fill', 'car.fill', 'airplane', 'book.fill', 'dollarsign.circle.fill',
] as const;

interface Row {
  id: string;
  name: string;
  color: string;
  icon: string;
  position: number;
  open_count: number;
}

const toList = (r: Row): List => ({ id: r.id, name: displayName(r.id, r.name), color: r.color, icon: r.icon, position: r.position, openCount: r.open_count });

export async function listLists(): Promise<List[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT l.*, (SELECT COUNT(*) FROM tasks t WHERE t.list = l.id AND t.deleted_at IS NULL AND t.done_at IS NULL) AS open_count
     FROM lists l ORDER BY l.position, l.created_at`,
  );
  return rows.map(toList);
}

export async function getList(id: string): Promise<List | null> {
  return (await listLists()).find((l) => l.id === id) ?? null;
}

export async function createList(input: { name: string; color: string; icon: string }): Promise<string> {
  const id = newId();
  const max = await db.getFirstAsync<{ p: number | null }>('SELECT MAX(position) AS p FROM lists');
  await db.runAsync(
    'INSERT INTO lists (id, name, color, icon, position, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    input.name.trim(),
    input.color,
    input.icon,
    (max?.p ?? 0) + 1,
    Date.now(),
  );
  emit('tasks:changed');
  return id;
}

export async function updateList(id: string, input: { name: string; color: string; icon: string }): Promise<void> {
  await db.runAsync('UPDATE lists SET name = ?, color = ?, icon = ? WHERE id = ?', input.name.trim(), input.color, input.icon, id);
  emit('tasks:changed');
}

/** Ids of every task in a list, done ones included. */
export async function listByIdTasks(id: string): Promise<string[]> {
  return (await db.getAllAsync<{ id: string }>('SELECT id FROM tasks WHERE list = ?', id)).map((r) => r.id);
}

/** Deleting a list keeps its tasks: they move to «Входящие». */
export async function deleteList(id: string): Promise<void> {
  if (id === INBOX_ID) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE tasks SET list = ?, updated_at = ? WHERE list = ?', INBOX_ID, Date.now(), id);
    await db.runAsync('DELETE FROM lists WHERE id = ?', id);
  });
  emit('tasks:changed');
}

/** Undo of deleteList: the list comes back with the tasks that are still in «Входящие». */
export async function restoreList(list: List, taskIds: readonly string[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    const max = await db.getFirstAsync<{ p: number | null }>('SELECT MAX(position) AS p FROM lists');
    await db.runAsync(
      'INSERT OR IGNORE INTO lists (id, name, color, icon, position, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      list.id,
      list.name,
      list.color,
      list.icon,
      (max?.p ?? 0) + 1,
      Date.now(),
    );
    for (const id of taskIds) await db.runAsync('UPDATE tasks SET list = ?, updated_at = ? WHERE id = ? AND list = ?', list.id, Date.now(), id, INBOX_ID);
  });
  emit('tasks:changed');
}

/** Up to `perList` most recent task titles of every list (hints for the AI that sorts dictated tasks). */
export async function recentTitlesByList(perList = 5): Promise<Map<string, string[]>> {
  const rows = await db.getAllAsync<{ list: string; title: string }>(
    `SELECT list, title FROM (
       SELECT list, title, ROW_NUMBER() OVER (PARTITION BY list ORDER BY created_at DESC) AS n
         FROM tasks WHERE deleted_at IS NULL AND list != 'inbox' AND title != ''
     ) WHERE n <= ?`,
    perList,
  );
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.list, [...(out.get(r.list) ?? []), r.title]);
  return out;
}

export interface ListPreview {
  /** The open task to show under the list name: the soonest with a time, else the newest without one. */
  next: { id: string; title: string; remindAt: number | null } | null;
  /** Tasks finished in this list (for the progress line). */
  done: number;
}

/** One query for the «Списки» tab: what comes next in each list and how much is already done. */
export async function listPreviews(): Promise<Map<string, ListPreview>> {
  const rows = await db.getAllAsync<{ list: string; id: string | null; title: string | null; remind_at: number | null; done: number }>(
    `WITH ranked AS (
       SELECT list, id, title, remind_at,
              ROW_NUMBER() OVER (PARTITION BY list ORDER BY remind_at IS NULL, remind_at, created_at DESC) AS rn
         FROM tasks WHERE deleted_at IS NULL AND done_at IS NULL
     ),
     done AS (
       SELECT list, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL AND done_at IS NOT NULL GROUP BY list
     )
     SELECT l.id AS list, r.id, r.title, r.remind_at, COALESCE(d.n, 0) AS done
       FROM lists l
       LEFT JOIN ranked r ON r.list = l.id AND r.rn = 1
       LEFT JOIN done d ON d.list = l.id`,
  );
  const out = new Map<string, ListPreview>();
  for (const r of rows) {
    out.set(r.list, { next: r.id ? { id: r.id, title: r.title ?? '', remindAt: r.remind_at } : null, done: r.done });
  }
  return out;
}
