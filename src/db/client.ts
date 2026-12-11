import * as SQLite from 'expo-sqlite';

import { setupMemoryIndex } from './memory-index';
import { migrations } from './migrations';

/** Single shared connection. All SQL lives in feature repositories. */
export const db = SQLite.openDatabaseSync('planner.db');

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
