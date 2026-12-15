import { db, getMeta, setMeta } from '@/db/client';
import { createTask } from '@/features/tasks/repository';

const KEY = 'onboarded';

export async function isOnboarded(): Promise<boolean> {
  return (await getMeta(KEY)) === '1';
}

export async function markOnboarded(): Promise<void> {
  await setMeta(KEY, '1');
}

const ASSISTANT_KEY = 'assistant_intro';

/** The assistant tab explains itself once, before the first chat. */
export async function isAssistantIntroSeen(): Promise<boolean> {
  return (await getMeta(ASSISTANT_KEY)) === '1';
}

export async function markAssistantIntroSeen(): Promise<void> {
  await setMeta(ASSISTANT_KEY, '1');
}

const STARTER_KEY = 'starter_tasks';

/**
 * After the first intro: three tasks in «Today» that teach by doing (swipe right, swipe left, «+»).
 * Only once, and only into an empty planner, so a replayed intro or a restored account adds nothing.
 */
export async function seedStarterTasks(titles: readonly string[]): Promise<void> {
  if (await getMeta(STARTER_KEY)) return;
  await setMeta(STARTER_KEY, '1');
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM tasks');
  if ((row?.n ?? 0) > 0) return;
  for (const title of titles) {
    await createTask({ title });
    // Distinct created_at keeps them in this order in «Today».
    await new Promise((r) => setTimeout(r, 5));
  }
}
