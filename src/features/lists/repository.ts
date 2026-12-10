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

/** Deleting a list keeps its tasks: they move to «Входящие». */
export async function deleteList(id: string): Promise<void> {
  if (id === INBOX_ID) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE tasks SET list = ?, updated_at = ? WHERE list = ?', INBOX_ID, Date.now(), id);
    await db.runAsync('DELETE FROM lists WHERE id = ?', id);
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
