import * as SQLite from 'expo-sqlite';

import { migrations } from './migrations';

/** Single shared connection. All SQL lives in feature repositories. */
export const db = SQLite.openDatabaseSync('planner.db');

let ready: Promise<void> | null = null;

/** Runs pending migrations once per app launch. Await before any query. */
export function initDatabase(): Promise<void> {
  ready ??= (async () => {
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const current = row?.user_version ?? 0;
    for (let v = current; v < migrations.length; v++) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(migrations[v]);
        await db.execAsync(`PRAGMA user_version = ${v + 1}`);
      });
    }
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
