import { db } from '@/db/client';
import { memoryIndexReady, rebuildMemoryIndex } from '@/db/memory-index';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';

import { ftsQuery, scoreText } from './search';

/**
 * The assistant's memory: short facts the user asked it to keep («код домофона у мамы 1234»).
 * Lives only on the phone; the model sees just the few facts a recall returns.
 * Deleting from the Memory screen erases the row. The assistant's forget is soft (deleted_at) only
 * so the chat's Undo can bring a fact back; those rows are erased when the chat ends
 * (purgeDeletedMemories) and never go into a backup.
 */
export interface Memory {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}

interface Row {
  id: string;
  text: string;
  created_at: number;
  updated_at: number;
}

const MAX_TEXT = 1000;
const toMemory = (r: Row): Memory => ({ id: r.id, text: r.text, createdAt: r.created_at, updatedAt: r.updated_at });

export async function createMemory(text: string): Promise<Memory> {
  const now = Date.now();
  const m: Memory = { id: newId(), text: text.trim().slice(0, MAX_TEXT), createdAt: now, updatedAt: now };
  await db.runAsync('INSERT INTO memories (id, text, created_at, updated_at) VALUES (?, ?, ?, ?)', m.id, m.text, now, now);
  emit('memory:changed');
  return m;
}

export async function getMemory(id: string): Promise<Memory | null> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM memories WHERE id = ? AND deleted_at IS NULL', id);
  return r ? toMemory(r) : null;
}

export async function updateMemoryText(id: string, text: string): Promise<void> {
  await db.runAsync('UPDATE memories SET text = ?, updated_at = ? WHERE id = ?', text.trim().slice(0, MAX_TEXT), Date.now(), id);
  emit('memory:changed');
}

export async function deleteMemory(id: string): Promise<void> {
  await db.runAsync('UPDATE memories SET deleted_at = ? WHERE id = ?', Date.now(), id);
  emit('memory:changed');
}

/** Erases a fact for good (Memory screen). */
export async function purgeMemory(id: string): Promise<void> {
  await db.runAsync('DELETE FROM memories WHERE id = ?', id);
  emit('memory:changed');
}

/**
 * Erases facts the assistant forgot. `olderThanMs` keeps recent ones (an open chat may still undo
 * them); 0 erases all.
 */
export async function purgeDeletedMemories(olderThanMs = 0): Promise<void> {
  await db.runAsync('DELETE FROM memories WHERE deleted_at IS NOT NULL AND deleted_at <= ?', Date.now() - olderThanMs);
}

export async function restoreMemory(id: string): Promise<void> {
  await db.runAsync('UPDATE memories SET deleted_at = NULL WHERE id = ?', id);
  emit('memory:changed');
}

/** Newest first. */
export async function listMemories(limit = 500): Promise<Memory[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM memories WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?', limit);
  return rows.map(toMemory);
}

export async function countMemories(): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM memories WHERE deleted_at IS NULL');
  return r?.n ?? 0;
}

/**
 * Best matches for a query (any word may match), best first. Empty query: the newest facts.
 * With FTS this reads only matching rows however large the memory grows.
 */
export async function searchMemories(query: string, limit = 10): Promise<Memory[]> {
  const match = ftsQuery(query);
  if (!match) return listMemories(limit);
  if (memoryIndexReady()) {
    try {
      const rows = await db.getAllAsync<Row>(
        `SELECT m.* FROM memories_fts f JOIN memories m ON m.rowid = f.rowid
          WHERE memories_fts MATCH ? AND m.deleted_at IS NULL
          ORDER BY bm25(memories_fts), m.updated_at DESC LIMIT ?`,
        match,
        limit,
      );
      return rows.map(toMemory);
    } catch (e) {
      console.warn('[memory] fts search failed, using simple search', e);
    }
  }
  const all = await listMemories(5000);
  return all
    .map((m) => ({ m, score: scoreText(m.text, query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.m.updatedAt - a.m.updatedAt)
    .slice(0, limit)
    .map((x) => x.m);
}

/** After a backup restore replaced the table. */
export async function reindexMemories(): Promise<void> {
  if (!memoryIndexReady()) return;
  await rebuildMemoryIndex(db).catch((e) => console.warn('[memory] reindex', e));
  emit('memory:changed');
}
