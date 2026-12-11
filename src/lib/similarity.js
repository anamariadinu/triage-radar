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
      const candidateSet = new Set(docs[i]);
      const sharedTerms = [...candidateSet]
        .filter((t) => targetSet.has(t))
        .sort((a, b) => (cw.get(b) || 0) - (cw.get(a) || 0))
        .slice(0, 4);
      // The words that separate the two issues: what one says and the other does not.
      // A person can decide in a second without opening both tickets.
      const onlyHere = [...targetSet]
        .filter((t) => !candidateSet.has(t))
        .sort((a, b) => (tw.get(b) || 0) - (tw.get(a) || 0))
        .slice(0, 3);
      const onlyThere = [...candidateSet]
        .filter((t) => !targetSet.has(t))
        .sort((a, b) => (cw.get(b) || 0) - (cw.get(a) || 0))
        .slice(0, 3);
      return { ...candidate, score: dot, sharedTerms, onlyHere, onlyThere };
    })
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * For every issue in a list, the single closest other issue.
 *
 * Same maths as rankSimilar over the whole list (one IDF over every issue, cosine over
 * the term weights), but each issue is tokenized once and the pairs are accumulated
 * through an inverted index, so a 1000-issue project costs O(n) tokenizing instead of
 * O(n^2). Used by the project page, which has to look at every issue, not a sample.
 *
 * @returns {Array<null|{index:number,key:string,score:number,sharedTerms:string[]}>}
 */
export function closestMatches(issues) {
  const list = Array.isArray(issues) ? issues : [];
  const n = list.length;
  if (n < 2) return new Array(n).fill(null);

  const docs = list.map((issue) => tokenize(issueText(issue)));
  const df = new Map();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log((n + 1) / ((df.get(t) || 0) + 1)) + 1;
  const vectors = docs.map((doc) => weights(doc, idf));

  const postings = new Map();
  vectors.forEach((vec, i) => {
    for (const [t, w] of vec) {
      const bucket = postings.get(t);
      if (bucket) bucket.push([i, w]);
      else postings.set(t, [[i, w]]);
    }
  });

  const best = new Array(n).fill(null);
  const acc = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const touched = [];
    for (const [t, w] of vectors[i]) {
      const bucket = postings.get(t);
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k += 1) {
        const j = bucket[k][0];
        if (j === i) continue;
        if (acc[j] === 0) touched.push(j);
        acc[j] += w * bucket[k][1];
      }
    }
    let bestIndex = -1;
    let bestScore = -1;
    for (const j of touched) {
      if (acc[j] > bestScore) {
        bestScore = acc[j];
        bestIndex = j;
      }
    }
    if (bestIndex >= 0) {
      const candidateWeights = vectors[bestIndex];
      const candidateSet = new Set(docs[bestIndex]);
      const sharedTerms = [...candidateSet]
        .filter((t) => vectors[i].has(t))
        .sort((a, b) => (candidateWeights.get(b) || 0) - (candidateWeights.get(a) || 0))
        .slice(0, 4);
      const onlyHere = [...new Set(docs[i])]
        .filter((t) => !candidateSet.has(t))
        .sort((a, b) => (vectors[i].get(b) || 0) - (vectors[i].get(a) || 0))
        .slice(0, 3);
      const onlyThere = [...candidateSet]
        .filter((t) => !vectors[i].has(t))
        .sort((a, b) => (candidateWeights.get(b) || 0) - (candidateWeights.get(a) || 0))
        .slice(0, 3);
      best[i] = { index: bestIndex, key: list[bestIndex].key, score: bestScore, sharedTerms, onlyHere, onlyThere };
    }
    for (const j of touched) acc[j] = 0;
  }
  return best;
}


/**
 * Every pair of issues whose text scores at or above `threshold`.
 *
 * Same maths and same cost as closestMatches: one IDF over the list, cosine through an
 * inverted index, so a 1000-issue project is walked once instead of n^2 times. The
 * project page needs the whole edge list, not just each issue's best neighbour, because
 * a group can be larger than a pair.
 *
 * @returns {{edges: Array<{i:number,j:number,score:number}>, docs: Array<Set<string>>, vectors: Array<Map<string,number>>, df: Map<string,number>}}
 */
export function similarPairs(issues, { threshold = 0.35 } = {}) {
  const list = Array.isArray(issues) ? issues : [];
  const n = list.length;
  if (n < 2) return { edges: [], docs: [], df: new Map() };

  const docs = list.map((issue) => tokenize(issueText(issue)));
  const df = new Map();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log((n + 1) / ((df.get(t) || 0) + 1)) + 1;
  const vectors = docs.map((doc) => weights(doc, idf));

  const postings = new Map();
  vectors.forEach((vec, i) => {
    for (const [t, w] of vec) {
      const bucket = postings.get(t);
      if (bucket) bucket.push([i, w]);
      else postings.set(t, [[i, w]]);
    }
  });

  const edges = [];
  const acc = new Float64Array(n);
  const touched = [];
  for (let i = 0; i < n; i += 1) {
    touched.length = 0;
    for (const [t, w] of vectors[i]) {
      const bucket = postings.get(t);
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k += 1) {
        const j = bucket[k][0];
        if (j <= i) continue;
        if (acc[j] === 0) touched.push(j);
        acc[j] += w * bucket[k][1];
      }
    }
    for (const j of touched) {
      if (acc[j] >= threshold) edges.push({ i, j, score: acc[j] });
      acc[j] = 0;
    }
  }
  edges.sort((a, b) => b.score - a.score);
  return { edges, docs: docs.map((doc) => new Set(doc)), vectors, df };
}

/**
 * The words an issue writes with a capital letter inside its text: names of products,
 * people and places. The first word is skipped, because a sentence starts with a capital
 * whether or not the word is a name. Used to keep two near-identical tickets apart when
 * the only thing that differs is which product or person they name.
 */
export function properNouns(issue) {
  const text = `${(issue && issue.summary) || ''} ${(issue && issue.description) || ''}`;
  const words = text.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const out = new Set();
  words.forEach((word, at) => {
    if (at === 0 || word.length < 2) return;
    if (word[0] !== word[0].toUpperCase() || word[0] === word[0].toLowerCase()) return;
    const tokens = tokenize(word);
    if (tokens.length) out.add(tokens[0]);
  });
  return out;
}
