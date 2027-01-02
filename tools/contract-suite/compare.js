#!/usr/bin/env node
'use strict';
// Compares how Apps Script really behaves (live-results.json, from a run of
// ContractSuite.gs in a scratch project) with how the tests' copy of it
// behaves (tests/harness/gas-sandbox.js running the same file).
//
//   node tools/contract-suite/compare.js                      what differs
//   node tools/contract-suite/compare.js --record <log.txt> --ran <yyyy-mm-dd>
//                                                             save a pasted log
//   node tools/contract-suite/compare.js --sandbox            the copy's own lines
//
// live-results.json: { ranOn, results: { line: value }, explained: { line:
// { copySays, why } } }. A difference is fixed in the copy, or explained with
// what the copy says now and why it stays. tests/tools/contract-suite.test.js
// fails on anything else, once a live run is recorded.

const fs = require('fs');
const path = require('path');
const { ROOT } = require('../lib/repo.js');

const SUITE = path.join(__dirname, 'ContractSuite.gs');
const LIVE = path.join(__dirname, 'live-results.json');

function sandboxRun(prepare) {
  const { loadGasFiles } = require(path.join(ROOT, 'tests', 'harness', 'gas-sandbox.js'));
  const logged = [];
  const { exported, sandbox } = loadGasFiles([SUITE], ['runContractSuite'], { Logger: { log: (m) => { logged.push(String(m)); } } });
  sandbox.SpreadsheetApp.getActiveSpreadsheet = () => null; // a scratch project belongs to no file
  if (prepare) prepare(sandbox);
  return { ...exported.runContractSuite(), log: logged.join('\n') };
}

// The lines of a pasted log, whatever the editor puts around them (a time, "Info").
function parseLog(text, probes) {
  const results = {};
  let said = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const done = /contract suite done \| (\d+) lines/.exec(raw);
    if (done) said = Number(done[1]);
    const m = new RegExp('(?:^|\\s)((?:' + probes.join('|') + ')\\..*?) \\| (.*?)\\s*$').exec(raw);
    if (m) results[m[1]] = m[2];
  }
  const got = Object.keys(results).length;
  if (said === null) throw new Error('The log has no "contract suite done" line, so its end is missing.');
  if (got !== said) throw new Error(`The log should hold ${said} lines and ${got} were found. Copy it again, from the first line to the last.`);
  return results;
}

// Every problem, one sentence each; [] when the copy matches or each difference is explained.
function compare(live, copy) {
  const explained = live.explained || {};
  const problems = [];
  for (const name of Object.keys(copy)) {
    if (!(name in live.results)) { problems.push(`${name}: not in the live run. The suite has changed since: run it again.`); continue; }
    const same = live.results[name] === copy[name], note = explained[name];
    if (same && note) problems.push(`${name}: no longer differs. Delete its explanation.`);
    if (same) continue;
    if (!note) problems.push(`${name}: Apps Script gives ${live.results[name]}; the tests' copy gives ${copy[name]}`);
    else if (!note.why || note.copySays !== copy[name]) problems.push(`${name}: its explanation is out of date or gives no reason. The tests' copy now gives ${copy[name]}`);
  }
  for (const name of new Set([...Object.keys(live.results), ...Object.keys(explained)])) {
    if (!(name in copy)) problems.push(`${name}: in the live run and no longer in the suite. Run it again.`);
  }
  return problems;
}

function readLive() { return fs.existsSync(LIVE) ? JSON.parse(fs.readFileSync(LIVE, 'utf8')) : null; }

function main(args) {
  const copy = sandboxRun();
  if (args[0] === '--sandbox') { console.log(Object.keys(copy.results).map((k) => k + ' | ' + copy.results[k]).join('\n')); return 0; }
  if (args[0] === '--record') {
    const ran = args[args.indexOf('--ran') + 1];
    if (!args[1] || !args.includes('--ran') || !/^\d{4}-\d{2}-\d{2}$/.test(ran || '')) { console.error('Usage: --record <log.txt> --ran <yyyy-mm-dd>'); return 2; }
    const old = readLive();
    const next = { ranOn: ran, results: parseLog(fs.readFileSync(args[1], 'utf8'), copy.probes), explained: (old && old.explained) || {} };
    fs.writeFileSync(LIVE, JSON.stringify(next, null, 2) + '\n');
    console.log(`Saved ${Object.keys(next.results).length} lines from ${ran}.`);
  }
  const live = readLive();
  if (!live) { console.log('No live run is recorded yet: see tools/contract-suite/README.md.'); return 0; }
  const problems = compare(live, copy.results);
  console.log(problems.length ? problems.join('\n') + `\n\n${problems.length} to fix or explain.` : 'The tests\' copy matches Apps Script, or each difference is explained.');
  return problems.length ? 1 : 0;
}

module.exports = { sandboxRun, parseLog, compare, readLive, SUITE, LIVE };
if (require.main === module) process.exit(main(process.argv.slice(2)));
