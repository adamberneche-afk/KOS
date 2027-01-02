'use strict';
// ⚙️ Admin Controls › 🏁 Finish Setup (35c; the operator, 12-20: no script
// editor in an install). Pins: it refuses a spreadsheet that isn't the Ledger
// or has no _CONFIG tab (the wizard makes it); one run sets the teacher's
// address and name, the overnight email, M2_ENABLED, turn-in codes for every
// course (unless the switch has a value) and every trigger the
// setup checklist expects, the course data from the files the push carries,
// and the flows' tabs; a push without those files is a SKIPPED step that says
// what to do, not a failure; a failing step is reported and the rest run;
// a second run changes nothing; the wizard seeds _CONFIG itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, letScriptsMakeFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function load(opts = {}) {
  const env = loadGasFiles(FILES, ['finishSetupRun_', 'finishSetupSummary_', 'finishSetupPrecheck_', 'finishSetupSteps_',
    'SETUP_STATUS_TRIGGERS', 'LC_JOBS']);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  if (!opts.noLedger) ss.insertSheet('Ledger');
  if (!opts.noConfig) ss.insertSheet('_CONFIG').appendRow(['Key', 'Value']);
  letScriptsMakeFiles(sandbox); // a blank file for each part that needs one (68b)
  return Object.assign(env, { ss, props });
}

// Answers the name's question; "Who helps you with KOS?" is left blank (setting-problems.test.js has that one).
const ui = (name) => ({ ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 'OK' },
  prompt: (title, asks) => ({ getSelectedButton: () => (name ? 'OK' : 'CANCEL'),
    getResponseText: () => (/^Who helps you/.test(asks) ? '' : name || '') }) });
const COURSE_DATA = 'Course data (competencies, rubrics, pacing guide)';
const handlers = (env) => env.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()).sort();

