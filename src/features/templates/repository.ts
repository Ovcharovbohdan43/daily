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
  if (!items.length || !name.trim()) return false;
  await db.runAsync('INSERT INTO templates (id, name, items, created_at) VALUES (?, ?, ?, ?)', newId(), name.trim(), JSON.stringify(items), Date.now());
  emit('tasks:changed');
  return true;
}

export async function deleteTemplate(id: string): Promise<void> {
  await db.runAsync('DELETE FROM templates WHERE id = ?', id);
  emit('tasks:changed');
}
