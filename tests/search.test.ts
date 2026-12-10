/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchesQuery, taskHaystack } from '../src/features/tasks/search';
import type { Task } from '../src/features/tasks/types';

const task = (over: Partial<Task>): Task => ({ id: '1', title: '', notes: '', remindAt: null, repeatRule: 'none', ...over }) as Task;
const barber = task({ title: 'Сходить в барбер', notes: 'Ёжик сзади', remindAt: new Date(2028, 2, 15, 14, 0).getTime() });
const h = taskHaystack(barber, ['взять купон']);

test('search finds by text, notes and checklist, ignoring case and ё', () => {
  assert.ok(matchesQuery(h, 'БАРБЕР'));
  assert.ok(matchesQuery(h, 'ежик'));
  assert.ok(matchesQuery(h, 'купон'));
  assert.ok(!matchesQuery(h, 'стоматолог'));
});

test('search finds far-away reminders by date', () => {
  assert.ok(matchesQuery(h, '2028'));
  assert.ok(matchesQuery(h, 'март'));
  assert.ok(matchesQuery(h, 'марта 2028'));
  assert.ok(matchesQuery(h, '15.03'));
  assert.ok(matchesQuery(h, '15.03.2028'));
  assert.ok(matchesQuery(h, 'барбер 2028'));
  assert.ok(!matchesQuery(h, 'барбер 2027'));
});
