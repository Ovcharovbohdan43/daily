/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyLang } from '@/i18n';
import { en } from '@/i18n/en';
import { ru } from '@/i18n/ru';
import { formatCountdown, formatFullDate, formatWhen } from '@/lib/dates';

const now = new Date('2026-12-09T14:00').getTime();

test('dates in both languages', () => {
  applyLang('ru');
  assert.equal(formatFullDate(now), 'Среда, 9 декабря');
  assert.equal(formatCountdown(now + 25 * 60_000, now), 'через 25 мин');
  applyLang('en');
  assert.equal(formatFullDate(now), 'Wednesday, December 9');
  assert.equal(formatWhen(now + 5 * 86400_000, now), 'Mon, December 14, 14:00');
  applyLang('ru');
});

/** Walks both dictionaries: same keys, no emoji, text arrows or long dashes. */
function walk(a: unknown, b: unknown, path: string, out: string[]) {
  if (typeof a === 'function') {
    if (typeof b !== 'function') out.push(`${path}: type`);
    return;
  }
  if (typeof a === 'string') {
    for (const s of [a, b as string]) if (/[\u2014\u2192]|\p{Extended_Pictographic}/u.test(s)) out.push(`${path}: "${s}"`);
    return;
  }
  if (a && typeof a === 'object') {
    for (const k of Object.keys(a)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)?.[k], `${path}.${k}`, out);
  }
}

test('dictionaries match and contain no AI-looking symbols', () => {
  const problems: string[] = [];
  walk(ru, en, 'dict', problems);
  assert.deepEqual(problems, []);
});
