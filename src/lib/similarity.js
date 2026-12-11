// Deterministic text similarity. No model calls, no Forge LLM credits.

const STOPWORDS = new Set([
  // English
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had', 'not', 'are', 'was', 'were',
  'but', 'you', 'your', 'our', 'can', 'cannot', 'will', 'would', 'should', 'could', 'when', 'then', 'than',
  'them', 'they', 'their', 'there', 'here', 'what', 'which', 'who', 'how', 'why', 'all', 'any', 'some',
  'into', 'onto', 'out', 'off', 'over', 'under', 'again', 'also', 'just', 'only', 'more', 'most', 'such',
  'each', 'other', 'these', 'those', 'been', 'being', 'does', 'did', 'doing', 'about', 'after', 'before',
  'because', 'while', 'where', 'using', 'use', 'used', 'get', 'got', 'make', 'made', 'see', 'seen',
  // Romanian
  'care', 'este', 'sunt', 'fost', 'pentru', 'dar', 'sau', 'iar', 'din', 'prin', 'cand',
  'acest', 'aceasta', 'aceste', 'acesti', 'cele', 'celor', 'celui', 'lui', 'ale',
  'mai', 'foarte', 'trebuie', 'poate', 'putea', 'face', 'faci', 'fara', 'peste', 'intre', 'dupa',
]);

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

export function issueText(issue) {
  const summary = issue.summary || '';
  const description = issue.description || '';
  const labels = Array.isArray(issue.labels) ? issue.labels.join(' ') : '';
  return `${summary} ${summary} ${description} ${labels}`; // summary counted twice: it carries the most signal
}

function weights(tokens, idf) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  const w = new Map();
  let norm = 0;
  for (const [t, c] of tf) {
    const v = (1 + Math.log(c)) * idf(t);
    w.set(t, v);
    norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [t, v] of w) w.set(t, v / norm);
  return w;
}

/**
 * Rank candidate issues by cosine similarity to the target issue.
 * @returns {Array} candidates with {score, sharedTerms}, best first.
 */
export function rankSimilar(target, candidates, { limit = 5, minScore = 0.05 } = {}) {
  const targetTokens = tokenize(issueText(target));
  const targetSet = new Set(targetTokens);
  const docs = candidates.map((c) => tokenize(issueText(c)));

  const df = new Map();
  for (const doc of [targetTokens, ...docs]) {
    for (const t of new Set(doc)) df.set(t, (df.get(t) || 0) + 1);
  }
  const total = docs.length + 1;
  const idf = (t) => Math.log((total + 1) / ((df.get(t) || 0) + 1)) + 1;

  const tw = weights(targetTokens, idf);

  return candidates
    .map((candidate, i) => {
      const cw = weights(docs[i], idf);
      let dot = 0;
      for (const [t, v] of cw) if (tw.has(t)) dot += v * tw.get(t);
      const sharedTerms = [...new Set(docs[i])]
        .filter((t) => targetSet.has(t))
        .sort((a, b) => (cw.get(b) || 0) - (cw.get(a) || 0))
        .slice(0, 4);
      return { ...candidate, score: dot, sharedTerms };
    })
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
