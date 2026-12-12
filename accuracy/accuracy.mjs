#!/usr/bin/env node
// Masoara detectorul real din repo pe setul etichetat din corpus.json.
// Rulare, din radacina repo-ului triage-radar:
//   node accuracy/accuracy.mjs
//   node accuracy/accuracy.mjs --corpus /alt/corpus.json --repo /alt/triage-radar
// Nu atinge reteaua. Scrie pairs.csv in directorul curent, cu toate perechile.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const repo = path.resolve(arg('repo', process.cwd()));
const corpusPath = path.resolve(arg('corpus', path.join(path.dirname(new URL(import.meta.url).pathname), 'corpus.json')));
const { clusterIssues, CLUSTER_THRESHOLD, STRONG_MERGE } = await import(pathToFileURL(path.join(repo, 'src/lib/clusters.js')).href);
const { similarPairs } = await import(pathToFileURL(path.join(repo, 'src/lib/similarity.js')).href);

const full = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
const sens = full.meta.sensitivity || {};
const drop = new Set(sens.belowThresholdDrop || []);
const prefix = sens.designOnlyPrefix || 'DESIGN-';

const subset = (corpus, keepIssues, label, meta) => {
  const keys = new Set(keepIssues.map((i) => i.key));
  return {
    meta: { ...corpus.meta, ...meta, name: label },
    issues: keepIssues,
    duplicatePairs: corpus.duplicatePairs.filter((p) => keys.has(p.a) && keys.has(p.b)),
  };
};
const corpora = [
  full,
  subset(full, full.issues.filter((i) => i.key.startsWith(prefix)), 'DESIGN only (real tickets)', { real_issues: full.meta.real_issues, synthetic_issues: 0 }),
  subset(full, full.issues.filter((i) => !drop.has(i.key)), 'Same set cut to below 50 tickets', { synthetic_issues: full.issues.filter((i) => !drop.has(i.key) && !i.key.startsWith(prefix)).length }),
];

const pct = (x) => (100 * x).toFixed(1) + '%';
const conf = (rs) => {
  const tp = rs.filter((r) => r.label && r.grouped).length, fp = rs.filter((r) => !r.label && r.grouped).length;
  const fn = rs.filter((r) => r.label && !r.grouped).length, tn = rs.filter((r) => !r.label && !r.grouped).length;
  const p = tp + fp ? tp / (tp + fp) : 0, rc = tp + fn ? tp / (tp + fn) : 0;
  return { tp, fp, fn, tn, precision: p, recall: rc, f1: p + rc ? (2 * p * rc) / (p + rc) : 0 };
};
const rowsOf = (corpus) => {
  const truth = new Map();
  for (const p of corpus.duplicatePairs) { const [a, b] = p.a < p.b ? [p.a, p.b] : [p.b, p.a]; truth.set(a + '|' + b, p); }
  const result = clusterIssues(corpus.issues);
  const groupOf = new Map();
  result.clusters.forEach((c, i) => c.members.forEach((m) => groupOf.set(m.key, i)));
  const { edges } = similarPairs(corpus.issues, { threshold: 0 });
  const scoreOf = new Map();
  for (const e of edges) {
    const a = corpus.issues[e.i].key, b = corpus.issues[e.j].key;
    scoreOf.set(a < b ? a + '|' + b : b + '|' + a, e.score);
  }
  const keys = corpus.issues.map((i) => i.key).sort();
  const rows = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = keys[i], b = keys[j], k = a + '|' + b;
    const t = truth.get(k);
    const g1 = groupOf.get(a), g2 = groupOf.get(b);
    rows.push({ a, b, label: t ? 1 : 0, category: t ? t.category : 'not-duplicate', certain: t ? t.certain : false, score: scoreOf.get(k) || 0, grouped: g1 !== undefined && g1 === g2 ? 1 : 0 });
  }
  return { corpus, rows };
};

