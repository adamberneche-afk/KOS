'use strict';
// 43b_DeployReportJob.js: four projects set up their own 6-hour deploy report
// from work that runs anyway (a dashboard opened, the setup wizard, a family
// mail run), and set it up again when it stops. Pins: one job, never two; a
// working job, and one set up from the editor, is left alone; the usual call
// reads one property and touches no trigger; a failure never reaches the page;
// the demo page and a refused viewer set up nothing. The wizard's own call is
// in setup-wizard.test.js, the family run's in family-mail-sentinel.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const TEACHER = 'teacher@example.com'; // the sandbox's default signed-in user
const HOUR = 3600 * 1000;
const KEY = 'DEPLOY_REPORT_AT';

function load(project, expose, overrides) {
  const files = MAP['cas-ccps:' + project].files.map((f) => path.join(ROOT, f));
  const env = loadGasFiles(files, expose.concat(['ensureDeployReportJob_', 'deployReportRan_', 'reportDeployVersion']), overrides);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  ss.insertSheet('Ledger').appendRow(new Array(27).fill('h'));
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const jobs = () => sandbox.ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'reportDeployVersion');
  return Object.assign(env, { ss, props, jobs, ensure: env.exported.ensureDeployReportJob_ });
}
const viewer = (email) => ({ Session: { getActiveUser: () => ({ getEmail: () => email }),
  getEffectiveUser: () => ({ getEmail: () => TEACHER }), getScriptTimeZone: () => 'America/New_York' } });
const near = (props) => Math.abs(Number(props.getProperty(KEY)) - Date.now()) < 60 * 1000;

test('the four projects that report to the Ledger or watch their permissions carry it, and no other', () => {
  const having = Object.keys(MAP).filter((k) => (MAP[k].files || []).includes('cas-ccps/scripts/43b_DeployReportJob.js'));
  assert.deepEqual(having.sort(), ['cas-ccps:family-sentinel', 'cas-ccps:student-dashboard', 'cas-ccps:teacher-dashboard',
    'cas-ccps:unified-manual']);
});

test('opening the Teacher Dashboard sets the job up once; another viewer\'s refused call sets up nothing', () => {
  const env = load('teacher-dashboard', ['getWaitingStrip']);
  assert.equal(env.exported.getWaitingStrip().success, true);
  assert.equal(env.jobs().length, 1);
  assert.ok(near(env.props));
  env.exported.getWaitingStrip();
  assert.equal(env.jobs().length, 1, 'the strip asks every minute');
  const other = load('teacher-dashboard', ['getWaitingStrip'], viewer('student@example.com'));
  assert.equal(other.exported.getWaitingStrip().success, false);
  assert.equal(other.jobs().length, 0);
});

test('opening the Student Dashboard sets the job up; the demo page sets up nothing', () => {
  const demo = load('student-dashboard', ['getDemoDashboardData', 'getStudentDashboardData']);
  demo.sandbox.doGet({ parameter: { demo: '1' } });
  assert.ok(demo.exported.getDemoDashboardData().dashboard);
  assert.equal(demo.jobs().length, 0);
  assert.equal(demo.props.getProperty(KEY), null);
  demo.exported.getStudentDashboardData();
  demo.exported.getStudentDashboardData();
  assert.equal(demo.jobs().length, 1);
});

test('📋 View My Setup Details sets the Unified Manual\'s job up again when it has stopped', () => {
  const env = load('unified-manual', ['showTeacherSummary']);
  env.sandbox.DocumentApp.getUi = () => ({ alert() {}, ButtonSet: { OK: 'OK' } });
  env.exported.showTeacherSummary();
  const [first] = env.jobs();
  env.props.setProperty(KEY, String(Date.now() - 10 * HOUR));
  env.exported.showTeacherSummary();
  assert.equal(env.jobs().length, 1);
  assert.notEqual(env.jobs()[0], first, 'a new job in place of the one that stopped');
});

test('a job that ran in the last 9 hours costs one property read: no trigger call, no lock', () => {
  const env = load('teacher-dashboard', []);
  env.props.setProperty(KEY, String(Date.now() - 8.9 * HOUR));
  const touched = (what) => () => { throw new Error(what + ' called'); };
  env.sandbox.ScriptApp.getProjectTriggers = touched('getProjectTriggers');
  env.sandbox.LockService.getScriptLock = touched('getScriptLock');
  const errors = [];
  env.sandbox.console.error = (m) => errors.push(m);
  assert.equal(env.ensure(), false);
  assert.deepEqual(errors, []);
});

