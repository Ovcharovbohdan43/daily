import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { SUPABASE_URL } from '@/lib/supabase';

import { identifyPurchases } from './purchases';
import { accessToken, getAccount, onAccountChange, refreshProfile } from './session';

/**
 * The user's AI credits as the server counts them (supabase/functions/_shared/wallet.ts):
 * 1000 credits = one Pro month; bought packs add credits that never expire.
 */
export interface AiStatus {
  pro: boolean;
  /** Credits left of this month's Pro allowance (0 on the free plan). */
  monthLeft: number;
  monthTotal: number;
  /** Bought credits left. */
  bought: number;
  /** ms timestamp: when the monthly allowance renews. */
  resetsAt: number;
  /** The free plan's one «tasks from a photo» is still there; null when the server does not say. */
  photoTrial: boolean | null;
}

let status: AiStatus | null = null;
const listeners = new Set<() => void>();

function set(next: AiStatus | null) {
  status = next;
  listeners.forEach((l) => l());
}

/** null until the server has answered once (or when signed out). */
export function useAiStatus(): AiStatus | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

export const getAiStatus = () => status;

/** True when the assistant can answer: Pro with credits left this month, or bought credits. Unknown counts as yes (the server decides). */
export function canUseAssistant(): boolean {
  if (!status) return getAccount().pro;
  return status.monthLeft > 0 || status.bought > 0;
}

/** Asks the server to read the purchases from RevenueCat and report the credits. Never throws. */
async function fetchStatus(): Promise<AiStatus | null> {
  const token = await accessToken();
  if (!token || !SUPABASE_URL) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/sync-purchases`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { pro?: boolean; monthLeft?: number; monthTotal?: number; bought?: number; resetsAt?: string; photoTrial?: boolean };
    return {
      pro: !!d.pro,
      monthLeft: Number(d.monthLeft ?? 0),
      monthTotal: Number(d.monthTotal ?? 1000),
      bought: Number(d.bought ?? 0),
      resetsAt: d.resetsAt ? Date.parse(d.resetsAt) : 0,
      photoTrial: typeof d.photoTrial === 'boolean' ? d.photoTrial : null,
    };
  } catch {
    return null; // offline: keep what we had
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Brings Pro and credits up to date. After a purchase pass `waitForChange`: the store's receipt can
 * take a few seconds to reach RevenueCat, so it asks again until something changed (about 20 s at most).
 */
export async function syncPurchases({ waitForChange = false } = {}): Promise<AiStatus | null> {
  if (getAccount().status !== 'signedIn') return null;
  const uid = getAccount().userId;
  const before = status ?? { pro: getAccount().pro, bought: 0 };
  let next = await fetchStatus();
  for (let i = 0; waitForChange && i < 8 && next && next.pro === before.pro && next.bought <= before.bought; i++) {
    await wait(2500);
    next = (await fetchStatus()) ?? next;
  }
  // Signed out or switched accounts while asking: drop the previous account's answer.
  if (getAccount().userId !== uid) return null;
  if (next) set(next);
  await refreshProfile();
  return next;
}

/** Credits left in total, or null when not known yet. */
export function creditsLeft(s: AiStatus | null = status): number | null {
  return s ? s.monthLeft + s.bought : null;
}

/** Called from the chat when the server reports the credits left after a turn. */
export function noteCreditsLeft(total: number): void {
  if (!status) return;
  // The server spends the monthly allowance first, then the bought credits.
  const bought = Math.min(status.bought, total);
  set({ ...status, bought, monthLeft: Math.max(total - bought, 0) });
}

/** The free photo has been used (it gave tasks, or the server said so). */
export function notePhotoTrialUsed(): void {
  if (status) set({ ...status, photoTrial: false });
}

let started = false;
/** Call once at startup, after startAccount: keeps RevenueCat's user and the credits in step with the account. */
export function startBilling(): void {
  if (started) return;
  started = true;
  let lastUser: string | null | undefined;
  let lastPro: boolean | undefined;
  const follow = () => {
    const a = getAccount();
    if (a.status === 'loading') return;
    const user = a.status === 'signedIn' ? a.userId : null;
    // Pro switched (ran out, was taken away or granted): the credits change with it.
    if (user === lastUser) {
      if (user && a.pro !== lastPro) {
        lastPro = a.pro;
        if (status && status.pro && !a.pro) set({ ...status, pro: false, monthLeft: 0 });
        void syncPurchases();
      }
      return;
    }
    lastUser = user;
    lastPro = a.pro;
    void identifyPurchases(user);
    if (user) void syncPurchases();
    else set(null);
  };
  onAccountChange(follow);
  follow();
  // A renewal or a purchase on another device shows up when the user comes back.
  AppState.addEventListener('change', (s) => {
    if (s === 'active' && getAccount().status === 'signedIn') void syncPurchases();
  });
}