console.log('Set: ' + full.meta.name);
console.log(`Tichete: ${full.issues.length} (${full.meta.real_issues} reale DESIGN, ${full.meta.synthetic_issues} sintetice) | perechi: ${(full.issues.length * (full.issues.length - 1)) / 2} | perechi duplicate etichetate: ${full.duplicatePairs.length}`);
console.log(`Praguri reale: ${CLUSTER_THRESHOLD * 100}% (cel mai apropiat reciproc) si ${STRONG_MERGE * 100}% (oricare doua)\n`);

const results = corpora.map(rowsOf);

console.log('Rezumat pe cele trei seturi (acelasi cod, aceleasi praguri):');
for (const { corpus, rows } of results) {
  const all = conf(rows), certain = conf(rows.filter((r) => !r.label || r.certain));
  console.log(`  ${corpus.meta.name} - ${corpus.issues.length} tichete, ${rows.length} perechi: precizie ${pct(all.precision)}, recall ${pct(all.recall)}, F1 ${pct(all.f1)}  (TP ${all.tp}, FP ${all.fp}, FN ${all.fn}, TN ${all.tn}); doar perechile certe: ${pct(certain.precision)} / ${pct(certain.recall)}`);
}

const { rows } = results[0];
console.log('\nPe categorii (setul complet):');
for (const cat of [...new Set(rows.filter((r) => r.label).map((r) => r.category))]) {
  const rs = rows.filter((r) => r.label && r.category === cat);
  const c = conf(rs);
  const scores = rs.map((r) => Math.round(r.score * 100)).sort((a, b) => a - b);
  console.log(`  ${cat.padEnd(10)} ${String(rs.length).padStart(2)} perechi, gasite ${String(c.tp).padStart(2)}, ratate ${String(c.fn).padStart(2)}  scoruri: ${scores.join(', ')}`);
}

console.log('\nPerechi grupate de detector care nu sunt duplicate (false):');
const fps = rows.filter((r) => !r.label && r.grouped);
if (!fps.length) console.log('  niciuna');
for (const r of fps) console.log(`  ${r.a} ~ ${r.b}  ${Math.round(r.score * 100)}%`);

console.log('\nSepararea scorurilor (setul complet):');
const pos = rows.filter((r) => r.label).map((r) => r.score * 100).sort((a, b) => a - b);
const neg = rows.filter((r) => !r.label).map((r) => r.score * 100).sort((a, b) => b - a);
const med = (v) => v[Math.floor(v.length / 2)];
console.log(`  duplicate: ${pos.length} perechi, minim ${pos[0].toFixed(0)}%, median ${med(pos).toFixed(0)}%, maxim ${pos[pos.length - 1].toFixed(0)}%`);
console.log(`  ne-duplicate: ${neg.length} perechi, maxim ${neg[0].toFixed(0)}%, median ${med(neg).toFixed(0)}%`);

console.log('\nDoar pragul de scor, fara regulile de grup (diagnostic):');
for (const t of [35, 40, 50, 55, 60, 65, 70, 75, 80]) {
  const tp = rows.filter((r) => r.label && r.score * 100 >= t).length;
  const fp = rows.filter((r) => !r.label && r.score * 100 >= t).length;
  const fn = rows.filter((r) => r.label && r.score * 100 < t).length;
  console.log(`  prag ${String(t).padStart(2)}%: TP ${String(tp).padStart(2)}  FP ${String(fp).padStart(2)}  FN ${String(fn).padStart(2)}  precizie ${pct(tp / (tp + fp || 1)).padStart(6)}  recall ${pct(tp / (tp + fn || 1)).padStart(6)}`);
}

const csv = ['a,b,label,category,certain,score_pct,grouped_by_detector',
  ...rows.slice().sort((x, y) => y.score - x.score).map((r) => `${r.a},${r.b},${r.label},${r.category},${r.certain},${Math.round(r.score * 100)},${r.grouped}`)].join('\n');
fs.writeFileSync('pairs.csv', csv + '\n');
console.log('\nScris pairs.csv (' + rows.length + ' perechi) in ' + process.cwd());
