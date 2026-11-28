'use strict';
// Copies one canonical block of Apps Script into several files, between a
// BEGIN and an END line, for code a system can't import from another (each
// Apps Script project is its own global scope). Used by
// tools/flow-harness-sync/sync-deploy-report.js and sync-sheet-timestamp.js.

const fs = require('fs');
const path = require('path');

// { rel: newText } for every target whose block differs from `block` (which
// includes its BEGIN and END lines). Throws when a target lacks exactly one
// BEGIN/END pair: putting the two lines in is the one-time manual step.
function blockUpdates(root, targets, begin, end, block, label) {
  const updates = {};
  for (const rel of targets) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const a = text.indexOf(begin), b = text.indexOf(end);
    if (a < 0 || b < a || text.indexOf(begin, a + 1) >= 0) throw new Error(rel + ': needs exactly one BEGIN/END ' + label + ' pair');
    const next = text.slice(0, a) + block + text.slice(b + end.length);
    if (next !== text) updates[rel] = next;
  }
  return updates;
}

// The command-line half: --check exits 1 when a copy differs; otherwise writes.
function runBlockSync(argv, root, targets, updates, canonical, label, command) {
  const stale = Object.keys(updates);
  if (argv.includes('--check')) {
    if (stale.length) {
      console.error(label + ' copies differ from ' + canonical + ': ' + stale.join(', ') + '\nRun ' + command);
      return 1;
    }
    console.log(label + ': ' + targets.length + ' copies match ' + canonical + '.');
    return 0;
  }
  stale.forEach((rel) => fs.writeFileSync(path.join(root, rel), updates[rel]));
  console.log(stale.length ? 'Updated ' + stale.join(', ') : 'All ' + targets.length + ' copies already match.');
  return 0;
}

module.exports = { blockUpdates, runBlockSync };
