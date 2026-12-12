// Guards a class of bug that shipped once: the issue panel's JSX passed `closePlan`,
// `askClose` and `confirmClose` down to the rows without ever declaring them, so the
// panel threw a ReferenceError the moment it had data to show and rendered as an empty
// box. The build cannot catch it (JSX does not check names), the resolver tests cannot
// catch it (they never render), and `forge lint` cannot catch it either.
//
// So: parse the frontend and check that every bare identifier used inside JSX is bound
// where it is used - a local, a prop, an import, or a real global.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseImport from '@babel/traverse';

const traverse = traverseImport.default || traverseImport;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(HERE, '..', 'src', 'frontend', 'index.jsx');

// Names JSX is allowed to use without declaring them in the file.
const GLOBALS = new Set([
  'undefined', 'globalThis', 'window', 'document', 'console', 'navigator', 'location',
  'String', 'Number', 'Boolean', 'Object', 'Array', 'JSON', 'Math', 'Date', 'RegExp',
  'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'Error', 'TypeError', 'Intl',
  'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'fetch',
]);

const unbound = (source) => {
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const found = [];
  traverse(ast, {
    JSXExpressionContainer(nodePath) {
      const expr = nodePath.node.expression;
      if (!expr || expr.type !== 'Identifier') return;
      const name = expr.name;
      if (GLOBALS.has(name)) return;
      if (nodePath.scope.hasBinding(name, true)) return;
      found.push({ name, line: expr.loc ? expr.loc.start.line : 0 });
    },
  });
  return found;
};

test('every identifier used in JSX is declared where it is used', () => {
  const source = readFileSync(FRONTEND, 'utf8');
  const found = unbound(source);
  const list = found.map((f) => `${f.name} (line ${f.line})`).join(', ');
  assert.deepEqual(found, [], `JSX uses names that are not bound here: ${list}`);
});

test('the check itself catches an undeclared prop', () => {
  // The exact shape of the bug, on purpose: a prop passed down from a state that
  // was never declared.
  const broken = `
    const Card = ({ closePlan }) => <Text>{closePlan ? 'x' : 'y'}</Text>;
    const App = () => {
      const [pending, setPending] = useState(null);
      return <Card closePlan={closePlan} onAsk={setPending} />;
    };
  `;
  const names = unbound(broken).map((f) => f.name);
  assert.deepEqual(names, ['closePlan']);
});
