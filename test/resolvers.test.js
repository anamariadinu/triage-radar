import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolvers } from '../src/lib/resolvers.js';
import { PANEL_WINDOW } from '../src/lib/scan.js';

// A tiny project where DESIGN-2 and DESIGN-1 are an obvious pair and DESIGN-3 is alone.
// The pair has to be the same ticket written twice, not one template with a different
// product name: those are deliberately kept apart.
const ISSUES = [
  { key: 'DESIGN-3', summary: 'Printer toner replacement schedule', created: '2026-12-01T10:00:00.000Z' },
  { key: 'DESIGN-1', summary: 'Login broken on the checkout page after the deploy', created: '2026-12-01T10:01:00.000Z' },
  { key: 'DESIGN-2', summary: 'Login broken on checkout page after deploy', created: '2026-12-01T10:02:00.000Z' },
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

test('a second look at the page does not read the project again', async () => {
  const jira = fakeJira();
  let searches = 0;
  const counting = {
    ...jira,
    jiraGet: async (path) => {
      if (path.startsWith('/rest/api/3/search/jql')) searches += 1;
      return jira.jiraGet(path);
    },
  };
  const { createMemoryCache } = await import('../src/lib/cache.js');
  const cache = createMemoryCache();
  const resolvers = createResolvers({ ...counting, cache });

  const first = await resolvers.getProjectClusters(projectReq({}));
  const second = await resolvers.getProjectClusters(projectReq({}));
  assert.equal(searches, 1, 'the second look comes from the cache');
  assert.equal(second.scanned, first.scanned);
  assert.equal(second.cached, true);

  const linked = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'DESIGN-2', targetKey: 'DESIGN-1' }),
  );
  assert.equal(linked.status, 'linked');
  await resolvers.getProjectClusters(projectReq({}));
  assert.equal(searches, 2, 'a link clears the cache');
});

test('a pair that is already linked is reported, not written again', async () => {
  const issues = ISSUES.map((i) => ({ ...i }));
  const jira = fakeJira({ issues });
  const jiraWithLinks = {
    ...jira,
    jiraGet: async (path) => {
      if (path.includes('fields=issuelinks')) {
        return {
          key: 'DESIGN-2',
          fields: {
            issuelinks: [
              { type: { name: 'Duplicate' }, outwardIssue: { key: 'DESIGN-2' }, inwardIssue: { key: 'DESIGN-1' } },
            ],
          },
        };
      }
      return jira.jiraGet(path);
    },
  };
  const resolvers = createResolvers(jiraWithLinks);
  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'DESIGN-2', targetKey: 'DESIGN-1' }),
  );
  assert.equal(result.status, 'already_linked');
  assert.equal(result.wrote, false);
  assert.match(result.text, /already linked/);
  assert.equal(jira.posts.length, 0);
});

test('a pair older than the newest 50 still links from the project page', async () => {
  // 200 issues: the duplicate pair sits at the far end, invisible to a 50-issue window.
  const issues = [];
  for (let i = 0; i < 198; i += 1) {
    issues.push({ key: `BIG-${i + 1}`, summary: `Printer toner replacement schedule number ${i + 1}`, created: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString() });
  }
  issues.push({ key: 'BIG-199', summary: 'Requesting guest Wi-Fi account for the visitor', created: '2026-11-01T10:00:00.000Z' });
  issues.push({ key: 'BIG-200', summary: 'Requesting guest Wi-Fi account for a visitor', created: '2026-11-02T10:00:00.000Z' });

  const jira = fakeJira({ issues });
  const resolvers = createResolvers(jira);
  const data = await resolvers.getProjectClusters(projectReq({}, 'BIG'));
  const pair = data.clusters.find((c) => c.pair.source === 'BIG-200' && c.pair.target === 'BIG-199');
  assert.ok(pair, 'the old pair is in the groups');

  const result = await resolvers.linkDuplicateInProject(
    projectReq({ confirmed: true, sourceKey: 'BIG-200', targetKey: 'BIG-199' }, 'BIG'),
  );
  assert.equal(result.status, 'linked');
  assert.equal(jira.posts.length, 1);
});

