import test from 'node:test';
import assert from 'node:assert/strict';
import { buildToolResult, runTool } from '../src/lib/tool.js';

const issue = {
  key: 'PAY-42',
  fields: {
    summary: 'Checkout crashes on payment step for PayPal orders',
    description: null,
    labels: ['checkout'],
    status: { name: 'In Progress' },
    project: { key: 'PAY' },
    created: '2026-11-01T10:00:00.000Z',
  },
};

const search = {
  issues: [
    { key: 'PAY-7', fields: { summary: 'PayPal payment fails at checkout with server error', description: null, labels: [], status: { name: 'To Do' }, created: '2026-11-20T10:00:00.000Z' } },
  ],
};

function fakeJira(routes) {
  return async (path) => {
    for (const [prefix, body] of Object.entries(routes)) if (path.startsWith(prefix)) return body;
    throw new Error(`unexpected path ${path}`);
  };
}

test('tool result carries readable text plus structured matches', async () => {
  const jiraGet = fakeJira({ '/rest/api/3/issue/PAY-42': issue, '/rest/api/3/search/jql': search });
  const out = await runTool({ jiraGet, payload: { issueKey: 'PAY-42' } });

  assert.equal(out.issueKey, 'PAY-42');
  assert.equal(out.projectKey, 'PAY');
  assert.equal(out.matches[0].key, 'PAY-7');
  assert.match(out.text, /likely duplicate/);
  assert.match(out.text, /PAY-7/);
  assert.match(out.text, /shared:/);
  assert.ok(!('error' in out));
});

test('missing issueKey returns a readable error instead of throwing', async () => {
  const out = await runTool({ jiraGet: async () => ({}), payload: {} });
  assert.match(out.error, /issueKey is required/);
  assert.deepEqual(out.matches, []);
});

test('limit is clamped to 1..10', async () => {
  const calls = [];
  const jiraGet = async (path) => {
    calls.push(path);
    if (path.startsWith('/rest/api/3/issue/')) return issue;
    return { issues: [] };
  };
  await runTool({ jiraGet, payload: { issueKey: 'PAY-42', limit: 999 } });
  assert.ok(calls[1].includes('maxResults=100')); // first page of the panel's 300-issue window
  const out = await runTool({ jiraGet, payload: { issueKey: 'PAY-42', limit: 3 } });
  assert.equal(out.scanned, 0);
});

test('a Jira failure is reported, not thrown', async () => {
  const jiraGet = async () => {
    throw new Error('Jira request failed (403): Forbidden');
  };
  const out = await runTool({ jiraGet, payload: { issueKey: 'PAY-42' } });
  assert.match(out.error, /Could not scan PAY-42/);
});

test('empty result explains itself', () => {
  const out = buildToolResult({ issueKey: 'PAY-1', projectKey: 'PAY', scanned: 0, matches: [] });
  assert.match(out.text, /No likely duplicate found for PAY-1/);
});
