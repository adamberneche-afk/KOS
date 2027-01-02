'use strict';
// A key a Studio flow writes back (00c's flowKey_): Studio started adding two
// characters around Flow 3's QueueID (2026-12-04: 27 characters for 25), and
// every such return failed as "No WarmUpQueue row". The harvest now matches
// the cleaned key, and 41d's repair puts the returns that failed on it back
// through the harvest. The whole Central Ledger project is loaded.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const ANCHOR = 'How does a team make money?';
const GOOD = 'Think about the last game you went to. Which part of it made the team the most money, and why?';

function setup() {
  const env = loadGasFiles(FILES, ['flowKey_', 'flowKeyList_', 'harvestWarmUpFlowReturns', 'previewFlowKeyRepair',
    'repairFlowKeyReturns', 'WQ_BASE_WIDTH']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('WARMUP_TEXT_BOX', 'all');
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  const ret = ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error']);
  return Object.assign(env, { ss, wq, ret });
}

function queue(fx, id, date, status = 'PENDING') {
  const row = new Array(fx.exported.WQ_BASE_WIDTH).fill('');
  row[0] = id; row[3] = 'Sam Student'; row[5] = date; row[8] = status;
  row[6] = JSON.stringify({ course_name: 'Sports Entertainment and Event Marketing', warmup_anchor: ANCHOR,
    objective: 'Students explain how a team makes money.', activity: 'Revenue streams of a team.', vocabulary: 'revenue' });
  fx.wq.appendRow(row);
}

const statusOf = (fx, id) => fx.wq.getRange(2, 1, fx.wq.getLastRow() - 1, 9).getValues().find((r) => r[0] === id)[8];
const ID = 'WUQ-20990105-0798F3D5DDD1';

test('a key comes back clean: quotes, brackets, spaces and invisible characters go; a list is still a list', () => {
  const { flowKey_, flowKeyList_ } = setup().exported;
  [`"${ID}"`, `'${ID}'`, ` ${ID}\n`, `[${ID}]`, `​${ID}﻿`, ` ${ID} `, `\`${ID}\``]
    .forEach((v) => assert.equal(flowKey_(v), ID, JSON.stringify(v)));
  assert.equal(flowKey_(`"${ID}"`).length, 25);
  assert.deepEqual(flowKeyList_(`"${ID}"`), [], 'one quoted key is not a Full list');
  assert.equal(flowKeyList_(`["${ID}", "WUQ-20990105-AAAAAAAAAAAA"]`).length, 2);
});

test('anything but letters, digits, hyphens and underscores goes: curly quotes, guillemets, a no-break space', () => {
  const { flowKey_, flowKeyList_ } = setup().exported;
  [`\u201C${ID}\u201D`, `\u2018${ID}\u2019`, `\u00AB${ID}\u00BB`, `\u00A0${ID}\u00A0`, `\u300C${ID}\u300D`, `${ID}.`]
    .forEach((v) => assert.equal(flowKey_(v), ID, JSON.stringify(v)));
  assert.equal(flowKey_('TIC-FIXTURE-ab12_3'), 'TIC-FIXTURE-ab12_3', 'a key the code writes is kept whole');
  assert.deepEqual(flowKeyList_(`\u201C${ID}\u201D`), [], 'one curly-quoted key is not a Full list');
});

test('the harvest applies a return whose QueueID Studio wrapped in curly quotes', () => {
  const fx = setup();
  queue(fx, ID, '2099-01-05');
  fx.ret.appendRow([new Date(), 3, `\u201C${ID}\u201D`, GOOD, '', 0, '']);
  fx.exported.harvestWarmUpFlowReturns();
  assert.equal(fx.ret.getRange(2, 5).getValue(), 'HARVESTED', fx.ret.getRange(2, 7).getValue());
});

test('the harvest applies a return whose QueueID Studio wrapped in quotes', () => {
  const fx = setup();
  queue(fx, ID, '2099-01-05');
  fx.ret.appendRow([new Date(), 3, `"${ID}"`, GOOD, '', 0, '']);
  fx.exported.harvestWarmUpFlowReturns();
  assert.equal(fx.ret.getRange(2, 5).getValue(), 'HARVESTED', fx.ret.getRange(2, 7).getValue());
  assert.equal(statusOf(fx, ID), 'DELIVERED');
});

test('the repair sends back the newest failed return per waiting job; a preview changes nothing', () => {
  const fx = setup();
  const PAST = 'WUQ-20200105-111111111111', DONE = 'WUQ-20990105-222222222222', GONE = 'WUQ-20990105-333333333333';
  queue(fx, ID, '2099-01-05');
  queue(fx, PAST, '2020-01-05');
  queue(fx, DONE, '2099-01-05', 'DELIVERED');
  const failed = (id, raw) => fx.ret.appendRow([new Date(), 3, `"${id}"`, raw, 'FAILED', 3, 'No WarmUpQueue row for Queue_ID "' + id + '"']);
  failed(ID, 'an older answer');
  failed(ID, GOOD);
  failed(PAST, GOOD);
  failed(DONE, GOOD);
  failed(GONE, GOOD);
  fx.ret.appendRow([new Date(), 3, ID, GOOD, 'FAILED', 3, 'NOT_A_WARMUP: is a list']); // another failure: not this repair's

  const preview = fx.exported.previewFlowKeyRepair();
  assert.deepEqual(preview, { dryRun: true, failedOnKey: 5, requeued: 1, alreadyDone: 1, pastDay: 1, noQueueRow: 1, olderCopies: 1 });
  assert.equal(fx.ret.getRange(3, 5).getValue(), 'FAILED', 'the preview changes nothing');

  assert.equal(fx.exported.repairFlowKeyReturns().requeued, 1);
  assert.deepEqual(fx.ret.getRange(3, 3, 1, 5).getValues()[0], [ID, GOOD, '', 0, ''], 'the newest, its key rewritten clean');
  assert.equal(fx.ret.getRange(2, 5).getValue(), 'FAILED', 'the older copy stays');
  fx.exported.harvestWarmUpFlowReturns();
  assert.equal(statusOf(fx, ID), 'DELIVERED');
  assert.equal(statusOf(fx, PAST), 'PENDING', 'a past day\'s warm-up is not made late');
  assert.equal(fx.exported.repairFlowKeyReturns().requeued, 0, 'a second run finds nothing');
});
