/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseQuickInput } from '@/features/quick-add/parse';

const now = new Date('2026-12-09T14:20').getTime(); // Wednesday
const d = (s: string) => new Date(s).getTime();
const p = (text: string) => parseQuickInput(text, now);

test('day and time', () => {
  const r = p('позвонить Ивану завтра в 15');
  assert.equal(r.title, 'Позвонить Ивану');
  assert.equal(r.remindAt, d('2026-12-10T15:00'));
});

test('bare hour only at the end or next to a date', () => {
  assert.equal(p('Позвонить Ивану в 15').remindAt, d('2026-12-09T15:00'));
  assert.equal(p('отвезти документы в 2 офиса').remindAt, null);
});

test('relative and long-term', () => {
  assert.equal(p('проверить почту через 20 минут').remindAt, now + 20 * 60_000);
  assert.equal(p('продлить страховку через год').remindAt, d('2027-12-09T09:00'));
  assert.equal(p('renew passport in 2 years').remindAt, d('2028-12-09T09:00'));
});

test('time with a dot is a time, not a date', () => {
  assert.equal(p('встреча в 15.30').remindAt, d('2026-12-09T15:30'));
});

test('explicit dates', () => {
  assert.equal(p('встреча 20.12.2027 в 9 утра').remindAt, d('2027-12-20T09:00'));
  assert.equal(p('оплатить аренду 1.01').remindAt, d('2027-01-01T09:00'));
});

test('classic repeats', () => {
  const r = p('планёрка каждый понедельник в 10');
  assert.equal(r.repeatRule, 'weekly');
  assert.equal(r.remindAt, d('2026-12-14T10:00'));
  assert.equal(p('стендап по будням в 9:45').repeatRule, 'weekdays');
  assert.equal(p('день рождения мамы 15 марта каждый год').remindAt, d('2027-03-15T09:00'));
});

test('every N days / weeks / months', () => {
  const r = p('полить цветы каждые 3 дня в 10');
  assert.equal(r.repeatRule, 'every_3_d');
  assert.equal(r.title, 'Полить цветы');
  assert.equal(r.remindAt, d('2026-12-10T10:00'));
  assert.equal(p('отчёт каждые 2 недели в пятницу').repeatRule, 'every_2_w');
  assert.equal(p('отчёт каждые 2 недели в пятницу').remindAt, d('2026-12-11T09:00'));
  assert.equal(p('счётчики раз в 2 месяца').repeatRule, 'every_2_m');
  assert.equal(p('team sync every other week').repeatRule, 'every_2_w');
  assert.equal(p('gym every 2 days').repeatRule, 'every_2_d');
  assert.equal(p('уборка раз в неделю').repeatRule, 'weekly');
});

test('weekday sets', () => {
  const r = p('спортзал по пн и пт в 19');
  assert.equal(r.repeatRule, 'days_1_5');
  assert.equal(r.title, 'Спортзал');
  assert.equal(r.remindAt, d('2026-12-11T19:00')); // next Friday
  assert.equal(p('английский по понедельникам, средам и пятницам в 8').repeatRule, 'days_1_3_5');
  assert.equal(p('english on tuesdays and thursdays at 6pm').repeatRule, 'days_2_4');
  const single = p('бассейн по субботам');
  assert.equal(single.repeatRule, 'weekly');
  assert.equal(single.remindAt, d('2026-12-12T09:00'));
});

test('last day of month', () => {
  const r = p('сдать отчёт в последний день месяца в 17');
  assert.equal(r.repeatRule, 'lastday');
  assert.equal(r.title, 'Сдать отчёт');
  assert.equal(r.remindAt, d('2026-12-31T17:00'));
});

test('importance and plain text', () => {
  const r = p('отправить договор!!');
  assert.equal(r.important, true);
  assert.equal(r.title, 'Отправить договор');
  assert.deepEqual(p('купить 2 кг яблок'), { title: 'купить 2 кг яблок', remindAt: null, repeatRule: 'none', matched: [], important: false, timeExplicit: true });
});

test('invalid time is ignored', () => {
  assert.equal(p('в 25:00 что-то').remindAt, null);
});

test('knows whether a time of day was said', () => {
  assert.equal(p('сходить в барбер через три дня').timeExplicit, false);
  assert.equal(p('отчёт в пятницу').timeExplicit, false);
  assert.equal(p('позвонить завтра в 15').timeExplicit, true);
  assert.equal(p('забрать посылку вечером').timeExplicit, true);
  assert.equal(p('проверить почту через 20 минут').timeExplicit, true);
});
