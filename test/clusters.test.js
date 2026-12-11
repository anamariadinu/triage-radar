import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterIssues, CLUSTER_THRESHOLD, STRONG_MERGE } from '../src/lib/clusters.js';

// The nine issues of the demo project, oldest first.
const TITLES = {
  'D-1': 'Create prototype for new video for overwatch',
  'D-2': 'Create prototype for new design for x game',
  'D-3': 'Create prototype for new design work for this system',
  'D-4': 'Dev support requested for new design work for this system',
  'D-5': 'Create prototype for New logo update',
  'D-6': 'Dev support requested for New logo update',
  'D-7': 'Dev support requested for New logo update',
  'D-8': 'New logo animation lags on the launch video intro',
  'D-9': 'Logo animation stutters at the start of the launch video',
};

const project = Object.entries(TITLES).map(([key, summary], i) => ({
  key,
  summary,
  created: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
}));

test('only mutual best matches become groups', () => {
  const { clusters } = clusterIssues(project);
  assert.equal(clusters.length, 3);
  const pairs = clusters.map((c) => `${c.pair.source}>${c.pair.target}`).sort();
  assert.deepEqual(pairs, ['D-4>D-3', 'D-7>D-6', 'D-9>D-8']);
});

test('a one-way match is not a group', () => {
  // D-5's closest match is D-6, but D-6's closest match is D-7, so D-5 stays out.
  const { clusters } = clusterIssues(project);
  const grouped = clusters.flatMap((c) => c.members.map((m) => m.key));
  assert.ok(!grouped.includes('D-5'), 'D-5 is only a one-way match');
  assert.ok(!grouped.includes('D-1'));
  assert.ok(!grouped.includes('D-2'));
});

test('a group carries its score, the shared words and the pair to link', () => {
  const { clusters } = clusterIssues(project);
  const best = clusters[0];
  assert.equal(best.bestScore, 100);
  assert.equal(best.size, 2);
  assert.deepEqual(best.members.map((m) => m.key).sort(), ['D-6', 'D-7']);
  assert.ok(best.sharedTerms.includes('dev'));
  for (const cluster of clusters) {
    assert.equal(cluster.size, 2);
    assert.equal(cluster.members.length, 2);
    assert.equal(cluster.members[0].score, cluster.bestScore);
    assert.ok(cluster.pair.source && cluster.pair.target);
    assert.notEqual(cluster.pair.source, cluster.pair.target);
  }
});

test('the newer issue is the one offered as the duplicate', () => {
  const { clusters } = clusterIssues(project);
  const bySource = new Map(clusters.map((c) => [c.pair.source, c.pair.target]));
  assert.equal(bySource.get('D-7'), 'D-6'); // D-7 was created after D-6
  assert.equal(bySource.get('D-4'), 'D-3');
  assert.equal(bySource.get('D-9'), 'D-8');
});

test('nothing groups when nothing is similar enough', () => {
  const far = [
    { key: 'A-1', summary: 'Printer toner replacement schedule' },
    { key: 'A-2', summary: 'Quarterly revenue report export fails' },
    { key: 'A-3', summary: 'Onboarding checklist for new designers' },
  ];
  assert.deepEqual(clusterIssues(far).clusters, []);
});

test('the threshold is a fraction, is reported back, and can be raised', () => {
  assert.equal(clusterIssues(project).threshold, CLUSTER_THRESHOLD);
  assert.equal(CLUSTER_THRESHOLD, 0.35);
  const strict = clusterIssues(project, { threshold: 0.9 });
  assert.equal(strict.clusters.length, 1);
  assert.equal(strict.clusters[0].bestScore, 100);
  const looser = clusterIssues(project, { threshold: 0.6 });
  assert.equal(looser.clusters.length, 2);
});

test('the same input gives the same groups', () => {
  const a = clusterIssues(project);
  const b = clusterIssues(project);
  assert.deepEqual(a.clusters, b.clusters);
  assert.equal(a.pairs, b.pairs);
});

// A run of the same ticket written several ways is one group, not a scattering of pairs.
const run = [
  { key: 'R-1', summary: 'Login broken on the checkout page after the deploy' },
  { key: 'R-2', summary: 'Login broken on checkout page after deploy' },
  { key: 'R-3', summary: 'Login fails on the checkout page after deploy' },
  { key: 'R-4', summary: 'Printer toner replacement schedule' },
];

test('a run of near-identical tickets becomes one group', () => {
  const { clusters, groups } = clusterIssues(run);
  assert.equal(groups, 1);
  assert.equal(clusters[0].size, 3);
  assert.deepEqual(clusters[0].members.map((m) => m.key).sort(), ['R-1', 'R-2', 'R-3']);
  assert.ok(clusters[0].bestScore >= Math.round(STRONG_MERGE * 100));
  assert.ok(clusters[0].edges.length >= 2, 'the group keeps the links inside it');
});

test('a template with a different product name is not a group', () => {
  const templates = [
    { key: 'T-1', summary: 'Confirm access to system and updated license for Adobe Creative Cloud' },
    { key: 'T-2', summary: 'Confirm access to system and updated license for Slack' },
    { key: 'T-3', summary: 'Confirm access to system and updated license for AWS' },
    { key: 'T-4', summary: 'Confirm access to system and updated license for Adobe Creative Cloud' },
  ];
  const { clusters } = clusterIssues(templates);
  assert.equal(clusters.length, 1, 'only the two identical tickets group');
  assert.deepEqual(clusters[0].members.map((m) => m.key).sort(), ['T-1', 'T-4']);
});

test('a group keeps the pair a person would link and every link inside it', () => {
  const { clusters } = clusterIssues(run);
  const group = clusters[0];
  assert.ok(group.pair.source && group.pair.target);
  assert.notEqual(group.pair.source, group.pair.target);
  for (const edge of group.edges) {
    assert.ok(group.members.some((m) => m.key === edge.source));
    assert.ok(group.members.some((m) => m.key === edge.target));
  }
});
