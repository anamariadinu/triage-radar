import test from 'node:test';
import assert from 'node:assert/strict';
import {
  proposeConsolidation,
  consolidateDuplicate,
  pickDoneTransition,
  buildCommentText,
  buildCommentBody,
} from '../src/lib/consolidate.js';

// Two tickets that say the same thing, plus one that does not.
const ISSUES = [
  { key: 'TEST-3', summary: 'Printer toner replacement schedule', created: '2026-12-01T10:00:00.000Z' },
  { key: 'TEST-1', summary: 'Login broken on the checkout page after the deploy', created: '2026-12-01T10:01:00.000Z' },
  { key: 'TEST-2', summary: 'Login broken on checkout page after deploy', created: '2026-12-01T10:02:00.000Z' },
];

const DONE_TRANSITION = {
  id: '31',
  name: 'Done',
  to: { name: 'Done', statusCategory: { key: 'done' } },
  fields: { resolution: { required: false, allowedValues: [{ id: '10000', name: 'Done' }, { id: '10001', name: 'Duplicate' }] } },
};

function fakeJira({
  issues = ISSUES,
  transitions = [DONE_TRANSITION],
  existingLinks = [],
  closedKeys = [],
  failOn = null,
} = {}) {
  const posts = [];
  const jiraGet = async (path) => {
    if (path.startsWith('/rest/api/3/issueLinkType')) {
      return { issueLinkTypes: [{ id: '1', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' }] };
    }
    if (path.includes('/transitions')) {
      return { transitions };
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
          status: {
            name: closedKeys.includes(found.key) ? 'Done' : 'To Do',
            statusCategory: { key: closedKeys.includes(found.key) ? 'done' : 'new' },
          },
          project: { key: key.slice(0, key.lastIndexOf('-')) },
          created: found.created,
          issuelinks: existingLinks,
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
    if (failOn && path.includes(failOn)) throw new Error('Jira request failed (400): refused');
    posts.push({ path, body });
    return { ok: true };
  };
  const jiraPut = async (path, body) => {
    posts.push({ path, body, put: true });
    return { ok: true };
  };
  return { jiraGet, jiraPost, jiraPut, posts };
}

test('the confirmation plan says exactly what will happen, and writes nothing', async () => {
  const jira = fakeJira();
  const plan = await proposeConsolidation({ jiraGet: jira.jiraGet, issueKey: 'TEST-1', targetKey: 'TEST-2' });

  assert.equal(plan.status, 'needs_confirmation');
  assert.equal(plan.wrote, false);
  assert.equal(jira.posts.length, 0, 'no write while proposing');

  assert.equal(plan.plan.closes.key, 'TEST-1');
  assert.equal(plan.plan.duplicateOf.key, 'TEST-2');
  assert.match(plan.plan.comment, /Closed as a duplicate of TEST-2/);
  assert.match(plan.plan.comment, /Triage Radar/);
  assert.equal(plan.plan.resolution.name, 'Duplicate');
  assert.equal(plan.plan.transition.toStatus, 'Done');
  assert.ok(plan.plan.untouched.length >= 3);
  assert.match(plan.text, /Nothing is written until you confirm/);
});

test('a pair the scan does not rank is refused, with the reason', async () => {
  const jira = fakeJira();
  const plan = await proposeConsolidation({ jiraGet: jira.jiraGet, issueKey: 'TEST-1', targetKey: 'TEST-3' });
  assert.equal(plan.status, 'not_a_match');
  assert.equal(plan.wrote, false);
  assert.match(plan.text, /not among the issues Triage Radar ranks/);
  assert.equal(jira.posts.length, 0);
});

test('a pair already linked but still open can be finished, without linking again', async () => {
  const jira = fakeJira({
    existingLinks: [{ type: { name: 'Duplicate' }, outwardIssue: { key: 'TEST-2' } }],
  });
  const plan = await proposeConsolidation({ jiraGet: jira.jiraGet, issueKey: 'TEST-1', targetKey: 'TEST-2' });
  assert.equal(plan.status, 'needs_confirmation');
  assert.equal(plan.plan.link.exists, true);
  assert.equal(jira.posts.length, 0, 'still nothing written while proposing');

  const result = await consolidateDuplicate({
    jiraGet: jira.jiraGet,
    jiraPost: jira.jiraPost,
    jiraPut: jira.jiraPut,
    issueKey: 'TEST-1',
    targetKey: 'TEST-2',
    confirmed: true,
  });
  assert.equal(result.status, 'consolidated');
  assert.ok(!jira.posts.some((p) => p.path === '/rest/api/3/issueLink'), 'no second link');
  assert.deepEqual(result.steps.map((s) => s.step), ['link', 'comment', 'close']);
});

test('a pair already linked and already closed writes nothing', async () => {
  const jira = fakeJira({
    existingLinks: [{ type: { name: 'Duplicate' }, outwardIssue: { key: 'TEST-2' } }],
    closedKeys: ['TEST-1'],
  });
  const plan = await proposeConsolidation({ jiraGet: jira.jiraGet, issueKey: 'TEST-1', targetKey: 'TEST-2' });
  assert.equal(plan.status, 'already_linked');
  assert.equal(plan.wrote, false);
  assert.equal(jira.posts.length, 0);
});

test('when the resolution is not on the transition screen, it is set right after closing', async () => {
  const noResolutionScreen = {
    id: '31',
    name: 'Done',
    to: { name: 'Done', statusCategory: { key: 'done' } },
    fields: {},
  };
  const jira = fakeJira({ transitions: [noResolutionScreen] });
  const result = await consolidateDuplicate({
    jiraGet: jira.jiraGet,
    jiraPost: jira.jiraPost,
    jiraPut: jira.jiraPut,
    issueKey: 'TEST-1',
    targetKey: 'TEST-2',
    confirmed: true,
  });
  assert.equal(result.status, 'consolidated');
  assert.deepEqual(result.steps.map((s) => s.step), ['link', 'comment', 'close', 'resolution']);
  assert.ok(jira.posts.some((p) => p.put === true), 'the resolution is set with a PUT');
});

test('a workflow with no done transition is reported, not half-done', async () => {
  const jira = fakeJira({
    transitions: [{ id: '11', name: 'In progress', to: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } }],
  });
  const plan = await proposeConsolidation({ jiraGet: jira.jiraGet, issueKey: 'TEST-1', targetKey: 'TEST-2' });
  assert.equal(plan.status, 'cannot_close');
  assert.equal(plan.wrote, false);
  assert.match(plan.text, /no transition to a done status/);
  assert.equal(jira.posts.length, 0);
});

test('confirming writes the link, then the comment, then the close, in that order', async () => {
  const jira = fakeJira();
  const result = await consolidateDuplicate({
    jiraGet: jira.jiraGet,
    jiraPost: jira.jiraPost,
    jiraPut: jira.jiraPut,
    issueKey: 'TEST-1',
    targetKey: 'TEST-2',
    confirmed: true,
  });

  assert.equal(result.status, 'consolidated');
  assert.equal(result.wrote, true);
  assert.deepEqual(result.steps.map((s) => s.step), ['link', 'comment', 'close']);
  assert.deepEqual(
    jira.posts.map((p) => p.path),
    ['/rest/api/3/issueLink', '/rest/api/3/issue/TEST-1/comment', '/rest/api/3/issue/TEST-1/transitions'],
  );
  const close = jira.posts[2].body;
  assert.equal(close.transition.id, '31');
  assert.equal(close.fields.resolution.id, '10001');
  assert.match(result.text, /closed with resolution "Duplicate"/);
});

test('without confirmed nothing is written', async () => {
  const jira = fakeJira();
  const result = await consolidateDuplicate({
    jiraGet: jira.jiraGet,
    jiraPost: jira.jiraPost,
    jiraPut: jira.jiraPut,
    issueKey: 'TEST-1',
    targetKey: 'TEST-2',
    confirmed: false,
  });
  assert.equal(result.status, 'needs_confirmation');
  assert.equal(jira.posts.length, 0);
});

test('a refused comment stops the close and says the link stayed', async () => {
  const jira = fakeJira({ failOn: '/comment' });
  const result = await consolidateDuplicate({
    jiraGet: jira.jiraGet,
    jiraPost: jira.jiraPost,
    jiraPut: jira.jiraPut,
    issueKey: 'TEST-1',
    targetKey: 'TEST-2',
    confirmed: true,
  });
  assert.equal(result.status, 'failed');
  assert.equal(result.wrote, true);
  assert.deepEqual(result.steps.map((s) => [s.step, s.ok]), [['link', true], ['comment', false]]);
  assert.match(result.text, /NOT closed/);
  assert.ok(!jira.posts.some((p) => p.path.includes('/transitions')));
});

test('the comment body is Atlassian Document Format, not a string', () => {
  const body = buildCommentBody('hello');
  assert.equal(body.body.type, 'doc');
  assert.equal(body.body.content[0].content[0].text, 'hello');
});

test('the comment names the target, the score and the app', () => {
  const text = buildCommentText({ issueKey: 'TEST-1', targetKey: 'TEST-2', score: 87 });
  assert.match(text, /TEST-2/);
  assert.match(text, /87%/);
  assert.match(text, /Triage Radar/);
});

test('a transition that carries the resolution field is preferred', () => {
  const picked = pickDoneTransition({
    transitions: [
      { id: '1', name: 'Done', to: { name: 'Done', statusCategory: { key: 'done' } } },
      DONE_TRANSITION,
    ],
  });
  assert.equal(picked.id, '31');
  assert.equal(picked.resolutionOnScreen, true);
});
