import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLinkBody,
  linkAsDuplicate,
  normalizeKey,
  pickDuplicateLinkType,
  proposeLink,
  validateLinkRequest,
} from '../src/lib/link.js';
import { buildLinkToolResult, runLinkTool } from '../src/lib/tool.js';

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

const linkTypes = {
  issueLinkTypes: [
    { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
    { id: '10001', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' },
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

const readOnly = () => fakeJira({
  '/rest/api/3/issue/PAY-42': issue,
  '/rest/api/3/search/jql': search,
  '/rest/api/3/issueLinkType': linkTypes,
});

// 1
test('validateLinkRequest rejects a missing target', () => {
  const checked = validateLinkRequest({ issueKey: 'PAY-42', targetKey: '' });
  assert.match(checked.error, /targetKey is required/);
});

// 2
test('validateLinkRequest rejects an issue linked to itself', () => {
  const checked = validateLinkRequest({ issueKey: 'PAY-42', targetKey: 'pay-42' });
  assert.match(checked.error, /itself/);
});

// 3
test('validateLinkRequest rejects two different projects', () => {
  const checked = validateLinkRequest({ issueKey: 'PAY-42', targetKey: 'DESIGN-9' });
  assert.match(checked.error, /different projects/);
});

// 4
test('validateLinkRequest normalises keys and accepts a valid pair', () => {
  const checked = validateLinkRequest({ issueKey: ' pay-42 ', targetKey: 'pay-7' });
  assert.equal(checked.issueKey, 'PAY-42');
  assert.equal(checked.targetKey, 'PAY-7');
  assert.equal(checked.error, undefined);
  assert.equal(normalizeKey(' pay-7 '), 'PAY-7');
});

// 5
test('proposeLink refuses a pair the scan did not rank', async () => {
  const proposal = await proposeLink({ jiraGet: readOnly(), issueKey: 'PAY-42', targetKey: 'PAY-9' });
  assert.equal(proposal.status, 'not_a_match');
  assert.equal(proposal.wrote, false);
  assert.match(proposal.text, /nothing will be linked/);
});

// 6
test('proposeLink returns the ranked pair with a confirmation path and writes nothing', async () => {
  const jiraGet = readOnly();
  const proposal = await proposeLink({ jiraGet, issueKey: 'PAY-42', targetKey: 'PAY-7' });
  assert.equal(proposal.status, 'needs_confirmation');
  assert.equal(proposal.wrote, false);
  assert.ok(proposal.score > 0);
  assert.deepEqual(proposal.sharedTerms.length > 0, true);
  assert.match(proposal.confirmInPanel, /Link as duplicate/);
  assert.equal(jiraGet.seen.some((p) => p === '/rest/api/3/issueLink'), false);
});

// 7
test('linkAsDuplicate without confirmation does not write', async () => {
  const jiraGet = readOnly();
  const posted = [];
  const jiraPost = async (path, body) => { posted.push({ path, body }); };
  const result = await linkAsDuplicate({ jiraGet, jiraPost, issueKey: 'PAY-42', targetKey: 'PAY-7' });
  assert.equal(result.status, 'needs_confirmation');
  assert.equal(result.wrote, false);
  assert.equal(posted.length, 0);
});

// 8
test('linkAsDuplicate with confirmation posts the duplicate link in the right direction', async () => {
  const jiraGet = readOnly();
  const posted = [];
  const jiraPost = async (path, body) => { posted.push({ path, body }); };
  const result = await linkAsDuplicate({ jiraGet, jiraPost, issueKey: 'PAY-42', targetKey: 'PAY-7', confirmed: true });
  assert.equal(result.status, 'linked');
  assert.equal(result.wrote, true);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].path, '/rest/api/3/issueLink');
  assert.deepEqual(posted[0].body, {
    type: { name: 'Duplicate' },
    inwardIssue: { key: 'PAY-7' },
    outwardIssue: { key: 'PAY-42' },
  });
  assert.match(result.text, /PAY-42 is now linked as a duplicate of PAY-7/);
});

// 9
test('linkAsDuplicate maps a Jira refusal into a readable error', async () => {
  const jiraGet = readOnly();
  const jiraPost = async () => { throw new Error('Jira request failed (400): {"errorMessages":["issue link type not found"]}'); };
  const result = await linkAsDuplicate({ jiraGet, jiraPost, issueKey: 'PAY-42', targetKey: 'PAY-7', confirmed: true });
  assert.equal(result.status, 'error');
  assert.equal(result.wrote, false);
  assert.match(result.error, /Jira refused the link/);
  assert.match(result.error, /issue link type not found/);
});

// 10
test('pickDuplicateLinkType finds the site type and falls back to Duplicate', () => {
  assert.equal(pickDuplicateLinkType(linkTypes).name, 'Duplicate');
  assert.equal(pickDuplicateLinkType({ issueLinkTypes: [{ name: 'duplicates' }] }).name, 'duplicates');
  const fallback = pickDuplicateLinkType({});
  assert.equal(fallback.name, 'Duplicate');
  assert.equal(fallback.id, null);
});

// 11
test('buildLinkBody keeps the current issue as the duplicate', () => {
  assert.deepEqual(buildLinkBody({ issueKey: 'PAY-42', targetKey: 'PAY-7' }), {
    type: { name: 'Duplicate' },
    inwardIssue: { key: 'PAY-7' },
    outwardIssue: { key: 'PAY-42' },
  });
});

// 12
test('the MCP link tool never writes and always reports wrote: false', async () => {
  const jiraGet = readOnly();
  const result = await runLinkTool({ jiraGet, payload: { issueKey: 'PAY-42', targetKey: 'PAY-7' } });
  assert.equal(result.status, 'needs_confirmation');
  assert.equal(result.wrote, false);
  assert.match(result.text, /Nothing has been changed/);
  assert.equal(jiraGet.seen.some((p) => p === '/rest/api/3/issueLink'), false);
});

// 13
test('the MCP link tool returns a readable error instead of throwing', async () => {
  const jiraGet = async () => { throw new Error('boom'); };
  const result = await runLinkTool({ jiraGet, payload: { issueKey: 'PAY-42', targetKey: 'PAY-7' } });
  assert.equal(result.status, 'error');
  assert.equal(result.wrote, false);
  assert.match(result.text, /Could not scan PAY-42: boom/);
});

// 14
test('buildLinkToolResult keeps the contract fields stable', () => {
  const result = buildLinkToolResult({ status: 'needs_confirmation', issueKey: 'PAY-42', targetKey: 'PAY-7', score: 50, sharedTerms: ['checkout'], confirmInPanel: 'x', text: 't' });
  assert.deepEqual(Object.keys(result).sort(), ['confirmInPanel', 'issueKey', 'score', 'sharedTerms', 'status', 'targetKey', 'text', 'wrote']);
  assert.equal(result.wrote, false);
});
