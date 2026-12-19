/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findDuplicate, sameTask, stems } from '@/features/ai/duplicates';

test('stems: case, ё, punctuation and filler words do not matter', () => {
  assert.deepEqual(stems('Сдать ОТЧЁТ, в пятницу!'), ['сдать', 'отчет', 'пятни']);
  assert.deepEqual(stems('Call the dentist'), ['cal', 'denti']);
});

test('the same task said again is a duplicate', () => {
  assert.ok(sameTask('позвонить маме', 'Позвонить маме'));
  assert.ok(sameTask('позвонить маму', 'Позвонить маме'));
  assert.ok(sameTask('сдать отчёт', 'Сдать отчета'));
  assert.ok(sameTask('позвонить маме вечером', 'Позвонить маме'));
  assert.ok(sameTask('Buy milk', 'buy the milk'));
  assert.ok(sameTask('Тренировка', 'тренировки'));
});

test('different tasks are not duplicates', () => {
  assert.ok(!sameTask('позвонить маме', 'позвонить папе'));
  assert.ok(!sameTask('купить молоко', 'купить хлеб'));
  assert.ok(!sameTask('купить', 'купить подарок маме на день рождения'));
  assert.ok(!sameTask('позвонить маме', 'позвонить маме насчёт билетов на поезд'));
  assert.ok(!sameTask('Сдать отчёт', 'Сделать отчёт'));
  assert.ok(!sameTask('', 'что-то'));
  assert.ok(!sameTask('в на и', 'в на и'));
});

test('findDuplicate returns the matching open task', () => {
  const open = [{ id: 'a', title: 'Купить батарейки' }, { id: 'b', title: 'Позвонить маме' }];
  assert.equal(findDuplicate('позвонить маме', open)?.id, 'b');
  assert.equal(findDuplicate('записаться к зубному', open), null);
});
