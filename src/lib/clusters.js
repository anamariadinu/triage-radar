// Groups the issues of a project into clusters of issues that look like each other.
// It reuses the same ranking engine as the issue panel: no second scorer, no model.
//
// A pair only becomes a group when each issue is the other's closest match (mutual best)
// and the score clears the threshold. Plain "everything above the threshold" chained the
// whole project into one group: A matches B, B matches C, so all three landed together.

import { rankSimilar } from './similarity.js';

export const CLUSTER_THRESHOLD = 0.35;

/** The single closest match for one issue, ignoring the threshold. */
function closestMatch(issue, others) {
  const [top] = rankSimilar(issue, others, { limit: 1, minScore: 0 });
  return top || null;
}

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
  const closest = new Map();
  for (const issue of list) {
    const top = closestMatch(issue, list.filter((i) => i.key !== issue.key));
    if (top) closest.set(issue.key, top);
  }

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
    edges.push({
      source: newer.key,
      target: older.key,
      score: mine.score,
      sharedTerms: mine.sharedTerms || [],
    });
  }

  const clusters = edges.map((edge) => ({
    size: 2,
    bestScore: Math.round(edge.score * 100),
    sharedTerms: edge.sharedTerms,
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
