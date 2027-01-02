'use strict';
// The Teacher Dashboard audit's quick wins (2026-11-28): one name for the
// page, a lang attribute, a <main> landmark with a skip link, one badge on
// a row that couldn't be checked, a Student Context render error that says
// so with a retry, a marketing placeholder for key vocabulary, a turn-in
// notice in plain words (no setting name the teacher can't change), and
// "Today's lesson" read from LessonSchedule, the source the lesson picker
// and the warm-ups follow.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const page = fs.readFileSync(path.join(CC, '07_TeacherDashboardPage.html'), 'utf8');
const server = fs.readFileSync(path.join(CC, '07_TeacherDashboard.js'), 'utf8');

test('one name: Teacher Dashboard, in the tab title and the header', () => {
  assert.match(page, /<title>Teacher Dashboard<\/title>/);
  assert.match(page, /<h1>📊 Teacher Dashboard<\/h1>/);
  assert.match(server, /\.setTitle\("Teacher Dashboard"\)/);
  assert.doesNotMatch(page + server, /Assignment Dashboard/);
});

test('a lang attribute, a <main> landmark and a skip link to it', () => {
  assert.match(page, /<html lang="en">/);
  assert.match(page, /document\.documentElement\.lang = "en"/, 'set again in case HtmlService drops it');
  assert.match(page, /<main id="main" class="main" tabindex="-1"/);
  const body = page.indexOf('<body>');
  const skip = page.indexOf('<a class="skip-link" href="#main">');
  assert.ok(skip > body && skip < page.indexOf('<header>'), 'the skip link is the first thing in the body');
  assert.match(page, /\.skip-link:focus\{left:8px\}/, 'it shows when focused');
});

test('a row the pipeline is handling does not also say "Not checked yet"', () => {
  assert.match(page, /\$\{pipelineBadge && s\.evalState === "NOT_CHECKED" \? "" :/);
});

test('a Student Context render error says so and offers Try again', () => {
  const at = page.indexOf('function showStudentContext()');
  const fn = page.slice(at, page.indexOf('\n}\n', at));
  assert.match(fn, /try \{ renderTeacherRoster\(result\); \} catch \(e\)/);
  assert.match(fn, /onclick="showStudentContext\(\)">Try again<\/button>/);
});

test('key vocabulary\'s placeholder is a marketing example', () => {
  assert.match(page, /id="f-vocab" placeholder="sponsorship, target market, brand loyalty/);
  assert.doesNotMatch(page, /irony/);
});

test('the turn-in notices name no setting key (teacher-visible strings only)', () => {
  const strings = page.match(/'[^'\n]*'/g) || [];
  assert.ok(!strings.some((s) => s.includes('TURN_IN_CODE_COURSES')));
  assert.match(page, /Setup turns them on \(🏁 Finish Setup\), and changing that is a setup step, not a dashboard setting\./);
});

test('"Today\'s lesson" comes from LessonSchedule, per course', () => {
  const { exported: x, sandbox } = loadGasFiles(
    [path.join(CC, '00_SharedConfig.js'), path.join(CC, '55b_LessonAssignmentData.js'), path.join(CC, '55c_Lessons.js'), path.join(CC, '23_StudentProfileManager.js')],
    ['_spmScheduledLessonsLabel_', 'LESSON_ASSIGNMENTS']);
  const keys = Object.keys(x.LESSON_ASSIGNMENTS);
  const ss = sandbox.SpreadsheetApp.create('Ledger');
  const sheet = ss.insertSheet('LessonSchedule');
  sheet.appendRow(['course', 'lesson_key', 'lesson', 'start_date']);
  sheet.appendRow(['8175', keys[0], '', '2026-11-02']);
  sheet.appendRow(['8175', keys[1], '', '2026-11-20']);
  sheet.appendRow(['8175', keys[2], '', '2026-12-10']);
  sheet.appendRow(['8177', keys[3], '', '2026-12-10']);
  const label = x._spmScheduledLessonsLabel_(ss, '2026-11-28');
  assert.equal(label, '8175: ' + x.LESSON_ASSIGNMENTS[keys[1]].unitName, 'the latest started lesson; a course not started yet is left out');
  assert.equal(x._spmScheduledLessonsLabel_(ss, '2026-10-01'), '');
  assert.match(page, /"Today's lesson: " \+ r\.currentUnit/);
  assert.doesNotMatch(page, /Pacing guide: /);
});
