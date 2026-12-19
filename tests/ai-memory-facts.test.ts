/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { relevantFacts } from '@/features/ai/memory-facts';

const facts = [
  'Миша заканчивает школу в 17:00, школа №57',
  'День рождения мамы 14 марта',
  'Код домофона у мамы 1234',
  'Корм коту: Whiskas с курицей',
  'Работаю в Сбере, отчёты сдаю по пятницам',
];

test('picks only the facts the text is about', () => {
  assert.deepEqual(relevantFacts('завтра забрать Мишу из школы', facts), ['Миша заканчивает школу в 17:00, школа №57']);
  assert.deepEqual(relevantFacts('купить корм коту', facts), ['Корм коту: Whiskas с курицей']);
});

test('names in other forms match', () => {
  assert.deepEqual(relevantFacts('поздравить маму с днём рождения', facts), ['День рождения мамы 14 марта']);
  assert.deepEqual(relevantFacts('позвонить маме', facts), ['День рождения мамы 14 марта', 'Код домофона у мамы 1234']);
});

test('everyday words and short words do not pull facts in', () => {
  assert.deepEqual(relevantFacts('завтра в пятницу надо в 10', facts), []);
  assert.deepEqual(relevantFacts('', facts), []);
  assert.deepEqual(relevantFacts('купить хлеб', facts), []);
});

test('at most six facts', () => {
  const many = Array.from({ length: 20 }, (_, i) => `Проект Альфа, заметка ${i}`);
  assert.equal(relevantFacts('проект альфа', many).length, 6);
});
