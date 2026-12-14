import * as SQLite from 'expo-sqlite';

import { setupMemoryIndex } from './memory-index';
import { migrations } from './migrations';

/** Single shared connection. All SQL lives in feature repositories. */
export const db = SQLite.openDatabaseSync('planner.db');

// ---------- Sync gate ----------
// Rows that arrive from the server are written in one transaction on this same connection, with a
// flag that keeps the sync triggers from echoing them back (see migrations v7). While that runs, no
// other write may slip in between (it would land inside the transaction and go unrecorded), so
// writes from the app pass a gate: they wait while sync holds it, and sync waits until no app write
// or transaction is in flight. Writes nested inside an app transaction never wait (no deadlock).

/** The raw, ungated connection, for the sync engine only. */
export interface RawDb {
  run(sql: string, ...params: SQLite.SQLiteBindValue[]): Promise<void>;
  exec(sql: string): Promise<void>;
  all<T>(sql: string, ...params: SQLite.SQLiteBindValue[]): Promise<T[]>;
  get<T>(sql: string, ...params: SQLite.SQLiteBindValue[]): Promise<T | null>;
}

const rawRun = db.runAsync.bind(db) as (sql: string, ...params: SQLite.SQLiteBindValue[]) => Promise<SQLite.SQLiteRunResult>;
const rawExec = db.execAsync.bind(db);
const rawTransaction = db.withTransactionAsync.bind(db);

let active = 0;
let held: Promise<void> | null = null;
const idleWaiters: (() => void)[] = [];

async function gated<T>(fn: () => Promise<T>): Promise<T> {
  while (held) await held;
  active++;
  try {
    return await fn();
  } finally {
    active--;
    if (active === 0) idleWaiters.splice(0).forEach((w) => w());
  }
}

db.runAsync = ((...args: Parameters<typeof rawRun>) => gated(() => rawRun(...args))) as typeof db.runAsync;
db.execAsync = ((sql: string) => gated(() => rawExec(sql))) as typeof db.execAsync;
db.withTransactionAsync = ((task: () => Promise<void>) => gated(() => rawTransaction(task))) as typeof db.withTransactionAsync;

/**
 * Runs `fn` in a transaction that no app write can interleave with. Waits for app writes in flight
 * to finish first. Rolls back if `fn` throws.
 */
export async function withSyncTransaction<T>(fn: (raw: RawDb) => Promise<T>): Promise<T> {
  let release!: () => void;
  // Wait until nothing from the app is in flight and nobody else holds the gate, then take it
  // (no await between the check and the take, so it is atomic in JS).
  for (;;) {
    if (held) {
      await held;
      continue;
    }
    if (active > 0) {
      await new Promise<void>((r) => idleWaiters.push(r));
      continue;
    }
    held = new Promise<void>((r) => (release = r));
    break;
  }
  const raw: RawDb = {
    run: async (sql, ...params) => void (await rawRun(sql, ...params)),
    exec: (sql) => rawExec(sql),
    all: (sql, ...params) => db.getAllAsync(sql, params),
    get: (sql, ...params) => db.getFirstAsync(sql, params),
  };
  try {
    await rawExec('BEGIN');
    try {
      const result = await fn(raw);
      await rawExec('COMMIT');
      return result;
    } catch (e) {
      await rawExec('ROLLBACK').catch(() => {});
      throw e;
    }
  } finally {
    held = null;
    release();
  }
}

let ready: Promise<void> | null = null;

/** Runs pending migrations once per app launch. Await before any query. */
export function initDatabase(): Promise<void> {
  ready ??= (async () => {
    // secure_delete: deleted rows (a forgotten fact, a deleted task) are overwritten, not left in the file.
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const current = row?.user_version ?? 0;
    for (let v = current; v < migrations.length; v++) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(migrations[v]);
        await db.execAsync(`PRAGMA user_version = ${v + 1}`);
      });
    }
    await setupMemoryIndex(db);
    // Facts the assistant forgot over a day ago: no open chat can undo them any more.
    await db.runAsync('DELETE FROM memories WHERE deleted_at IS NOT NULL AND deleted_at <= ?', Date.now() - 86_400_000);
  })();
  return ready;
}

export async function getMeta(key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}
