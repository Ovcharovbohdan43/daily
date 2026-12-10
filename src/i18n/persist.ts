import { getMeta, setMeta } from '@/db/client';

import { applyLang, type Lang } from './index';

export async function loadLang(): Promise<void> {
  let saved = await getMeta('lang');
  // Installs from before English became the default ran in Russian without saving a choice: keep it.
  if (saved == null && (await getMeta('onboarded')) === '1') {
    saved = 'ru';
    await setMeta('lang', saved);
  }
  if (saved === 'ru' || saved === 'en') applyLang(saved);
}

export async function setLang(next: Lang): Promise<void> {
  applyLang(next);
  await setMeta('lang', next);
}
