/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildChatContext, describeRule, localStamp, occurrencesIn, taskView } from '@/features/chat/context';
import type { Task } from '@/features/tasks/types';

const now = new Date('2026-12-09T14:20').getTime(); // Wednesday
const d = (s: string) => new Date(s).getTime();
const task = (over: Partial<Task>): Task => ({
  id: 'x', title: 'T', notes: '', list: 'inbox', remindAt: null, repeatRule: 'none', snoozeAt: null, preRemindMin: null,
  nagMin: null, priority: 0, doneAt: null, createdAt: 0, updatedAt: 0, checklistTotal: 0, checklistDone: 0,
  attachmentCount: 0, listName: null, listColor: null, ...over,
});
const lists = [{ id: 'inbox', name: 'Входящие' }, { id: 'w', name: 'Работа' }];

test('local stamps have no timezone', () => {
  assert.equal(localStamp(d('2026-12-09T09:05')), '2026-12-09T09:05');
});

test('context groups overdue, today, next 7 days and counts tasks without time', () => {
  const ctx = buildChatContext(now, lists, [
    task({ id: 'a', title: 'Отчёт', remindAt: d('2026-12-08T10:00'), list: 'w' }),
    task({ id: 'b', title: 'Позвонить Ивану', remindAt: d('2026-12-09T16:00'), priority: 1 }),
    task({ id: 'c', title: 'Стендап', remindAt: d('2026-12-10T09:45'), repeatRule: 'weekdays' }),
    task({ id: 'd', title: 'Через месяц', remindAt: d('2027-01-20T09:00') }),
    task({ id: 'e', title: 'Без времени' }),
  ]).text;
  assert.match(ctx, /Now: 2026-12-09T14:20 Wed/);
  assert.match(ctx, /w = «Работа»/);
  const overdue = ctx.slice(ctx.indexOf('Overdue'), ctx.indexOf('Today:'));
  assert.match(overdue, /\[a\].*«Отчёт».*list: Работа/);
  const today = ctx.slice(ctx.indexOf('Today:'), ctx.indexOf('Next 7 days'));
  assert.match(today, /\[b\] · 2026-12-09T16:00 Wed · «Позвонить Ивану».*important/);
  const week = ctx.slice(ctx.indexOf('Next 7 days'));
  // Weekday standup: Thu, Fri, Mon, Tue, Wed within the week; never Sat/Sun.
  assert.equal((week.match(/\[c\]/g) ?? []).length, 5);
  assert.doesNotMatch(week, /\[c\] · \S+ (Sat|Sun)/);
  assert.doesNotMatch(ctx, /\[d\]/);
  assert.match(ctx, /without a time: 1/);
});

test('long agendas are capped with a hint', () => {
  const many = Array.from({ length: 80 }, (_, i) => task({ id: `t${i}`, remindAt: d('2026-12-09T20:00') + i * 60_000 }));
  const ctx = buildChatContext(now, lists, many).text;
  assert.match(ctx, /and 35 more \(use find_tasks\)/);
});

test('occurrences in a range and the task view', () => {
  const weekly = task({ id: 'w1', remindAt: d('2026-12-01T10:00'), repeatRule: 'weekly' });
  assert.deepEqual(occurrencesIn(weekly, d('2026-12-09T00:00'), d('2026-12-23T00:00')), [d('2026-12-15T10:00'), d('2026-12-22T10:00')]);
  const v = taskView(task({ id: 'v', title: 'X', notes: '  тел. 123 ', remindAt: d('2026-12-11T09:00'), priority: 1, checklistTotal: 3, checklistDone: 1 }));
  assert.deepEqual(v, { id: 'v', title: 'X', notes: 'тел. 123', when: '2026-12-11T09:00 Fri', list_id: 'inbox', important: true, checklist: '1/3' });
});

test('repeat rules are described in words for the model', () => {
  const wed = d('2026-12-09T10:00');
  assert.equal(describeRule('weekly', wed), 'every week on Wednesday at 10:00');
  assert.equal(describeRule('every_2_w', wed), 'every 2 weeks on Wednesday at 10:00');
  assert.equal(describeRule('weekdays', wed), 'every weekday (Mon-Fri) at 10:00');
  assert.equal(describeRule('days_1_3_5', wed), 'every Mon, Wed, Fri at 10:00');
  assert.equal(describeRule('monthly', wed), 'every month on day 9 at 10:00');
  assert.equal(describeRule('nth_-1_5;until=20270601', wed), 'on the last Friday of every month at 10:00, until 2027-06-01');
  assert.equal(describeRule('yearly', wed), 'every year on Dec 9 at 10:00');
});

test('repeating tasks show their schedule and next time; an ended series says so', () => {
  const v = taskView(task({ id: 'r', remindAt: d('2026-12-08T09:00'), repeatRule: 'daily' }), undefined, now);
  assert.equal(v.repeat, 'every day at 09:00');
  assert.equal(v.next, '2026-12-10T09:00 Thu');
  const ended = taskView(task({ id: 'r', remindAt: d('2026-12-08T09:00'), repeatRule: 'daily;until=20261208' }), undefined, now);
  assert.equal(ended.next, 'series ended');
});

test('an unchanged agenda is not sent twice', () => {
  const open = [task({ id: 'a', remindAt: d('2026-12-09T16:00') })];
  const first = buildChatContext(now, lists, open);
  const second = buildChatContext(now + 60_000, lists, open, 'local', first.agenda);
  assert.match(second.text, /Now: 2026-12-09T14:21 Wed/);
  assert.match(second.text, /unchanged since the previous/);
  assert.doesNotMatch(second.text, /\[a\]/);
  const changed = buildChatContext(now, lists, [...open, task({ id: 'b', remindAt: d('2026-12-09T18:00') })], 'local', first.agenda);
  assert.match(changed.text, /\[b\]/);
});

test('context lists what was done today, short, and changes the agenda when it grows', () => {
  const none = buildChatContext(now, lists, [], 'UTC', null, null, []);
  assert.match(none.text, /Done today: 0\n/);
  const many = Array.from({ length: 10 }, (_, i) => `Задача ${i + 1}`);
  const ctx = buildChatContext(now, lists, [], 'UTC', none.agenda, null, many);
  assert.match(ctx.text, /Done today: 10 \(«Задача 1», .*«Задача 8», …\)/);
  assert.doesNotMatch(ctx.text, /Задача 9/);
  assert.notEqual(ctx.agenda, none.agenda);
  assert.doesNotMatch(buildChatContext(now, lists, []).text, /Done today/);
});

test('context tells the model the language the user typed in', () => {
  assert.match(buildChatContext(now, lists, [], 'UTC', null, null, null, 'What do I have today?').text, /The user wrote in English: reply in English\./);
  assert.match(buildChatContext(now, lists, [], 'UTC', null, null, null, 'Что у меня сегодня?').text, /reply in Russian\./);
  assert.doesNotMatch(buildChatContext(now, lists, [], 'UTC', null, null, null, '15:00?').text, /The user wrote/);
  // The hint is not part of the agenda: switching language does not resend the task list.
  const en = buildChatContext(now, lists, [], 'UTC', null, null, null, 'hi there');
  assert.match(buildChatContext(now, lists, [], 'UTC', en.agenda, null, null, 'привет').text, /unchanged since the previous/);
});
