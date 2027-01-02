'use strict';
// The Ledger's routine-checks sidebar (10b, Sprint 4.4): the morning,
// weekly and after-a-push checks in order, each an existing report or
// preview, run one at a time by name from a fixed list. No approval code
// reaches the sidebar.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
const load = () => loadGasFiles([S('00_SharedConfig.js'), S('00b_ScriptOwnerGuard.js'), S('10b_RoutineChecks.js')],
  ['ROUTINE_CHECKS', 'runRoutineCheck', 'routineCheckSummary_']);

test('the list is the operator\'s, in order, and every check exists in the Ledger\'s project', () => {
  const { exported } = load();
  const list = JSON.parse(JSON.stringify(exported.ROUTINE_CHECKS));
  assert.deepEqual(list.map((c) => c.group + ': ' + c.name), [
    'Morning: runSystemHealthCheck', 'Morning: reportEvaluationHealth', 'Morning: previewLedgerCycle',
    'Weekly: checkRetentionSchedule', 'Weekly: previewRetentionDisposition', 'Weekly: previewWeeklyCanvasCartridge',
    'Weekly: previewScrRetryThresholds',
    'After a push: afterPush', 'After a push: reportDeployVersion', 'After a push: checkLedgerSchema', 'After a push: checkFlowPrompts',
    'After a push: checkFlowBuildSpec', 'After a push: runFlowPreflightCheckNow', 'After a push: showSetupStatus']);
  const files = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'gas-lint', 'project-map.json'), 'utf8'))['cas-ccps:central-ledger'].files;
  const src = files.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  list.forEach((c) => assert.match(src, new RegExp('^function ' + c.name + '\\(', 'm'), c.name + ' is declared in the Ledger project'));
  assert.ok(!list.some((c) => /^apply/.test(c.name)), 'nothing on the list applies a change');
});

test('only a listed check runs; its result is summarized without any approval code', () => {
  const { exported, sandbox } = load();
  assert.deepEqual(JSON.parse(JSON.stringify(exported.runRoutineCheck('applyRetentionDisposition'))), { ok: false, error: 'Not a routine check.' });
  sandbox.previewRetentionDisposition = () => ({ removable: 3, approvalCode: 'ABC123', code: 'XYZ', tabs: { Ledger: 3 } });
  const res = JSON.parse(JSON.stringify(exported.runRoutineCheck('previewRetentionDisposition')));
  assert.equal(res.ok, true);
  assert.equal(res.summary, '{"removable":3,"tabs":{"Ledger":3}}');
  assert.doesNotMatch(res.summary, /ABC123|XYZ/);
  sandbox.checkLedgerSchema = () => { throw new Error('Ledger tab missing'); };
  assert.deepEqual(JSON.parse(JSON.stringify(exported.runRoutineCheck('checkLedgerSchema'))), { ok: false, error: 'Ledger tab missing' });
});

test('a summary is short and plain', () => {
  const { exported } = load();
  assert.equal(exported.routineCheckSummary_(undefined), 'Done. Its report is in its dialog or in Executions.');
  assert.equal(exported.routineCheckSummary_('3 rows'), '3 rows');
  const long = exported.routineCheckSummary_({ rows: 'x'.repeat(2000) });
  assert.ok(long.length < 700);
  assert.match(long, /… \(the rest is in Executions\)$/);
});

test('Admin Controls opens it, and the sidebar runs each check by name', () => {
  assert.match(fs.readFileSync(S('10_AdminRecoveryPanel.js'), 'utf8'), /\.addItem\("🗒 Routine Checks",\s+"showRoutineChecks"\)/);
  const html = fs.readFileSync(S('10c_RoutineChecksSidebar.html'), 'utf8');
  assert.match(html, /data-check="<\?= c\.name \?>"/);
  assert.match(html, /\.runRoutineCheck\(name\)/);
  assert.match(html, /role="status" aria-live="polite"/);
});