test('it runs only in the Ledger, once the wizard has made _CONFIG', () => {
  assert.match(load({ noLedger: true }).exported.finishSetupPrecheck_(), /isn't the Central Ledger/);
  assert.match(load({ noConfig: true }).exported.finishSetupPrecheck_(), /Run the setup wizard in the Unified Manual/);
  assert.equal(load().exported.finishSetupPrecheck_(), '');
});

test('an install\'s Ledger whose _CONFIG tab was never made knows itself by the ID run.js built in, and says what to do', () => {
  const env = load({ noConfig: true });
  ['CENTRAL_LEDGER_SS_ID', 'ADMIN_SS_ID'].forEach((k) => env.props.deleteProperty(k)); // an install's Ledger has neither
  assert.match(env.exported.finishSetupPrecheck_(), /isn't the Central Ledger/, 'without the built-in ID it can\'t tell');
  env.sandbox.INSTALL_VALUES = { CENTRAL_LEDGER_SS_ID: env.ss.getId() };
  assert.match(env.exported.finishSetupPrecheck_(), /no _CONFIG tab yet\. Run the setup wizard[\s\S]*Run Admin \+ Teacher Setup, or .*Re-Run Setup \(Advanced\)/);
});

test('one run: the teacher, the overnight email, warm-ups on, every expected trigger, the flows\' tabs', () => {
  const env = load();
  const res = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('Ms. Teacher') })));
  const by = Object.fromEntries(res.results.map((r) => [r.what, r]));
  assert.deepEqual(res.results.filter((r) => r.status === 'FAILED'), [], 'nothing failed');
  assert.equal(by['The teacher\'s address and name'].note, 'address and name set');
  assert.equal(env.props.getProperty('TEACHER_EMAIL'), 'teacher@example.com', 'the account that owns the install');
  assert.equal(env.props.getProperty('TEACHER_NAME'), 'Ms. Teacher');
  assert.equal(env.props.getProperty('M2_ENABLED'), 'true');
  const config = Object.fromEntries(env.ss.getSheetByName('_CONFIG').getDataRange().getValues());
  assert.equal(config.ADMIN_NOTIFY_EMAIL, 'teacher@example.com');
  assert.equal(config.TURN_IN_CODE_COURSES, 'all', 'turn-in codes on for every course');
  assert.equal(Object.keys(config).filter((k) => /^WORK_TEMPLATE_/.test(k) && config[k]).length, 3, 'a blank file for each part that needs one');
  assert.equal(by['Turn-in codes for every course (TURN_IN_CODE_COURSES)'].note, 'on for every course');
  assert.equal(by[COURSE_DATA].status, 'OK', by[COURSE_DATA].note);
  assert.match(by[COURSE_DATA].note, /^20 pacing unit\(s\), \d+ no-school day\(s\)$/);
  assert.equal(env.ss.getSheetByName('CompetencyRubrics').rows.length - 1, 322);
  // Every trigger showSetupStatus() expects, and the Ledger cycle in place of the frequent jobs' own.
  const expected = env.exported.SETUP_STATUS_TRIGGERS.map((t) => t.fn).concat(['runLedgerCycle']).sort();
  assert.deepEqual(handlers(env), expected);
  // Every lesson and warm-up tab, so nothing is left for the script editor (audit finding 35).
  ['LessonContext', 'CompetencyRegistry', 'AlignmentLog', 'ReportRegistry', 'StudentProfiles', 'WarmUpQueue', 'WarmUpRegistry',
    'ClassSchedule', 'PacingGuide', 'CompetencyRubrics', 'LessonSchedule'].forEach((t) => assert.ok(env.ss.getSheetByName(t), t));
  const head = (t) => env.ss.getSheetByName(t).rows[0];
  assert.deepEqual([...head('ClassSchedule')], ['teacher_email', 'period', 'day_type', 'course_name', 'active']);
  assert.deepEqual([...head('LessonSchedule')].slice(0, 4), ['course', 'lesson_key', 'lesson', 'start_date'], 'the dashboard\'s 📅 Lessons, where a course is started, needs the tab');
  assert.equal(env.ss.getSheetByName('LessonSchedule').rows.length, 1, 'its lessons are step 9\'s');
  assert.deepEqual([...head('WarmUpRegistry')].slice(13), ['extra_credit_checked', 'course'], 'the columns 25 reads');
  assert.ok(JSON.parse(env.props.getProperty('LEDGER_CYCLE_JOBS')).includes('runAlignmentLogBackfill_'), 'the lesson log\'s backfill runs in the cycle');
  assert.ok(res.missing.some((m) => /Tab ClassSchedule/.test(m) && /More ▾ › Class schedule/.test(m)), 'the classes are left to the teacher, and it says where');
  assert.ok(!res.missing.some((m) => /Tab (LessonContext|AlignmentLog|StudentProfiles|WarmUpQueue)/.test(m)));
  ['FlowPrompts', 'FlowBuildSpec', 'Preflight'].forEach((t) => assert.ok(env.ss.getSheetByName(t), t));
  assert.ok(res.missing.every((m) => /^\[[2-7]\]/.test(m)), 'only steps up to 7: the flows and the test student come after');
  const summary = env.exported.finishSetupSummary_(res);
  assert.match(summary, /^✓ The teacher's address and name: address and name set$/m);
  assert.match(summary, /^✓ Course data/m);
  assert.match(summary, /Left by hand: build the Studio flows/);
  assert.doesNotMatch(summary, /teacher@example\.com/, 'no address in the summary');

  const again = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('Someone else') })));
  assert.deepEqual(handlers(env), expected, 'a second run adds no trigger');
  assert.equal(again.results[0].note, 'already set');
  assert.equal(env.props.getProperty('TEACHER_NAME'), 'Ms. Teacher', 'never overwritten');
  assert.equal(again.results.find((r) => /^Turn-in codes/.test(r.what)).note, 'already set (all)');
});

