'use strict';
// The _CONFIG report (87_ConfigTabReport.js, SPRINTS_2027-01 5.13): every row
// of the Ledger's _CONFIG tab that no code reads is named by row and key, with
// the key it most likely meant, and never with its value. 34c says how many
// in its setup checks. ROSTER_CONFIG_ID, once one of those silent rows, is
// read through the resolver now (Script Property first, then the tab).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const SECRET = 'value-that-must-not-appear';

function setup(rows) {
  const env = loadGasFiles(FILES, ['configTabReport_', 'checkConfigTab', '_resolveConfigValues_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const tab = ss.insertSheet('_CONFIG');
  tab.appendRow(['Key', 'Value']);
  rows.forEach((r) => tab.appendRow(r));
  return Object.assign(env, { ss, props });
}

test('a known key, a part template and the Ledger\'s own rows are read; a typo and an unknown key are named', () => {
  const env = setup([
    ['ROLLOUT_AUTO_APPLY', 'all'],
    ['WORK_TEMPLATE_8175_L06_P1', SECRET],
    ['SYSTEM_ROLE', 'CENTRAL_LEDGER'],
    ['rollout_auto_aply', SECRET],
    ['FAVORITE_COLOR', SECRET],
    ['', ''],
  ]);
  const r = env.exported.configTabReport_(env.ss);
  assert.equal(r.found, true);
  assert.equal(r.recognized, 3);
  assert.deepEqual(r.ignored.map((x) => [x.row, x.key, x.suggestion]),
    [[5, 'rollout_auto_aply', 'ROLLOUT_AUTO_APPLY'], [6, 'FAVORITE_COLOR', '']]);
  assert.doesNotMatch(JSON.stringify(r), new RegExp(SECRET), 'no value in the report');
});

test('checkConfigTab logs each ignored row, never a value', () => {
  const env = setup([['ROSTER_CONFIGID', SECRET]]);
  const logged = [];
  env.sandbox.Logger.log = (m) => logged.push(String(m));
  const r = env.exported.checkConfigTab();
  assert.equal(r.ignored.length, 1);
  const text = logged.join('\n');
  assert.match(text, /row 2: ROSTER_CONFIGID is read by nothing \(did you mean ROSTER_CONFIG_ID\?\)/);
  assert.doesNotMatch(text, new RegExp(SECRET));
});

test('no _CONFIG tab: said, not an error', () => {
  const env = setup([]);
  const bare = env.sandbox.SpreadsheetApp.create('No config');
  assert.deepEqual(env.exported.configTabReport_(bare), { found: false, recognized: 0, ignored: [] });
});

test('ROSTER_CONFIG_ID: a _CONFIG row is read, and a Script Property wins over it', () => {
  const env = setup([['ROSTER_CONFIG_ID', 'CAS-8175-L06']]);
  assert.equal(env.exported._resolveConfigValues_().values.ROSTER_CONFIG_ID, 'CAS-8175-L06');
  assert.equal(env.exported.configTabReport_(env.ss).ignored.length, 0);
  env.props.setProperty('ROSTER_CONFIG_ID', 'CAS-8177-L02');
  assert.equal(env.exported._resolveConfigValues_().values.ROSTER_CONFIG_ID, 'CAS-8177-L02');
});
