import { useSyncExternalStore } from 'react';

import { getMeta, setMeta } from '@/db/client';

/** User-chosen accent colour; null = theme default. Loaded once at boot, applied app-wide instantly. */
/** Order matches `settings.accents` names in the dictionaries. */
/** The first one is the default (theme.ts): Daily's coral. */
export const ACCENTS = ['#E0466B', '#2F6BFF', '#7C5CFF', '#12A594', '#2DA44E', '#F07B1D', '#E5484D', '#D6409F', '#4A4D55'];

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

/** The chosen accent, null = theme default (for code outside React, such as the widget). */
export const getAccent = (): string | null => accent;

export function onAccentChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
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
