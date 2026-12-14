import { db } from '@/db/client';
import { addChecklistItem, listChecklist } from '@/features/tasks/checklist';
import { tr } from '@/i18n';
import { ru } from '@/i18n/ru';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';

export interface Template {
  id: string;
  name: string;
  items: string[];
}

export async function listTemplates(): Promise<Template[]> {
  const rows = await db.getAllAsync<{ id: string; name: string; items: string }>('SELECT * FROM templates ORDER BY created_at, name');
  return rows.map((r) => {
    const items = safeParse(r.items);
    // Seeded templates the user never changed are shown in the current language.
    const seed = ru.templates.defaults[r.id];
    if (seed && seed.name === r.name && JSON.stringify(seed.items) === JSON.stringify(items)) {
      const local = tr().templates.defaults[r.id];
      return { id: r.id, name: local.name, items: local.items };
    }
    return { id: r.id, name: r.name, items };
  });
}

function safeParse(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Appends a template's items to a task's checklist. */
export async function applyTemplate(taskId: string, t: Template): Promise<void> {
  for (const item of t.items) await addChecklistItem(taskId, item);
}

/** Saves the task's current checklist as a reusable template. */
export async function saveChecklistAsTemplate(taskId: string, name: string): Promise<boolean> {
  const items = (await listChecklist(taskId)).map((i) => i.text);
  return (await createTemplate(name, items)) != null;
}

export async function getTemplate(id: string): Promise<Template | null> {
  return (await listTemplates()).find((t) => t.id === id) ?? null;
}

/** Trims items, drops empty ones and caps the sizes the editor and the assistant may send. */
export function cleanItems(items: readonly string[]): string[] {
  return items.map((i) => i.trim().slice(0, 300)).filter(Boolean).slice(0, 50);
}

export async function createTemplate(name: string, items: readonly string[]): Promise<Template | null> {
  const clean = cleanItems(items);
  const title = name.trim().slice(0, 100);
  if (!title || !clean.length) return null;
  const id = newId();
  await db.runAsync('INSERT INTO templates (id, name, items, created_at) VALUES (?, ?, ?, ?)', id, title, JSON.stringify(clean), Date.now());
  emit('tasks:changed');
  return { id, name: title, items: clean };
}

export async function updateTemplate(id: string, name: string, items: readonly string[]): Promise<boolean> {
  const clean = cleanItems(items);
  const title = name.trim().slice(0, 100);
  if (!title || !clean.length) return false;
  await db.runAsync('UPDATE templates SET name = ?, items = ? WHERE id = ?', title, JSON.stringify(clean), id);
  emit('tasks:changed');
  return true;
}

export async function deleteTemplate(id: string): Promise<void> {
  await db.runAsync('DELETE FROM templates WHERE id = ?', id);
  emit('tasks:changed');
}
