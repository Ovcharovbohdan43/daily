/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextOccurrence, occurrencesAfter, parseRule, rule } from '@/features/tasks/recurrence';
import { applyLang } from '@/i18n';
import { repeatLabel } from '@/features/tasks/types';

const d = (s: string) => new Date(s).getTime();
const day = (t: number) => new Date(t).getDate();

test('monthly on the 31st keeps the 31st where the month has it', () => {
  const occ = occurrencesAfter(d('2027-01-31T09:00'), 'monthly', d('2027-01-01'), 4);
  assert.equal(day(occ[0]), 31);
  assert.equal(day(occ[2]), 31); // March
});

test('yearly from 29 February returns to the 29th in leap years', () => {
  const occ = occurrencesAfter(d('2028-02-29T10:00'), 'yearly', d('2028-01-01'), 5);
  assert.equal(day(occ[4]), 29); // 2032
});

test('weekdays skip the weekend', () => {
  const fri = d('2026-12-11T09:00');
  assert.equal(new Date(occurrencesAfter(fri, 'weekdays', fri, 1)[0]).getDay(), 1);
});

test('an anchor years in the past fast-forwards', () => {
  const [first] = occurrencesAfter(d('2020-01-01T08:00'), 'daily', d('2026-12-09T12:00'), 1);
  assert.equal(first, d('2026-12-10T08:00'));
});

test('one-off: past gives nothing, future gives itself', () => {
  assert.deepEqual(occurrencesAfter(d('2026-01-01'), 'none', d('2026-12-09'), 5), []);
  assert.equal(nextOccurrence(d('2027-12-09T09:00'), 'none', d('2026-12-09')), d('2027-12-09T09:00'));
});

test('every 2 weeks', () => {
  const occ = occurrencesAfter(d('2026-12-07T10:00'), 'every_2_w', d('2026-12-07T10:00'), 2);
  assert.deepEqual(occ, [d('2026-12-21T10:00'), d('2027-01-04T10:00')]);
});

test('every 3 days and every 2 months', () => {
  assert.equal(nextOccurrence(d('2026-12-01T09:00'), 'every_3_d', d('2026-12-05T00:00')), d('2026-12-07T09:00'));
  assert.equal(nextOccurrence(d('2026-11-30T09:00'), 'every_2_m', d('2026-12-01')), d('2027-01-30T09:00'));
});

test('chosen weekdays (Mon, Wed, Fri)', () => {
  const occ = occurrencesAfter(d('2026-12-07T09:00'), 'days_1_3_5', d('2026-12-07T09:00'), 4);
  assert.deepEqual(
    occ.map((t) => new Date(t).getDay()),
    [3, 5, 1, 3],
  );
});

test('last day of the month, including February', () => {
  const occ = occurrencesAfter(d('2027-01-31T18:00'), 'lastday', d('2027-01-01'), 3);
  assert.deepEqual(occ.map(day), [31, 28, 31]);
  assert.equal(new Date(occ[1]).getHours(), 18);
});

test('rule builders normalise to classic rules', () => {
  assert.equal(rule.every(1, 'w'), 'weekly');
  assert.equal(rule.every(2, 'w'), 'every_2_w');
  assert.equal(rule.days([5, 1, 3, 1]), 'days_1_3_5');
  assert.equal(rule.days([1, 2, 3, 4, 5]), 'weekdays');
  assert.equal(parseRule('every_0_d').kind, 'none');
  assert.equal(parseRule('garbage' as never).kind, 'none');
});

test('labels for custom rules', () => {
  applyLang('ru');
  assert.equal(repeatLabel('every_2_w'), 'Каждые 2 недели');
  assert.equal(repeatLabel('every_5_d'), 'Каждые 5 дней');
  assert.equal(repeatLabel('days_0_1_5'), 'По пн, пт, вс');
  applyLang('en');
  assert.equal(repeatLabel('every_3_m'), 'Every 3 months');
  applyLang('ru');
});
