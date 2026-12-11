import test from 'node:test';
import assert from 'node:assert/strict';
import { scanIssue, candidateSearchPath, ageInDays } from '../src/lib/scan.js';

const issue = {
  key: 'PAY-42',
  fields: {
    summary: 'Checkout crashes on payment step for PayPal orders',
    description: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Customers paying with PayPal get a 500 error at checkout.' }] }],
    },
    labels: ['checkout', 'payments'],
    status: { name: 'In Progress' },
    project: { key: 'PAY' },
    created: '2026-11-01T10:00:00.000Z',
  },
};

const search = {
  issues: [
    { key: 'PAY-7', fields: { summary: 'PayPal payment fails at checkout with server error', description: null, labels: ['payments'], status: { name: 'To Do' }, created: '2026-11-20T10:00:00.000Z' } },
    { key: 'PAY-9', fields: { summary: 'Login page slow on mobile', description: null, labels: [], status: { name: 'Done' }, created: '2026-11-21T10:00:00.000Z' } },
  ],
};

function fakeJira(routes) {
  const seen = [];
  const fn = async (path) => {
    seen.push(path);
    for (const [prefix, body] of Object.entries(routes)) {
      if (path.startsWith(prefix)) return body;
    }
    throw new Error(`unexpected path ${path}`);
  };
  fn.seen = seen;
  return fn;
}

test('full scan returns ranked matches with the fields the panel needs', async () => {
  const jiraGet = fakeJira({ '/rest/api/3/issue/PAY-42': issue, '/rest/api/3/search/jql': search });
  const result = await scanIssue({ jiraGet, issueKey: 'PAY-42', now: Date.parse('2026-12-01T00:00:00Z') });

  assert.equal(result.issueKey, 'PAY-42');
  assert.equal(result.projectKey, 'PAY');
  assert.equal(result.scanned, 2);
  assert.equal(result.matches[0].key, 'PAY-7');
  assert.ok(result.matches[0].score > 30);
  assert.deepEqual(Object.keys(result.matches[0]).sort(), ['ageDays', 'alreadyLinked', 'key', 'onlyHere', 'onlyThere', 'score', 'sharedTerms', 'status', 'summary']);
  assert.equal(result.matches[0].ageDays, 11);
});

test('search path uses the current endpoint and encodes the JQL', () => {
  const path = candidateSearchPath('PAY', 'PAY-42');
  assert.ok(path.startsWith('/rest/api/3/search/jql?'));
  assert.ok(!path.includes('/rest/api/3/search?'));
  assert.ok(path.includes('project%20%3D%20%22PAY%22'));
  assert.ok(path.includes('fields=summary,description,labels,status,created'));
});

test('no issue in context returns a readable message, not a crash', async () => {
  const result = await scanIssue({ jiraGet: async () => ({}), issueKey: null });
  assert.match(result.error, /needs a Jira issue/);
});

test('missing project returns a readable message', async () => {
  const jiraGet = fakeJira({ '/rest/api/3/issue/': { key: 'X-1', fields: { summary: 'no project' } } });
  const result = await scanIssue({ jiraGet, issueKey: 'X-1' });
  assert.match(result.error, /project/);
});

test('an empty project does not throw', async () => {
  const jiraGet = fakeJira({ '/rest/api/3/issue/': issue, '/rest/api/3/search/jql': { issues: [] } });
  const result = await scanIssue({ jiraGet, issueKey: 'PAY-42' });
  assert.equal(result.scanned, 0);
  assert.deepEqual(result.matches, []);
});

test('ageInDays tolerates junk', () => {
  assert.equal(ageInDays(null), null);
  assert.equal(ageInDays('not-a-date'), null);
  assert.equal(ageInDays('2026-11-30T00:00:00Z', Date.parse('2026-12-01T00:00:00Z')), 1);
});
