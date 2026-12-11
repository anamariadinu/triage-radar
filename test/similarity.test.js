import test from 'node:test';
import assert from 'node:assert/strict';
import { rankSimilar, tokenize } from '../src/lib/similarity.js';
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
