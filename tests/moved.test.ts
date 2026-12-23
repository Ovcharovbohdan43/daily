import assert from 'node:assert/strict';
import { test } from 'node:test';

import { occurrencesIn } from '@/features/chat/context';
import { freeWindows } from '@/features/planner/schedule';
import { atMovedTime, hasMovedOccurrence, nextAfterMove } from '@/features/tasks/moved';
import type { Task } from '@/features/tasks/types';

const at = (s: string) => new Date(s).getTime();
const now = at('2026-12-23T10:00'); // Wednesday
const T = (remindAt: string, snoozeAt: string | null = null, repeatRule = 'daily') =>
  ({ id: 'x', title: 'x', remindAt: at(remindAt), snoozeAt: snoozeAt ? at(snoozeAt) : null, repeatRule }) as Task;

test('moving an occurrence still ahead does not leave its old time behind', () => {
  assert.equal(nextAfterMove(T('2026-12-23T19:00'), now), at('2026-12-24T19:00'));
  assert.equal(nextAfterMove(T('2026-12-23T08:00'), now), at('2026-12-24T08:00'));
  assert.equal(nextAfterMove(T('2026-12-23T19:00', null, 'none'), now), null);
});

test('moving the moved one again does not skip a regular time', () => {
  const t = T('2026-12-24T19:00', '2026-12-23T21:00');
  assert.ok(hasMovedOccurrence(t, now));
  assert.equal(nextAfterMove(t, now), at('2026-12-24T19:00'));
});

test('a moved occurrence is shown at its moved time; an ordinary snooze is not a move', () => {
  assert.equal(atMovedTime(T('2026-12-24T19:00', '2026-12-23T21:00'), now).remindAt, at('2026-12-23T21:00'));
  const snoozed = T('2026-12-23T09:00', '2026-12-23T10:10');
  assert.equal(atMovedTime(snoozed, now), snoozed);
  // Left undone on an earlier day: the series goes on, no stale entry today.
  const stale = T('2026-12-24T19:00', '2026-12-21T21:00');
  assert.equal(atMovedTime(stale, now), stale);
});

test('the assistant sees both the moved time and the series', () => {
  const t = T('2026-12-24T19:00', '2026-12-23T21:00');
  assert.deepEqual(occurrencesIn(t, at('2026-12-23T00:00'), at('2026-12-25T00:00')), [at('2026-12-23T21:00'), at('2026-12-24T19:00')]);
});

test('free windows between busy times', () => {
  const b = (x: string, y: string) => ({ start: at(`2026-12-23T${x}`), end: at(`2026-12-23T${y}`) });
  const free = freeWindows([b('12:00', '13:00'), b('10:30', '11:00'), b('12:30', '12:45')], now, at('2026-12-23T14:00'), 45 * 60_000);
  assert.deepEqual(free, [b('11:00', '12:00'), b('13:00', '14:00')]);
  assert.deepEqual(freeWindows([b('09:00', '15:00')], now, at('2026-12-23T14:00'), 60_000), []);
});
