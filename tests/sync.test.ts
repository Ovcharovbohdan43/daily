/// <reference types="node" />
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { RawDb } from '@/db/client';
import { migrations } from '@/db/migrations';
import { applyRejected, applyRemote, clearPushed, enqueueAll, readOutbox, type RemoteRow, type SyncRow } from '@/features/sync/core';

/** A phone: the app's real migrations on Node's SQLite. */
function phone(): { db: RawDb; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  for (const m of migrations) raw.exec(m);
  const db: RawDb = {
    run: async (sql, ...p) => void raw.prepare(sql).run(...(p as never[])),
    exec: async (sql) => raw.exec(sql),
    all: async <T,>(sql: string, ...p: unknown[]) => raw.prepare(sql).all(...(p as never[])) as T[],
    get: async <T,>(sql: string, ...p: unknown[]) => (raw.prepare(sql).get(...(p as never[])) as T | undefined) ?? null,
  };
  return { db, raw };
}

const task = (raw: DatabaseSync, id: string, title: string, at = 1000) =>
  raw.prepare('INSERT INTO tasks (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, title, at, at);

/** The server's rule (supabase/migrations/..._sync.sql) in JS: newer ts wins, ties by device. */
class Server {
  rows = new Map<string, RemoteRow>();
  seq = 0;
  push(device: string, rows: SyncRow[]): RemoteRow[] {
    const rejected: RemoteRow[] = [];
    for (const r of rows) {
      const key = `${r.tbl}/${r.row_id}`;
      const cur = this.rows.get(key);
      if (!cur || cur.ts < r.ts || (cur.ts === r.ts && cur.device < device)) {
        this.rows.set(key, { ...r, data: r.deleted ? null : r.data, device, seq: ++this.seq });
      } else rejected.push(cur);
    }
    return rejected;
  }
  pull(after: number): RemoteRow[] {
    return [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq);
  }
}

/** One full sync of a phone, as the engine does it: push, apply rejections, pull. */
async function sync(p: { db: RawDb }, server: Server, device: string, cursor: { v: number }) {
  const out = await readOutbox(p.db);
  const rejected = server.push(device, out);
  await clearPushed(p.db, out);
  await applyRejected(p.db, rejected, device);
  const pulled = server.pull(cursor.v);
  await applyRemote(p.db, pulled, device);
  if (pulled.length) cursor.v = pulled[pulled.length - 1].seq;
}

/**
 * Lets the clock move on, as it always does between edits on real phones. Without it the edits can
 * share one millisecond, and then «the later one wins» has nothing to go by.
 */
async function tick() {
  const from = Date.now();
  while (Date.now() < from + 5) await new Promise((r) => setTimeout(r, 5));
}

const titles = (raw: DatabaseSync) =>
  (raw.prepare('SELECT title FROM tasks WHERE deleted_at IS NULL ORDER BY id').all() as { title: string }[]).map((r) => r.title);

test('triggers mark every change, but not rows the sync applies', async () => {
  const { db, raw } = phone();
  task(raw, 't1', 'Buy milk');
  raw.prepare('UPDATE tasks SET title = ? WHERE id = ?').run('Buy oat milk', 't1');
  raw.prepare("INSERT INTO checklist_items (id, task_id, text, created_at) VALUES ('c1', 't1', 'x', 1)").run();
  raw.prepare("DELETE FROM checklist_items WHERE id = 'c1'").run();
  const out = await readOutbox(db);
  assert.deepEqual(
    out.map((r) => [r.tbl, r.row_id, r.deleted]),
    [
      ['tasks', 't1', false],
      ['checklist_items', 'c1', true],
    ],
  );
  await clearPushed(db, out);
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't2', ts: 5, deleted: false, data: { title: 'From iPad', created_at: 5, updated_at: 5 }, device: 'ipad', seq: 1 }], 'phone');
  assert.equal((await readOutbox(db)).length, 0, 'an applied row is not echoed back');
  assert.deepEqual(titles(raw), ['Buy oat milk', 'From iPad']);
});

test('a local change newer than the server copy is kept; an older one gives way', async () => {
  const { db, raw } = phone();
  task(raw, 't1', 'Mine');
  const [mark] = await readOutbox(db);
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't1', ts: mark.ts - 10, deleted: false, data: { title: 'Older remote', created_at: 1, updated_at: 1 }, device: 'b', seq: 1 }], 'a');
  assert.deepEqual(titles(raw), ['Mine']);
  assert.equal((await readOutbox(db)).length, 1, 'still waiting to go up');
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't1', ts: mark.ts + 10, deleted: false, data: { title: 'Newer remote', created_at: 1, updated_at: 1 }, device: 'b', seq: 2 }], 'a');
  assert.deepEqual(titles(raw), ['Newer remote']);
  assert.equal((await readOutbox(db)).length, 0, 'the lost local change is dropped');
});

