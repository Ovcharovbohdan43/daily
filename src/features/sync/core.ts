import type { RawDb } from '@/db/client';
import { SYNC_TABLES, type SyncTable } from '@/db/migrations';

/**
 * PURE of network and React: what goes up and how rows from the server land in SQLite.
 * Works on any RawDb, so tests run it on Node's built-in SQLite.
 *
 * Conflict rule, per row: the newer change wins (`ts`, ms). The server applies it to pushes
 * (supabase/migrations/..._sync.sql) and the device applies it to pulls: a row the user changed
 * locally after the server's version is kept and pushed; an older local change is dropped.
 */

export interface SyncRow {
  tbl: SyncTable;
  row_id: string;
  ts: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

export interface RemoteRow extends SyncRow {
  device: string;
  seq: number;
}

const ORDER = Object.keys(SYNC_TABLES) as SyncTable[];

/** Child rows that need their parent first (SQLite enforces the foreign key). */
const PARENT: Partial<Record<SyncTable, { column: string; table: SyncTable }>> = {
  checklist_items: { column: 'task_id', table: 'tasks' },
};

export function isSyncTable(t: string): t is SyncTable {
  return Object.prototype.hasOwnProperty.call(SYNC_TABLES, t);
}

/**
 * First sync of this account on this phone: every existing row goes up once. Rows that carry their
 * own change time use it, so an older copy on this phone does not overwrite a newer one already on
 * the server; seeded rows (created_at 0) lose to anything the user changed elsewhere.
 */
export async function enqueueAll(db: RawDb): Promise<void> {
  const time: Record<SyncTable, string> = {
    lists: 'created_at',
    tasks: 'updated_at',
    checklist_items: 'created_at',
    completions: 'done_at',
    day_notes: 'updated_at',
    templates: 'created_at',
    memories: 'updated_at',
  };
  for (const tbl of ORDER) {
    const pk = SYNC_TABLES[tbl];
    await db.run(`INSERT OR IGNORE INTO sync_outbox (tbl, row_id, ts) SELECT '${tbl}', ${pk}, ${time[tbl]} FROM ${tbl}`);
  }
}

export async function pendingCount(db: RawDb): Promise<number> {
  const r = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox');
  return r?.n ?? 0;
}

/** The next changes to push, parents first. A row that no longer exists goes up as deleted. */
export async function readOutbox(db: RawDb, limit = 300): Promise<SyncRow[]> {
  const marks = await db.all<{ tbl: string; row_id: string; ts: number }>(
    `SELECT tbl, row_id, ts FROM sync_outbox ORDER BY ${orderCase('tbl')}, ts LIMIT ?`,
    limit,
  );
  const out: SyncRow[] = [];
  for (const m of marks) {
    if (!isSyncTable(m.tbl)) continue;
    const data = await db.get<Record<string, unknown>>(`SELECT * FROM ${m.tbl} WHERE ${SYNC_TABLES[m.tbl]} = ?`, m.row_id);
    out.push({ tbl: m.tbl, row_id: m.row_id, ts: m.ts, deleted: !data, data: data ?? null });
  }
  return out;
}

/** After a push: forget the marks that went up, unless the row changed again meanwhile. */
export async function clearPushed(db: RawDb, rows: Pick<SyncRow, 'tbl' | 'row_id' | 'ts'>[]): Promise<void> {
  for (const r of rows) await db.run('DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ? AND ts = ?', r.tbl, r.row_id, r.ts);
}

const columnsCache = new Map<string, Set<string>>();

async function columns(db: RawDb, tbl: SyncTable): Promise<Set<string>> {
  let c = columnsCache.get(tbl);
  if (!c) {
    const rows = await db.all<{ name: string }>(`PRAGMA table_info(${tbl})`);
    c = new Set(rows.map((r) => r.name));
    columnsCache.set(tbl, c);
  }
  return c;
}

/** Test hook: a fresh database may have other columns. */
export function resetColumnsCache(): void {
  columnsCache.clear();
}

/**
 * Applies rows from the server. Call inside withSyncTransaction: it sets the flag that keeps the
 * triggers quiet, so applied rows are not pushed back. Rows of this device and rows older than a
 * local change still waiting to go up are skipped. Returns the tables that changed.
 */
export async function applyRemote(db: RawDb, rows: RemoteRow[], selfDevice: string): Promise<Set<SyncTable>> {
  const changed = new Set<SyncTable>();
  await db.run("INSERT OR IGNORE INTO sync_flags (k) VALUES ('applying')");
  try {
    const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.tbl) - ORDER.indexOf(b.tbl) || a.seq - b.seq);
    for (const r of sorted) {
      if (!isSyncTable(r.tbl) || r.device === selfDevice) continue;
      if (await applyOne(db, r)) changed.add(r.tbl);
    }
    // Children that arrived before their parent: try again now that more parents may be here.
    const parked = await db.all<{ tbl: string; row_id: string; data: string | null; deleted: number; ts: number }>('SELECT * FROM sync_parked');
    for (const p of parked) {
      if (!isSyncTable(p.tbl)) continue;
      const row: SyncRow = { tbl: p.tbl, row_id: p.row_id, ts: p.ts, deleted: !!p.deleted, data: p.data ? JSON.parse(p.data) : null };
      if (!(await parentPresent(db, row))) continue;
      await db.run('DELETE FROM sync_parked WHERE tbl = ? AND row_id = ?', p.tbl, p.row_id);
      if (await applyOne(db, row)) changed.add(row.tbl);
    }
  } finally {
    await db.run("DELETE FROM sync_flags WHERE k = 'applying'");
  }
  return changed;
}

