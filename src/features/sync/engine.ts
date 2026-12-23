import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { db, getMeta, setMeta, withSyncTransaction, type RawDb } from '@/db/client';
import { accessToken, getAccount, onAccountChange } from '@/features/account/session';
import { emit, on } from '@/lib/events';
import { newId } from '@/lib/id';
import { noteTrouble } from '@/lib/trouble';
import { SUPABASE_KEY, SUPABASE_URL, accountsConfigured } from '@/lib/supabase';

import { applyRejected, applyRemote, clearPushed, enqueueAll, pendingCount, readOutbox, type RemoteRow } from './core';

/**
 * Sync between the user's devices (Daily Pro). Off until the user turns it on for their account;
 * it then runs on launch, when the app comes back, a couple of seconds after a change, and every
 * few minutes while open. Each run: push local changes, apply what the server refused (it had a
 * newer version), pull everything after the last seen position. See core.ts for the conflict rule.
 *
 * Meta: sync_user = the account sync is on for ('' = off), sync_cursor = last pulled seq,
 * sync_device = this phone's id, sync_last_at = time of the last good run.
 */

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'error' | 'pro_required' | 'offline';

export interface SyncState {
  /** On for the signed-in account. */
  enabled: boolean;
  phase: SyncPhase;
  lastAt: number | null;
  error: string | null;
}

let state: SyncState = { enabled: false, phase: 'off', lastAt: null, error: null };
const listeners = new Set<() => void>();

function set(next: Partial<SyncState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const getSyncState = (): SyncState => state;

export function useSync(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

class SyncError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

async function rpc<T>(name: string, body: unknown): Promise<T> {
  const token = await accessToken();
  if (!token) throw new SyncError('unauthorized');
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SyncError('offline');
  }
  const text = await res.text();
  if (!res.ok) {
    const msg = (() => {
      try {
        return String((JSON.parse(text) as { message?: string }).message ?? '');
      } catch {
        return '';
      }
    })();
    throw new SyncError(['pro_required', 'quota_exceeded', 'row_too_large', 'unauthorized'].includes(msg) ? msg : `http_${res.status}`);
  }
  return JSON.parse(text) as T;
}

async function deviceId(): Promise<string> {
  let id = await getMeta('sync_device');
  if (!id) {
    id = newId();
    await setMeta('sync_device', id);
  }
  return id;
}

/** On for the account that is signed in now. */
async function activeFor(): Promise<string | null> {
  const a = getAccount();
  if (a.status !== 'signedIn' || !a.userId || !accountsConfigured) return null;
  return (await getMeta('sync_user')) === a.userId ? a.userId : null;
}

/** Reads outside a transaction (what to push, how much is waiting). Writes go through withSyncTransaction. */
const reader: RawDb = {
  run: () => Promise.reject(new Error('read only')),
  exec: () => Promise.reject(new Error('read only')),
  all: (sql, ...p) => db.getAllAsync(sql, p),
  get: (sql, ...p) => db.getFirstAsync(sql, p),
};

let running: Promise<void> | null = null;
let rerun = false;

/** Runs a sync now (coalesced: at most one in flight and one queued). Never throws. */
export function syncNow(): Promise<void> {
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        rerun = false;
        await runOnce();
      } while (rerun);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function runOnce(): Promise<void> {
  const user = await activeFor();
  if (!user) {
    set({ enabled: false, phase: 'off', error: null });
    return;
  }
  set({ enabled: true, phase: 'syncing', error: null });
  const device = await deviceId();
  const changedTables = new Set<string>();
  try {
    // Push in pages until nothing is left (a first sync can be a few thousand rows).
    for (let page = 0; page < 50; page++) {
      const out = await readOutbox(reader);
      if (out.length === 0) break;
      const rejected = await rpc<RemoteRow[]>('sync_push', { p_device: device, p_rows: out });
      if (getAccount().userId !== user) return; // signed out or switched meanwhile
      await withSyncTransaction(async (raw) => {
        await clearPushed(raw, out);
        for (const t of await applyRejected(raw, rejected ?? [], device)) changedTables.add(t);
      });
      if (out.length < 300) break;
    }
    // Pull everything after the last position, page by page; the position moves in the same
    // transaction as the rows, so a crash never skips or repeats a page.
    for (let page = 0; page < 200; page++) {
      const after = Number(await getMeta('sync_cursor')) || 0;
      const rows = await rpc<RemoteRow[]>('sync_pull', { p_after: after, p_limit: 500 });
      if (getAccount().userId !== user) return;
      if (rows.length === 0) break;
      await withSyncTransaction(async (raw) => {
        for (const t of await applyRemote(raw, rows, device)) changedTables.add(t);
        await raw.run(
          'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          'sync_cursor',
          String(rows[rows.length - 1].seq),
        );
      });
      if (rows.length < 500) break;
    }
    const now = Date.now();
    await setMeta('sync_last_at', String(now));
    set({ phase: 'idle', lastAt: now });
  } catch (e) {
    const code = e instanceof SyncError ? e.code : 'failed';
    if (!(e instanceof SyncError)) console.warn('[sync]', e);
    if (code !== 'offline' && code !== 'pro_required') noteTrouble();
    set({ phase: code === 'pro_required' ? 'pro_required' : code === 'offline' ? 'offline' : 'error', error: code });
  } finally {
    if (changedTables.size) {
      if (changedTables.has('memories')) emit('memory:changed');
      emit('tasks:changed'); // screens re-query; reminders, widget follow
    }
  }
}

/**
 * Turns sync on for the signed-in account. The first time for this account on this phone, every
 * local row is queued to go up and the whole account is pulled (both sides merge, newer wins).
 */
export async function enableSync(): Promise<void> {
  const a = getAccount();
  if (a.status !== 'signedIn' || !a.userId) return;
  const before = await getMeta('sync_user');
  const lastUser = await getMeta('sync_user_last');
  if (lastUser !== a.userId) {
    await withSyncTransaction(async (raw) => {
      await enqueueAll(raw);
      await raw.run("DELETE FROM meta WHERE key = 'sync_cursor'");
    });
    await setMeta('sync_user_last', a.userId);
  }
  if (before !== a.userId) await setMeta('sync_user', a.userId);
  await syncNow();
}

/** Turns sync off on this phone. Data stays both here and on the server; changes keep being noted. */
export async function disableSync(): Promise<void> {
  await setMeta('sync_user', '');
  set({ enabled: false, phase: 'off', error: null });
}

let started = false;

export function startSync(): void {
  if (started) return;
  started = true;
  void getMeta('sync_last_at').then((v) => set({ lastAt: Number(v) || null }));

  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      // Changes the sync itself applied leave nothing in the outbox: no network call for those.
      if ((await activeFor()) && (await pendingCount(reader)) > 0) void syncNow();
    }, 2000);
  };
  on('tasks:changed', soon);
  on('memory:changed', soon);

  let lastUser: string | null = null;
  let lastPro = false;
  onAccountChange(() => {
    const a = getAccount();
    const user = a.status === 'signedIn' ? a.userId : null;
    if (user !== lastUser || a.pro !== lastPro) {
      lastUser = user;
      lastPro = a.pro;
      void syncNow();
    }
  });
  AppState.addEventListener('change', (s) => s === 'active' && void syncNow());
  setInterval(() => {
    if (AppState.currentState === 'active') void syncNow();
  }, 5 * 60_000);
  void syncNow();
}
