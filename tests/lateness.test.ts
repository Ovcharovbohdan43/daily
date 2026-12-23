import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LATE_COLOR, lateness, overdueCutoff } from '@/features/tasks/lateness';

const at = (s: string) => new Date(s).getTime();

test('yellow when the time comes, «Не успел» after three hours', () => {
  const due = at('2026-12-22T11:00');
  assert.equal(lateness(due, at('2026-12-22T10:59')), null);
  assert.equal(lateness(due, due), null);
  assert.equal(lateness(due, at('2026-12-22T11:01')), 'late');
  assert.equal(lateness(due, at('2026-12-22T14:00')), 'late');
  assert.equal(lateness(due, at('2026-12-22T14:01')), 'overdue');
  assert.equal(lateness(null, due), null);
});

test('a task left from an earlier day is «Не успел» at once, and neither state is red', () => {
  assert.ok(!(Object.values(LATE_COLOR) as string[]).includes('danger'));
  assert.equal(lateness(at('2026-12-21T23:30'), at('2026-12-21T23:59')), 'late');
  assert.equal(lateness(at('2026-12-21T23:30'), at('2026-12-22T00:05')), 'overdue');
  assert.equal(overdueCutoff(at('2026-12-22T01:00')), at('2026-12-22T00:00'));
});
