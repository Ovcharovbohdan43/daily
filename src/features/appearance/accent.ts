import { useSyncExternalStore } from 'react';

import { getMeta, setMeta } from '@/db/client';

/** User-chosen accent colour; null = theme default. Loaded once at boot, applied app-wide instantly. */
/** Order matches `settings.accents` names in the dictionaries. */
export const ACCENTS = ['#2F6BFF', '#7C5CFF', '#12A594', '#2DA44E', '#F07B1D', '#E5484D', '#D6409F', '#4A4D55'];

let accent: string | null = null;
const listeners = new Set<() => void>();

export async function loadAccent(): Promise<void> {
  accent = await getMeta('accent');
  listeners.forEach((l) => l());
}

export async function setAccent(value: string): Promise<void> {
  accent = value;
  listeners.forEach((l) => l());
  await setMeta('accent', value);
}

export function useAccent(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => accent,
  );
}
