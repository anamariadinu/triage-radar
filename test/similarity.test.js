import test from 'node:test';
import assert from 'node:assert/strict';
import { rankSimilar, tokenize, normalizeTerm, foldPlural, stem } from '../src/lib/similarity.js';
import { adfToText } from '../src/lib/adf.js';

const target = {
  summary: 'Checkout crashes on payment step for PayPal orders',
  description: 'When a customer pays with PayPal the checkout page throws a 500 error.',
  labels: ['checkout', 'payments'],
};

const candidates = [
  { key: 'A-1', summary: 'PayPal payment fails at checkout with server error', description: '', labels: ['payments'] },
  { key: 'A-2', summary: 'Login page slow on mobile', description: 'The login form takes 10 seconds.', labels: [] },
  { key: 'A-3', summary: 'Checkout: order total wrong for discounts', description: '', labels: ['checkout'] },
];

test('tokenize drops stopwords and short tokens', () => {
  const tokens = tokenize('The checkout for the payment is broken and this is bad');
  assert.ok(tokens.includes('checkout'));
  assert.ok(tokens.includes('payment'));
  assert.ok(!tokens.includes('the'));
  assert.ok(!tokens.includes('is'));
});

test('ranks the PayPal duplicate first', () => {
  const ranked = rankSimilar(target, candidates, { limit: 3 });
  assert.equal(ranked[0].key, 'A-1');
  assert.ok(ranked[0].score > 0.3, `score was ${ranked[0].score}`);
});

test('unrelated issue is not ranked first', () => {
  const ranked = rankSimilar(target, candidates, { limit: 3 });
  const keys = ranked.map((r) => r.key);
  assert.notEqual(keys[0], 'A-2');
  if (keys.includes('A-2')) assert.equal(keys[keys.length - 1], 'A-2');
});

test('shared terms are reported', () => {
  const ranked = rankSimilar(target, candidates, { limit: 3 });
  assert.ok(ranked[0].sharedTerms.includes('paypal'));
});

test('minScore filters noise', () => {
  const ranked = rankSimilar(target, [{ key: 'B-1', summary: 'Totally different topic', description: '', labels: [] }], { minScore: 0.2 });
  assert.equal(ranked.length, 0);
});

test('adfToText flattens nested document', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }, { type: 'text', text: 'world' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'second line' }] },
    ],
  };
  const text = adfToText(doc);
  assert.ok(text.includes('Hello'));
  assert.ok(text.includes('second line'));
});

test('synonyms collapse to one canonical term', () => {
  const pairs = [
    ['bug', 'defect'], ['error', 'defect'], ['issue', 'defect'],
    ['login', 'login'], ['signin', 'login'], ['sign', 'login'],
    ['crash', 'crash'], ['freeze', 'crash'], ['hangs', 'crash'],
    ['slow', 'slow'], ['lag', 'slow'], ['lagging', 'slow'],
    ['delete', 'delete'], ['removed', 'delete'], ['removal', 'delete'],
    ['button', 'button'], ['cta', 'button'],
  ];
  for (const [word, canonical] of pairs) {
    assert.equal(normalizeTerm(word), canonical, `${word} should map to ${canonical}`);
  }
});

test('plurals fold and light stemming runs', () => {
  assert.equal(foldPlural('buttons'), 'button');
  assert.equal(foldPlural('stories'), 'story');
  assert.equal(foldPlural('boxes'), 'box');
  assert.equal(foldPlural('class'), 'class');
  assert.equal(stem('stuttering'), 'stutter');
  assert.equal(stem('stuttering'), 'stutter');
  assert.equal(normalizeTerm('stutters'), 'stutter');
  assert.equal(normalizeTerm('errors'), 'defect');
});

test('synonym matching lifts a duplicate that uses different words', () => {
  const t = { key: 'B-1', summary: 'Login button does nothing on mobile', description: '', labels: [] };
  const cands = [
    { key: 'B-2', summary: 'Sign-in button unresponsive on phone', description: '', labels: [] },
    { key: 'B-3', summary: 'Report export fails for large projects', description: '', labels: [] },
  ];
  const ranked = rankSimilar(t, cands, { limit: 2 });
  assert.equal(ranked[0].key, 'B-2');
  assert.ok(ranked[0].sharedTerms.includes('login'), `shared: ${ranked[0].sharedTerms}`);
  assert.ok(ranked[0].sharedTerms.includes('button'), `shared: ${ranked[0].sharedTerms}`);
});

test('shared terms stay explainable after normalisation', () => {
  const t = { key: 'C-1', summary: 'App freezes when deleting a task', description: '', labels: [] };
  const cands = [{ key: 'C-2', summary: 'Removing a task makes the app hang', description: '', labels: [] }];
  const ranked = rankSimilar(t, cands, { limit: 1 });
  assert.deepEqual(ranked[0].sharedTerms.sort(), ['app', 'crash', 'delete', 'task']);
});

test('normalisation is deterministic', () => {
  const t = { key: 'D-1', summary: 'Slow login on mobile', description: '', labels: [] };
  const cands = [{ key: 'D-2', summary: 'Login laggy on phones', description: '', labels: [] }];
  const a = rankSimilar(t, cands, { limit: 1 })[0];
  const b = rankSimilar(t, cands, { limit: 1 })[0];
  assert.equal(a.score, b.score);
  assert.deepEqual(a.sharedTerms, b.sharedTerms);
});

test('scores stay separated, not saturated', () => {
  const t = { key: 'E-1', summary: 'Logo animation lags on the launch video intro', description: '', labels: [] };
  const cands = [
    { key: 'E-2', summary: 'Logo animation stutters at the start of the launch video', description: '', labels: [] },
    { key: 'E-3', summary: 'Create prototype for new video for overwatch', description: '', labels: [] },
    { key: 'E-4', summary: 'Dev support requested for New logo update', description: '', labels: [] },
  ];
  const ranked = rankSimilar(t, cands, { limit: 3 });
  assert.ok(ranked[0].score < 0.95, `top score should not saturate: ${ranked[0].score}`);
  assert.ok(ranked[0].score > ranked[1].score, 'ranking must separate');
});
