/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchListTag, parseQuickInput } from '@/features/quick-add/parse';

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
  assert.deepEqual(p('купить 2 кг яблок'), { title: 'купить 2 кг яблок', remindAt: null, repeatRule: 'none', matched: [], important: false, timeExplicit: true, preRemindMin: null, listTag: null });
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

// ---------- richer phrases ----------

test('filler words at the start are not part of the task', () => {
  const r = p('напомни мне позвонить маме завтра в 10');
  assert.equal(r.title, 'Позвонить маме');
  assert.equal(r.remindAt, d('2026-12-10T10:00'));
  assert.equal(p('не забыть купить хлеб').title, 'Купить хлеб');
  assert.equal(p('remind me to call John tomorrow at 5pm').title, 'Call John');
  assert.equal(p('remind me to call John tomorrow at 5pm').remindAt, d('2026-12-10T17:00'));
});

test('next week weekday, this weekday, deadlines', () => {
  assert.equal(p('созвон в следующий вторник в 11').remindAt, d('2026-12-15T11:00'));
  assert.equal(p('созвон в следующий вторник в 11').title, 'Созвон');
  assert.equal(p('demo next friday at 3pm').remindAt, d('2026-12-18T15:00'));
  assert.equal(p('встреча в эту среду в 18').remindAt, d('2026-12-09T18:00'));
  const r = p('сдать отчёт до пятницы');
  assert.equal(r.title, 'Сдать отчёт');
  assert.equal(r.remindAt, d('2026-12-11T09:00'));
  assert.equal(p('подготовить слайды к понедельнику').remindAt, d('2026-12-14T09:00'));
  assert.equal(p('подготовить слайды к понедельнику').title, 'Подготовить слайды');
});

test('week-level words', () => {
  assert.equal(p('разобрать гараж на выходных').remindAt, d('2026-12-12T09:00'));
  assert.equal(p('разобрать гараж на выходных').title, 'Разобрать гараж');
  assert.equal(p('отпуск обсудить на следующей неделе').remindAt, d('2026-12-14T09:00'));
  assert.equal(p('закрыть задачи в конце недели').remindAt, d('2026-12-11T09:00'));
  assert.equal(p('plan budget next month').remindAt, d('2027-01-01T09:00'));
  assert.equal(p('разобрать гараж на выходных').timeExplicit, false);
});

test('russian clock phrases', () => {
  assert.equal(p('ужин в полвосьмого вечера').remindAt, d('2026-12-09T19:30'));
  assert.equal(p('подъём в полвосьмого').remindAt, d('2026-12-10T07:30'));
  assert.equal(p('забрать сына в половине третьего').remindAt, d('2026-12-09T14:30'));
  assert.equal(p('обед в половине первого').remindAt, d('2026-12-10T12:30'));
  assert.equal(p('выйти из дома без четверти восемь утра').remindAt, d('2026-12-10T07:45'));
  assert.equal(p('созвон завтра в четверть десятого').remindAt, d('2026-12-10T09:15'));
  assert.equal(p('созвон завтра в четверть десятого').title, 'Созвон');
});

test('number words, qualifiers after hh:mm, ranges', () => {
  assert.equal(p('позвонить в пять вечера').remindAt, d('2026-12-09T17:00'));
  assert.equal(p('пробежка завтра в семь утра').remindAt, d('2026-12-10T07:00'));
  assert.equal(p('позвонить Ивану в три').remindAt, d('2026-12-09T15:00'));
  assert.equal(p('отвезти документы в два офиса').remindAt, null);
  assert.equal(p('meeting at 3:30pm').remindAt, d('2026-12-09T15:30'));
  assert.equal(p('meeting at 3:30pm').title, 'Meeting');
  assert.equal(p('встреча завтра в 9:00 утра').title, 'Встреча');
  assert.equal(p('совещание завтра с 10 до 12').remindAt, d('2026-12-10T10:00'));
  assert.equal(p('совещание завтра с 10 до 12').title, 'Совещание');
  assert.equal(p('в 11 ночи выключить роутер').remindAt, d('2026-12-09T23:00'));
});

test('time-of-day words', () => {
  assert.equal(p('созвон tonight').remindAt, d('2026-12-09T19:00'));
  assert.equal(p('созвон tonight').timeExplicit, true);
  assert.equal(p('купить продукты завтра в обед').remindAt, d('2026-12-10T13:00'));
  assert.equal(p('выпить таблетку перед сном').remindAt, d('2026-12-09T22:00'));
  assert.equal(p('пробежка завтра рано утром').remindAt, d('2026-12-10T07:00'));
});

test('relative extras', () => {
  assert.equal(p('выключить духовку через полтора часа').remindAt, now + 90 * 60_000);
  assert.equal(p('проверить тесто через пару часов').remindAt, now + 2 * 3600_000);
  assert.equal(p('call back in an hour').remindAt, now + 3600_000);
  assert.equal(p('call back in an hour').title, 'Call back');
  assert.equal(p('проверить через 2ч').remindAt, now + 2 * 3600_000);
  assert.equal(p('созвон через неделю в 10').remindAt, d('2026-12-16T10:00'));
});

