/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { habitKey, orderByHabit, recordHabit, type Habits } from '@/features/tasks/snooze-habits';

const opts = [{ key: 'in1h' }, { key: 'tonight' }, { key: 'tomorrow' }, { key: 'in3d' }];
const keys = (o: { key: string }[]) => o.map((x) => x.key);

test('similar titles share a habit', () => {
  assert.equal(habitKey('Сходить в спортзал'), habitKey('сходить в спортзал!'));
  assert.equal(habitKey('...'), '');
});

test('a choice taken twice comes first; once is not enough', () => {
  let h: Habits = {};
  h = recordHabit(h, 'Спортзал', 'tonight', 1);
  assert.deepEqual(keys(orderByHabit(opts, h, 'Спортзал')), ['in1h', 'tonight', 'tomorrow', 'in3d']);
  h = recordHabit(h, 'спортзал', 'tonight', 2);
  assert.deepEqual(keys(orderByHabit(opts, h, 'Спортзал')), ['tonight', 'in1h', 'tomorrow', 'in3d']);
  assert.deepEqual(keys(orderByHabit(opts, h, 'Позвонить маме')), keys(opts));
});

test('the favourite missing from the options (no «tonight» late in the day) changes nothing', () => {
  let h: Habits = {};
  h = recordHabit(recordHabit(h, 'Спортзал', 'tonight', 1), 'Спортзал', 'tonight', 2);
  const late = opts.filter((o) => o.key !== 'tonight');
  assert.deepEqual(keys(orderByHabit(late, h, 'Спортзал')), keys(late));
});

test('old habits are dropped past the limit', () => {
  let h: Habits = {};
  for (let i = 0; i < 205; i++) h = recordHabit(h, `q${String(i).padStart(4, '0')}`, 'in1h', i);
  assert.equal(Object.keys(h).length, 200);
  assert.equal(h[habitKey('q0000')], undefined);
});
