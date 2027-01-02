'use strict';
// A student's home language (85_HomeLanguage.js, UX-010b, the operator's
// decision of 2026-11-30): behind the HOME_LANGUAGE switch, off by default;
// set on the student's page by their own teacher only; a machine-translated
// copy of this week's report made only on request, labeled as not checked;
// the English report never reads the field. Made-up students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const PROJECT_FILES = require('../../tools/gas-lint/project-map.json')['cas-ccps:teacher-dashboard'].files
  .map((f) => path.join(__dirname, '..', '..', f));
const AMY = ['1234567', 'ccpsnet.net'].join('@');
const BEN = ['7654321', 'ccpsnet.net'].join('@');

function setUp(switchValue) {
  const calls = [];
  const env = loadGasFiles(PROJECT_FILES,
    ['getStudentHomeLanguage', 'setStudentHomeLanguage', 'translateParentReport', 'generateWeeklyParentReports_',
      'renderWeeklyParentReportText_', 'LEDGER', 'LEDGER_COL_COUNT', 'HL', 'HL_HEADERS', 'TD_SETTINGS'],
    { LanguageApp: { translate: (text, from, to) => { calls.push([from, to]); return '[' + to + '] ' + text; } } });
  const { sandbox, exported } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  if (switchValue !== undefined) props.setProperty('HOME_LANGUAGE', switchValue);
  const L = exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(exported.LEDGER_COL_COUNT).fill('h'));
  [[AMY, TEACHER, 'Amy Madeup'], [BEN, 'someone.else@example.com', 'Ben Madeup']].forEach(([email, teacher, name]) => {
    const r = new Array(exported.LEDGER_COL_COUNT).fill('');
    r[L.TIMESTAMP] = new sandbox.Date(); r[L.GOOGLE_ID] = email; r[L.TEACHER_EMAIL] = teacher;
    r[L.COURSE_NAME] = 'Sports & Entertainment Marketing'; r[L.STUDENT_NAME] = name;
    ledger.appendRow(r);
  });
  return Object.assign(env, { ss, calls });
}

test('off by default: no field, nothing saved, nothing translated', () => {
  const { exported, ss, calls } = setUp();
  assert.deepEqual(JSON.parse(JSON.stringify(exported.getStudentHomeLanguage(AMY))), { success: true, enabled: false });
  assert.match(exported.setStudentHomeLanguage(AMY, 'es').error, /turned off in ⚙ Settings/);
  assert.match(exported.translateParentReport(AMY).error, /turned off in ⚙ Settings/);
  assert.equal(ss.getSheetByName('StudentHomeLanguage'), null);
  assert.equal(calls.length, 0);
});

test('on: the teacher sets, changes and clears a language, one row per student', () => {
  const { exported, ss } = setUp('all');
  const first = exported.getStudentHomeLanguage(AMY);
  assert.equal(first.enabled, true);
  assert.equal(first.language, '');
  assert.ok(first.languages.some((l) => l.code === 'es'));
  assert.equal(exported.setStudentHomeLanguage(AMY, 'es').languageName, 'Spanish');
  assert.equal(exported.setStudentHomeLanguage(AMY.toUpperCase(), 'vi').language, 'vi');
  const rows = ss.getSheetByName('StudentHomeLanguage').getDataRange().getValues();
  assert.deepEqual(rows[0], exported.HL_HEADERS);
  assert.equal(rows.length, 2, 'one row per student');
  assert.deepEqual([rows[1][exported.HL.STUDENT_EMAIL], rows[1][exported.HL.LANGUAGE], rows[1][exported.HL.TEACHER_EMAIL]], [AMY, 'vi', TEACHER]);
  assert.equal(exported.setStudentHomeLanguage(AMY, '').language, '', 'cleared');
  assert.match(exported.setStudentHomeLanguage(AMY, 'xx').error, /from the list/);
});

test('only the teacher\'s own students; the switch per course', () => {
  const { exported } = setUp('all');
  assert.match(exported.getStudentHomeLanguage(BEN).error, /Not one of your students/);
  assert.match(exported.setStudentHomeLanguage(BEN, 'es').error, /Not one of your students/);
  const other = setUp('8177'); // on for another course only
  assert.equal(other.exported.getStudentHomeLanguage(AMY).enabled, false);
});

test('the translated copy: on request, labeled in both languages, from the English text; the English report is unchanged', () => {
  const { exported, calls } = setUp('all');
  assert.match(exported.translateParentReport(AMY).error, /Set the student's home language first/);
  const englishBefore = exported.renderWeeklyParentReportText_(exported.generateWeeklyParentReports_(undefined, AMY).reports[0]);
  exported.setStudentHomeLanguage(AMY, 'es');
  assert.equal(calls.length, 0, 'setting a language translates nothing');
  const englishAfter = exported.renderWeeklyParentReportText_(exported.generateWeeklyParentReports_(undefined, AMY).reports[0]);
  assert.equal(englishAfter, englishBefore, 'the English report does not read the field');
  const tr = exported.translateParentReport(AMY);
  assert.equal(tr.success, true);
  assert.ok(calls.every(([from, to]) => from === 'en' && to === 'es'));
  assert.match(tr.subject, /^\[es\] .* \(Spanish, machine translation\)$/);
  assert.match(tr.text, /^\[es\] Machine translation \(Google Translate\)[^\n]*\n\(Machine translation \(Google Translate\)[^)]*not been checked by the teacher[^)]*\)\n\n\[es\] /);
  assert.match(tr.text, /\n\n\[es\] Weekly progress for Amy\n/, 'the body is the English report, translated');
});

test('the switch is a ⚙ Settings switch and a dashboard setting key', () => {
  const { exported } = setUp();
  assert.ok(exported.TD_SETTINGS.some((s) => s.key === 'HOME_LANGUAGE' && /not checked by you/.test(s.on)));
  const shared = require('fs').readFileSync(path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00c_CentralLedgerShared.js'), 'utf8');
  assert.match(shared.slice(shared.indexOf('DASHBOARD_SETTING_KEYS')), /^[^;]*"HOME_LANGUAGE"/, 'the Ledger\'s nightly signal names it when set as a property');
});
