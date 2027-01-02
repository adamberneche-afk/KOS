#!/usr/bin/env node
'use strict';
// What lets GitHub's code scan (CodeQL, .github/workflows/codeql.yml) read
// every code file, and the check that it did.
//
//   node tools/code-scan/scan.js prepare            which pages need it (writes nothing)
//   node tools/code-scan/scan.js prepare --write    in the scan's own checkout, before the scan
//   node tools/code-scan/scan.js check <results>    after the scan: every code file was read
//
// prepare: an Apps Script page keeps its tags (<?!= x ?>) inside its scripts
// until it is served, and the scan drops a whole script it can't parse. Each
// tag becomes a name of the same length (_____), so the script parses and
// every line and column is still the real page's. --write changes files, so
// it runs only on GitHub.
//
// check: the results (SARIF) name each file the scan read and each it could
// not parse. A code file in neither list, or in the second, fails the job:
// a new kind of file, or a page the scan can't parse, never goes unread
// unnoticed. It prints file names and parser messages only, never a finding.

const fs = require('fs');
const path = require('path');
const { ROOT, trackedFiles } = require('../lib/repo.js');

const CODE = /\.(js|mjs|cjs|jsx|ts|tsx|gs|html?)$/;

// Not scanned, as codeql.yml's paths-ignore says (a test keeps the two the
// same): build scratch, installed packages, code nothing runs any more, and
// the pieces of LeaderHub's page, each half a script; the page built from
// them, student-leader-hub.html, is scanned whole.
const IGNORED = ['cas-ccps/.clasp-build/**', '**/node_modules/**', 'archive/**', 'leader-hub/src/**'];
// 'dir/**' is that folder at the top; '**/dir/**' is one anywhere.
const ignored = (file) => IGNORED.some((glob) => {
  const anywhere = glob.startsWith('**/');
  const dir = glob.slice(anywhere ? 3 : 0, -2); // with its closing slash
  return file.startsWith(dir) || (anywhere && file.includes('/' + dir));
});

const READ_ID = 'js/diagnostics/successfully-extracted-files';
const ERROR_ID = 'js/diagnostics/extraction-errors';

const scanned = (file) => CODE.test(file) && !ignored(file);

// The page with each Apps Script tag as a name of the same length; line
// breaks inside a tag stay.
function readable(html) {
  return html.replace(/<\?[\s\S]*?\?>/g, (tag) => tag.replace(/[^\r\n]/g, '_'));
}

// The pages under root whose text readable() changes; written when asked.
function prepare(root, files, write) {
  const changed = [];
  files.filter((f) => /\.html?$/.test(f) && scanned(f)).forEach((f) => {
    const full = path.join(root, f);
    const html = fs.readFileSync(full, 'utf8');
    const out = readable(html);
    if (out === html) return;
    if (write) fs.writeFileSync(full, out);
    changed.push(f);
  });
  return changed;
}

// { read: Set of files, errors: [{ file, line, message }] } from the results.
function readResults(sarif) {
  const out = { read: new Set(), errors: [] };
  (sarif.runs || []).forEach((run) => (run.invocations || []).forEach((inv) =>
    (inv.toolExecutionNotifications || []).forEach((note) => {
      const id = note.descriptor && note.descriptor.id;
      if (id !== READ_ID && id !== ERROR_ID) return;
      (note.locations || []).forEach((l) => {
        const at = l.physicalLocation || {};
        const file = decodeURIComponent(String((at.artifactLocation || {}).uri || ''));
        if (!file) return;
        if (id === READ_ID) out.read.add(file);
        else out.errors.push({ file, line: (at.region || {}).startLine || 0, message: String((note.message || {}).text || '').split('\n')[0] });
      });
    })));
  return out;
}

// What the scan missed: [line], empty when it read every code file.
function problems(results, files) {
  if (!results.read.size) {
    return ['The results name no file the scan read (' + READ_ID + '), so nothing here shows what it read. ' +
      'If CodeQL changed how it reports that, update tools/code-scan/scan.js.'];
  }
  const want = files.filter(scanned);
  const unread = want.filter((f) => !results.read.has(f));
  const wanted = new Set(want);
  return unread.map((f) => f + ': the scan did not read it. A new kind of file goes in LGTM_INDEX_FILETYPES (codeql.yml).')
    .concat(results.errors.filter((e) => wanted.has(e.file))
      .map((e) => e.file + ':' + e.line + ': the scan could not parse it, so that script went unread. ' + e.message));
}

function sarifIn(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.sarif')).map((f) => path.join(dir, f));
}

function main(argv, env) {
  const [command, arg] = argv;
  if (command === 'prepare') {
    const write = arg === '--write';
    if (write && env.GITHUB_ACTIONS !== 'true') {
      console.error('prepare --write rewrites the pages in this checkout, so it runs only on GitHub. Nothing was changed.');
      return 2;
    }
    const pages = prepare(ROOT, trackedFiles(), write);
    console.log(pages.length + ' page(s) with Apps Script tags' + (write ? ' made readable for the scan' : '') + ':\n  ' + pages.join('\n  '));
    return 0;
  }
  if (command === 'check' && arg) {
    const files = trackedFiles();
    const found = fs.existsSync(arg) ? sarifIn(arg) : [];
    if (!found.length) { console.error('No results (.sarif) in ' + arg + '.'); return 1; }
    const results = { read: new Set(), errors: [] };
    found.map((f) => readResults(JSON.parse(fs.readFileSync(f, 'utf8')))).forEach((r) => {
      r.read.forEach((f) => results.read.add(f));
      results.errors.push(...r.errors);
    });
    const bad = problems(results, files);
    if (bad.length) { console.error(bad.length + ' problem(s):\n  ' + bad.join('\n  ')); return 1; }
    const kinds = {};
    files.filter(scanned).forEach((f) => { const k = path.extname(f); kinds[k] = (kinds[k] || 0) + 1; });
    console.log('The scan read every code file: ' + Object.keys(kinds).sort().map((k) => kinds[k] + ' ' + k).join(', ') + '.');
    return 0;
  }
  console.error('Usage: node tools/code-scan/scan.js prepare [--write] | check <results folder>');
  return 2;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2), process.env);

module.exports = { ignored, IGNORED, scanned, readable, prepare, readResults, problems, main, READ_ID, ERROR_ID };
