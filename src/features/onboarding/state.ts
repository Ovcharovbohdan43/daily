import { getMeta, setMeta } from '@/db/client';

const KEY = 'onboarded';

export async function isOnboarded(): Promise<boolean> {
  return (await getMeta(KEY)) === '1';
}

export async function markOnboarded(): Promise<void> {
  await setMeta(KEY, '1');
}
