import { getMeta, setMeta } from '@/db/client';

import type { Briefs } from './plan';

/** AI morning texts by day (see brief.ts), kept until their day has passed. */
const KEY = 'digest_briefs';

export async function readBriefs(): Promise<Briefs> {
  try {
    const raw = await getMeta(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Briefs) : {};
  } catch {
    return {};
  }
}

export async function writeBriefs(briefs: Briefs): Promise<void> {
  await setMeta(KEY, JSON.stringify(briefs));
}
