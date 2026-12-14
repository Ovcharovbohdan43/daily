import { db } from '@/db/client';
import { emit } from '@/lib/events';

export interface DayNote {
  day: string; // YYYY-MM-DD
  text: string;
  updatedAt: number;
}

const pad = (n: number) => n.toString().padStart(2, '0');

/** Local calendar day key, e.g. 2026-12-09. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function dayKeyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export async function getNote(day: string): Promise<DayNote | null> {
  const r = await db.getFirstAsync<{ day: string; text: string; updated_at: number }>('SELECT * FROM day_notes WHERE day = ?', day);
  return r ? { day: r.day, text: r.text, updatedAt: r.updated_at } : null;
}

export async function saveNote(day: string, text: string): Promise<void> {
  if (!text.trim()) {
    await db.runAsync('DELETE FROM day_notes WHERE day = ?', day);
    return;
  }
  await db.runAsync(
    'INSERT INTO day_notes (day, text, updated_at) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at',
    day,
    text,
    Date.now(),
  );
}

/** Notes from `from` to `to` (YYYY-MM-DD, both inclusive), oldest first. */
export async function notesBetween(from: string, to: string, limit = 62): Promise<DayNote[]> {
  const rows = await db.getAllAsync<{ day: string; text: string; updated_at: number }>(
    'SELECT * FROM day_notes WHERE day >= ? AND day <= ? ORDER BY day LIMIT ?',
    from,
    to,
    limit,
  );
  return rows.map((r) => ({ day: r.day, text: r.text, updatedAt: r.updated_at }));
}

/** saveNote for changes made outside the journal screen: tells the rest of the app (sync, lists). */
export async function saveNoteAndNotify(day: string, text: string): Promise<void> {
  await saveNote(day, text);
  emit('tasks:changed');
}

export async function listNotes(limit = 365): Promise<DayNote[]> {
  const rows = await db.getAllAsync<{ day: string; text: string; updated_at: number }>(
    'SELECT * FROM day_notes ORDER BY day DESC LIMIT ?',
    limit,
  );
  return rows.map((r) => ({ day: r.day, text: r.text, updatedAt: r.updated_at }));
}