/**
 * Rows the server refused because it holds a newer version. From another device: a real conflict,
 * the newer one wins, so the server's copy is applied here. From this same device: only possible
 * when this phone's clock went back; the user's latest edit is still the one they want, so it is
 * marked again just after the server's time and goes up on the next push.
 */
export async function applyRejected(db: RawDb, rejected: RemoteRow[], selfDevice: string): Promise<Set<SyncTable>> {
  const mine = rejected.filter((r) => r.device === selfDevice && isSyncTable(r.tbl));
  for (const r of mine) await db.run('INSERT OR REPLACE INTO sync_outbox (tbl, row_id, ts) VALUES (?, ?, ?)', r.tbl, r.row_id, r.ts + 1);
  return applyRemote(db, rejected.filter((r) => r.device !== selfDevice), selfDevice);
}

async function parentPresent(db: RawDb, r: SyncRow): Promise<boolean> {
  const parent = PARENT[r.tbl];
  if (!parent || r.deleted || !r.data) return true;
  const id = r.data[parent.column];
  if (typeof id !== 'string') return true;
  return !!(await db.get(`SELECT 1 AS x FROM ${parent.table} WHERE ${SYNC_TABLES[parent.table]} = ?`, id));
}

async function applyOne(db: RawDb, r: SyncRow): Promise<boolean> {
  const pk = SYNC_TABLES[r.tbl];
  const pending = await db.get<{ ts: number }>('SELECT ts FROM sync_outbox WHERE tbl = ? AND row_id = ?', r.tbl, r.row_id);
  // The user changed this row here after the server's version: keep it, it goes up next.
  if (pending && pending.ts > r.ts) return false;
  if (pending) await db.run('DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ?', r.tbl, r.row_id);

  if (r.deleted || !r.data) {
    await db.run('DELETE FROM sync_parked WHERE tbl = ? AND row_id = ?', r.tbl, r.row_id);
    await db.run(`DELETE FROM ${r.tbl} WHERE ${pk} = ?`, r.row_id);
    return true;
  }
  if (!(await parentPresent(db, r))) {
    await db.run(
      'INSERT OR REPLACE INTO sync_parked (tbl, row_id, data, deleted, ts) VALUES (?, ?, ?, 0, ?)',
      r.tbl,
      r.row_id,
      JSON.stringify(r.data),
      r.ts,
    );
    return false;
  }

  // Only columns this version of the app has; a newer app's extra fields are ignored.
  const known = await columns(db, r.tbl);
  const data: Record<string, unknown> = { ...r.data, [pk]: r.row_id };
  const cols = Object.keys(data).filter((c) => known.has(c));
  const values = cols.map((c) => toSql(data[c]));
  // An upsert, never INSERT OR REPLACE: REPLACE deletes first, and that would cascade to the
  // task's checklist and photos.
  const updates = cols.filter((c) => c !== pk).map((c) => `${c} = excluded.${c}`);
  await db.run(
    `INSERT INTO ${r.tbl} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT(${pk}) DO ${updates.length ? `UPDATE SET ${updates.join(', ')}` : 'NOTHING'}`,
    ...values,
  );
  return true;
}

function toSql(v: unknown): string | number | null {
  if (v == null) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return JSON.stringify(v);
}

function orderCase(col: string): string {
  return `CASE ${col} ${ORDER.map((t, i) => `WHEN '${t}' THEN ${i}`).join(' ')} ELSE ${ORDER.length} END`;
}
