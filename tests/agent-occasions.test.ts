/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findOccasion, localStamp, slotAt, type AgentInput, type AgentTask } from '../supabase/functions/daily-agent/occasions.ts';

const TZ = 'Europe/Moscow';
const DAY = 86_400_000;
// Saturday 19 Dec 2026, 08:10 in Moscow (05:10 UTC).
const now = Date.UTC(2026, 11, 19, 5, 10);
const base: AgentTask = { id: 'x', title: 'T', remind_at: null, repeat_rule: 'none', priority: 0, done_at: null, created_at: now - DAY, deleted_at: null };
const task = (o: Partial<AgentTask>): AgentTask => ({ ...base, ...o });
const input = (tasks: AgentTask[], extra: Partial<AgentInput> = {}): AgentInput => ({ tasks, withChecklist: new Set(), completions: [], now, timeZone: TZ, ...extra });

test('slots follow the user\'s local clock', () => {
  assert.equal(slotAt(now, TZ), 'morning');
  assert.equal(slotAt(now, 'America/New_York'), null);
  assert.equal(slotAt(Date.UTC(2026, 11, 19, 16, 0), TZ), 'evening');
  assert.equal(slotAt(Date.UTC(2026, 11, 20, 15, 0), TZ), 'weekly'); // Sunday 18:00
  assert.equal(localStamp(now, TZ), '2026-12-19T08:10');
});

test('morning: an event in a few days, nearest first', () => {
  const tasks = [
    task({ id: 'far', title: 'Поездка в Казань', remind_at: now + 4 * DAY }),
    task({ id: 'bd', title: 'День рождения Лены', remind_at: now + 2 * DAY }),
    task({ id: 'plain', title: 'Купить хлеб', remind_at: now + 2 * DAY }),
    task({ id: 'soon', title: 'Стоматолог', remind_at: now + 3 * 3600_000 }), // today: too late to prepare
  ];
  const o = findOccasion(input(tasks), 'morning', new Set());
  assert.equal(o?.kind, 'event');
  assert.equal(o?.task?.id, 'bd');
  const next = findOccasion(input(tasks), 'morning', new Set([o!.key]));
  assert.equal(next?.task?.id, 'far');
});

test('morning: any form of «birthday», tomorrow counts', () => {
  const tasks = [task({ id: 'l', title: 'Поздравить Лену с днём рождения', remind_at: now + 17 * 3600_000 })];
  assert.equal(findOccasion(input(tasks), 'morning', new Set())?.task?.id, 'l');
  const short = [task({ id: 'd', title: 'ДР мамы', remind_at: now + 2 * DAY }), task({ id: 'w', title: 'Водрузить флаг', remind_at: now + 2 * DAY })];
  assert.equal(findOccasion(input(short), 'morning', new Set())?.task?.id, 'd');
  assert.equal(findOccasion(input(short), 'morning', new Set(['event:d:' + (now + 2 * DAY)])), null);
});

test('morning: an important task soon without a checklist', () => {
  const tasks = [task({ id: 'r', title: 'Сдать отчёт', priority: 1, remind_at: now + DAY })];
  assert.equal(findOccasion(input(tasks), 'morning', new Set())?.kind, 'deadline');
  assert.equal(findOccasion(input(tasks, { withChecklist: new Set(['r']) }), 'morning', new Set()), null);
});

test('evening: overdue for days, then forgotten tasks without a time', () => {
  const tasks = [
    task({ id: 'old', title: 'Позвонить в банк', remind_at: now - 5 * DAY }),
    task({ id: 'fresh', title: 'Вчерашнее', remind_at: now - DAY }), // only a day late: not yet
    task({ id: 'rep', title: 'Спортзал', remind_at: now - 5 * DAY, repeat_rule: 'daily' }),
    task({ id: 'idea', title: 'Выучить испанский', created_at: now - 20 * DAY }),
    task({ id: 'done', title: 'Готово', remind_at: now - 9 * DAY, done_at: now - 8 * DAY }),
  ];
  const o = findOccasion(input(tasks), 'evening', new Set());
  assert.equal(o?.kind, 'stuck');
  assert.equal(o?.task?.id, 'old');
  assert.equal((o?.facts as { days_overdue: number }).days_overdue, 5);
  assert.equal(findOccasion(input(tasks), 'evening', new Set(['stuck:old']))?.task?.id, 'idea');
  assert.equal(findOccasion(input(tasks), 'evening', new Set(['stuck:old', 'stale:idea'])), null);
});

test('weekly review counts the week by local day', () => {
  const sunday = Date.UTC(2026, 11, 20, 15, 0);
  const completions = [sunday - DAY, sunday - DAY + 3600_000, sunday - 3 * DAY, sunday - 10 * DAY];
  const o = findOccasion(input([task({ id: 'a', remind_at: sunday + DAY })], { now: sunday, completions }), 'weekly', new Set());
  assert.equal(o?.kind, 'weekly');
  assert.equal((o?.facts as { done_this_week: number }).done_this_week, 3);
  assert.equal((o?.facts as { planned_next_7_days: number }).planned_next_7_days, 1);
  assert.equal(findOccasion(input([], { now: sunday }), 'weekly', new Set()), null);
});
