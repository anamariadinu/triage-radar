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

// Small, curated synonym groups for the words that show up most in bug reports.
// Every member maps to one canonical term, so "sign-in" and "login" are the same word
// to the scorer. No model, no external service: this is a fixed table in the source.
export const SYNONYM_GROUPS = [
  ['defect', 'bug', 'bugs', 'error', 'errors', 'issue', 'issues', 'defect', 'defects', 'problem', 'problems', 'failure'],
  ['login', 'signin', 'signon', 'sign', 'auth', 'authentication'],
  ['crash', 'crashes', 'crashing', 'freeze', 'freezes', 'freezing', 'frozen', 'hang', 'hangs', 'hanging', 'unresponsive'],
  ['slow', 'slowness', 'lag', 'lags', 'laggy', 'lagging', 'sluggish', 'latency'],
  ['delete', 'deletes', 'deleted', 'deleting', 'remove', 'removes', 'removed', 'removing', 'removal'],
  ['button', 'buttons', 'cta'],
];

const SYNONYMS = new Map();
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const word of group) SYNONYMS.set(word, canonical);
}

/** Fold English plurals: stories -> story, boxes -> box, buttons -> button. */
export function foldPlural(word) {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Conservative English suffix stripping. Deliberately shallow: it must stay predictable. */
export function stem(word) {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 5 && word.endsWith('edly')) return word.slice(0, -4);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ly')) return word.slice(0, -2);
  return word;
}

/**
 * One canonical form per word: plural folded, suffix stripped, synonym resolved.
 * Deterministic, so the same text always produces the same terms.
 */
export function normalizeTerm(word) {
  let t = word;
  if (SYNONYMS.has(t)) return SYNONYMS.get(t);
  t = foldPlural(t);
  if (SYNONYMS.has(t)) return SYNONYMS.get(t);
  t = stem(t);
  if (SYNONYMS.has(t)) return SYNONYMS.get(t);
  t = foldPlural(t);
  if (SYNONYMS.has(t)) return SYNONYMS.get(t);
  return t;
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t))
    .map(normalizeTerm)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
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
