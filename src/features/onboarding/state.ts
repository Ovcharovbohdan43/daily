import { getMeta, setMeta } from '@/db/client';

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
