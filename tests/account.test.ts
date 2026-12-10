/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatSize, isImageMime } from '../src/features/attachments/types';
import { isProActive } from '../src/features/account/pro';

test('Pro is active only until pro_until', () => {
  const now = Date.UTC(2026, 11, 9);
  assert.equal(isProActive(null, now), false);
  assert.equal(isProActive(now - 1, now), false);
  assert.equal(isProActive(now + 1, now), true);
});

test('attachments: images vs files and readable sizes', () => {
  assert.equal(isImageMime('image/heic'), true);
  assert.equal(isImageMime('application/pdf'), false);
  assert.equal(isImageMime(null), false);
  const u = { kb: 'КБ', mb: 'МБ' };
  assert.equal(formatSize(830 * 1024, u), '830 КБ');
  assert.equal(formatSize(2.4 * 1024 * 1024, u), '2,4 МБ');
  assert.equal(formatSize(null, u), '');
});

test('session storage splits large values into small Keychain items and reads them back', async () => {
  const { chunkedStorage } = await import('../src/lib/chunked-storage');
  const mem = new Map<string, string>();
  const store = chunkedStorage({
    getItemAsync: async (k) => mem.get(k) ?? null,
    setItemAsync: async (k, v) => {
      assert.match(k, /^[\w.-]+$/);
      assert.ok(Buffer.byteLength(v) <= 2048, 'value over 2 KB');
      mem.set(k, v);
    },
    deleteItemAsync: async (k) => void mem.delete(k),
  });
  const big = JSON.stringify({ token: 'x'.repeat(3000), name: 'Ёжиков 🙂'.repeat(200) });
  await store.setItem('sb-ref-auth-token', big);
  assert.equal(await store.getItem('sb-ref-auth-token'), big);
  await store.setItem('sb-ref-auth-token', 'short');
  assert.equal(await store.getItem('sb-ref-auth-token'), 'short');
  assert.equal(mem.size, 2); // leftover chunks removed
  await store.removeItem('sb-ref-auth-token');
  assert.equal(mem.size, 0);
});
