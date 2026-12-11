import test from 'node:test';
import assert from 'node:assert/strict';
import { scanProject, projectSearchPath, MAX_PROJECT_ISSUES } from '../src/lib/scan.js';
import { rankSimilar, similarPairs } from '../src/lib/similarity.js';

// A fake Jira that serves `total` issues, `pageSize` at a time, with the same
// token pagination the real /rest/api/3/search/jql uses.
function fakeJira(total, pageSize) {
  const calls = [];
  const jiraGet = async (path) => {
    calls.push(path);
    const token = /nextPageToken=([^&]*)/.exec(path);
    const start = token ? Number(decodeURIComponent(token[1])) : 0;
    const end = Math.min(start + pageSize, total);
    const issues = [];
    for (let i = start; i < end; i += 1) {
      issues.push({ key: `P-${i + 1}`, fields: { summary: `Issue number ${i + 1} about login errors`, status: { name: 'To Do' }, created: '2026-12-01T10:00:00.000Z' } });
    }
    return { issues, isLast: end >= total, nextPageToken: end < total ? String(end) : undefined };
  };
  return { jiraGet, calls };
}

test('the project scan pages through every issue and says how many it read', async () => {
  const { jiraGet, calls } = fakeJira(250, 100);
  const result = await scanProject({ jiraGet, projectKey: 'P', pageSize: 100 });
  assert.equal(result.scanned, 250);
  assert.equal(result.capped, false);
  assert.equal(result.pages, 3);
  assert.equal(calls.length, 3);
  assert.equal(result.issues[0].key, 'P-1');
  assert.equal(result.issues[249].key, 'P-250');
});

test('the scan stops at the safety cap and says it stopped', async () => {
  const { jiraGet } = fakeJira(500, 100);
  const result = await scanProject({ jiraGet, projectKey: 'P', pageSize: 100, maxIssues: 150 });
  assert.equal(result.scanned, 150);
  assert.equal(result.capped, true);
  assert.equal(result.stoppedBy, 'cap');
  assert.equal(result.pages, 2); // the page that fills the cap is the last request
});

test('a project that exactly fills the cap is not reported as cut short', async () => {
  const { jiraGet } = fakeJira(100, 100);
  const result = await scanProject({ jiraGet, projectKey: 'P', pageSize: 100, maxIssues: 100 });
  assert.equal(result.scanned, 100);
  assert.equal(result.capped, false);
  assert.equal(result.stoppedBy, null);
});

test('the scan stops when the time budget runs out', async () => {
  const { jiraGet } = fakeJira(10000, 100);
  let clock = 0;
  const result = await scanProject({
    jiraGet,
    projectKey: 'P',
    pageSize: 100,
    maxIssues: MAX_PROJECT_ISSUES * 5,
    timeBudgetMs: 1000,
    now: () => {
      clock += 5000; // every look at the clock costs five seconds
      return clock;
    },
  });
  assert.equal(result.capped, true);
  assert.equal(result.stoppedBy, 'time');
  assert.equal(result.scanned, 100);
});

test('the search path asks for a page and carries the token', () => {
  const first = projectSearchPath('DESIGN', { pageSize: 50 });
  assert.match(first, /maxResults=50/);
  assert.doesNotMatch(first, /nextPageToken/);
  const next = projectSearchPath('DESIGN', { pageSize: 50, pageToken: 'abc123' });
  assert.match(next, /nextPageToken=abc123/);
  assert.match(next, /project%20%3D%20%22DESIGN%22/);
});

test('similarPairs scores a pair the same as rankSimilar over the same list', () => {
  const list = [];
  for (let i = 0; i < 40; i += 1) {
    list.push({
      key: `Q-${i + 1}`,
      summary: `Login fails after deploy number ${i % 7} on the checkout page`,
    });
  }
  const { edges } = similarPairs(list, { threshold: 0 });
  const mine = edges.filter((e) => e.i === 0).sort((a, b) => b.score - a.score);
  const best = mine[0];
  assert.ok(best, 'issue 0 has a neighbour');
  const others = list.filter((_, j) => j !== 0);
  const [top] = rankSimilar(list[0], others, { limit: 1, minScore: 0 });
  assert.ok(Math.abs(best.score - top.score) < 1e-9, `score mismatch: ${best.score} vs ${top.score}`);
  assert.equal(list[best.j].key, top.key);
});

