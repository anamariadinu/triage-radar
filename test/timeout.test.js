import test from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout } from '../src/lib/timeout.js';

test('a request that never answers is cut off', async () => {
  const hung = new Promise(() => {});
  await assert.rejects(() => withTimeout(hung, 30, 'Jira request'), /timed out after 0s/);
});

test('a fast answer is returned untouched', async () => {
  const value = await withTimeout(Promise.resolve({ ok: true }), 50);
  assert.deepEqual(value, { ok: true });
});

test('a failing request keeps its own error', async () => {
  await assert.rejects(() => withTimeout(Promise.reject(new Error('403 forbidden')), 50), /403 forbidden/);
});
