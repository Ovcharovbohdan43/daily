import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getMeta, setMeta } from '@/db/client';

import { wasAway } from './pick';

/**
 * Soft return: after two days without opening the app, Today shows one thing to do instead of
 * everything that piled up. Done with it, the next one comes; the full
 * list returns when the user asks for it or when nothing is left.
 */
const KEY = 'last_seen_at';
let active = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (active === next) return;
  active = next;
  listeners.forEach((l) => l());
}

export const isComeback = () => active;
export const endComeback = () => set(false);

export function useComeback(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => active,
  );
}

async function seen(): Promise<void> {
  const now = Date.now();
  const last = Number(await getMeta(KEY)) || null;
  await setMeta(KEY, String(now));
  if (wasAway(last, now)) set(true);
}

/** Await before the first screen, so the long list does not flash by. */
export async function startComeback(): Promise<void> {
  await seen();
  AppState.addEventListener('change', (s) => {
    // Leaving counts too: an app kept open for days was not abandoned.
    if (s === 'active') void seen().catch(() => {});
    else if (s === 'background') setMeta(KEY, String(Date.now())).catch(() => {});
  });
}
