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

/** Appends several items at once; returns the ids of the rows created (for Undo). */
export async function addChecklistItems(taskId: string, texts: readonly string[]): Promise<string[]> {
  const clean = texts.map((t) => t.trim().slice(0, 300)).filter(Boolean);
  if (!clean.length) return [];
  const max = await db.getFirstAsync<{ p: number | null }>('SELECT MAX(position) AS p FROM checklist_items WHERE task_id = ?', taskId);
  let pos = (max?.p ?? -1) + 1;
  const ids: string[] = [];
  const now = Date.now();
  for (const text of clean) {
    const id = newId();
    await db.runAsync('INSERT INTO checklist_items (id, task_id, text, position, created_at) VALUES (?, ?, ?, ?, ?)', id, taskId, text, pos++, now);
    ids.push(id);
  }
  emit('tasks:changed');
  return ids;
}

export async function deleteChecklistItems(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await db.runAsync(`DELETE FROM checklist_items WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  emit('tasks:changed');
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

export async function getChecklistItems(ids: readonly string[]): Promise<ChecklistItem[]> {
  if (!ids.length) return [];
  const rows = await db.getAllAsync<Row>(`SELECT * FROM checklist_items WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  return rows.map(toItem);
}

export async function setChecklistItemsDone(ids: readonly string[], done: boolean): Promise<void> {
  if (!ids.length) return;
  await db.runAsync(`UPDATE checklist_items SET done = ? WHERE id IN (${ids.map(() => '?').join(',')})`, done ? 1 : 0, ...ids);
  emit('tasks:changed');
}

/** Puts items back exactly as they were (Undo): re-creates deleted ones, resets text and state. */
export async function restoreChecklistItems(items: readonly ChecklistItem[]): Promise<void> {
  for (const i of items) {
    await db.runAsync(
      `INSERT INTO checklist_items (id, task_id, text, done, position, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET text = excluded.text, done = excluded.done, position = excluded.position`,
      i.id,
      i.taskId,
      i.text,
      i.done ? 1 : 0,
      i.position,
      Date.now(),
    );
  }
  emit('tasks:changed');
}
