// Groups the issues of a project into clusters of issues that look like each other.
// It reuses the same ranking engine as the issue panel: no second scorer, no model.
//
// The page shows groups, not pairs. Two issues join the same group when either
//   - each is the other's closest match and they score at least `threshold` (the panel's
//     rule, unchanged), or
//   - they score at least `STRONG_MERGE`, which is close enough that a person would call
//     them the same ticket written twice.
// That second rule is what turns a run of near-identical tickets into one group instead of
// a scattering of pairs, and it stops short of the chaining that merged unrelated tickets:
// A matching B and B matching C only groups A and C if each step is genuinely near-identical.
//
// One exception keeps a common false group apart: two tickets that read the same but each
// name a different product, person or place ("... license for Adobe Creative Cloud" vs
// "... license for AWS") are two different requests, not one group. Those edges are dropped.
// The name is caught two ways: written with a capital letter, or carried by a word that only
// a handful of issues in the whole project use. The second test needs a project big enough
// for "a handful" to mean something, so it is off below RARE_DF_MIN_ISSUES.

import { properNouns, similarPairs } from './similarity.js';

export const CLUSTER_THRESHOLD = 0.35;
// Two issues this close are the same ticket written twice, even when neither is the other's
// single closest match. Measured on the labelled sets: below this bar the licence-style
// templates merge into one group; at 0.65 they stay apart and the near-identical runs still
// group. The matching threshold itself is unchanged.
export const STRONG_MERGE = 0.65;
// A word this rare in the scanned project is a name, not vocabulary.
export const RARE_DF = 3;
// Below this many scanned issues every word looks rare, so the word test is not used.
export const RARE_DF_MIN_ISSUES = 50;


