import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Full-text index over `memories` (SQLite FTS5, external content: the text lives once, in
 * `memories`; triggers keep the index in step). unicode61 folds case for Cyrillic too, which
 * plain LIKE / LOWER() do not; remove_diacritics 2 makes ё = е.
 * FTS5 ships enabled in expo-sqlite on iOS and Android (config plugin `enableFTS`, default true)
 * but not in the web build: there `ready` stays false and search falls back to JS.
 */
let ready = false;

export function memoryIndexReady(): boolean {
  return ready;
}

const SETUP = `
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  text, content='memories', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE OF text ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO memories_fts(rowid, text) VALUES (new.rowid, new.text);
END;
`;

/** Called once after migrations. Never throws: without FTS the app still works. */
export async function setupMemoryIndex(db: SQLiteDatabase): Promise<void> {
  try {
    const existed = await db.getFirstAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memories_fts'");
    await db.execAsync(SETUP);
    // First run over existing rows (e.g. FTS became available in a later build).
    if (!existed) await rebuildMemoryIndex(db);
    ready = true;
  } catch (e) {
    console.warn('[memory] full-text index unavailable, using simple search', e);
    ready = false;
  }
}

/** Re-derives the whole index from `memories` (after a backup restore). */
export async function rebuildMemoryIndex(db: SQLiteDatabase): Promise<void> {
  await db.execAsync("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild')");
}
