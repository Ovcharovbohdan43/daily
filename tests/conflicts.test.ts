/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findConflicts, findMoveClashes } from '@/features/tasks/conflicts';
import type { Task } from '@/features/tasks/types';

const d = (s: string) => new Date(s).getTime();
const task = (id: string, remindAt: number | null, repeatRule: Task['repeatRule'] = 'none', doneAt: number | null = null) =>
  ({ id, title: id, remindAt, repeatRule, doneAt }) as Task;

test('a task at the same moment is a conflict', () => {
  const r = findConflicts([task('a', d('2027-01-10T15:00'))], d('2027-01-10T15:00'));
  assert.deepEqual(r.map((c) => c.task.id), ['a']);
});

test('within half an hour counts, further away does not', () => {
  const tasks = [task('near', d('2027-01-10T15:25')), task('far', d('2027-01-10T15:45')), task('edge', d('2027-01-10T14:30'))];
  const r = findConflicts(tasks, d('2027-01-10T15:00'));
  assert.deepEqual(r.map((c) => c.task.id), ['near', 'edge']);
});

test('the edited task, done tasks and tasks without time are skipped', () => {
  const at = d('2027-01-10T15:00');
  const tasks = [task('self', at), task('done', at, 'none', d('2027-01-01')), task('notime', null)];
  assert.equal(findConflicts(tasks, at, { excludeId: 'self' }).length, 0);
});

test('a repeating task clashes on its later occurrences', () => {
  const r = findConflicts([task('daily', d('2026-12-01T09:00'), 'daily')], d('2027-03-05T09:10'));
  assert.equal(r[0]?.at, d('2027-03-05T09:00'));
  assert.equal(findConflicts([task('daily', d('2026-12-01T09:00'), 'daily')], d('2027-03-05T12:00')).length, 0);
});

test('moving overdue tasks to tomorrow reports clashes with existing and with each other, each pair once', () => {
  const now = d('2027-01-10T20:00');
  const a = task('a', d('2027-01-09T15:00'));
  const b = task('b', d('2027-01-08T15:10'));
  const c = task('c', d('2027-01-09T09:00'));
  const existing = task('meet', d('2027-01-11T09:15'));
  const clashes = findMoveClashes([a, b, c], 'tomorrow', [a, b, c, existing], now);
  const pairs = clashes.flatMap((x) => x.with.map((w) => [x.task.id, w.task.id].sort().join('+'))).sort();
  assert.deepEqual(pairs, ['a+b', 'c+meet']);
  assert.equal(findMoveClashes([a], 'tomorrow', [a], now).length, 0);
});
