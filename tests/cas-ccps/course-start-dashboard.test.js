'use strict';
// Starting a course from the Teacher Dashboard (51d_CourseStartDashboard.js):
// the 📅 Lessons panel's "Start a course" sends the course's code, word,
// title and CTE export; the preview writes nothing; the start writes what
// startCourses() (51c) writes and records the course as a LIVE Courses row.
//
// The files are the Teacher Dashboard project's (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { loadGasFiles, zipBase64 } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00b_ScriptOwnerGuard.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js',
  '00h_SharedConfigWrite.js', '00i_CasTheme.js', '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '07_TeacherDashboard.js',
  '07c_DashboardPack.js', '80b_WarmUpPointsPanel.js', '81_FragileConcepts.js', '82_DoneForYou.js', '87b_SettingProblems.js', '36b_LastWeekParentReport.js',
  '83_FamilyContactLog.js', '85_HomeLanguage.js', '90_FeedbackHistory.js', '91_TalkRequests.js', '91d_TalkRequestTeacher.js', '94_ResultCorrections.js', '94b_ResultCorrectionTeacher.js', '95_CompetencyRatings.js',
  '74_TurnInCanvasCheck.js', '84_ClassMap.js', '97_ClassSchedule.js', '57b_StudentRecords.js', '55b_LessonAssignmentData.js', '55c_Lessons.js', '56_LessonPacing.js', '39i_HeldFeedbackTeacher.js',
  '32_CompetencyRubricImporter.js', '51b_CourseExport.js', '51c_CourseStart.js', '51d_CourseStartDashboard.js', '55e_Courses.js'].map(S);
const EXPOSE = ['startCourseFromDashboard', 'setCoursePacing', 'getLessonSchedule', 'courseInfo_', 'coursesTabForget_', 'CR_HEADERS', 'COURSES_TAB_HEADERS'];

// The same made-up export as course-start.test.js: three tasks, one optional.
const page = (title, body) => '<html><head><title>' + title + '</title></head><body>' + body + '</body></html>';
const EXPORT = [
  { name: 'imsmanifest.xml', text: '<manifest><organizations><organization><item identifier="root">' +
    '<item identifier="m1"><title>Learning about Retail</title>' +
    '<item identifier="i1" identifierref="r1"><title>Define retailing.</title></item>' +
    '<item identifier="i2" identifierref="r2"><title>(Optional) Identify retail trends.</title></item>' +
    '</item><item identifier="m2"><title>Selling</title>' +
    '<item identifier="i3" identifierref="r3"><title>Explain the selling process.</title></item>' +
    '</item></item></organization></organizations><resources>' +
    '<resource identifier="r1" href="wiki_content/define.html"/><resource identifier="r2" href="wiki_content/trends.html"/>' +
    '<resource identifier="r3" href="wiki_content/selling.html"/></resources></manifest>' },
  { name: 'wiki_content/define.html', text: page('Define retailing.', '<p>Definition should include</p><ul><li>selling to consumers</li></ul><p>Process/Skill Questions:</p><ul><li>Who is a retailer?</li></ul>') },
  { name: 'wiki_content/trends.html', text: page('(Optional) Identify retail trends.', '<p>Identification should include online shopping.</p>') },
  { name: 'wiki_content/selling.html', text: page('Explain the selling process.', '<p>Explanation should include the steps of a sale.</p>') },
];
const START = { code: '8199', word: 'Retail', title: 'Retail Marketing', name: 'Retail Course.imscc', base64: zipBase64(EXPORT) };

