#!/usr/bin/env node
'use strict';
// operator-queue — the operator's queue as data (QoL lane Q1). One table,
// meta/OPERATOR_QUEUE.json, one row per step; this checks it and writes it
// into the newest handoff, between the operator-queue BEGIN and END lines,
// so the handoff's queue is never a second copy kept by hand. Its open
// `decide` rows also become the handoff's "Decisions waiting on the
// operator" list, between the operator-queue-decisions lines; a row with
// "hold": true (a paused decision with no date) goes on its On hold line,
// not in the queue table or the primer. It also writes
// the rows into kos-personal/38b_OperatorQueueData.gs for the daily primer
// (38_OperatorQueue): Apps Script can't read the repo, so the queue travels as
// generated code and reaches the primer with kos-personal's next push.
//
//   node tools/operator-queue/build.js            write the handoff's block and 38b
//   node tools/operator-queue/build.js --check    exit 1 if a row is bad or either is stale
//
// The block carries no dates relative to today, so it is the same whenever
// it is built; overdue and due-today are the primer's, which knows the date.
// Done marks live in the table (`done`), set in a PR when the operator
// reports a step done.

const fs = require('fs');
const path = require('path');
const { ROOT, projectMap } = require('../lib/repo.js');

const QUEUE = path.join(ROOT, 'meta', 'OPERATOR_QUEUE.json');
const DATA_FILE = path.join(ROOT, 'kos-personal', '38b_OperatorQueueData.gs');
const BEGIN = '<!-- operator-queue BEGIN: written by node tools/operator-queue/build.js from meta/OPERATOR_QUEUE.json; edit the JSON, not this -->';
const END = '<!-- operator-queue END -->';
const DEC_BEGIN = '<!-- operator-queue-decisions BEGIN: written by node tools/operator-queue/build.js from the decide rows in meta/OPERATOR_QUEUE.json -->';
const DEC_END = '<!-- operator-queue-decisions END -->';

