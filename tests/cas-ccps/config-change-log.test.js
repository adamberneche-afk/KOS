'use strict';
// The configuration change log (88_ConfigChangeLog.js, sprint 6.4): each check
// compares the Ledger's _CONFIG rows, its person-set Script Properties and the
// FlowPrompts text with the last snapshot, and logs what was added, changed or
// removed, by key and fingerprint, never by value. A ⚙ Settings write is
// credited to the teacher SettingsLog names. Made-up values only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const SECRET = 'made-up-api-key-0000';
const T0 = new Date(2026, 11, 7, 6, 0, 0);
const T1 = new Date(2026, 11, 7, 12, 0, 0);

function setup() {
  const env = loadGasFiles(FILES, ['configChangeCheck_', 'configChangeLine_', 'CCL_LOG_HEADERS', 'CONFIG_AUDIT_PROP_KEYS',
    'publishConfigFingerprints_', 'CONFIG_AUDIT_PROJECT_KEYS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('GEMINI_API_KEY', SECRET);
  props.setProperty('LC_PROP_CURSOR', '41'); // machine state: not watched
  const config = ss.insertSheet('_CONFIG');
  config.appendRow(['Key', 'Value']);
  config.appendRow(['ROLLOUT_AUTO_APPLY', 'all']);
  config.appendRow(['FEEDBACK_AS_COMMENT', 'false']);
  const prompts = ss.insertSheet('FlowPrompts');
  prompts.appendRow(['prompt_key', 'flow', 'title', 'placeholders', 'chars', 'synced_at', 'prompt_text']);
  prompts.appendRow(['FLOW_2', '2', 't', '', 10, T0, 'Check the draft.']);
  const check = (now) => env.exported.configChangeCheck_(ss, props, now);
  return Object.assign(env, { ss, props, config, prompts, check });
}

const logRows = (env) => env.ss.getSheetByName('ConfigChangeLog').getDataRange().getValues();

test('the first check takes the snapshot and logs nothing; an unchanged check logs nothing', () => {
  const env = setup();
  assert.deepEqual(env.check(T0), { first: true, changes: [] });
  assert.equal(env.ss.getSheetByName('ConfigChangeLog'), null);
  const snap = env.ss.getSheetByName('ConfigSnapshot').getDataRange().getValues();
  assert.deepEqual(snap.slice(1).map((r) => r[0] + ' ' + r[1]).sort(),
    ['FlowPrompts FLOW_2', 'Script property GEMINI_API_KEY', '_CONFIG FEEDBACK_AS_COMMENT', '_CONFIG ROLLOUT_AUTO_APPLY']);
  const again = env.check(T1);
  assert.equal(again.first, false);
  assert.deepEqual(again.changes, []);
});

test('a new release of KOS, which the nightly check writes to _CONFIG, is nobody\'s change of a setting', () => {
  const env = setup();
  env.check(T0);
  env.config.appendRow(['KOS_UPDATE', '{"n":2,"note":""}']);
  assert.deepEqual(env.check(T1).changes, []);
  env.config.getRange(4, 2).setValue('{"n":3,"note":""}');
  assert.deepEqual(env.check(T1).changes, []);
});

test('added, changed and removed, across the three sources, with fingerprints and no values', () => {
  const env = setup();
  env.check(T0);
  env.config.getRange(2, 2).setValue('none');
  env.config.appendRow(['SCHEDULE_DAYS', '2026-12-08=B']);
  env.props.deleteProperty('GEMINI_API_KEY');
  env.props.setProperty('LEDGER_CYCLE_EVERY', '10');
  env.props.setProperty('LC_PROP_CURSOR', '42');
  env.prompts.getRange(2, 7).setValue('Check the draft, kindly.');
  const r = env.check(T1);
  assert.deepEqual(r.changes.map((c) => [c.source, c.key, c.change]), [
    ['FlowPrompts', 'FLOW_2', 'CHANGED'],
    ['Script property', 'GEMINI_API_KEY', 'REMOVED'],
    ['Script property', 'LEDGER_CYCLE_EVERY', 'ADDED'],
    ['_CONFIG', 'ROLLOUT_AUTO_APPLY', 'CHANGED'],
    ['_CONFIG', 'SCHEDULE_DAYS', 'ADDED'],
  ]);
  const rows = logRows(env);
  assert.deepEqual(rows[0], env.exported.CCL_LOG_HEADERS);
  assert.equal(rows.length, 6);
  const removed = rows.find((x) => x[2] === 'GEMINI_API_KEY');
  assert.match(removed[4], /^[0-9a-f]{12}$/);
  assert.equal(removed[5], '');
  const changed = rows.find((x) => x[2] === 'ROLLOUT_AUTO_APPLY');
  assert.notEqual(changed[4], changed[5]);
  assert.equal(changed[6], 'not recorded');
  const all = JSON.stringify(rows) + JSON.stringify(env.ss.getSheetByName('ConfigSnapshot').getDataRange().getValues());
  for (const v of [SECRET, 'none', '2026-12-08=B', 'kindly', 'Check the draft']) {
    assert.equal(all.includes(v), false, v + ' must not be written');
  }
  assert.deepEqual(env.check(new Date(2026, 11, 7, 18)).changes, [], 'the snapshot moved forward');
});

test('pausing a flow and clearing the pause are each logged (13.3), from _CONFIG or a Script Property', () => {
  const env = setup();
  env.check(T0);
  env.config.appendRow(['FLOW_2_PAUSED', 'all']);
  env.props.setProperty('FLOW_6_PAUSED', 'all');
  assert.deepEqual(env.check(T1).changes.map((c) => [c.source, c.key, c.change]), [
    ['Script property', 'FLOW_6_PAUSED', 'ADDED'],
    ['_CONFIG', 'FLOW_2_PAUSED', 'ADDED'],
  ]);
  env.config.getRange(env.config.getLastRow(), 2).setValue('');
  env.props.deleteProperty('FLOW_6_PAUSED');
  assert.deepEqual(env.check(new Date(2026, 11, 7, 18)).changes.map((c) => [c.source, c.key, c.change]), [
    ['Script property', 'FLOW_6_PAUSED', 'REMOVED'],
    ['_CONFIG', 'FLOW_2_PAUSED', 'CHANGED'],
  ]);
});

test('a ⚙ Settings write since the last check is credited to the teacher SettingsLog names', () => {
  const env = setup();
  env.check(T0);
  const log = env.ss.insertSheet('SettingsLog');
  log.appendRow(['Timestamp', 'ChangedBy', 'Setting', 'From', 'To']);
  log.appendRow([new Date(2026, 11, 6, 9), 'old@example.org', 'ROLLOUT_AUTO_APPLY', 'x', 'y']);
  log.appendRow([new Date(2026, 11, 7, 9), 'teacher@example.org', 'FEEDBACK_AS_COMMENT', 'false', 'true']);
  env.config.getRange(3, 2).setValue('true');
  env.config.getRange(2, 2).setValue('none');
  const by = Object.fromEntries(env.check(T1).changes.map((c) => [c.key, c.by]));
  assert.equal(by.FEEDBACK_AS_COMMENT, '⚙ Settings: teacher@example.org');
  assert.equal(by.ROLLOUT_AUTO_APPLY, 'not recorded', 'a SettingsLog row from before the last check is not credited');
});

test('the setup checks\' line names the keys and the kind of change, nothing else', () => {
  const env = setup();
  env.check(T0);
  assert.equal(env.exported.configChangeLine_(env.check(T1)), '');
  env.config.getRange(2, 2).setValue('none');
  env.props.setProperty('M2_ENABLED', 'true');
  assert.equal(env.exported.configChangeLine_(env.check(new Date(2026, 11, 7, 18))),
    'Configuration: 2 changes since the last check (M2_ENABLED added, ROLLOUT_AUTO_APPLY changed). ' +
    'ConfigChangeLog has when and, where known, who');
});

test('the watched Script Properties are the person-set ones, generated from the code (88b is current)', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'tools/cas-ccps/build-config-audit-keys.js'), '--check'], { cwd: ROOT });
  const keys = setup().exported.CONFIG_AUDIT_PROP_KEYS;
  assert.ok(keys.includes('MARKING_PERIOD_ENDS') && keys.includes('GEMINI_API_KEY'));
  assert.equal(keys.some((k) => /^LC_PROP_|^CAS_SIGNAL_LAST/.test(k)), false, 'keys the code writes are machine state');
});

