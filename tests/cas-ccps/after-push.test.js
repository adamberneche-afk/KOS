'use strict';
// afterPush() (35b_AfterPush.js, SPRINTS_2027-03 Q9): one verdict after a
// push. With every check ok it is PASS; one failing or throwing is ATTENTION
// with that check named; the real run writes nothing but its own record (no
// cell, tab or trigger), and two runs on the same Ledger agree. When it runs by
// itself, and the morning notice's line: after-push-steps.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const HOUR = 3600 * 1000;

function setup() {
  const env = loadGasFiles(FILES, ['afterPush', 'afterPushRun_', 'afterPushPublishAges_',
    'AP_LAST_KEY', 'CCL_PUBLISHED_TAB']);
  env.checks = vm.runInContext('AFTER_PUSH_CHECKS', env.sandbox); // functions: read in place, not cloned
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  return Object.assign(env, { ss, props });
}

const snapshot = (ss) => JSON.stringify(ss.getSheets().map((s) => [s.getName(),
  s.getLastRow() ? s.getRange(1, 1, s.getLastRow(), Math.max(1, s.getLastColumn())).getValues() : []]));

test('every check ok is PASS; one failing or throwing is ATTENTION with its name, and the rest still run', () => {
  const { exported } = setup();
  const ok = (name) => ({ name, run: () => ({ ok: true, detail: 'fine' }) });
  const now = new Date('2026-12-14T15:00:00Z');
  assert.equal(exported.afterPushRun_([ok('A'), ok('B')], now).verdict, 'PASS');
  const failing = exported.afterPushRun_([ok('A'), { name: 'B', run: () => ({ ok: false, detail: 'off' }) }, ok('C')], now);
  assert.equal(failing.verdict, 'ATTENTION');
  assert.deepEqual(failing.results.filter((r) => !r.ok).map((r) => r.name), ['B']);
  assert.equal(failing.results.length, 3, 'a failure stops nothing');
  const throwing = exported.afterPushRun_([{ name: 'X', run: () => { throw new Error('boom'); } }, ok('A')], now);
  assert.equal(throwing.verdict, 'ATTENTION');
  assert.deepEqual(throwing.results[0], { name: 'X', ok: false, detail: 'the check failed: boom' });
});

test('the checks are the read-only ones, in order', () => {
  const { checks } = setup();
  assert.deepEqual(Array.from(checks, (c) => c.name), ['Triggers', 'Setup checklist', 'Trigger time',
    'Ledger columns', 'Flow prompts', 'Flow build spec', "Other projects' settings"]);
});

test('the real run writes nothing but its record, names what needs a fix, and gives the same verdict twice', () => {
  const env = setup();
  const before = snapshot(env.ss);
  const triggers = env.sandbox.ScriptApp.getProjectTriggers().length;
  const keys = Object.keys(env.props.getProperties()).sort();
  const first = env.exported.afterPush();
  assert.equal(snapshot(env.ss), before, 'no cell or tab changed');
  assert.equal(env.sandbox.ScriptApp.getProjectTriggers().length, triggers, 'no trigger installed or removed');
  // Its record, and getConfig_()'s own cache of the shared settings (00),
  // which every read of the Ledger's settings keeps.
  assert.deepEqual(Object.keys(env.props.getProperties()).sort(),
    keys.concat([env.exported.AP_LAST_KEY, 'SHARED_CONFIG_LAST_GOOD']).sort(), 'its record is the only property it writes');
  // An empty Ledger: nothing installed, no prompts tab, no build spec.
  assert.equal(first.verdict, 'ATTENTION');
  const named = first.attention.map((a) => a.split(':')[0]);
  ['Triggers', 'Flow prompts', 'Flow build spec'].forEach((n) => assert.ok(named.includes(n), n + ' named'));
  assert.match(first.attention.find((a) => a.startsWith('Flow prompts')), /syncFlowPromptsToSheet\(\)/, 'the fix is named, not run');
  const record = JSON.parse(env.props.getProperty(env.exported.AP_LAST_KEY));
  assert.equal(record.commit, first.commit);
  assert.equal(record.verdict, 'ATTENTION');
  const second = env.exported.afterPush();
  assert.deepEqual([second.verdict, second.attention], [first.verdict, first.attention], 'the same verdict twice');
});

test('the other projects\' settings: a project whose newest fingerprint is over 12 hours old is named', () => {
  const env = setup();
  const D = env.sandbox.Date; // a cell's Date, as the code under test sees one
  const now = new D('2026-12-14T15:00:00Z');
  const tab = env.ss.insertSheet(env.exported.CCL_PUBLISHED_TAB);
  tab.appendRow(['Project', 'Key', 'Fingerprint', 'PublishedAt']);
  tab.appendRow(['teacher-dashboard', 'M2_ENABLED', 'abc', new D(now.getTime() - 2 * HOUR)]);
  tab.appendRow(['teacher-dashboard', 'CURRENT_TERM', 'def', new D(now.getTime() - 30 * HOUR)]);
  tab.appendRow(['student-dashboard', 'M2_ENABLED', 'abc', new D(now.getTime() - 13 * HOUR)]);
  const ages = env.exported.afterPushPublishAges_(env.ss, now);
  assert.deepEqual(ages, { 'teacher-dashboard': 2 * HOUR, 'student-dashboard': 13 * HOUR }, 'the newest row counts');
  const check = env.checks.find((c) => c.name === "Other projects' settings");
  const r = check.run({ now, ss: () => env.ss });
  assert.equal(r.ok, false);
  assert.equal(r.detail, "student-dashboard: no report in 12 h (open the Student Dashboard's own address (not the demo)); " +
    'unified-manual: has never reported (in the Unified Manual, ⚙️ Assignment System › 📋 View My Setup Details). ' +
    'That sets its 6-hour report up again; the first one can take 6 hours. Still listed tomorrow: do it once more, ' +
    "then read reportDeployVersion's log on that project's Executions page");
  tab.appendRow(['student-dashboard', '', '', new D(now.getTime() - HOUR)]); // none of its settings is set: a row with no key
  tab.appendRow(['unified-manual', 'CURRENT_TERM', 'def', new D(now.getTime() - 12 * HOUR)]);
  assert.deepEqual(JSON.parse(JSON.stringify(check.run({ now, ss: () => env.ss }))), { ok: true, detail: '3 projects reported in the last 12 h' });
});

test('the other projects\' settings: every publishing project says how to set its report up again', () => {
  const env = setup();
  const keys = (name) => Object.keys(vm.runInContext(name, env.sandbox)).sort();
  assert.deepEqual(keys('AP_PUBLISH_RESTART'), keys('CONFIG_AUDIT_PROJECT_KEYS'));
  const r = env.checks.find((c) => c.name === "Other projects' settings").run({ now: new env.sandbox.Date(), ss: () => env.ss });
  assert.equal(r.ok, false, 'no tab yet: none has reported');
  assert.equal(r.detail.split('has never reported').length, 4);
});