test('more date forms', () => {
  assert.equal(p('заплатить за квартиру 10-го').remindAt, d('2026-12-10T09:00'));
  assert.equal(p('продлить подписку 5-го').remindAt, d('2027-01-05T09:00'));
  assert.equal(p('заплатить за квартиру 10-го').title, 'Заплатить за квартиру');
  assert.equal(p('налог до 15 числа').remindAt, d('2026-12-15T09:00'));
  assert.equal(p('пополнить карту 25 числа каждый месяц').repeatRule, 'monthly');
  assert.equal(p('пополнить карту 25 числа каждый месяц').remindAt, d('2026-12-25T09:00'));
  assert.equal(p('визит к врачу 3 янв в 11').remindAt, d('2027-01-03T11:00'));
  assert.equal(p('dentist on march 3rd at 10am').remindAt, d('2027-03-03T10:00'));
  assert.equal(p('визит 2027-02-01').remindAt, d('2027-02-01T09:00'));
  assert.equal(p('к 1-го марта подать заявление').remindAt, d('2027-03-01T09:00'));
});

test('more repeats', () => {
  const r = p('медитация каждое утро');
  assert.equal(r.repeatRule, 'daily');
  assert.equal(r.remindAt, d('2026-12-10T09:00'));
  assert.equal(r.title, 'Медитация');
  assert.equal(p('прогулка по вечерам').remindAt, d('2026-12-09T19:00'));
  assert.equal(p('уборка по выходным').repeatRule, 'days_0_6');
  assert.equal(p('уборка по выходным').remindAt, d('2026-12-12T09:00'));
  assert.equal(p('замена фильтра раз в полгода').repeatRule, 'every_6_m');
  assert.equal(p('отчёт ежеквартально').repeatRule, 'every_3_m');
  assert.equal(p('water plants every other day').repeatRule, 'every_2_d');
  assert.equal(p('проверить бюджет раз в год').repeatRule, 'yearly');
});

test('early reminders', () => {
  const r = p('встреча с юристом завтра в 15, напомни за час');
  assert.equal(r.title, 'Встреча с юристом');
  assert.equal(r.remindAt, d('2026-12-10T15:00'));
  assert.equal(r.preRemindMin, 60);
  assert.equal(p('день рождения Пети 20 декабря за 3 дня').preRemindMin, 3 * 1440);
  assert.equal(p('экзамен 15 января напомнить за неделю').preRemindMin, 10080);
  assert.equal(p('flight friday 8am remind me a day before').preRemindMin, 1440);
  assert.equal(p('собрание завтра в 10 за полчаса').preRemindMin, 30);
  // Without a time it stays in the text.
  const plain = p('заплатить за день');
  assert.equal(plain.preRemindMin, null);
  assert.equal(plain.title, 'заплатить за день');
});

test('importance and list tags', () => {
  const r = p('обязательно оплатить налог завтра #финансы');
  assert.equal(r.important, true);
  assert.equal(r.listTag, 'финансы');
  assert.equal(r.title, 'Оплатить налог');
  const tagOnly = p('купить кроссовки #спорт');
  assert.equal(tagOnly.listTag, 'спорт');
  assert.equal(tagOnly.title, 'Купить кроссовки');
  assert.equal(tagOnly.remindAt, null);
});

test('no false positives on everyday words', () => {
  assert.equal(p('поздравить с днём рождения').remindAt, null);
  assert.equal(p('встреча с 2 клиентами').remindAt, null);
  assert.equal(p('оплатить счёт за свет').remindAt, null);
  assert.equal(p('заказать пиццу на 4 человек').remindAt, null);
  const range = p('забронировать отель с 5 по 10 января');
  assert.equal(range.remindAt, d('2027-01-05T09:00'));
  assert.equal(range.title, 'Забронировать отель');
});

test('list tags find the list by name', () => {
  const lists = [{ id: 'inbox', name: 'Входящие' }, { id: 'w', name: 'Работа' }, { id: 's', name: 'Спорт и здоровье' }];
  assert.equal(matchListTag('работа', lists)?.id, 'w');
  assert.equal(matchListTag('раб', lists)?.id, 'w');
  assert.equal(matchListTag('спорт', lists)?.id, 's');
  assert.equal(matchListTag('спортзал', lists), null);
  assert.equal(matchListTag('x', lists), null);
});

test('series that end', () => {
  assert.equal(p('зарядка каждый день до 20 декабря').repeatRule, 'daily;until=20261220');
  assert.equal(p('зарядка каждый день до 20 декабря').title, 'Зарядка');
  assert.equal(p('таблетки каждый день в течение недели').repeatRule, 'daily;until=20261215');
  assert.equal(p('массаж каждый вторник 5 раз').repeatRule, 'weekly;until=20270112');
  assert.equal(p('полив каждые 3 дня до конца месяца').repeatRule, 'every_3_d;until=20261231');
  assert.equal(p('english every monday until march 1').repeatRule, 'weekly;until=20270301');
  assert.equal(p('бег по будням до пятницы').repeatRule, 'weekdays;until=20261211');
  // «до» without a repeat is still a deadline.
  assert.equal(p('сдать отчёт до 20 декабря').remindAt, d('2026-12-20T09:00'));
  assert.equal(p('бассейн 2 раза в неделю').remindAt, null);
});

test('N-th weekday of the month', () => {
  const r = p('созвон каждый первый понедельник месяца в 10');
  assert.equal(r.repeatRule, 'nth_1_1');
  assert.equal(r.remindAt, d('2027-01-04T10:00'));
  assert.equal(r.title, 'Созвон');
  const last = p('отчёт в последнюю пятницу месяца');
  assert.equal(last.repeatRule, 'nth_-1_5');
  assert.equal(last.remindAt, d('2026-12-25T09:00'));
  assert.equal(last.title, 'Отчёт');
  assert.equal(p('team review on the second tuesday of every month at 3pm').remindAt, d('2027-01-12T15:00'));
});