test('a project the Ledger can\'t read publishes its settings\' fingerprints, and the next check logs its change', () => {
  const env = setup();
  const x = env.exported;
  assert.ok(x.CONFIG_AUDIT_PROJECT_KEYS['teacher-dashboard'].includes('PARENT_REPORT_RETENTION_YEARS'), 'the generated list');
  // Standing in for the Teacher Dashboard: its own properties, the Ledger's ID.
  env.props.setProperty('PARENT_REPORT_RETENTION_YEARS', '5');
  env.props.setProperty('M2_LAST_REPORT_DATE', '2026-12-01'); // code writes it: not a setting
  assert.equal(x.publishConfigFingerprints_('unified-manual', T0), 0, 'none of its watched keys is set');
  const none = env.ss.getSheetByName('ConfigFingerprints').getDataRange().getValues().slice(1);
  assert.deepEqual(none.map((r) => r.slice(0, 3)), [['unified-manual', '', '']], 'it still says it reported');
  assert.equal(env.check(T0).changes.filter((c) => /unified-manual/.test(c.source)).length, 0, 'and that row is no setting');
  env.props.setProperty('CURRENT_TERM', 'S2');
  assert.equal(x.publishConfigFingerprints_('unified-manual', T0), 1);
  assert.equal(x.publishConfigFingerprints_('teacher-dashboard', T0), 2, 'PARENT_REPORT_RETENTION_YEARS and CURRENT_TERM');
  const tab = () => env.ss.getSheetByName('ConfigFingerprints').getDataRange().getValues();
  assert.deepEqual(tab()[0], ['Project', 'Key', 'Fingerprint', 'PublishedAt']);
  assert.deepEqual(tab().slice(1).map((r) => r[0] + ' ' + r[1]).sort(),
    ['teacher-dashboard CURRENT_TERM', 'teacher-dashboard PARENT_REPORT_RETENTION_YEARS', 'unified-manual CURRENT_TERM']);
  env.check(T0);

  env.props.setProperty('PARENT_REPORT_RETENTION_YEARS', '10');
  x.publishConfigFingerprints_('teacher-dashboard', T1);
  assert.equal(tab().filter((r) => r[0] === 'unified-manual').length, 1, 'another project\'s rows are kept');
  const r = env.check(T1);
  const mine = r.changes.filter((c) => c.source === 'teacher-dashboard property');
  assert.deepEqual(mine.map((c) => [c.key, c.change, c.by]), [['PARENT_REPORT_RETENTION_YEARS', 'CHANGED', 'not recorded']]);
  assert.doesNotMatch(JSON.stringify(tab()) + JSON.stringify(logRows(env)), /"10"|,10,|"5"/, 'fingerprints, never values');
});

test('a publish that can\'t reach the Ledger logs and returns 0; it never stops the deploy report', () => {
  const env = setup();
  env.props.deleteProperty('CENTRAL_LEDGER_SS_ID');
  assert.equal(env.exported.publishConfigFingerprints_('teacher-dashboard', T0), 0);
});
