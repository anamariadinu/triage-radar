import test from 'node:test';
import assert from 'node:assert/strict';
import { pickView } from '../src/lib/view.js';

test('an issue view renders the issue panel even though it also carries the project', () => {
  const extension = { issue: { key: 'ITS-6211' }, project: { key: 'ITS' } };
  assert.deepEqual(pickView(extension), { kind: 'issue', key: 'ITS-6211' });
});

test('a project page renders the project view', () => {
  assert.deepEqual(pickView({ project: { key: 'ITS' } }), { kind: 'project', key: 'ITS' });
});

test('nothing in context still renders the issue panel, which asks for its issue', () => {
  assert.deepEqual(pickView({}), { kind: 'issue', key: null });
  assert.deepEqual(pickView(null), { kind: 'issue', key: null });
});