function timeOf(issue) {
  const t = issue && issue.created ? Date.parse(issue.created) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

const norm = (key) => String(key || '').trim().toUpperCase();

/** Does this issue name something (product, person, place) that the other one does not? */
const namesSomethingElse = (mine, theirs, theirTokens) => {
  for (const t of mine) if (!theirTokens.has(t) && !theirs.has(t)) return true;
  return false;
};

/** Does this issue use a word the other one does not, and that almost nothing else uses? */
const rareWordOnlyHere = (mine, theirs, df, rareDf) => {
  for (const t of mine) if (!theirs.has(t) && (df.get(t) || 0) <= rareDf) return true;
  return false;
};

/**
 * Group issues whose text scores at or above `threshold`.
 * @returns {{clusters: Array, pairs: number, groups: number, threshold: number}}
 */
export function clusterIssues(issues, { threshold = CLUSTER_THRESHOLD } = {}) {
  const list = Array.isArray(issues) ? issues.filter((i) => i && i.key) : [];
  if (list.length < 2) return { clusters: [], pairs: 0, groups: 0, threshold };

  const byKey = new Map(list.map((i) => [i.key, i]));
  const { edges, docs, df } = similarPairs(list, { threshold });
  const names = list.map((issue) => properNouns(issue));
  const rareDf = list.length >= RARE_DF_MIN_ISSUES ? RARE_DF : 0;

  // Edges arrive best-first, so the first edge that touches an issue is its closest match.
  const closest = new Array(list.length).fill(-1);
  for (const edge of edges) {
    if (closest[edge.i] < 0) closest[edge.i] = edge.j;
    if (closest[edge.j] < 0) closest[edge.j] = edge.i;
  }

  const kept = edges.filter((edge) => {
    const mutual = closest[edge.i] === edge.j && closest[edge.j] === edge.i;
    if (!mutual && edge.score < STRONG_MERGE) return false;
    // Same words, different product or person: two requests, not one group.
    const differentNames =
      namesSomethingElse(names[edge.i], names[edge.j], docs[edge.j]) &&
      namesSomethingElse(names[edge.j], names[edge.i], docs[edge.i]);
    if (differentNames) return false;
    if (rareDf > 0) {
      const differentRareWords =
        rareWordOnlyHere(docs[edge.i], docs[edge.j], df, rareDf) &&
        rareWordOnlyHere(docs[edge.j], docs[edge.i], df, rareDf);
      if (differentRareWords) return false;
    }
    return true;
  });

  // Connected components over the kept edges: every issue that can reach another through
  // a chain of similar-enough pairs lands in the same group.
  const parent = list.map((_, i) => i);
  const find = (x) => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let walk = x;
    while (parent[walk] !== root) {
      const next = parent[walk];
      parent[walk] = root;
      walk = next;
    }
    return root;
  };
  for (const edge of kept) {
    const a = find(edge.i);
    const b = find(edge.j);
    if (a !== b) parent[a] = b;
  }

  const membersOf = new Map();
  list.forEach((issue, i) => {
    const root = find(i);
    if (!membersOf.has(root)) membersOf.set(root, []);
    membersOf.get(root).push(i);
  });

  const clusters = [];
  for (const indexes of membersOf.values()) {
    if (indexes.length < 2) continue;
    const inGroup = new Set(indexes);
    const groupEdges = kept
      .filter((edge) => inGroup.has(edge.i) && inGroup.has(edge.j))
      .map((edge) => {
        const left = list[edge.i];
        const right = list[edge.j];
        // The newer issue is the one that would be linked as the duplicate of the older one.
        const newer = timeOf(left) >= timeOf(right) ? left : right;
        const older = newer === left ? right : left;
        return {
          source: newer.key,
          target: older.key,
          score: edge.score,
          left: edge.i,
          right: edge.j,
          newerIsLeft: newer === left,
        };
      })
      .sort((a, b) => b.score - a.score || a.source.localeCompare(b.source));

    const best = groupEdges[0];
    const leftDoc = docs[best.left];
    const rightDoc = docs[best.right];
    const shared = [...leftDoc].filter((t) => rightDoc.has(t));
    const onlyLeft = [...leftDoc].filter((t) => !rightDoc.has(t));
    const onlyRight = [...rightDoc].filter((t) => !leftDoc.has(t));
    const byRarity = (tokens) => tokens.sort((a, b) => (df.get(a) || 0) - (df.get(b) || 0) || a.localeCompare(b)).slice(0, 4);
    const byRarity3 = (tokens) => tokens.sort((a, b) => (df.get(a) || 0) - (df.get(b) || 0) || a.localeCompare(b)).slice(0, 3);

    const bestPerMember = new Map();
    for (const edge of groupEdges) {
      const a = list[edge.left].key;
      const b = list[edge.right].key;
      bestPerMember.set(a, Math.max(bestPerMember.get(a) || 0, edge.score));
      bestPerMember.set(b, Math.max(bestPerMember.get(b) || 0, edge.score));
    }

    const members = indexes
      .map((i) => list[i].key)
      .map((key) => ({
        key,
        summary: (byKey.get(key) && byKey.get(key).summary) || '',
        score: Math.round((bestPerMember.get(key) || 0) * 100),
      }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

    const keysInGroup = new Set(indexes.map((i) => list[i].key));
    const alreadyLinked = indexes.some((i) =>
      (list[i].links || []).some((l) => /duplicate/i.test(l.typeName) && keysInGroup.has(norm(l.key)) && norm(l.key) !== norm(list[i].key)),
    );

    clusters.push({
      size: indexes.length,
      bestScore: Math.round(best.score * 100),
      sharedTerms: byRarity(shared),
      onlyIn: {
        source: byRarity3(best.newerIsLeft ? onlyLeft : onlyRight),
        target: byRarity3(best.newerIsLeft ? onlyRight : onlyLeft),
      },
      alreadyLinked,
      pair: { source: best.source, target: best.target },
      members,
      edges: groupEdges.map((edge) => ({ source: edge.source, target: edge.target, score: Math.round(edge.score * 100) })),
    });
  }

  clusters.sort(
    (a, b) => b.size - a.size || b.bestScore - a.bestScore || a.pair.source.localeCompare(b.pair.source),
  );
  return { clusters, pairs: kept.length, groups: clusters.length, threshold };
}

/** The group that holds this pair, if the project scan found one that links them. */
export function findPair(clusters, sourceKey, targetKey) {
  const source = norm(sourceKey);
  const target = norm(targetKey);
  for (const cluster of clusters || []) {
    if (!cluster) continue;
    for (const edge of cluster.edges || []) {
      if (edge.source === source && edge.target === target) {
        return { ...cluster, pair: { source, target }, bestScore: edge.score };
      }
    }
  }
  return null;
}
