#!/usr/bin/env node
'use strict';
// Puts a recorded project's check*/report*/preview* functions through the run
// record (cas-ccps/scripts/00r_RunRecord.js): the public function becomes one
// line that hands its body, renamed <name>Recorded_ and otherwise unchanged,
// to runRecorded_().
//
//   node tools/run-record/wrap.js            convert every function not yet converted
//   node tools/run-record/wrap.js --check    list them; exit 1 if any
//   node tools/run-record/wrap.js --unwrap   undo it (to show a conversion changed nothing else)
//
// The projects and the exceptions are in run-record.json.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CONFIG = require('./run-record.json');
const PROJECT_MAP = require('../gas-lint/project-map.json');

// A function's first line: "function name(args) {", or the whole function on one line.
const HEADER = /^function ((?:check|report|preview)[A-Za-z0-9]*)\(([^)]*)\) \{( .* \})?$/;
const WRAPPED = /^function ((?:check|report|preview)[A-Za-z0-9]*)\(([^)]*)\) \{ return runRecorded_\("\1", \1Recorded_, this, arguments\); \}$/;

function wrapperLine(name, args) {
  return `function ${name}(${args}) { return runRecorded_("${name}", ${name}Recorded_, this, arguments); }`;
}

/** The files of the recorded projects, once each. */
function recordedFiles(config = CONFIG) {
  const files = new Set();
  for (const p of Object.keys(config.projects)) (PROJECT_MAP[p].files || []).forEach((f) => { if (/\.(js|gs)$/.test(f)) files.add(f); });
  return [...files].sort();
}

/** { text, names }: the file with each unconverted function converted. */
function wrap(text, except = CONFIG.except) {
  const names = [];
  const out = [];
  for (const line of text.split('\n')) {
    const m = WRAPPED.test(line) ? null : HEADER.exec(line);
    if (m && !except[m[1]]) {
      names.push(m[1]);
      out.push(wrapperLine(m[1], m[2]), `function ${m[1]}Recorded_(${m[2]}) {${m[3] || ''}`);
    } else {
      out.push(line);
    }
  }
  return { text: out.join('\n'), names };
}

/** The file with each conversion undone. */
function unwrap(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = WRAPPED.exec(lines[i]);
    const head = m && `function ${m[1]}Recorded_(${m[2]}) {`;
    if (m && (lines[i + 1] || '').startsWith(head)) {
      out.push(`function ${m[1]}(${m[2]}) {` + lines[i + 1].slice(head.length));
      i++;
    } else {
      out.push(lines[i]);
    }
  }
  return out.join('\n');
}

function main(argv) {
  const mode = argv[0] || '';
  if (mode && !['--check', '--unwrap'].includes(mode)) {
    console.log('usage: node tools/run-record/wrap.js [--check | --unwrap]');
    return 2;
  }
  const todo = [];
  for (const f of recordedFiles()) {
    const abs = path.join(ROOT, f);
    const text = fs.readFileSync(abs, 'utf8');
    if (mode === '--unwrap') {
      const back = unwrap(text);
      if (back !== text) { fs.writeFileSync(abs, back); console.log('unwrapped ' + f); }
      continue;
    }
    const r = wrap(text);
    if (!r.names.length) continue;
    r.names.forEach((n) => todo.push(f + ': ' + n));
    if (!mode) fs.writeFileSync(abs, r.text);
  }
  if (mode === '--unwrap') return 0;
  todo.forEach((t) => console.log((mode ? 'not recorded: ' : 'recorded: ') + t));
  console.log(todo.length + ' function(s) ' + (mode ? 'not recorded yet.' : 'converted.'));
  return mode && todo.length ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { wrap, unwrap, wrapperLine, recordedFiles, HEADER, WRAPPED };
