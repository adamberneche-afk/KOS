#!/usr/bin/env node
'use strict';
// Writes meta/STATE.md: one short page of where the repo stands, generated
// from files in the repo so it can't drift from them. It holds only what
// those files say, never what depends on today's date (what is due or
// overdue is the daily primer's and the weekly review's), so it goes stale
// only when a source changes, and --check (run by its test) says so.
//
// Sections, each from one source, parsed by its headings: a missing heading
// or table gives "source not found: <what>", never an empty section.
//   - where to start: the newest handoff, the plans and the sprint plans
//     (meta/, by the dates in their names; notebook-context's datedFiles)
//   - waiting on the operator: meta/OPERATOR_QUEUE.json's open rows,
//     counted, with the decisions named and those on hold apart
//   - the pilot's documents: meta/PILOT_DOCUMENT_REGISTER.md's State
//     column, counted by the register's own status words
//   - near their limits: gas-lint's size budgets (held files; unlisted ones
//     within 5% of a budget, named without their sizes)
//
//   node tools/state-page/build.js           write meta/STATE.md
//   node tools/state-page/build.js --check   fail if it is stale

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = 'meta/STATE.md';
const NEAR = 0.95;
const TITLE = '# Where the repo stands';

// The register's status words (its "Status words" paragraph), first match wins.
const REGISTER_STATES = [
  ['in the repo', /^In repo\b/i],
  ['generated', /^Generated\b/i],
  ['draft', /^Draft\b/i],
  ['to write', /^To write\b/i],
  ['the division\'s', /^(Division|Awaiting the division)\b/i],
];

const notFound = (what) => '- source not found: ' + what;

function whereToStart(metaDir) {
  const { datedFiles } = require('../notebook-context/build.js');
  let d;
  try { d = datedFiles(metaDir); } catch (e) { return [notFound('meta/HANDOFF_<date>.md or meta/PLAN_<month>.md')]; }
  const link = (p) => '[`' + path.basename(p) + '`](./' + path.basename(p) + ')';
  return [
    '- The newest handoff: ' + link(d.handoff) + '. Start there; where it and a README disagree, the code wins.',
    '- Plans, newest first: ' + d.plans.map(link).join(', ') + '.',
    '- Sprint plans: ' + (d.sprints.length ? d.sprints.map(link).join(', ') : 'none') + '.',
  ];
}

// What an open step waits on, following `after` through the steps still open:
// 'push' (a "push" row, or push-<numbers>), 'step', or '' (nothing left).
function waitsOn(row, rows) {
  let on = '';
  const seen = new Set();
  for (let id = row.after; id && !seen.has(id);) {
    seen.add(id);
    const next = rows.find((r) => r.id === id);
    if (next && next.done) break;
    if (/^push(-\d+)*$/.test(id)) return 'push';
    on = 'step';
    id = next && next.after;
  }
  return on;
}

function waitingOnOperator(queue) {
  if (!queue || !Array.isArray(queue.rows)) return [notFound('meta/OPERATOR_QUEUE.json "rows"')];
  const all = queue.rows.filter((r) => !r.done);
  const open = all.filter((r) => !r.hold);
  const n = (f) => open.filter(f).length;
  const kinds = ['run', 'record', 'paste', 'manual', 'decide'].map((k) => k + ' ' + n((r) => r.kind === k)).join(', ');
  const out = [
    '- ' + open.length + ' open steps (' + kinds + '): ' + n((r) => waitsOn(r, queue.rows) === 'push') + ' wait on a push, ' +
      n((r) => waitsOn(r, queue.rows) === 'step') + ' on another step, ' + n((r) => !waitsOn(r, queue.rows)) + ' on nothing. ' +
      'Each step, by batch, is in [`QUEUE.md`](./QUEUE.md), which starts with the batch the operator is on.',
  ];
  const decide = open.filter((r) => r.kind === 'decide');
  if (decide.length) {
    out.push('- The decisions waiting (the handoff\'s "Decisions waiting on the operator" is written from the same rows):');
    decide.forEach((r) => out.push('  - ' + r.title + ' (`' + r.id + '`)'));
  }
  const held = all.filter((r) => r.hold);
  if (held.length) out.push('- On hold, with no date: ' + held.map((r) => r.title + ' (`' + r.id + '`)').join('; ') + '.');
  return out;
}

// [{ id, state }] from every table whose header has "#" and "State".
function registerRows(text) {
  const rows = [];
  let col = -1;
  for (const line of String(text).split('\n')) {
    if (!line.startsWith('|')) { col = -1; continue; }
    const cells = line.split('|').map((c) => c.trim());
    if (cells[1] === '#') { col = cells.indexOf('State'); continue; }
    if (col > 0 && /^[A-Z]\d+$/.test(cells[1])) rows.push({ id: cells[1], state: cells[col] });
  }
  return rows;
}