const FIELDS = ['id', 'title', 'project', 'file', 'function', 'due', 'after', 'kind', 'note', 'done'];
const OPTIONAL = ['hold'];   // true: a paused decision with no date
const KINDS = ['run', 'record', 'paste', 'decide', 'manual'];
// A function whose output reaches the run results Doc (tools/run-record).
const { WRAPPED: RECORDED_LINE } = require('../run-record/wrap.js');
// A project with code maps to its gas-lint project; the rest are places
// where a step happens with no function to check.
const CODE_PROJECTS = {
  'Central Ledger': 'cas-ccps:central-ledger',
  'Family Mail Sentinel': 'cas-ccps:family-sentinel',
  'Teacher Dashboard': 'cas-ccps:teacher-dashboard',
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
    Object.keys(row).forEach((f) => { if (FIELDS.indexOf(f) < 0 && OPTIONAL.indexOf(f) < 0) err('unknown field "' + f + '"'); });
    if ('hold' in row && (row.hold !== true || row.kind !== 'decide')) err('hold is only "true", on a decide row');
    if (row.hold && row.due) err('a row on hold has no due date');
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
      const recorded = where.some((f) => sourceOf(f).split('\n').some((l) => { const m = RECORDED_LINE.exec(l); return m && m[1] === row.function; }));
      if (row.kind === 'record' && !recorded) err('kind record, but ' + row.function + '() does not reach the run results Doc: make it paste');
      if (row.kind === 'paste' && recorded && !row.done) err(row.function + '() reaches the run results Doc: make the row record, not paste');
    } else if (row.kind === 'record') {
      err('kind record needs a function');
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
// rows on hold are left out.
function sortedOpen(rows) {
  return rows.map((r, i) => ({ r, i })).filter((x) => !x.r.done && !x.r.hold)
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
  const held = rows.filter((r) => r.hold && !r.done).length;
  const lines = [BEGIN, ''];
  lines.push('Open: ' + open.length + ' (' + dated + ' dated, ' + (open.length - dated) + ' undated). Done: ' + done.length + '. ' +
    (held ? 'On hold: ' + held + ' (under Decisions waiting). ' : '') +
    'Overdue and due today are in the daily primer, which knows the date.');
  lines.push('');
  lines.push('| Due | Step | Run | Where | After |');
  lines.push('|---|---|---|---|---|');
  open.forEach((r) => {
    const step = '**' + cell(r.title) + '**' + (r.kind === 'paste' ? ' (paste the output)' : r.kind === 'record' ? ' (the output goes to the run results Doc)' : r.kind === 'decide' ? ' (a decision)' : '') +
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

// The handoff's "Decisions waiting on the operator" list: each open decide
// row with its note, then one On hold line.
function renderDecisions(queue) {
  const open = queue.rows.filter((r) => r.kind === 'decide' && !r.done);
  const lines = [DEC_BEGIN, ''];
  open.filter((r) => !r.hold).forEach((r) => lines.push('- **' + r.title + '**' + (r.note ? ' ' + r.note : '') + ' `' + r.id + '`'));
  const held = open.filter((r) => r.hold);
  if (held.length) lines.push('- On hold (no date; not a question for the week): ' + held.map((r) => r.title + ' `' + r.id + '`').join('; ') + '.');
  if (!open.length) lines.push('- None.');
  lines.push('', DEC_END);
  return lines.join('\n');
}

// kos-personal/38b_OperatorQueueData.gs: the rows as one constant, for the
// primer. Only the fields the primer reads; no date, so it is the same
// whenever it is built.
function renderData(queue) {
  const rows = queue.rows.filter((r) => !r.hold).map((r) => ({ id: r.id, title: r.title, function: r.function, due: r.due, done: r.done }));
  return [
    '// ================================================================',
    '// 38b_OperatorQueueData.gs — KOS v8.0',
    '// BOUND TO: kos-personal (main flat-folder project)',
    '// GENERATED by tools/operator-queue/build.js from meta/OPERATOR_QUEUE.json.',
    '// Do not edit: change the JSON in a PR, then rerun.',
    '//',
    "// PURPOSE: The operator's queue for the daily primer's line (38_OperatorQueue.gs).",
    '// ================================================================',
    '',
    'const OPERATOR_QUEUE_ROWS = ' + JSON.stringify(rows, null, 2) + ';',
    '',
  ].join('\n');
}

// The newest meta/HANDOFF_<date>.md, by name.
function newestHandoff(root) {
  const dir = path.join(root || ROOT, 'meta');
  const names = fs.readdirSync(dir).filter((n) => /^HANDOFF_\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort();
  if (!names.length) throw new Error('no meta/HANDOFF_<date>.md');
  return path.join(dir, names[names.length - 1]);
}

// The handoff's text with its block replaced, or an error when it lacks
// exactly one BEGIN/END pair (putting the lines in a new handoff is the one
// manual step). begin/end: the queue's pair by default.
function withBlock(text, block, begin, end) {
  const open = begin || BEGIN, close = end || END;
  const a = text.indexOf(open), b = text.indexOf(close);
  if (a < 0 || b < a || text.indexOf(open, a + 1) >= 0 || text.indexOf(close, b + 1) >= 0) {
    throw new Error('needs exactly one pair of these lines:\n' + open + '\n' + close);
  }
  return text.slice(0, a) + block + text.slice(b + close.length);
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
  const targets = [];
  try {
    const text = fs.readFileSync(handoff, 'utf8');
    targets.push({ file: handoff, text, next: withBlock(withBlock(text, render(queue)), renderDecisions(queue), DEC_BEGIN, DEC_END) });
  } catch (e) {
    console.error(path.relative(ROOT, handoff) + ': ' + e.message);
    return 1;
  }
  const dataText = fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, 'utf8') : null;
  targets.push({ file: DATA_FILE, text: dataText, next: renderData(queue) });
  const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
  const stale = targets.filter((t) => t.next !== t.text);
  if (check) {
    if (stale.length) {
      console.error(stale.map((t) => rel(t.file)).join(', ') + ' differ from meta/OPERATOR_QUEUE.json. Run node tools/operator-queue/build.js');
      return 1;
    }
    console.log('operator queue: ' + queue.rows.length + ' rows; ' + targets.map((t) => rel(t.file)).join(' and ') + ' current.');
    return 0;
  }
  stale.forEach((t) => fs.writeFileSync(t.file, t.next));
  console.log(stale.length ? 'Updated ' + stale.map((t) => rel(t.file)).join(', ') : 'Already current.');
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { validate, render, renderData, renderDecisions, withBlock, DATA_FILE, newestHandoff, readQueue, isDate, sortedOpen, BEGIN, END, DEC_BEGIN, DEC_END, KINDS, QUEUE, main };
