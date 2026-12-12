#!/usr/bin/env node
'use strict';
// operator-queue — the operator's queue as data (QoL lane Q1). One table,
// meta/OPERATOR_QUEUE.json, one row per step; this checks it and writes it
// into the newest handoff, between the operator-queue BEGIN and END lines,
// so the handoff's queue is never a second copy kept by hand. The daily
// primer reads the same JSON from Drive (kos-personal 38_OperatorQueue).
//
//   node tools/operator-queue/build.js            write the handoff's block
//   node tools/operator-queue/build.js --check    exit 1 if a row is bad or the block is stale
//   node tools/operator-queue/build.js --out <dir>  also copy the JSON there (a Drive-synced folder)
//
// The block carries no dates relative to today, so it is the same whenever
// it is built; overdue and due-today are the primer's, which knows the date.
// Done marks live in the table (`done`), set in a PR when the operator
// reports a step done.

const fs = require('fs');
const path = require('path');
const { ROOT, projectMap } = require('../lib/repo.js');
const { resolveOutDir } = require('../notebook-codebase/build.js');

const QUEUE = path.join(ROOT, 'meta', 'OPERATOR_QUEUE.json');
const QUEUE_NAME = 'OPERATOR_QUEUE.json';
const BEGIN = '<!-- operator-queue BEGIN: written by node tools/operator-queue/build.js from meta/OPERATOR_QUEUE.json; edit the JSON, not this -->';
const END = '<!-- operator-queue END -->';

