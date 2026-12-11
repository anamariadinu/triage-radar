import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterIssues, CLUSTER_THRESHOLD } from '../src/lib/clusters.js';

const issues = [
  { key: 'D-8', summary: 'New logo animation lags on the launch video intro' },
  { key: 'D-9', summary: 'Logo animation stutters at the start of the launch video' },
  { key: 'D-5', summary: 'Create prototype for New logo update' },
  { key: 'X-1', summary: 'Quarterly revenue report export fails on large accounts' },
];

test('groups issues that look like each other and leaves the rest out', () => {
  const { clusters } = clusterIssues(issues);
  assert.equal(clusters.length, 1);
  const keys = clusters[0].members.map((m) => m.key).sort();
  assert.deepEqual(keys, ['D-5', 'D-8', 'D-9']);
  assert.ok(!keys.includes('X-1'));
});

test('a cluster carries its best score, a pair to link and the shared words', () => {
  const { clusters } = clusterIssues(issues);
  const [cluster] = clusters;
  assert.equal(cluster.size, 3);
  assert.ok(cluster.bestScore > 0 && cluster.bestScore < 100, `best score ${cluster.bestScore}`);
  assert.ok(cluster.pair && cluster.pair.source && cluster.pair.target);
  assert.notEqual(cluster.pair.source, cluster.pair.target);
  assert.ok(cluster.sharedTerms.length > 0);
  for (const member of cluster.members) {
    assert.equal(Number.isInteger(member.score), true);
  }
});

test('nothing clusters when nothing is similar enough', () => {
  const far = [
    { key: 'A-1', summary: 'Printer toner replacement schedule' },
    { key: 'A-2', summary: 'Quarterly revenue report export fails' },
    { key: 'A-3', summary: 'Onboarding checklist for new designers' },
  ];
  const { clusters } = clusterIssues(far);
  assert.deepEqual(clusters, []);
});

test('the same input gives the same clusters', () => {
  const a = clusterIssues(issues);
  const b = clusterIssues(issues);
  assert.deepEqual(a.clusters, b.clusters);
  assert.equal(a.pairs, b.pairs);
});

test('threshold is a fraction and is reported back', () => {
  const { threshold } = clusterIssues(issues);
  assert.equal(threshold, CLUSTER_THRESHOLD);
  const strict = clusterIssues(issues, { threshold: 0.99 });
  assert.deepEqual(strict.clusters, []);
});
