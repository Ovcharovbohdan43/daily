/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { detectActions } from '@/features/tasks/smart-actions';

test('finds phones, emails and links', () => {
  const kinds = detectActions('Перезвонить в банк 8 800 555 35 35 и отправить договор на ivan@example.com').map((a) => a.kind);
  assert.deepEqual(kinds.sort(), ['call', 'mail']);
  assert.equal(detectActions('Отчёт https://example.com/doc, потом').filter((a) => a.kind === 'link').length, 1);
});

test('does not treat dates and weights as phone numbers', () => {
  assert.deepEqual(detectActions('Встреча 15.03.2027 в 10:30'), []);
  assert.deepEqual(detectActions('Купить 2 кг яблок'), []);
});
