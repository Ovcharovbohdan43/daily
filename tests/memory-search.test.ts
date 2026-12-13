/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildChatContext } from '@/features/chat/context';
import { ftsQuery, queryWords, scoreText, stem } from '@/features/memory/search';
import { matchCount, matchesQuery } from '@/features/tasks/search';

test('query words: letters and digits only, no FTS operators, unique, ё = е', () => {
  assert.deepEqual(queryWords('Код OR домофона "мама" (подъезд) код'), ['код', 'домофона', 'мама', 'подъезд']);
  assert.deepEqual(queryWords('Ёлка * NEAR -x'), ['елка']);
  assert.deepEqual(queryWords('   '), []);
});

test('stems drop a likely Russian ending so word forms meet', () => {
  assert.equal(stem('код'), 'код');
  assert.equal(stem('wifi'), 'wif');
  assert.equal(stem('мама'), 'мам'); // finds «мамы», «маме»
  assert.equal(stem('пароль'), 'парол');
  assert.equal(stem('паспорта'), 'паспор');
  assert.equal(stem('2027'), '2027');
  // «паспорт» (query) and «паспорта» (fact) share a prefix in both directions.
  assert.ok('паспорта'.startsWith(stem('паспорт')));
  assert.ok('паспорт'.startsWith(stem('паспорта')));
});

test('fts query is an OR of quoted prefixes; nothing usable gives null', () => {
  assert.equal(ftsQuery('паспорт срок'), '"паспо"* OR "сро"*');
  assert.equal(ftsQuery('"; DROP TABLE memories; --'), '"dro"* OR "tabl"* OR "memori"*');
  assert.equal(ftsQuery('!!! ?'), null);
});

test('fallback scoring counts matched stems across word forms and case', () => {
  const fact = 'Загранпаспорт истекает 10 марта 2027';
  assert.equal(scoreText(fact, 'паспорт'), 0); // a stem must start a word
  assert.equal(scoreText(fact, 'загранпаспорта истекает'), 2);
  assert.equal(scoreText('Код домофона у мамы: 1234', 'ДОМОФОН мама код'), 3);
  assert.equal(scoreText('Размер обуви 42', 'паспорт'), 0);
});

test('chat context carries only the memory count, never the facts', () => {
  const now = new Date('2026-12-09T14:20').getTime();
  const lists = [{ id: 'inbox', name: 'Входящие' }];
  assert.match(buildChatContext(now, lists, [], 'UTC', null, 12).text, /Memory: 12 saved facts \(use recall/);
  assert.match(buildChatContext(now, lists, [], 'UTC', null, 1).text, /Memory: 1 saved fact \(/);
  assert.match(buildChatContext(now, lists, [], 'UTC', null, 0).text, /Memory: 0 saved facts\n/);
  assert.doesNotMatch(buildChatContext(now, lists, [], 'UTC').text, /Memory:/);
});

test('task search fallback: any word by its stem, where the strict search finds nothing', () => {
  const hay = 'записаться к стоматологу клиника на ленина';
  assert.equal(matchesQuery(hay, 'стоматолог врач запись'), false); // strict: every word
  assert.equal(matchCount(hay, 'стоматолог врач запись'), 2); // «стоматолог» and «запис(ь)»
  assert.equal(matchCount(hay, 'бассейн'), 0);
  assert.equal(matchCount(hay, 'Клиники'), 1);
});
