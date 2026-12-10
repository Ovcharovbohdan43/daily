import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dayKey, dueRitual, RITUAL_DEFAULTS, reportWeek, weekStart, type RitualState } from '@/features/rituals/schedule';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const fresh: RitualState = { shownMorning: null, shownEvening: null, shownWeek: null, unfinished: 0, weekDone: 0 };

// 2026-12-10 is a Thursday.
test('weekStart is Monday 00:00, also from a Sunday', () => {
  assert.equal(weekStart(at(2026, 12, 10, 15)), at(2026, 12, 7));
  assert.equal(weekStart(at(2026, 12, 13, 23)), at(2026, 12, 7));
  assert.equal(weekStart(at(2026, 12, 14, 0, 1)), at(2026, 12, 14));
});

test('reportWeek switches on Sunday at 19:00', () => {
  assert.equal(reportWeek(at(2026, 12, 13, 18, 59)).start, at(2026, 11, 30));
  assert.equal(reportWeek(at(2026, 12, 13, 19)).start, at(2026, 12, 7));
  assert.equal(reportWeek(at(2026, 12, 15, 9)).start, at(2026, 12, 7));
});

test('morning screen: from 06:00, once a day, not in the afternoon', () => {
  assert.equal(dueRitual(at(2026, 12, 10, 5, 59), RITUAL_DEFAULTS, fresh), null);
  assert.equal(dueRitual(at(2026, 12, 10, 6), RITUAL_DEFAULTS, fresh), 'morning');
  assert.equal(dueRitual(at(2026, 12, 10, 9), RITUAL_DEFAULTS, { ...fresh, shownMorning: dayKey(at(2026, 12, 10)) }), null);
  assert.equal(dueRitual(at(2026, 12, 10, 9), RITUAL_DEFAULTS, { ...fresh, shownMorning: dayKey(at(2026, 12, 9)) }), 'morning');
  assert.equal(dueRitual(at(2026, 12, 10, 13), RITUAL_DEFAULTS, fresh), null);
  assert.equal(dueRitual(at(2026, 12, 10, 8), { ...RITUAL_DEFAULTS, morningEnabled: false }, fresh), null);
});

test('evening review only when something is unfinished', () => {
  assert.equal(dueRitual(at(2026, 12, 10, 21, 30), RITUAL_DEFAULTS, fresh), null);
  assert.equal(dueRitual(at(2026, 12, 10, 21, 30), RITUAL_DEFAULTS, { ...fresh, unfinished: 2 }), 'evening');
  assert.equal(dueRitual(at(2026, 12, 10, 20, 59), RITUAL_DEFAULTS, { ...fresh, unfinished: 2 }), null);
  assert.equal(
    dueRitual(at(2026, 12, 10, 22), RITUAL_DEFAULTS, { ...fresh, unfinished: 2, shownEvening: dayKey(at(2026, 12, 10)) }),
    null,
  );
});

test('weekly report on Sunday evening, before the evening review is done it waits', () => {
  const sunday = at(2026, 12, 13, 21, 30);
  const week = String(at(2026, 12, 7));
  // Both due: the evening review goes first.
  assert.equal(dueRitual(sunday, RITUAL_DEFAULTS, { ...fresh, unfinished: 1, weekDone: 5 }), 'evening');
  assert.equal(dueRitual(sunday, RITUAL_DEFAULTS, { ...fresh, unfinished: 1, weekDone: 5, shownEvening: dayKey(sunday) }), 'week');
  assert.equal(dueRitual(sunday, RITUAL_DEFAULTS, { ...fresh, weekDone: 5, shownWeek: week }), null);
  // An empty week is skipped.
  assert.equal(dueRitual(sunday, RITUAL_DEFAULTS, fresh), null);
  // Missed on Sunday: still shown on Monday morning, before the morning plan.
  assert.equal(dueRitual(at(2026, 12, 14, 7), RITUAL_DEFAULTS, { ...fresh, weekDone: 5 }), 'week');
  // But not forever.
  assert.equal(dueRitual(at(2026, 12, 17, 7), RITUAL_DEFAULTS, { ...fresh, weekDone: 5 }), 'morning');
});
