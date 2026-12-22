import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatDigestTime, parseDigestTime } from '@/features/reminders/digest-time';

test('an unset or broken digest time is 08:30, not 00:30', () => {
  for (const v of [null, '', ':', '8', 'NaN:NaN', '25:00']) assert.deepEqual(parseDigestTime(v), { hour: 8, minute: 30 }, String(v));
});

test('«0:30» saved by the old mistake is read as 08:30', () => {
  assert.deepEqual(parseDigestTime('0:30'), { hour: 8, minute: 30 });
});

test('times saved by older versions are kept', () => {
  assert.deepEqual(parseDigestTime('9:5'), { hour: 9, minute: 5 });
  assert.deepEqual(parseDigestTime('0:0'), { hour: 0, minute: 0 });
});

test('any chosen time survives saving, 00:30 included', () => {
  for (const [hour, minute] of [[0, 30], [0, 0], [8, 30], [23, 59]]) {
    assert.deepEqual(parseDigestTime(formatDigestTime(hour, minute)), { hour, minute });
  }
});
