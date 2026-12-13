/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildContext, parseLocal, toDrafts } from '@/features/ai/drafts';

const now = new Date('2026-12-09T14:20').getTime();
const lists = ['inbox', 'work', 'personal'];
const base = { notes: '', remind_at: null, repeat: { kind: 'none', every_n: null, every_unit: null, weekdays: [] }, list_id: null, important: false, pre_remind_min: null, checklist: [] };

test('local time parsing rejects impossible dates', () => {
  assert.equal(parseLocal('2026-12-10T15:00'), new Date('2026-12-10T15:00').getTime());
  assert.equal(parseLocal('2027-02-31T09:00'), null);
  assert.equal(parseLocal('2026-12-10 15:00'), null);
  assert.equal(parseLocal(42), null);
});

test('maps a full task', () => {
  const [d] = toDrafts(
    [{ ...base, title: 'позвонить Ивану', remind_at: '2026-12-10T15:00', list_id: 'work', important: true, pre_remind_min: 60, checklist: [' Договор ', ''] }],
    lists,
    now,
  );
  assert.equal(d.title, 'Позвонить Ивану');
  assert.equal(d.remindAt, new Date('2026-12-10T15:00').getTime());
  assert.equal(d.list, 'work');
  assert.equal(d.important, true);
  assert.equal(d.preRemindMin, 60);
  assert.deepEqual(d.checklist, ['Договор']);
});

test('repeat kinds become app rules', () => {
  const r = (repeat: object) => toDrafts([{ ...base, title: 'x', remind_at: '2026-12-10T09:00', repeat }], lists, now)[0].repeatRule;
  assert.equal(r({ kind: 'every_n', every_n: 2, every_unit: 'week', weekdays: [] }), 'every_2_w');
  assert.equal(r({ kind: 'on_weekdays', every_n: null, every_unit: null, weekdays: [5, 1] }), 'days_1_5');
  assert.equal(r({ kind: 'last_day_of_month', every_n: null, every_unit: null, weekdays: [] }), 'lastday');
  assert.equal(r({ kind: 'every_n', every_n: 0, every_unit: 'day', weekdays: [] }), 'none');
  assert.equal(r({ kind: 'hourly' }), 'none');
});

test('untrusted input falls back to safe values', () => {
  const drafts = toDrafts(
    [
      { ...base, title: '  ' },
      'garbage',
      { ...base, title: 'Отчёт', list_id: 'hacked', pre_remind_min: 999 },
      { ...base, title: 'Зарядка', repeat: { kind: 'daily', every_n: null, every_unit: null, weekdays: [] } },
    ],
    lists,
    now,
  );
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].list, 'inbox');
  assert.equal(drafts[0].preRemindMin, null);
  // a repeat without a time gets tomorrow 09:00
  assert.equal(drafts[1].remindAt, new Date('2026-12-10T09:00').getTime());
  assert.deepEqual(toDrafts(null, lists, now), []);
});

test('context carries local time and weekday', () => {
  const c = buildContext(now, [{ id: 'work', name: 'Работа' }]);
  assert.equal(c.now, '2026-12-09T14:20');
  assert.equal(c.weekday, 'Wednesday');
});

test('a date without a said time is marked for a question', () => {
  const [said, notSaid, legacy] = toDrafts(
    [
      { ...base, title: 'a', remind_at: '2026-12-12T15:00', time_said: true },
      { ...base, title: 'b', remind_at: '2026-12-12T09:00', time_said: false },
      { ...base, title: 'c', remind_at: '2026-12-12T09:00' },
    ],
    lists,
    now,
  );
  assert.equal(said.timeOfDayKnown, true);
  assert.equal(notSaid.timeOfDayKnown, false);
  assert.equal(legacy.timeOfDayKnown, true);
});

test('repeat end and N-th weekday from the server', () => {
  const r = (repeat: object, remind_at = '2026-12-10T09:00') => toDrafts([{ ...base, title: 'x', remind_at, repeat }], lists, now)[0].repeatRule;
  const none = { every_n: null, every_unit: null, weekdays: [], nth: null, until: null, count: null };
  assert.equal(r({ ...none, kind: 'daily', until: '2026-12-20' }), 'daily;until=20261220');
  assert.equal(r({ ...none, kind: 'weekly', count: 3 }), 'weekly;until=20261224');
  assert.equal(r({ ...none, kind: 'monthly_nth', nth: -1, weekdays: [5] }), 'nth_-1_5');
  assert.equal(r({ ...none, kind: 'monthly_nth', nth: 7, weekdays: [5] }), 'none');
  assert.equal(r({ ...none, kind: 'daily', until: '2026-12-01' }), 'daily'); // end before start: ignored
});
