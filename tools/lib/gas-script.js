'use strict';
// Runs a deployed cas-ccps script and returns the
// declarations named, so a Node tool can call the same code the Ledger runs
// rather than keep a copy (55d's lesson rules, phase 3 of
// meta/PLAN_COURSE_LIBRARY_2026-12.md). Only a script that calls no Apps
// Script service at load time can be run this way.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPTS = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');

// In Node's own realm (inside a function, so its declarations stay local), so
// the arrays and objects it returns are Node's: a test's deepStrictEqual on a
// built lesson compares like with like.
function runGasScript(file, names) {
  const src = '(function () {\n' + fs.readFileSync(path.join(SCRIPTS, file), 'utf8') +
    '\nreturn {' + names.map((n) => n + ': ' + n).join(', ') + '};\n})()';
  return vm.runInThisContext(src, { filename: file });
}

module.exports = { runGasScript, SCRIPTS };