test('a pair that is already linked is marked on the page', async () => {
  const issues = ISSUES.map((i) => ({ ...i }));
  const jira = fakeJira({ issues });
  const withLinks = {
    ...jira,
    jiraGet: async (path) => {
      const page = await jira.jiraGet(path);
      if (page && page.issues) {
        return {
          ...page,
          issues: page.issues.map((i) =>
            i.key === 'DESIGN-2'
              ? { ...i, fields: { ...i.fields, issuelinks: [{ type: { name: 'Duplicate' }, inwardIssue: { key: 'DESIGN-1' } }] } }
              : i,
          ),
        };
      }
      return page;
    },
  };
  const resolvers = createResolvers(withLinks);
  const data = await resolvers.getProjectClusters(projectReq({}));
  assert.equal(data.clusters[0].alreadyLinked, true);
});

// The project page's confirm step used to re-check the pair with the panel's small recent
// window, so an old pair the page itself had found was refused with "not among the issues
// Triage Radar ranks as similar". The page's own scan is the evidence; these tests pin
// that down for the confirmation block and for the write.
function oldPairProject() {
  // More issues than the panel's recent window, so the pair below sits outside it.
  const issues = [];
  for (let i = 0; i < 348; i += 1) {
    issues.push({
      key: `OLD-${i + 1}`,
      summary: `Printer toner replacement schedule number ${i + 1}`,
      created: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
    });
  }
  issues.push({ key: 'OLD-199', summary: 'Requesting guest Wi-Fi account for the visitor', created: '2026-11-01T10:00:00.000Z' });
  issues.push({ key: 'OLD-200', summary: 'Requesting guest Wi-Fi account for a visitor', created: '2026-11-02T10:00:00.000Z' });
  return issues;
}

const DONE = {
  id: '31',
  name: 'Done',
  to: { name: 'Done', statusCategory: { key: 'done' } },
  fields: { resolution: { required: false, allowedValues: [{ id: '10001', name: 'Duplicate' }] } },
};

function withTransitions(jira) {
  return {
    ...jira,
    jiraGet: async (path) => {
      if (path.includes('/transitions')) return { transitions: [DONE] };
      return jira.jiraGet(path);
    },
  };
}

test('the confirmation block opens for a pair older than the panel window', async () => {
  const jira = withTransitions(fakeJira({ issues: oldPairProject() }));
  const resolvers = createResolvers(jira);
  const proposal = await resolvers.proposeConsolidateInProject(
    projectReq({ sourceKey: 'OLD-200', targetKey: 'OLD-199' }, 'OLD'),
  );
  assert.equal(proposal.status, 'needs_confirmation');
  assert.equal(proposal.wrote, false);
  assert.equal(proposal.plan.closes.key, 'OLD-200');
  assert.equal(proposal.plan.duplicateOf.key, 'OLD-199');
  assert.equal(proposal.plan.resolution.name, 'Duplicate');
  assert.equal(jira.posts.length, 0, 'nothing is written by the confirmation step');
});

test('the project page closes that same old pair when the person confirms', async () => {
  const jira = withTransitions(fakeJira({ issues: oldPairProject() }));
  const puts = [];
  const resolvers = createResolvers({
    ...jira,
    jiraPut: async (path, body) => {
      puts.push({ path, body });
      return { ok: true };
    },
  });
  const result = await resolvers.consolidateInProject(
    projectReq({ confirmed: true, sourceKey: 'OLD-200', targetKey: 'OLD-199' }, 'OLD'),
  );
  assert.equal(result.status, 'consolidated');
  assert.ok(jira.posts.find((p) => p.path.includes('/transitions')), 'the closing transition was posted');
  assert.equal(jira.posts.filter((p) => p.path.includes('/comment')).length, 1);
  assert.equal(puts.length, 0, 'the resolution was on the transition screen, so no separate PUT');
});

test('a pair the project scan does not find is still refused, with the reason', async () => {
  const jira = withTransitions(fakeJira());
  const resolvers = createResolvers(jira);
  const proposal = await resolvers.proposeConsolidateInProject(
    projectReq({ sourceKey: 'DESIGN-2', targetKey: 'DESIGN-3' }),
  );
  assert.equal(proposal.status, 'not_a_match');
  assert.match(proposal.text, /nothing will be closed/);
});