function setUp(opts) {
  const o = opts || {};
  const env = loadGasFiles(FILES, EXPOSE);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', o.teacher || 'teacher@example.com');
  const cr = ss.insertSheet('CompetencyRubrics');
  cr.appendRow(env.exported.CR_HEADERS.slice());
  cr.appendRow(['8175-1', '8175', 1, 'Duty', 'Define retailing', 'Define retailing.', '[]', '["Why do stores exist?"]', '']);
  const reg = ss.insertSheet('CompetencyRegistry');
  reg.appendRow(['competency_id', 'competency_text', 'subject', 'grade_band', 'strand', 'teacher_email', 'active']);
  reg.appendRow(['8175-1', 'Define retailing.', 'Marketing', '9-12', 'Duty', '', 'TRUE']);
  if (o.noSchedule) return Object.assign(env, { ss });
  const ls = ss.insertSheet('LessonSchedule');
  ls.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release']);
  if (!o.emptySchedule) ls.appendRow(['8175', '8175-L01', 'Lesson 01', '', 'CAS-8175-L01', '', '']);
  return Object.assign(env, { ss });
}

const rows = (ss, tab) => ss.getSheetByName(tab).getDataRange().getValues();
const plain = (v) => JSON.parse(JSON.stringify(v));

test('the preview reads the export the teacher chose and writes nothing, not even the Courses tab', () => {
  const env = setUp();
  const before = ['CompetencyRubrics', 'CompetencyRegistry'].map((t) => JSON.stringify(rows(env.ss, t)));
  const out = plain(env.exported.startCourseFromDashboard(START));
  assert.deepEqual(out, { success: true, applied: false, again: false, code: '8199', title: 'Retail Marketing',
    competencies: 3, optional: [2], dutyAreas: 2, withoutQuestions: [2, 3] });
  assert.deepEqual(['CompetencyRubrics', 'CompetencyRegistry'].map((t) => JSON.stringify(rows(env.ss, t))), before);
  assert.equal(rows(env.ss, 'Courses').length, 1, 'the tab, made with its header, holds no row');
  assert.equal(env.ss.getSheetByName('_CONFIG'), null, 'no setting written');
});

test('a new install: with the empty LessonSchedule tab Finish Setup makes, 📅 Lessons opens and a course can be started', () => {
  assert.match(setUp({ noSchedule: true }).exported.getLessonSchedule().error, /Run 🏁 Finish Setup/, 'before it, the panel says what to do');
  const empty = plain(setUp({ emptySchedule: true }).exported.getLessonSchedule());
  assert.equal(empty.success, true, 'the panel draws, Start a course with it');
  assert.ok(empty.courses.length === 3 && empty.courses.every((c) => c.ready > 0), 'the courses in the repo have lessons to add');
  assert.match(setUp({ emptySchedule: true }).exported.setCoursePacing('8175', '', false).error, /LessonSchedule tab has no lessons yet/);
  const page = require('fs').readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /c\.ready \? 'This course comes with ' \+ c\.ready \+ ' lessons, not on your schedule yet\./, 'and the panel says so, not "No lessons yet"');
  const env = setUp({ emptySchedule: true }); // each call from the page is its own run
  assert.equal(env.exported.startCourseFromDashboard(Object.assign({ apply: true }, START)).success, true);
  assert.deepEqual(plain(env.exported.getLessonSchedule()).courses.filter((c) => c.code === '8199').map((c) => c.ready), [0], 'a course just started has none');
});

