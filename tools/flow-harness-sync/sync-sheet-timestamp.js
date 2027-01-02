'use strict';
// Copies the one Studio-aware timestamp parser (shared/sheet-timestamp/
// sheet-timestamp.js, sheetTimestampMs_) into every system that reads a
// column a Studio flow writes, between its BEGIN and END lines. A Studio
// flow writes "Now." as text, which new Date() reads as NaN: cas-ccps had the
// parser since 2026-10-21; kos-personal had none (Sprint 1.2, 2026-11-28).
//
//   node tools/flow-harness-sync/sync-sheet-timestamp.js           write the copies
//   node tools/flow-harness-sync/sync-sheet-timestamp.js --check   exit 1 if one differs

const fs = require('fs');
const path = require('path');
const { blockUpdates, runBlockSync } = require('../lib/block-sync.js');

const ROOT = path.join(__dirname, '..', '..');
const CANONICAL = 'shared/sheet-timestamp/sheet-timestamp.js';
const TARGETS = ['cas-ccps/scripts/00_SharedConfig.js', 'kos-personal/31_SheetTimestamp.gs'];
const BEGIN = '// ===== BEGIN sheet timestamp: generated from ' + CANONICAL +
  ' by tools/flow-harness-sync/sync-sheet-timestamp.js. Edit there, then run it. =====';
const END = '// ===== END sheet timestamp =====';

function renderBlock() {
  return BEGIN + '\n' + fs.readFileSync(path.join(ROOT, CANONICAL), 'utf8').trimEnd() + '\n' + END;
}

function computeUpdates() {
  return blockUpdates(ROOT, TARGETS, BEGIN, END, renderBlock(), 'sheet timestamp');
}

if (require.main === module) {
  process.exit(runBlockSync(process.argv.slice(2), ROOT, TARGETS, computeUpdates(), CANONICAL, 'Sheet timestamp',
    'node tools/flow-harness-sync/sync-sheet-timestamp.js'));
}
module.exports = { computeUpdates, renderBlock, TARGETS, BEGIN, END, CANONICAL };
