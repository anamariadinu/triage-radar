import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolvers } from '../src/lib/resolvers.js';
import { PANEL_WINDOW } from '../src/lib/scan.js';

// A tiny project where DESIGN-2 and DESIGN-1 are an obvious pair and DESIGN-3 is alone.
const ISSUES = [
  { key: 'DESIGN-3', summary: 'Printer toner replacement schedule', created: '2026-12-01T10:00:00.000Z' },
  { key: 'DESIGN-1', summary: 'Confirm access to system and updated license for Slack', created: '2026-12-01T10:01:00.000Z' },
  { key: 'DESIGN-2', summary: 'Confirm access to system and updated license for AWS', created: '2026-12-01T10:02:00.000Z' },
];

function fakeJira({ issues = ISSUES, linkFails = false } = {}) {
  const posts = [];
  const jiraGet = async (path) => {
    if (path.startsWith('/rest/api/3/issueLinkType')) {
      return { issueLinkTypes: [{ id: '1', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' }] };
    }
    if (path.startsWith('/rest/api/3/issue/')) {
      const key = decodeURIComponent(path.split('/rest/api/3/issue/')[1].split('?')[0]);
      const found = issues.find((i) => i.key === key);
      if (!found) throw new Error('Jira request failed (404): not found');
      return {
        key: found.key,
        fields: {
          summary: found.summary,
          description: null,
          labels: [],
          status: { name: 'To Do' },
          project: { key: key.slice(0, key.lastIndexOf('-')) },
          created: found.created,
        },
      };
    }
    if (path.startsWith('/rest/api/3/search/jql')) {
      return {
        issues: issues.map((i) => ({
          key: i.key,
          fields: {
            summary: i.summary,
            description: null,
            labels: [],
            status: { name: 'To Do' },
            created: i.created,
          },
        })),
        isLast: true,
      };
    }
    throw new Error(`unexpected path ${path}`);
  };
  const jiraPost = async (path, body) => {
    posts.push({ path, body });
    if (linkFails) throw new Error('Jira request failed (400): already linked');
    return { ok: true };
  };
  return { jiraGet, jiraPost, posts };
}

const projectReq = (payload, key = 'DESIGN') => ({
  context: { extension: { project: { key } } },
  payload,
});

test('the project page links a pair its own scan found', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'DESIGN-2', targetKey: 'DESIGN-1' }),
  );
  assert.equal(result.status, 'linked');
  assert.equal(result.wrote, true);
  assert.equal(jira.posts.length, 1);
  assert.deepEqual(jira.posts[0].body.outwardIssue, { key: 'DESIGN-2' });
  assert.deepEqual(jira.posts[0].body.inwardIssue, { key: 'DESIGN-1' });
});

test('nothing is written without confirmed: true', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  for (const payload of [{}, { confirmed: false }, { confirmed: 'true' }, { sourceKey: 'DESIGN-2', targetKey: 'DESIGN-1' }]) {
    const result = await resolvers.linkDuplicateInProject(projectReq(payload));
    assert.equal(result.wrote, false);
    assert.equal(result.status, 'needs_confirmation');
  }
  assert.equal(jira.posts.length, 0);
});

test('a pair the project scan does not find is refused', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'DESIGN-2', targetKey: 'DESIGN-3' }),
  );
  assert.equal(result.status, 'not_a_match');
  assert.equal(result.wrote, false);
  assert.equal(jira.posts.length, 0);
});

test('a pair from another project is refused before any scan', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'DESIGN-2', targetKey: 'PAY-1' }),
  );
  assert.equal(result.status, 'error');
  assert.match(result.text, /different projects|have to be in DESIGN/);
  assert.equal(jira.posts.length, 0);
});

test('a bad key is refused, not thrown', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'not a key', targetKey: 'DESIGN-1' }),
  );
  assert.equal(result.status, 'error');
  assert.equal(jira.posts.length, 0);
});

test('the panel write still needs a confirmation and a ranked target', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const issueReq = (payload) => ({ context: { extension: { issue: { key: 'DESIGN-1' } } }, payload });

  const unconfirmed = await resolvers.linkDuplicate(issueReq({ targetKey: 'DESIGN-2' }));
  assert.equal(unconfirmed.status, 'needs_confirmation');
  assert.equal(jira.posts.length, 0);

  const linked = await resolvers.linkDuplicate(issueReq({ targetKey: 'DESIGN-2', confirmed: true }));
  assert.equal(linked.status, 'linked');
  assert.equal(jira.posts.length, 1);
});

test('the project page reports what it read', async () => {
  const jira = fakeJira();
  const resolvers = createResolvers(jira);
  const data = await resolvers.getProjectClusters(projectReq({}));
  assert.equal(data.projectKey, 'DESIGN');
  assert.equal(data.scanned, 3);
  assert.equal(data.capped, false);
  assert.equal(data.clusters.length, 1);
  assert.deepEqual(data.clusters[0].pair, { source: 'DESIGN-2', target: 'DESIGN-1' });
  assert.ok(Array.isArray(data.clusters[0].onlyIn.source));
});

test('the panel window is bigger than one page of 50', () => {
  assert.ok(PANEL_WINDOW > 50);
});
