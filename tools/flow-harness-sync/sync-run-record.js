'use strict';
// Copies the one run recorder (shared/run-record/run-record.js) into every
// system that records its checks, reports and previews, between its BEGIN and
// END lines. Each target keeps its own name screen, runRecordNames_(), outside
// the block.
//
//   node tools/flow-harness-sync/sync-run-record.js           write the copies
//   node tools/flow-harness-sync/sync-run-record.js --check   exit 1 if one differs

const fs = require('fs');
const path = require('path');
const { blockUpdates, runBlockSync } = require('../lib/block-sync.js');

const ROOT = path.join(__dirname, '..', '..');
const CANONICAL = 'shared/run-record/run-record.js';
const TARGETS = ['cas-ccps/scripts/00r_RunRecord.js', 'kos-personal/39_RunRecord.gs', 'leader-hub/RunRecord.gs'];
const BEGIN = '// ===== BEGIN run record: generated from ' + CANONICAL +
  ' by tools/flow-harness-sync/sync-run-record.js. Edit there, then run it. =====';
const END = '// ===== END run record =====';

function renderBlock() {
  return BEGIN + '\n' + fs.readFileSync(path.join(ROOT, CANONICAL), 'utf8').trimEnd() + '\n' + END;
}

function computeUpdates() {
  return blockUpdates(ROOT, TARGETS, BEGIN, END, renderBlock(), 'run record');
}

if (require.main === module) {
  process.exit(runBlockSync(process.argv.slice(2), ROOT, TARGETS, computeUpdates(), CANONICAL, 'Run record',
    'node tools/flow-harness-sync/sync-run-record.js'));
}
module.exports = { computeUpdates, renderBlock, TARGETS, BEGIN, END, CANONICAL };
