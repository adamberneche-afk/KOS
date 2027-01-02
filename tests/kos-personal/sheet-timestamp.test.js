'use strict';
// kos-personal/31_SheetTimestamp.gs (Sprint 1.2): a Returned_At a Studio flow
// wrote as text ("October 20, 2026 at 3:29 AM EDT") is read, not taken as
// nothing. Before, STUDIO_RETURN's harvested rows with a text date were never
// pruned, the Registrar's last-return time dropped out, and the Labeler's
// liveness read them as 0.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const load = () => loadGasFiles(['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '31_SheetTimestamp.gs',
  '12_StudioReturnHarvest.gs'].map((f) => path.join(KP, f)),
  ['sheetTimestampMs_', 'sheetTimeMsOrZero_', '_srPruneHarvested_', 'SR_COLS', 'SR_PRUNE_AFTER_DAYS']);

test('a Studio text timestamp is read; a Date and an ISO string still are; junk is NaN or 0', () => {
  const { exported: x } = load();
  assert.equal(x.sheetTimestampMs_('October 20, 2026 at 3:29 AM EDT'), Date.UTC(2026, 9, 20, 7, 29));
  assert.equal(x.sheetTimestampMs_('November 3, 2026 at 4 PM EST'), Date.UTC(2026, 10, 3, 21, 0));
  assert.equal(x.sheetTimestampMs_(new Date(Date.UTC(2026, 0, 2))), Date.UTC(2026, 0, 2));
  assert.equal(x.sheetTimestampMs_('2026-11-28T12:00:00Z'), Date.UTC(2026, 10, 28, 12));
  assert.equal(x.sheetTimestampMs_('"October 20, 2026 at 3:29 AM EDT"'), Date.UTC(2026, 9, 20, 7, 29), 'with the quotes Studio can add');
  assert.ok(Number.isNaN(x.sheetTimestampMs_('sometime')));
  assert.equal(x.sheetTimeMsOrZero_('sometime'), 0);
  assert.equal(x.sheetTimeMsOrZero_(''), 0);
});

test('a harvested STUDIO_RETURN row with an old text Returned_At is pruned; a recent one and an unharvested one stay', () => {
  const { exported: x, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('BRAIN_TRUST_INDEX');
  const sheet = ss.insertSheet('STUDIO_RETURN');
  const width = Object.keys(x.SR_COLS).length;
  const row = (at, status) => { const r = new Array(width).fill(''); r[x.SR_COLS.RETURNED_AT] = at; r[x.SR_COLS.HARVEST_STATUS] = status; return r; };
  const fmt = (d) => d.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) +
    ' at 3:29 AM EST';
  const old = new Date(Date.now() - (x.SR_PRUNE_AFTER_DAYS + 5) * 86400000);
  const recent = new Date(Date.now() - 86400000);
  sheet.appendRow(new Array(width).fill('h'));
  sheet.appendRow(row(fmt(old), 'HARVESTED'));
  sheet.appendRow(row(fmt(recent), 'HARVESTED'));
  sheet.appendRow(row(fmt(old), ''));
  sheet.appendRow(row('not a date', 'HARVESTED'));
  assert.equal(x._srPruneHarvested_(sheet), 1, 'only the old harvested row');
  assert.equal(sheet.getLastRow(), 4);
});
