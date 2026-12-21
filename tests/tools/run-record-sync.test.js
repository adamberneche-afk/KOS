'use strict';
// The run record's copies and word lists: shared/run-record/run-record.js
// copied unchanged into every recording system (sync-run-record.js), each
// system's own name screen outside the block, and the known-word lists of the
// systems with no roster current (tools/run-record/build-words.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sync = require('../../tools/flow-harness-sync/sync-run-record.js');
const words = require('../../tools/run-record/build-words.js');
const config = require('../../tools/run-record/run-record.json');

const ROOT = path.join(__dirname, '..', '..');

test('every copy of the run recorder matches shared/run-record', () => {
  assert.deepEqual(Object.keys(sync.computeUpdates()), [], 'run node tools/flow-harness-sync/sync-run-record.js');
});

test('each recorder file holds the block once and its own name screen outside it', () => {
  for (const rel of sync.TARGETS) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(text.split(sync.BEGIN).length, 2, rel);
    const outside = text.slice(0, text.indexOf(sync.BEGIN)) + text.slice(text.indexOf(sync.END));
    assert.match(outside, /\nfunction runRecordNames_\(\) \{/, rel + ': runRecordNames_()');
    assert.doesNotMatch(outside, /function runRecorded_\(/, rel);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, sync.CANONICAL), 'utf8'), /function runRecordNames_\(/,
    'the screen is each system\'s own');
});

test('every recorded project names one of the synced recorder files', () => {
  for (const [project, recorder] of Object.entries(config.projects)) {
    assert.ok(sync.TARGETS.includes(recorder), project + ': ' + recorder);
  }
});

test('the known-word lists are current, and hold only capitalized words', () => {
  for (const t of words.TARGETS) {
    const now = fs.readFileSync(path.join(ROOT, t.out), 'utf8');
    assert.equal(now, words.render(t), t.out + ': run node tools/run-record/build-words.js');
    const list = words.knownWords(t.project, t.out);
    assert.ok(list.length > 500, t.out);
    assert.ok(list.every((w) => /^[A-Z][A-Za-z'’-]+$/.test(w)), t.out);
  }
});
