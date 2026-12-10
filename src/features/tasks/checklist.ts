import { db } from '@/db/client';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';

import type { ChecklistItem } from './types';

interface Row {
  id: string;
  task_id: string;
  text: string;
  done: number;
  position: number;
}

const toItem = (r: Row): ChecklistItem => ({ id: r.id, taskId: r.task_id, text: r.text, done: r.done === 1, position: r.position });

export async function listChecklist(taskId: string): Promise<ChecklistItem[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM checklist_items WHERE task_id = ? ORDER BY position, created_at', taskId);
  return rows.map(toItem);
}

export async function addChecklistItem(taskId: string, text: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  const max = await db.getFirstAsync<{ p: number | null }>('SELECT MAX(position) AS p FROM checklist_items WHERE task_id = ?', taskId);
  await db.runAsync(
    'INSERT INTO checklist_items (id, task_id, text, position, created_at) VALUES (?, ?, ?, ?, ?)',
    newId(),
    taskId,
    clean,
    (max?.p ?? -1) + 1,
    Date.now(),
  );
  emit('tasks:changed');
}

export async function toggleChecklistItem(id: string, done: boolean): Promise<void> {
  await db.runAsync('UPDATE checklist_items SET done = ? WHERE id = ?', done ? 1 : 0, id);
  emit('tasks:changed');
}

export async function deleteChecklistItem(id: string): Promise<void> {
  await db.runAsync('DELETE FROM checklist_items WHERE id = ?', id);
  emit('tasks:changed');
}
