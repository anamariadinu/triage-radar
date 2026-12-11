// Groups the issues of a project into clusters of issues that look like each other.
// It reuses the same ranking engine as the issue panel: no second scorer, no model.

import { rankSimilar } from './similarity.js';

export const CLUSTER_THRESHOLD = 0.2;

/**
 * Cluster issues that score at or above `threshold` against each other.
 * @returns {{clusters: Array, pairs: number, threshold: number}}
 */
export function clusterIssues(issues, { threshold = CLUSTER_THRESHOLD, perIssue = 3 } = {}) {
  const list = Array.isArray(issues) ? issues.filter((i) => i && i.key) : [];
  if (list.length < 2) return { clusters: [], pairs: 0, threshold };

  const edges = [];
  for (const issue of list) {
    const others = list.filter((i) => i.key !== issue.key);
    for (const match of rankSimilar(issue, others, { limit: perIssue, minScore: threshold })) {
      edges.push({ a: issue.key, b: match.key, score: match.score, sharedTerms: match.sharedTerms || [] });
    }
  }

  const parent = new Map(list.map((i) => [i.key, i.key]));
  const find = (key) => {
    let cur = key;
    while (parent.get(cur) !== cur) {
      parent.set(cur, parent.get(parent.get(cur)));
      cur = parent.get(cur);
    }
    return cur;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const bestEdge = new Map();
  for (const edge of edges) {
    union(edge.a, edge.b);
    for (const key of [edge.a, edge.b]) {
      const current = bestEdge.get(key);
      if (!current || edge.score > current.score) bestEdge.set(key, edge);
    }
  }

  const groups = new Map();
  for (const issue of list) {
    const root = find(issue.key);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(issue);
  }

  const clusters = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const scored = members
      .map((issue) => ({
        key: issue.key,
        summary: issue.summary || '',
        score: bestEdge.has(issue.key) ? Math.round(bestEdge.get(issue.key).score * 100) : 0,
      }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    const top = members
      .map((issue) => bestEdge.get(issue.key))
      .filter(Boolean)
      .sort((x, y) => y.score - x.score)[0];
    clusters.push({
      size: members.length,
      bestScore: top ? Math.round(top.score * 100) : 0,
      sharedTerms: top ? top.sharedTerms : [],
      pair: top ? { source: top.a, target: top.b } : null,
      members: scored,
    });
  }

  clusters.sort((a, b) => b.bestScore - a.bestScore || b.size - a.size || a.members[0].key.localeCompare(b.members[0].key));
  return { clusters, pairs: edges.length, threshold };
}