const FIELDS = ['id', 'title', 'project', 'file', 'function', 'due', 'after', 'kind', 'note', 'done'];
const KINDS = ['run', 'paste', 'decide', 'manual'];
// A project with code maps to its gas-lint project; the rest are places
// where a step happens with no function to check.
const CODE_PROJECTS = {
  'Central Ledger': 'cas-ccps:central-ledger',
  'Family Mail Sentinel': 'cas-ccps:family-sentinel',
  'kos-personal': 'kos-personal',
  'LeaderHub': 'leader-hub:app',
};
const OTHER_PROJECTS = ['Repo', 'Drive', 'Gemini', 'Claude Project'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function readQueue(file) {
  return JSON.parse(fs.readFileSync(file || QUEUE, 'utf8'));
}

// Every problem in the queue, each naming its row. `map` is the gas-lint
// project map; `root` where its files are read from.
function validate(queue, opts) {
  const o = opts || {};
  const map = o.map || projectMap();
  const root = o.root || ROOT;
  const errors = [];
  if (!queue || !Array.isArray(queue.rows)) return ['the queue has no "rows" array'];
  const ids = new Set();
  const sources = {};
  const projectFiles = (key) => (map[key] && map[key].files) || [];
  const sourceOf = (rel) => {
    if (!(rel in sources)) sources[rel] = fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : '';
    return sources[rel];
  };
  queue.rows.forEach((row, i) => {
    const name = row && row.id ? row.id : 'row ' + (i + 1);
    const err = (msg) => errors.push(name + ': ' + msg);
    if (!row || typeof row !== 'object') return err('not an object');
    FIELDS.forEach((f) => { if (!(f in row)) err('missing field "' + f + '"'); });
    Object.keys(row).forEach((f) => { if (FIELDS.indexOf(f) < 0) err('unknown field "' + f + '"'); });
    if (typeof row.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.id)) err('id must be lower-case words joined by hyphens');
    else if (ids.has(row.id)) err('id used twice');
    else ids.add(row.id);
    if (typeof row.title !== 'string' || !row.title.trim()) err('no title');
    if (KINDS.indexOf(row.kind) < 0) err('kind must be one of ' + KINDS.join(', '));
    if (row.due !== null && row.due !== undefined && !isDate(row.due)) err('due is not a yyyy-MM-dd date: ' + row.due);
    if (row.done !== null && row.done !== undefined && !isDate(row.done)) err('done is not a yyyy-MM-dd date: ' + row.done);
    if (row.note !== null && row.note !== undefined && typeof row.note !== 'string') err('note must be text or null');
    const key = CODE_PROJECTS[row.project];
    if (!key && OTHER_PROJECTS.indexOf(row.project) < 0) {
      err('project must be one of ' + Object.keys(CODE_PROJECTS).concat(OTHER_PROJECTS).join(', '));
      return;
    }
    const files = key ? projectFiles(key) : [];
    if (row.file !== null && row.file !== undefined) {
      if (!key) err('file "' + row.file + '" given for a project with no code');
      else if (!files.some((f) => path.basename(f).replace(/\.(js|gs|html)$/, '') === row.file)) err('file "' + row.file + '" is not deployed in ' + row.project);
    }
    if (row.function !== null && row.function !== undefined) {
      if (!key) { err('function "' + row.function + '" given for a project with no code'); return; }
      const decl = new RegExp('^\\s*function\\s+' + String(row.function).replace(/[^\w$]/g, '') + '\\s*\\(', 'm');
      const where = row.file ? files.filter((f) => path.basename(f).replace(/\.(js|gs|html)$/, '') === row.file) : files;
      if (!where.some((f) => decl.test(sourceOf(f)))) err('function ' + row.function + '() is not defined in ' + (row.file || row.project));
      if (/_$/.test(row.function)) err('function ' + row.function + '() ends in _, so the editor cannot run it');
    }
  });
  queue.rows.forEach((row) => {
    if (row && row.after !== null && row.after !== undefined && !ids.has(row.after)) errors.push(row.id + ': after names no row: ' + row.after);
    if (row && row.after === row.id) errors.push(row.id + ': after names itself');
  });
  return errors;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dayLabel(s) {
  const d = new Date(s + 'T00:00:00Z');
  return DAYS[d.getUTCDay()] + ' ' + s.slice(5);
}
const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');

// Open rows by due date (undated last), then by their order in the file;
// done rows after, newest first.
function sortedOpen(rows) {
  return rows.map((r, i) => ({ r, i })).filter((x) => !x.r.done)
    .sort((a, b) => {
      const da = a.r.due || '9999', db = b.r.due || '9999';
      return da < db ? -1 : da > db ? 1 : a.i - b.i;
    }).map((x) => x.r);
}

// The handoff's block: BEGIN, a count line, the open table, the done list, END.
function render(queue) {
  const rows = queue.rows;
  const byId = {};
  rows.forEach((r) => { byId[r.id] = r; });
  const open = sortedOpen(rows);
  const done = rows.filter((r) => r.done).sort((a, b) => (a.done < b.done ? 1 : a.done > b.done ? -1 : 0));
  const dated = open.filter((r) => r.due).length;
  const lines = [BEGIN, ''];
  lines.push('Open: ' + open.length + ' (' + dated + ' dated, ' + (open.length - dated) + ' undated). Done: ' + done.length + '. ' +
    'Overdue and due today are in the daily primer, which knows the date.');
  lines.push('');
  lines.push('| Due | Step | Run | Where | After |');
  lines.push('|---|---|---|---|---|');
  open.forEach((r) => {
    const step = '**' + cell(r.title) + '**' + (r.kind === 'paste' ? ' (paste the output)' : r.kind === 'decide' ? ' (a decision)' : '') +
      (r.note ? ' ' + cell(r.note) : '') + ' `' + r.id + '`';
    const run = r.function ? '`' + r.function + '()`' : '—';
    const where = r.project + (r.file ? ', `' + r.file + '`' : '');
    const after = r.after ? '`' + r.after + '`' + (byId[r.after] && byId[r.after].done ? ' (done)' : '') : '—';
    lines.push('| ' + (r.due ? dayLabel(r.due) : '—') + ' | ' + step + ' | ' + run + ' | ' + where + ' | ' + after + ' |');
  });
  if (done.length) {
    lines.push('');
    lines.push('Done:');
    done.forEach((r) => lines.push('- ' + r.done + ': ' + r.title + ' `' + r.id + '`'));
  }
  lines.push('', END);
  return lines.join('\n');
}

// The newest meta/HANDOFF_<date>.md, by name.
function newestHandoff(root) {
  const dir = path.join(root || ROOT, 'meta');
  const names = fs.readdirSync(dir).filter((n) => /^HANDOFF_\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort();
  if (!names.length) throw new Error('no meta/HANDOFF_<date>.md');
  return path.join(dir, names[names.length - 1]);
}

// The handoff's text with its block replaced, or an error when it lacks
// exactly one BEGIN/END pair (putting the two lines in a new handoff is the
// one manual step).
function withBlock(text, block) {
  const a = text.indexOf(BEGIN), b = text.indexOf(END);
  if (a < 0 || b < a || text.indexOf(BEGIN, a + 1) >= 0 || text.indexOf(END, b + 1) >= 0) {
    throw new Error('needs exactly one operator-queue BEGIN/END pair:\n' + BEGIN + '\n' + END);
  }
  return text.slice(0, a) + block + text.slice(b + END.length);
}

function main(argv) {
  const args = argv || process.argv;
  const check = args.includes('--check');
  const queue = readQueue();
  const errors = validate(queue);
  if (errors.length) {
    console.error('meta/OPERATOR_QUEUE.json has ' + errors.length + ' problem(s):\n  ' + errors.join('\n  '));
    return 1;
  }
  const handoff = newestHandoff();
  const rel = path.relative(ROOT, handoff).split(path.sep).join('/');
  let next;
  try {
    const text = fs.readFileSync(handoff, 'utf8');
    next = withBlock(text, render(queue));
    if (check) {
      if (next !== text) {
        console.error(rel + "'s operator queue differs from meta/OPERATOR_QUEUE.json. Run node tools/operator-queue/build.js");
        return 1;
      }
      console.log('operator queue: ' + queue.rows.length + ' rows, ' + rel + ' current.');
      return 0;
    }
    if (next !== text) fs.writeFileSync(handoff, next);
    console.log((next !== text ? 'Updated ' : 'Already current: ') + rel);
  } catch (e) {
    console.error(rel + ': ' + e.message);
    return 1;
  }
  const outDir = resolveOutDir(null, args);
  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, QUEUE_NAME), fs.readFileSync(QUEUE, 'utf8'));
    console.log('Wrote ' + path.join(outDir, QUEUE_NAME));
  }
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { validate, render, withBlock, newestHandoff, readQueue, isDate, sortedOpen, BEGIN, END, KINDS, QUEUE, QUEUE_NAME, main };
