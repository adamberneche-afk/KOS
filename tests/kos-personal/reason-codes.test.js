'use strict';
// Reason codes (33_ReasonCodes.gs, CAS SPRINTS_2027-01 5.15): every Registrar
// bounce and failure writes "[time] CODE: detail", so the reasons can be
// counted; countBounceReasons_ tallies them; the retryable flags follow
// FLOW_DOCTRINE rule 17.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const { exported: x } = loadGasFiles(['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '33_ReasonCodes.gs'].map((f) => path.join(KP, f)),
  ['registrarReason_', 'countBounceReasons_', 'REGISTRAR_REASONS']);

test('an entry is "CODE: detail"', () => {
  assert.equal(x.registrarReason_('E_PARSE', 'Stage 1 JSON.parse failed'), 'E_PARSE: Stage 1 JSON.parse failed');
});

test('the tally counts codes in the window, old entries as UNCODED, and the retry limit once more', () => {
  const cells = [
    '[2026-12-01 09:00:00] E_PARSE: Stage 1 JSON.parse failed — bounced to QUEUED_FOR_COG_1.\n' +
      '[2026-12-02 09:00:00] E_PARSE: again — bounced to QUEUED_FOR_COG_1.',
    '[2026-11-20 09:00:00] E_STALE: too old to count',
    '[2026-12-03 10:00:00] Stage 1 output is not a JSON object. — bounced to QUEUED_FOR_COG_1.',
    '[2026-12-04 11:00:00] E_MISSING_KEY: doc_uid — retry limit exceeded, CRITICAL_FAILURE.',
    '',
  ];
  assert.deepEqual(x.countBounceReasons_(cells, '2026-11-28 00:00:00'),
    { E_PARSE: 2, UNCODED: 1, E_MISSING_KEY: 1, E_RETRY_LIMIT: 1 });
});

test('the retryable flags: an unreadable source and the retry limit are not retried', () => {
  const notRetried = Object.keys(x.REGISTRAR_REASONS).filter((k) => !x.REGISTRAR_REASONS[k].retryable).sort();
  assert.deepEqual(notRetried, ['E_RETRY_LIMIT', 'E_UNREADABLE']);
});

test('every bounce passes a known code: no free-text call is left', () => {
  const src = ['11_Registrar_CogRelay.gs', '24_RegistrarFlows.gs'].map((f) => fs.readFileSync(path.join(KP, f), 'utf8')).join('\n');
  const calls = src.split('_bounceRegistrarRow(').slice(1).filter((c) => !/^ledger, sheetRow, row, fallbackState, code, detail\)/.test(c));
  assert.ok(calls.length >= 10, 'found the call sites');
  calls.forEach((c) => {
    const code = (/'(E_[A-Z_]+)'/.exec(c.slice(0, 200)) || [])[1];
    assert.ok(code && x.REGISTRAR_REASONS[code], 'a call without a known code: ' + c.slice(0, 120));
  });
});