test('starting writes what startCourses writes, records a LIVE Courses row, and the schedule lists the course to start its lessons', () => {
  const env = setUp();
  const out = env.exported.startCourseFromDashboard(Object.assign({ apply: true }, START));
  assert.equal(out.success, true);
  assert.equal(out.applied, true);
  assert.deepEqual(rows(env.ss, 'CompetencyRubrics').slice(1).map((r) => r[0]), ['8175-1', '8199-1', '8199-2', '8199-3']);
  assert.deepEqual(rows(env.ss, 'CompetencyRegistry').slice(1).map((r) => r[0]), ['8175-1', '8199-1', '8199-2', '8199-3']);
  const setting = rows(env.ss, '_CONFIG').filter((r) => r[0] === 'SCHOOL_COURSES')[0];
  assert.match(setting[1], /,8199=Retail$/);
  env.exported.coursesTabForget_();
  assert.deepEqual(plain(env.exported.courseInfo_('8199')), { code: '8199', word: 'Retail', title: 'Retail Marketing',
    docTitle: 'Retail Marketing', subject: '', persona: '', competencies: 3 }), 'the document title is the title';
  const row = rows(env.ss, 'Courses')[1];
  const at = (h) => row[env.exported.COURSES_TAB_HEADERS.indexOf(h)];
  assert.equal(at('export_file'), 'Retail Course.imscc');
  assert.equal(at('note'), 'Started from the dashboard, Retail Course.imscc');
  const schedule = env.exported.getLessonSchedule();
  assert.deepEqual(schedule.courses.filter((c) => c.code === '8199').map((c) => c.lessons.length), [0]);
});

test('starting the same course again replaces its rows and keeps one Courses row', () => {
  const env = setUp();
  env.exported.startCourseFromDashboard(Object.assign({ apply: true }, START));
  env.exported.coursesTabForget_();
  assert.equal(env.exported.startCourseFromDashboard(START).again, true, 'the preview says it is started already');
  env.exported.startCourseFromDashboard(Object.assign({ apply: true }, START, { title: 'Retail Marketing I' }));
  assert.deepEqual(rows(env.ss, 'CompetencyRubrics').slice(1).map((r) => r[0]), ['8175-1', '8199-1', '8199-2', '8199-3']);
  assert.equal(rows(env.ss, 'Courses').length, 2);
  assert.equal(rows(env.ss, 'Courses')[1][2], 'Retail Marketing I');
  assert.equal(rows(env.ss, 'CompetencyRegistry')[4][2], 'Retail Marketing I');
});

test('what can\'t start is said in the teacher\'s words, and nothing is written', () => {
  const env = setUp();
  const err = (o) => env.exported.startCourseFromDashboard(Object.assign({}, START, o, { apply: true })).error;
  assert.equal(err({ code: '8175' }), 'The course is built in: run importCourseData() for it.');
  assert.equal(err({ code: '81' }), "The code isn't four digits.");
  assert.equal(err({ word: '' }), 'The word (the word a class\'s course name uses for it) is missing or not letters.');
  assert.equal(err({ name: 'notes.docx' }), 'Choose the course\'s export from the CTE Resource Center (.imscc) first.');
  assert.match(err({ base64: Buffer.from('not a zip').toString('base64') }), /^That file couldn't be opened as a course export/);
  assert.equal(err({ base64: zipBase64([{ name: 'imsmanifest.xml', text: '<manifest/>' }]) }), 'The export has no task pages.');
  assert.deepEqual(rows(env.ss, 'CompetencyRubrics').slice(1).map((r) => r[0]), ['8175-1']);
  assert.equal(env.ss.getSheetByName('_CONFIG'), null);
  const other = setUp({ teacher: 'someone.else@example.com' });
  assert.deepEqual(plain(other.exported.startCourseFromDashboard(Object.assign({ apply: true }, START))),
    { success: false, error: 'Not authorized.' });
});

test('the panel: the form is below the schedule, its buttons reach csStartAction, and the script is in the page', () => {
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /'<div id="ld-drafts"><\/div>' \+ html \+ csStartHtml\(\);/);
  assert.match(page, /if \(\/\^cs-\/\.test\(act\)\) return csStartAction\(act\);/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /pageScriptJs_\("51d_CourseStartScript"\)/);
  const client = fs.readFileSync(S('51d_CourseStartScript.html'), 'utf8');
  assert.match(client, /data-ld="cs-preview"/);
  assert.match(client, /data-ld="cs-start"/);
  assert.match(client, /\.startCourseFromDashboard\(\{ code: val\("cs-code"\), word: val\("cs-word"\), title: val\("cs-title"\),/);
});