test('updating a task from the server keeps its checklist (upsert, not replace)', async () => {
  const { db, raw } = phone();
  task(raw, 't1', 'Trip');
  raw.prepare("INSERT INTO checklist_items (id, task_id, text, created_at) VALUES ('c1', 't1', 'Tickets', 1)").run();
  await clearPushed(db, await readOutbox(db));
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't1', ts: Date.now() + 1000, deleted: false, data: { title: 'Trip to Rome', created_at: 1, updated_at: 2 }, device: 'b', seq: 1 }], 'a');
  const n = raw.prepare("SELECT COUNT(*) AS n FROM checklist_items WHERE task_id = 't1'").get() as { n: number };
  assert.equal(n.n, 1);
});

test('a checklist item that arrives before its task waits for it', async () => {
  const { db, raw } = phone();
  const item: RemoteRow = { tbl: 'checklist_items', row_id: 'c1', ts: 10, deleted: false, data: { task_id: 't9', text: 'Passport', done: 0, position: 0, created_at: 10 }, device: 'b', seq: 1 };
  await applyRemote(db, [item], 'a');
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM checklist_items').get() as { n: number }).n, 0);
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't9', ts: 11, deleted: false, data: { title: 'Trip', created_at: 1, updated_at: 11 }, device: 'b', seq: 2 }], 'a');
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM checklist_items').get() as { n: number }).n, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM sync_parked').get() as { n: number }).n, 0);
});

test('fields from a newer app version are ignored, not an error', async () => {
  const { db, raw } = phone();
  await applyRemote(db, [{ tbl: 'tasks', row_id: 't1', ts: 1, deleted: false, data: { title: 'X', created_at: 1, updated_at: 1, color_v99: 'red' }, device: 'b', seq: 1 }], 'a');
  assert.deepEqual(titles(raw), ['X']);
});

test('two phones converge: edits, a conflict, a delete, and a first sync with old data', async () => {
  const server = new Server();
  const a = phone();
  const b = phone();
  const ca = { v: 0 };
  const cb = { v: 0 };

  // A already has data before sync is turned on.
  task(a.raw, 't1', 'Call Ivan', 1000);
  task(a.raw, 't2', 'Dentist', 1000);
  await enqueueAll(a.db);
  await sync(a, server, 'A', ca);
  await sync(b, server, 'B', cb);
  assert.deepEqual(titles(b.raw), ['Call Ivan', 'Dentist']);

  // Both edit t1 offline; B's edit is later, so it wins everywhere.
  await tick();
  a.raw.prepare("UPDATE tasks SET title = 'Call Ivan at 3' WHERE id = 't1'").run();
  await tick();
  b.raw.prepare("UPDATE tasks SET title = 'Call Ivan tomorrow' WHERE id = 't1'").run();
  // A deletes a checklist-less task for good; B adds one.
  a.raw.prepare("DELETE FROM tasks WHERE id = 't2'").run();
  task(b.raw, 't3', 'Gym', 2000);

  await sync(a, server, 'A', ca);
  await sync(b, server, 'B', cb);
  await sync(a, server, 'A', ca);

  assert.deepEqual(titles(a.raw), ['Call Ivan tomorrow', 'Gym']);
  assert.deepEqual(titles(b.raw), ['Call Ivan tomorrow', 'Gym']);
  assert.equal((await readOutbox(a.db)).length, 0);
  assert.equal((await readOutbox(b.db)).length, 0);
});

test('a phone whose clock went back still gets its latest edit through', async () => {
  const server = new Server();
  const a = phone();
  const ca = { v: 0 };
  task(a.raw, 't1', 'First', 1000);
  await sync(a, server, 'A', ca);
  // The server holds A's version stamped far in the future (the clock was ahead then).
  const key = 'tasks/t1';
  server.rows.set(key, { ...server.rows.get(key)!, ts: Date.now() + 3_600_000 });
  a.raw.prepare("UPDATE tasks SET title = 'Second' WHERE id = 't1'").run();
  await sync(a, server, 'A', ca); // refused, re-marked after the server's time
  await sync(a, server, 'A', ca); // goes up
  assert.equal((server.rows.get(key)!.data as { title: string }).title, 'Second');
  assert.deepEqual(titles(a.raw), ['Second']);
});