test('a push without the course files: the step is skipped, naming what is missing and what to do; the rest runs', () => {
  const env = load();
  ['CompetencyRegistry', 'CompetencyRubrics', 'PacingGuide_CAS_Context'].forEach((n) => { env.sandbox.HtmlService._files[n] = null; });
  const res = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('Ms. Teacher') })));
  const course = res.results.find((r) => r.what === COURSE_DATA);
  assert.equal(course.status, 'SKIPPED');
  assert.match(course.note, /^CompetencyRegistry: tab missing or empty; .*PacingGuide: 0 unit\(s\), expected 20\. Push the Central Ledger again \(kos push\), then run this again$/);
  assert.deepEqual(res.results.filter((r) => r.status === 'FAILED'), []);
});

test('turn-in codes: a value already set, "off" included, is the teacher\'s and stays', () => {
  const env = load();
  env.ss.getSheetByName('_CONFIG').appendRow(['TURN_IN_CODE_COURSES', 'off']);
  const res = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('Ms. Teacher') })));
  assert.equal(res.results.find((r) => /^Turn-in codes/.test(r.what)).note, 'already set (off)');
  const rows = env.ss.getSheetByName('_CONFIG').getDataRange().getValues().filter((r) => r[0] === 'TURN_IN_CODE_COURSES');
  assert.deepEqual(rows, [['TURN_IN_CODE_COURSES', 'off']]);
});

test('warm-ups turned off by hand stay off when Finish Setup runs again, and both places say so', () => {
  const env = load();
  env.props.setProperty('M2_ENABLED', 'false');
  const res = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('Ms. Teacher') })));
  const step = res.results.find((r) => /^Warm-ups on/.test(r.what));
  assert.equal(step.status, 'SKIPPED');
  assert.match(step.note, /^M2_ENABLED is set to false here, so warm-ups and the nightly lesson plans stay off\. Set it to true/);
  assert.equal(env.props.getProperty('M2_ENABLED'), 'false');
  assert.ok(res.missing.some((m) => /M2_ENABLED = true here: it is set to false, so warm-ups are off/.test(m)));
  env.props.setProperty('M2_ENABLED', 'TRUE'); // what reads it wants "true" exactly
  env.exported.finishSetupRun_({ ui: ui('Ms. Teacher') });
  assert.equal(env.props.getProperty('M2_ENABLED'), 'true');
});

test('no name given: that step is skipped and says so; a failing step is reported and the rest run', () => {
  const env = load();
  env.sandbox.installLessonPlanTrigger = () => { throw new Error('quota'); };
  const res = JSON.parse(JSON.stringify(env.exported.finishSetupRun_({ ui: ui('') })));
  assert.equal(res.results[0].status, 'SKIPPED');
  assert.match(res.results[0].note, /no name given/);
  const nightly = res.results.find((r) => r.what === 'Nightly and weekly jobs');
  assert.deepEqual([nightly.status, nightly.note], ['FAILED', 'quota']);
  assert.equal(res.results[res.results.length - 1].status, 'OK', 'the steps after it ran');
  assert.match(env.exported.finishSetupSummary_(res), /1 step\(s\) failed: fix what each says and run Finish Setup again/);
});

test('the menu has it, and the setup wizard seeds _CONFIG so Finish Setup comes next', () => {
  const src = (f) => fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts', f), 'utf8');
  assert.match(src('10_AdminRecoveryPanel.js'), /\.addItem\("🏁 Finish Setup",\s*"finishSetup"\)/);
  const wizard = src('16_UnifiedManualSetup.js');
  const body = (fn) => wizard.slice(wizard.indexOf('function ' + fn + '('), wizard.indexOf('\n}\n', wizard.indexOf('function ' + fn + '(')));
  assert.match(body('_seedLedgerAndReport_'), /_seedLedgerConfigTab_\(\)/);
  for (const fn of ['runSetupWizard', 'runTeacherSetup_']) assert.match(body(fn), /_seedLedgerAndReport_\(\)/, fn);
  assert.match(src('00_SharedConfig.js'), /function seedLedgerConfigTab\(\) \{\n.*requireScriptOwnerInteractive_\(\).*\n {2}return _seedLedgerConfigTab_\(\);/);
});
