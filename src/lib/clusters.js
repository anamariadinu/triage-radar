// Groups the issues of a project into clusters of issues that look like each other.
// It reuses the same ranking engine as the issue panel: no second scorer, no model.
//
// A pair only becomes a group when each issue is the other's closest match (mutual best)
// and the score clears the threshold. Plain "everything above the threshold" chained the
// whole project into one group: A matches B, B matches C, so all three landed together.

import { closestMatches } from './similarity.js';

export const CLUSTER_THRESHOLD = 0.35;


function timeOf(issue) {
  const t = issue && issue.created ? Date.parse(issue.created) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Group issues into pairs where the match is mutual and at or above `threshold`.
 * @returns {{clusters: Array, pairs: number, threshold: number}}
 */
export function clusterIssues(issues, { threshold = CLUSTER_THRESHOLD } = {}) {
  const list = Array.isArray(issues) ? issues.filter((i) => i && i.key) : [];
  if (list.length < 2) return { clusters: [], pairs: 0, threshold };

  const byKey = new Map(list.map((i) => [i.key, i]));
  // One pass over the whole project: each issue's single closest neighbour.
  const closest = new Map();
  closestMatches(list).forEach((match, i) => {
    if (match) closest.set(list[i].key, match);
  });

  const edges = [];
  const seen = new Set();
  for (const issue of list) {
    const mine = closest.get(issue.key);
    if (!mine || mine.score < threshold) continue;
    const theirs = closest.get(mine.key);
    if (!theirs || theirs.key !== issue.key) continue; // one-way: not a group
    const id = [issue.key, mine.key].sort().join('|');
    if (seen.has(id)) continue;
    seen.add(id);

    // The newer issue is the one that would be linked as the duplicate of the older one.
    const other = byKey.get(mine.key);
    const newer = timeOf(issue) >= timeOf(other) ? issue : other;
    const older = newer === issue ? other : issue;
    // mine.onlyHere belongs to `issue`, mine.onlyThere to its neighbour; keep them
    // attached to the right side after the newer/older swap.
    const issueFirst = newer.key === issue.key;
    const linksTo = (from, to) =>
      (from.links || []).some((l) => /duplicate/i.test(l.typeName) && String(l.key || '').toUpperCase() === to.key.toUpperCase());
    edges.push({
      alreadyLinked: linksTo(newer, older) || linksTo(older, newer),
      source: newer.key,
      target: older.key,
      score: mine.score,
      sharedTerms: mine.sharedTerms || [],
      onlySource: (issueFirst ? mine.onlyHere : mine.onlyThere) || [],
      onlyTarget: (issueFirst ? mine.onlyThere : mine.onlyHere) || [],
    });
  }

  const clusters = edges.map((edge) => ({
    size: 2,
    bestScore: Math.round(edge.score * 100),
    sharedTerms: edge.sharedTerms,
    onlyIn: { source: edge.onlySource, target: edge.onlyTarget },
    alreadyLinked: Boolean(edge.alreadyLinked),
    pair: { source: edge.source, target: edge.target },
    members: [edge.source, edge.target]
      .map((key) => ({
        key,
        summary: (byKey.get(key) && byKey.get(key).summary) || '',
        score: Math.round(edge.score * 100),
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  }));

  clusters.sort((a, b) => b.bestScore - a.bestScore || a.pair.source.localeCompare(b.pair.source));
  return { clusters, pairs: edges.length, threshold };
}

/** The group whose pair is exactly these two issues, if the project scan found one. */
export function findPair(clusters, sourceKey, targetKey) {
  const source = String(sourceKey || '').trim().toUpperCase();
  const target = String(targetKey || '').trim().toUpperCase();
  for (const cluster of clusters || []) {
    if (!cluster || !cluster.pair) continue;
    if (cluster.pair.source === source && cluster.pair.target === target) return cluster;
  }
  return null;
}
