import { useSyncExternalStore } from 'react';

import { getMeta, setMeta } from '@/db/client';
import { applyTimes, revertTimes } from '@/features/tasks/repository';
import { tr } from '@/i18n';
import { isSameDay } from '@/lib/dates';
import { showToast } from '@/lib/toast';

import type { Change } from './schedule';

/**
 * The last applied plan, so it can be taken back with one tap: from the toast right away, or from
 * the card on Today for the rest of the day (also after a restart).
 */
interface Applied {
  at: number;
  changes: Change[];
}

const KEY = 'plan_undo';
/** undefined until read from storage. */
let last: Applied | null | undefined;
const listeners = new Set<() => void>();

function set(next: Applied | null) {
  last = next;
  listeners.forEach((l) => l());
  setMeta(KEY, next ? JSON.stringify(next) : '').catch((e) => console.warn('[plan] save', e));
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (last === undefined) {
    getMeta(KEY)
      .then((v) => {
        if (last !== undefined) return;
        last = v ? (JSON.parse(v) as Applied) : null;
        listeners.forEach((x) => x());
      })
      .catch(() => {});
  }
  return () => listeners.delete(l);
}

/** Applies the times in one transaction. Returns how many tasks really changed. */
export async function applyPlan(changes: Change[]): Promise<number> {
  const done = await applyTimes(changes);
  if (done.length) {
    set({ at: Date.now(), changes: done });
    showToast(tr().planner.applied(done.length), undoPlan);
  }
  return done.length;
}

/** Puts the old times back, except for tasks done, deleted or moved by hand since then. */
export async function undoPlan(): Promise<void> {
  if (!last) return;
  const { changes } = last;
  set(null);
  await revertTimes(changes);
}

export const dismissPlanUndo = () => set(null);

/** How many tasks today's plan changed; 0 when there is nothing to undo. */
export function usePlanUndo(now: number): number {
  const p = useSyncExternalStore(subscribe, () => last ?? null);
  return p && isSameDay(p.at, now) ? p.changes.length : 0;
}
