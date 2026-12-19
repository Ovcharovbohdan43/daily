/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NAG_COUNT, planFires, WINDOW } from '@/features/reminders/plan';
import type { Task } from '@/features/tasks/types';
import { applyLang } from '@/i18n';

applyLang('ru');
const MIN = 60_000;
const now = new Date('2026-12-09T14:00').getTime();
const base: Task = {
  id: 'x', title: 'T', notes: '', list: 'inbox', remindAt: null, repeatRule: 'none', snoozeAt: null, preRemindMin: null,
  nagMin: null, priority: 0, doneAt: null, createdAt: now, updatedAt: now, checklistTotal: 0, checklistDone: 0,
  attachmentCount: 0, listName: null, listColor: null,
};
const t = (o: Partial<Task>): Task => ({ ...base, ...o });
const settings = { digestEnabled: true, digestHour: 8, digestMinute: 30 };

test('early reminder a week before a reminder a year ahead', () => {
  const r = planFires([t({ id: 'a', remindAt: new Date('2027-12-09T09:00').getTime(), preRemindMin: 7 * 1440 })], now, settings);
  assert.equal(r.fires.length, 2);
  assert.equal(r.fires[0].early, true);
});

test('daily repeats fill the window and flag overflow; ids are unique', () => {
  const r = planFires(
    [t({ id: 'b', remindAt: new Date('2026-12-01T09:00').getTime(), repeatRule: 'daily' }), t({ id: 'c', remindAt: new Date('2026-12-01T20:00').getTime(), repeatRule: 'daily' })],
    now,
    settings,
  );
  assert.equal(r.fires.length, WINDOW);
  assert.equal(r.overflow, true);
  assert.equal(new Set(r.fires.map((f) => f.id)).size, WINDOW);
  assert.ok(r.fires[0].fireAt > now);
  assert.equal(r.digests.length, 7);
});

test('total never exceeds the iOS limit of 64', () => {
  const many = Array.from({ length: 30 }, (_, i) => t({ id: `m${i}`, remindAt: now + (i + 1) * 3600_000, repeatRule: 'daily', nagMin: 5 }));
  const r = planFires(many, now, settings);
  assert.ok(r.fires.length + r.digests.length + 1 <= 64);
});

test('snooze is planned, past one-off is not', () => {
  const r = planFires([t({ id: 'd', remindAt: now - 3600_000, snoozeAt: now + 10 * MIN })], now, { ...settings, digestEnabled: false });
  assert.equal(r.fires.length, 1);
  assert.equal(r.fires[0].fireAt, now + 10 * MIN);
});

test('nag: follow-ups after a future reminder', () => {
  const due = now + 30 * MIN;
  const r = planFires([t({ id: 'n', remindAt: due, nagMin: 10 })], now, { ...settings, digestEnabled: false });
  assert.equal(r.fires.length, 1 + NAG_COUNT);
  assert.deepEqual(
    r.fires.slice(1).map((f) => (f.fireAt - due) / MIN),
    [10, 20, 30, 40, 50, 60],
  );
  assert.ok(r.fires.every((f) => f.dueAt === due));
  assert.match(r.fires[1].body, /Ещё не отмечено/);
});

test('nag: a reminder missed 25 minutes ago keeps the remaining follow-ups', () => {
  const due = now - 25 * MIN;
  const r = planFires([t({ id: 'n', remindAt: due, nagMin: 10 })], now, { ...settings, digestEnabled: false });
  assert.deepEqual(
    r.fires.map((f) => (f.fireAt - due) / MIN),
    [30, 40, 50, 60],
  );
});

test('nag: stops after the follow-up span', () => {
  const r = planFires([t({ id: 'n', remindAt: now - 2 * 3600_000, nagMin: 10 })], now, { ...settings, digestEnabled: false });
  assert.equal(r.fires.length, 0);
});

test('nag: snoozing a repeating task stops nagging about the missed occurrence', () => {
  const missed = now - 15 * MIN;
  const snooze = now + 60 * MIN;
  const r = planFires([t({ id: 'n', remindAt: missed, repeatRule: 'daily', snoozeAt: snooze, nagMin: 10 })], now, { ...settings, digestEnabled: false });
  assert.ok(r.fires.every((f) => f.dueAt !== missed));
  assert.ok(r.fires.some((f) => f.fireAt === snooze + 10 * MIN));
});

test('notification texts follow the language', () => {
  applyLang('en');
  const r = planFires([t({ id: 'i', title: 'Passport', remindAt: now + 2 * 86400_000, priority: 1 })], now, settings);
  assert.equal(r.fires[0].title, 'Important: Passport');
  applyLang('ru');
});

test('morning digest uses an AI brief only while it matches the day\'s tasks', () => {
  const tasks = [t({ id: 'r', title: 'Отчёт', remindAt: new Date('2026-12-10T11:00').getTime() })];
  const plain = planFires(tasks, now, settings).digests[0];
  assert.equal(plain.body, '11:00 Отчёт');
  const briefs = { [String(plain.day)]: { sig: plain.sig, text: 'Главное завтра отчёт в 11.' } };
  assert.equal(planFires(tasks, now, settings, briefs).digests[0].body, 'Главное завтра отчёт в 11.');
  // Another task appeared: the old text no longer describes the day, the list comes back.
  const more = [...tasks, t({ id: 'm', title: 'Позвонить маме', remindAt: new Date('2026-12-10T18:00').getTime() })];
  assert.equal(planFires(more, now, settings, briefs).digests[0].body, '11:00 Отчёт\n18:00 Позвонить маме');
});
