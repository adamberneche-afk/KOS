'use strict';
// tools/flow-harness-sync/sync-sheet-timestamp.js (Sprint 1.2): one parser for
// a timestamp a Studio flow wrote as text, copied into cas-ccps and
// kos-personal. Every copy matches; no target keeps a parser of its own.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sync = require('../../tools/flow-harness-sync/sync-sheet-timestamp.js');

const ROOT = path.join(__dirname, '..', '..');

test('every copy of the sheet timestamp parser matches the canonical file', () => {
  assert.deepEqual(Object.keys(sync.computeUpdates()), [], 'run node tools/flow-harness-sync/sync-sheet-timestamp.js');
});

test('each copy appears once, and no target defines the parser outside the block', () => {
  for (const rel of sync.TARGETS) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(text.split(sync.BEGIN).length, 2, rel);
    const outside = text.slice(0, text.indexOf(sync.BEGIN)) + text.slice(text.indexOf(sync.END));
    assert.doesNotMatch(outside, /function sheetTimestampMs_\(/, rel);
  }
});