function pilotDocuments(text) {
  if (text === null) return [notFound('meta/PILOT_DOCUMENT_REGISTER.md')];
  const rows = registerRows(text);
  if (!rows.length) return [notFound('a table with "#" and "State" columns in meta/PILOT_DOCUMENT_REGISTER.md')];
  const groups = new Map(REGISTER_STATES.map(([name]) => [name, []]));
  const other = [];
  for (const r of rows) {
    const hit = REGISTER_STATES.find(([, re]) => re.test(r.state));
    (hit ? groups.get(hit[0]) : other).push(r.id);
  }
  const out = ['- ' + rows.length + ' documents in [`PILOT_DOCUMENT_REGISTER.md`](./PILOT_DOCUMENT_REGISTER.md):'];
  for (const [name, ids] of groups) if (ids.length) out.push('  - ' + name + ', ' + ids.length + ': ' + ids.join(', '));
  if (other.length) out.push('  - a state not among the register\'s status words, ' + other.length + ': ' + other.join(', '));
  return out;
}

// files: [{ path, text }] as gas-lint measures them; budgets: size-budgets.json.
function nearLimits(files, budgets) {
  if (!budgets || !budgets.budgets) return [notFound('tools/gas-lint/size-budgets.json "budgets"')];
  const { sizeOverages } = require('../gas-lint/check.js');
  const listed = Object.keys(budgets.over || {}).filter((k) => !k.startsWith('_'));
  const b = budgets.budgets;
  const lower = { file: Math.floor(b.file * NEAR), literal: Math.floor(b.literal * NEAR), readme: Math.floor(b.readme * NEAR) };
  const near = sizeOverages(files, lower).filter((o) => !listed.includes(o.key) && o.lines <= b[o.kind])
    .map((o) => '`' + o.key.replace('#literal', '') + '`' + (o.kind === 'literal' ? ' (a literal)' : ''));
  const count = (re) => listed.filter((k) => re.test(k)).length;
  return [
    '- Held at their size and not allowed to grow ([`size-budgets.json`](../tools/gas-lint/size-budgets.json)): ' +
      count(/^(?!.*#literal)(?!.*README\.md$)/) + ' files, ' + count(/#literal$/) + ' string literals, ' + count(/README\.md$/) + ' READMEs.',
    '- Within 5% of a budget (' + b.file + ' lines a file, ' + b.literal + ' a literal, ' + b.readme + ' a README), not yet held: ' +
      (near.length ? near.sort().join(', ') : 'none') + '.',
  ];
}

function readOrNull(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; }
}

// The page. opts: { root, files } (files: gas-lint's measured files, for a
// fixture; read from the repo by default).
function build(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const meta = path.join(root, 'meta');
  let queue = null;
  try { queue = JSON.parse(fs.readFileSync(path.join(meta, 'OPERATOR_QUEUE.json'), 'utf8')); } catch (e) { queue = null; }
  let budgets = null;
  try { budgets = JSON.parse(fs.readFileSync(path.join(root, 'tools/gas-lint/size-budgets.json'), 'utf8')); } catch (e) { budgets = null; }
  const files = o.files || require('../gas-lint/check.js').sizeBudgetFiles();
  return [
    TITLE,
    '',
    'GENERATED by `tools/state-page/build.js` from the files each section names; a hand edit is overwritten.',
    'It holds only what those files say, nothing that depends on the date: what is due or overdue',
    'is in the daily primer and the weekly review, and what the running system does is in the handoff.',
    '',
    '## Where to start',
    '',
    ...whereToStart(meta),
    '',
    '## Waiting on the operator',
    '',
    ...waitingOnOperator(queue),
    '',
    '## The pilot\'s documents',
    '',
    ...pilotDocuments(readOrNull(path.join(meta, 'PILOT_DOCUMENT_REGISTER.md'))),
    '',
    '## Near their limits',
    '',
    ...nearLimits(files, budgets),
    '',
  ].join('\n');
}

function main(argv) {
  const check = argv.includes('--check');
  const text = build();
  const file = path.join(ROOT, OUT);
  const old = readOrNull(file);
  if (check) {
    if (old === text) { console.log(OUT + ' is current.'); return 0; }
    console.log(OUT + ' is stale: run node tools/state-page/build.js');
    return 1;
  }
  if (old !== text) fs.writeFileSync(file, text);
  console.log((old === text ? 'Unchanged: ' : 'Wrote ') + OUT + ' (' + text.split('\n').length + ' lines).');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { build, registerRows, pilotDocuments, waitingOnOperator, nearLimits, whereToStart, OUT };
