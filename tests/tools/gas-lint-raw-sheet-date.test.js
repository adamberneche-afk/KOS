'use strict';
// gas-lint's raw-sheet-date check (SPRINTS_2027-01 B.10): a new
// new Date(<cell>) fails unless raw-sheet-date-allow.json lists it with who
// writes the cell, and an entry that no longer matches fails too. The repo's
// own list matches the code exactly. Synthetic sources only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { findRawSheetDates, evaluateRawSheetDates, stripCommentsAndStrings } = require('../../tools/gas-lint/check.js');

const f = (path, src) => ({ path, stripped: stripCommentsAndStrings(src) });

test('a cell read is found; a date built from parts, now, a string or a field is not', () => {
  const src = [
    'const a = new Date(r[0]).getTime();',
    'const b = new Date(data[i][LEDGER.TIMESTAMP]);',
    'const c = new Date( rows [ i ] [ 2 ] );',
    'const d = new Date(p[0], p[1] - 1, p[2]);',
    'const e = new Date();',
    'const g = new Date("2026-12-05");',
    'const h = new Date(r[0].at);',
    'const k = new Date(ms);',
    '// new Date(r[9]) in a comment',
  ].join('\n');
  assert.deepEqual(findRawSheetDates(stripCommentsAndStrings(src)).map((x) => [x.expr, x.line]),
    [['r[0]', 1], ['data[i][LEDGER.TIMESTAMP]', 2], ['rows[i][2]', 3]]);
});

test('unlisted or one more than listed fails; a listed read passes; a stale entry fails', () => {
  const files = [f('a.js', 'new Date(r[0]); new Date(r[0]); new Date(r[1]);')];
  const allow = { 'a.js': { 'r[0]': { count: 1, why: 'x' }, 'r[9]': { count: 1, why: 'y' } }, 'gone.js': { 'r[0]': { count: 1, why: 'z' } } };
  const r = evaluateRawSheetDates(files, allow);
  assert.deepEqual(r.unlisted.map((u) => [u.file, u.expr, u.found, u.allowed]), [['a.js', 'r[0]', 2, 1], ['a.js', 'r[1]', 1, 0]]);
  assert.deepEqual(r.stale.map((s) => [s.file, s.expr, s.found]), [['a.js', 'r[9]', 0], ['gone.js', 'r[0]', 0]]);
  assert.deepEqual(evaluateRawSheetDates(files, { 'a.js': { 'r[0]': { count: 2, why: 'x' }, 'r[1]': { count: 1, why: 'y' } } }),
    { unlisted: [], stale: [] });
});

test('every entry in the repo\'s list says who writes the cell', () => {
  const allow = require('../../tools/gas-lint/raw-sheet-date-allow.json');
  for (const [file, listed] of Object.entries(allow)) {
    if (file.startsWith('_')) continue;
    for (const [expr, e] of Object.entries(listed)) {
      assert.ok(e.count >= 1 && String(e.why).length > 15, file + ' ' + expr);
    }
  }
});
