import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toMeetings, type RawEvent } from '@/features/calendar/meetings';
import { pickOne, wasAway } from '@/features/comeback/pick';
import { firstFree, minutesFromText, planDay, rescueDay, taskBusy, type Busy } from '@/features/planner/schedule';
import { shouldAskReview } from '@/features/review/rule';
import type { Task } from '@/features/tasks/types';

const at = (s: string) => new Date(s).getTime();
const MIN = 60_000;
const T = (id: string, remindAt: string | null = null, extra: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', list: 'inbox', remindAt: remindAt ? at(remindAt) : null, repeatRule: 'none', snoozeAt: null,
  preRemindMin: null, nagMin: null, priority: 0, doneAt: null, createdAt: 0, updatedAt: 0, checklistTotal: 0, checklistDone: 0,
  attachmentCount: 0, listName: null, listColor: null, ...extra,
});
const B = (a: string, b: string): Busy => ({ start: at(a), end: at(b) });
const now = at('2026-12-23T10:05');

function noOverlap(spans: Busy[]) {
  const s = [...spans].sort((a, b) => a.start - b.start);
  for (let i = 1; i < s.length; i++) assert.ok(s[i].start >= s[i - 1].end, `overlap at ${new Date(s[i].start).toISOString()}`);
}

test('five tasks without a time land between meetings without overlaps', () => {
  const picked = ['a', 'b', 'c', 'd', 'e'].map((id) => T(id));
  const meetings = [B('2026-12-23T10:30', '2026-12-23T11:30'), B('2026-12-23T12:10', '2026-12-23T13:00')];
  const timed = T('timed', '2026-12-23T14:00');
  const minutes = { a: 45, c: 90 };
  const { changes, left } = planDay({ picked, open: [...picked, timed], meetings, day: now, now, minutes });
  assert.equal(left.length, 0);
  assert.equal(changes.length, 5);
  assert.ok(changes.every((c) => c.to >= now && c.from.remindAt === null));
  noOverlap([...meetings, ...taskBusy([timed], now), ...changes.map((c) => ({ start: c.to, end: c.to + ((minutes as Record<string, number>)[c.id] ?? 30) * MIN }))]);
});

test('another day starts at nine; what does not fit is left, not squeezed in', () => {
  const day = at('2026-12-25T00:00');
  const one = planDay({ picked: [T('a')], open: [], meetings: [], day, now });
  assert.equal(one.changes[0].to, at('2026-12-25T09:00'));
  const full = planDay({ picked: [T('a')], open: [], meetings: [B('2026-12-25T08:00', '2026-12-25T21:00')], day, now });
  assert.deepEqual([full.changes.length, full.left.length], [0, 1]);
  const late = planDay({ picked: [T('a')], open: [], meetings: [], day: now, now: at('2026-12-23T22:00') });
  assert.equal(late.left.length, 1);
});

test('overlapping and nested meetings are stepped over', () => {
  const busy = [B('2026-12-23T10:00', '2026-12-23T13:00'), B('2026-12-23T11:00', '2026-12-23T11:30'), B('2026-12-23T12:30', '2026-12-23T13:20')];
  assert.equal(firstFree(busy, now, at('2026-12-23T21:00'), 30 * MIN), at('2026-12-23T13:30'));
});

test('a repeating task takes its time on the planned day', () => {
  const gym = T('gym', '2026-12-20T09:00', { repeatRule: 'daily' });
  const { changes } = planDay({ picked: [T('a')], open: [gym], meetings: [], day: at('2026-12-25T00:00'), now });
  assert.equal(changes[0].to, at('2026-12-25T09:30'));
});