test('a job set up from the editor before this existed is left as it is', () => {
  const env = load('teacher-dashboard', []);
  env.sandbox.ScriptApp.newTrigger('reportDeployVersion').timeBased().everyHours(6).create();
  const [mine] = env.jobs();
  assert.equal(env.ensure(), false);
  assert.deepEqual(env.jobs(), [mine]);
  assert.ok(near(env.props), 'timed from now on');
  assert.equal(env.ensure(), false);
  env.props.setProperty(KEY, String(Date.now() - 9.1 * HOUR));
  assert.equal(env.ensure(), true, 'and replaced only once it misses a run');
  assert.equal(env.jobs().length, 1);
  assert.notEqual(env.jobs()[0], mine);
});

test('Google refusing the trigger never reaches the page, and isn\'t tried again on every call', () => {
  const env = load('teacher-dashboard', ['getWaitingStrip']);
  let tries = 0;
  env.sandbox.ScriptApp.newTrigger = () => { tries++; throw new Error('This script has too many triggers.'); };
  const errors = [];
  env.sandbox.console.error = (m) => errors.push(String(m));
  assert.equal(env.exported.getWaitingStrip().success, true);
  assert.equal(env.exported.getWaitingStrip().success, true);
  assert.equal(tries, 1);
  assert.match(errors.join('\n'), /\[DeployReportJob\] Not set up: This script has too many triggers\./);
  env.props.setProperty(KEY, String(Date.now() - 10 * HOUR));
  env.ensure();
  assert.equal(tries, 2, 'nine hours on');
});

test('a time that can\'t be saved sets nothing up, rather than a new job on every call', () => {
  const env = load('teacher-dashboard', []);
  env.sandbox.console.error = () => {};
  env.sandbox.PropertiesService.getScriptProperties = () => ({ getProperty: () => null, setProperty: () => { throw new Error('quota'); } });
  assert.equal(env.ensure(), false);
  assert.equal(env.jobs().length, 0);
  env.sandbox.console.log = () => {};
  env.exported.deployReportRan_({ triggerUid: '1' }); // and never stops the report itself
});

test('two pages opened together: the one without the lock, or behind the other, sets up nothing', () => {
  const env = load('student-dashboard', []);
  const lock = env.sandbox.LockService.getScriptLock();
  const real = lock.tryLock;
  let waited = null;
  lock.tryLock = (ms) => { waited = ms; return false; };
  assert.equal(env.ensure(), false);
  assert.equal(waited, 0, 'a student\'s page never waits for it');
  assert.equal(env.props.getProperty(KEY), null, 'so the next call looks again');
  lock.tryLock = (ms) => { env.props.setProperty(KEY, String(Date.now())); return real(ms); }; // the other page just finished
  assert.equal(env.ensure(), false);
  assert.equal(env.jobs().length, 0);
  assert.equal(lock.hasLock(), false, 'released');
  lock.tryLock = real;
  env.props.deleteProperty(KEY);
  assert.equal(env.ensure(), true);
  assert.equal(lock.hasLock(), false);
});

for (const project of ['teacher-dashboard', 'student-dashboard', 'unified-manual', 'family-sentinel']) {
  test(project + ': the job says it ran, even when a missing permission fails the run; a run by hand doesn\'t', () => {
    const EVENT = { triggerUid: '1' };
    const ok = load(project, []);
    ok.exported.reportDeployVersion();
    ok.exported.reportDeployVersion({});
    assert.equal(ok.props.getProperty(KEY), null, 'as run.js once asked for, before anything had set the job up');
    assert.equal(ok.ensure(), true, 'so the job is still set up');
    assert.equal(ok.jobs().length, 1);
    ok.props.setProperty(KEY, String(Date.now() - 10 * HOUR));
    ok.exported.reportDeployVersion(EVENT);
    assert.ok(near(ok.props));
    const denied = () => { throw new Error('You do not have permission to call SpreadsheetApp.openById. Required permissions: https://x'); };
    const bad = load(project, []);
    bad.sandbox.SpreadsheetApp.openById = denied;
    assert.throws(() => bad.exported.reportDeployVersion(EVENT), /is missing a permission: spreadsheets/);
    assert.ok(near(bad.props));
  });
}
