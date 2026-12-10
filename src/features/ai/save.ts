import { attachFiles } from '@/features/attachments/storage';
import { addChecklistItem } from '@/features/tasks/checklist';
import { createTask, deleteTask } from '@/features/tasks/repository';
import { tr } from '@/i18n';
import { showToast } from '@/lib/toast';

import type { DraftTask } from './drafts';

/** Saves the confirmed drafts; one toast with undo for the whole batch. */
export async function saveDrafts(drafts: DraftTask[]): Promise<number> {
  const ids: string[] = [];
  for (const d of drafts) {
    if (!d.include || !d.title.trim()) continue;
    const task = await createTask({
      title: d.title,
      notes: d.notes,
      list: d.list,
      remindAt: d.remindAt,
      repeatRule: d.remindAt == null ? 'none' : d.repeatRule,
      priority: d.important ? 1 : 0,
      preRemindMin: d.remindAt == null ? null : d.preRemindMin,
    });
    for (const item of d.checklist) await addChecklistItem(task.id, item);
    if (d.attachments.length) await attachFiles(task.id, d.attachments);
    ids.push(task.id);
  }
  if (ids.length) {
    showToast(tr().ai.added(ids.length), async () => {
      for (const id of ids) await deleteTask(id);
    });
  }
  return ids.length;
}