test('a broken day: three stay, appointments do not move, the rest goes to tomorrow', () => {
  const today = [
    T('Встреча с Анной', '2026-12-23T11:00'),
    T('report', '2026-12-23T09:00'),
    T('shop', '2026-12-23T18:00'),
    T('call bank', '2026-12-23T12:00'),
    T('gym', '2026-12-23T19:00', { repeatRule: 'daily' }),
    T('old', '2026-12-20T15:00'),
    T('someday'),
    T('fixed by ai', '2026-12-23T16:00'),
  ];
  const meetings = [B('2026-12-23T10:00', '2026-12-23T10:45')];
  const r = rescueDay({
    today, open: today, meetings, meetingsTomorrow: [B('2026-12-24T15:00', '2026-12-24T16:00')],
    keep: ['report', 'call bank', 'someday', 'shop'], fixedIds: new Set(['fixed by ai']), until: at('2026-12-23T13:00'), now,
  });
  assert.deepEqual(r.fixed.map((t) => t.id), ['Встреча с Анной', 'fixed by ai']);
  assert.deepEqual(r.kept.map((k) => k.task.id), ['report', 'call bank', 'someday']);
  assert.equal(r.kept[1].change, null, 'still ahead and free: its time stays');
  const touched = new Set([...r.moved.map((m) => m.id), ...r.kept.filter((k) => k.change).map((k) => k.task.id)]);
  assert.ok(!touched.has('Встреча с Анной') && !touched.has('fixed by ai'));
  noOverlap([...meetings, ...taskBusy(r.fixed, now), ...r.kept.map((k) => ({ start: k.at!, end: k.at! + 30 * MIN }))]);
  const to = Object.fromEntries(r.moved.map((m) => [m.id, m.to]));
  assert.equal(to.shop, at('2026-12-24T18:00'));
  assert.equal(to.old, at('2026-12-24T16:00'), 'tomorrow 15:00 is a meeting');
  assert.equal(to.gym, at('2026-12-24T19:00'));
  assert.equal(r.moved.find((m) => m.id === 'gym')!.kind, 'skip');
});

test('a kept task that no longer fits is offered for tomorrow, not dropped', () => {
  const today = [T('a', '2026-12-23T09:00'), T('b')];
  const r = rescueDay({ today, open: today, meetings: [], meetingsTomorrow: [], keep: ['a', 'b'], fixedIds: new Set(), until: now + 45 * MIN, now });
  assert.deepEqual(r.kept.map((k) => k.task.id), ['a']);
  assert.deepEqual(r.moved.map((m) => m.id), ['b']);
});

test('how much time is left, in words', () => {
  const cases: [string, number | null][] = [
    ['заболел ребёнок, осталось 2 часа', 120], ['осталось полтора часа', 90], ['у меня полчаса', 30], ['остался час', 60],
    ['2 часа 30 минут', 150], ['есть 3 ч', 180], ['два часа', 120], ['two hours left', 120], ['45 min', 45], ['1.5 h', 90],
    ['всё пошло не так', null], ['сейчас плохо', null], ['4 человека пришли', null],
  ];
  for (const [text, want] of cases) assert.equal(minutesFromText(text), want, text);
});

test('calendar: copies fold, cancelled and declined go, all-day and free do not block', () => {
  const e = (title: string, extra: Partial<RawEvent> = {}): RawEvent => ({ title, start: 100, end: 200, allDay: false, free: false, canceled: false, declined: false, color: null, ...extra });
  const m = toMeetings([e('Sync'), e(' sync '), e('Sync', { start: 300, end: 400 }), e('x', { canceled: true }), e('y', { declined: true }), e('Holiday', { allDay: true }), e('Maybe', { free: true }), e('', { start: 500, end: 600 })], 'No title');
  assert.deepEqual(m.map((x) => [x.title, x.busy]), [['Holiday', false], ['Sync', true], ['Maybe', false], ['Sync', true], ['No title', true]]);
});

test('after two days away: one thing, not the oldest debt', () => {
  assert.equal(wasAway(null, now), false);
  assert.equal(wasAway(now - 47 * 60 * MIN, now), false);
  assert.equal(wasAway(now - 48 * 60 * MIN, now), true);
  assert.equal(pickOne([], now), null);
  assert.equal(pickOne([T('debt', '2026-12-10T10:00'), T('soon', '2026-12-23T12:00')], now)!.id, 'soon');
  assert.equal(pickOne([T('debt', '2026-12-10T10:00'), T('newer', '2026-12-22T10:00')], now)!.id, 'newer');
});

test('rating: after five tasks, not on the first launch, not after an error, once', () => {
  const ok = { launches: 2, done: 5, trouble: false, asked: false };
  assert.equal(shouldAskReview(ok), true);
  assert.equal(shouldAskReview({ ...ok, done: 4 }), false);
  assert.equal(shouldAskReview({ ...ok, launches: 1 }), false);
  assert.equal(shouldAskReview({ ...ok, trouble: true }), false);
  assert.equal(shouldAskReview({ ...ok, asked: true }), false);
});
