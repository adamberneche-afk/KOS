#!/usr/bin/env node
'use strict';
// The runbook's trigger table (sprint 6.5, Resilience R1): every trigger the
// code installs, in every project of the project map, from the setup guide's
// scanner (tools/setup-guide/build.js scanTriggers), written between the
// markers in meta/RUNBOOK.md. Each row says whether the runbook's notes cover
// that handler (a "### " heading naming it in backticks).
//
//   node tools/runbook/build.js          rewrite the table
//   node tools/runbook/build.js --check  exit 1 if the table differs from the code, or a
//                                        handler has no note (gating since 2026-12-06,
//                                        once every handler had one)

const fs = require('fs');
const path = require('path');
const { loadProject, scanTriggers } = require('../setup-guide/build.js');
const { ROOT, projectMap } = require('../lib/repo.js');

const DOC = path.join(ROOT, 'meta', 'RUNBOOK.md');
const BEGIN = '<!-- runbook:triggers begin (node tools/runbook/build.js) -->';
const END = '<!-- runbook:triggers end -->';

/** [{ project, handler, schedule, installers: [..], files: [..] }], one per project, handler and schedule. */
function triggers() {
  const out = new Map();
  Object.entries(projectMap()).forEach(([name, p]) => {
    if (!p.files) return;
    const project = loadProject(p.files.filter((f) => /\.(js|gs)$/.test(f)), (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    scanTriggers(project).triggers.forEach((t) => {
      const key = name + '|' + t.handler + '|' + t.schedule;
      const row = out.get(key) || { project: name, handler: t.handler, schedule: t.schedule, installers: [], files: [] };
      if (!row.installers.includes(t.installer)) row.installers.push(t.installer);
      if (!row.files.includes(t.file)) row.files.push(t.file);
      out.set(key, row);
    });
  });
  return [...out.values()].sort((a, b) => a.project.localeCompare(b.project) || a.handler.localeCompare(b.handler) ||
    a.schedule.localeCompare(b.schedule));
}

/** The handlers the notes cover: every `name` in a "### " heading. */
function noted(doc) {
  const names = new Set();
  doc.split('\n').filter((l) => l.startsWith('### ')).forEach((l) => {
    (l.match(/`([A-Za-z_$][\w$]*)`/g) || []).forEach((m) => names.add(m.slice(1, -1)));
  });
  return names;
}

function table(rows, notes) {
  const lines = [BEGIN, ''];
  let project = '';
  rows.forEach((r) => {
    if (r.project !== project) {
      if (project) lines.push('');
      project = r.project;
      lines.push('**' + project + '**', '', '| Handler | Schedule | Installed by | Notes |', '|---|---|---|---|');
    }
    lines.push('| `' + r.handler + '` | ' + r.schedule + ' | ' + r.installers.map((i) => '`' + i + '()`').join(', ') +
      ' (' + r.files.join(', ') + ') | ' + (notes.has(r.handler) ? 'yes' : '—') + ' |');
  });
  lines.push('', END);
  return lines.join('\n');
}

function render(doc) {
  const a = doc.indexOf(BEGIN);
  const b = doc.indexOf(END);
  if (a === -1 || b === -1) throw new Error('meta/RUNBOOK.md has no trigger-table markers');
  return doc.slice(0, a) + table(triggers(), noted(doc)) + doc.slice(b + END.length);
}

function main(argv) {
  const doc = fs.readFileSync(DOC, 'utf8');
  const next = render(doc);
  const missing = [...new Set(triggers().map((r) => r.handler))].filter((h) => !noted(doc).has(h)).sort();
  if (argv.includes('--check')) {
    if (next !== doc) {
      console.error('meta/RUNBOOK.md\'s trigger table is out of date: run node tools/runbook/build.js');
      return 1;
    }
    if (missing.length) {
      console.error('meta/RUNBOOK.md has no note for: ' + missing.join(', ') + '. Add a "### `handler`" note.');
      return 1;
    }
    console.log('runbook: the trigger table matches the code, and every handler has a note.');
    return 0;
  }
  fs.writeFileSync(DOC, next);
  console.log('Wrote meta/RUNBOOK.md\'s trigger table; ' + missing.length + ' handler(s) without notes.');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { triggers, noted, table, render, BEGIN, END };
