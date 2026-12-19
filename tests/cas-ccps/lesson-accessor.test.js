'use strict';
// 55c_Lessons.js is the one way code reads lessons (PLAN_COURSE_LIBRARY_2026-12.md,
// phase 1). These tests hold every reader to it and show that it returns the
// generated data unchanged, so moving the readers onto it changed nothing.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const DIR = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const S = (f) => path.join(DIR, f);
const GLOBALS = ['LESSON_ASSIGNMENTS', 'LESSON_ORDER', 'LESSON_PARTS', 'DASH_LESSON_INFO', 'DASH_LESSON_ORDER'];
// The files that define the data, and the accessor itself.
const OWNERS = ['55b_LessonAssignmentData.js', '13c_StudentDashboardLessons.js', '55c_Lessons.js'];

// The code with comments and string literals blanked, so a name in a log line
// or a header doesn't count as a read.
function codeOnly(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""')
    .replace(/\/\/[^\n]*/g, ' ');
}

test('no script reads the generated lesson globals except through 55c', () => {
  const pattern = new RegExp('\\b(' + GLOBALS.join('|') + ')\\b');
  const offenders = fs.readdirSync(DIR)
    .filter((f) => f.endsWith('.js') && OWNERS.indexOf(f) === -1)
    .filter((f) => pattern.test(codeOnly(fs.readFileSync(S(f), 'utf8'))));
  assert.deepStrictEqual(offenders, [], 'read lessons through 55c_Lessons.js: ' + offenders.join(', '));
});

test('the accessor returns the generated data itself, for every lesson, course and part', () => {
  const { sandbox } = loadGasFiles(
    [S('55b_LessonAssignmentData.js'), S('13c_StudentDashboardLessons.js'), S('55c_Lessons.js')],
    ['LESSON_ASSIGNMENTS', 'LESSON_ORDER', 'LESSON_PARTS', 'DASH_LESSON_INFO', 'DASH_LESSON_ORDER']);
  const run = (expr) => require('vm').runInContext(expr, sandbox);
  assert.strictEqual(run('lessonAll_() === LESSON_ASSIGNMENTS'), true);
  assert.strictEqual(run('lessonOrderAll_() === LESSON_ORDER'), true);
  assert.strictEqual(run('lessonPartsAll_() === LESSON_PARTS'), true);
  assert.strictEqual(run('dashLessonInfoAll_() === DASH_LESSON_INFO'), true);
  assert.strictEqual(run('dashLessonOrderAll_() === DASH_LESSON_ORDER'), true);
  const keys = run('Object.keys(LESSON_ASSIGNMENTS)');
  assert.ok(keys.length > 0);
  assert.strictEqual(run('Object.keys(LESSON_ASSIGNMENTS).every(k => lessonGet_(k) === LESSON_ASSIGNMENTS[k])'), true);
  assert.strictEqual(run('Object.keys(LESSON_ASSIGNMENTS).every(k => lessonParts_(k) === LESSON_PARTS[k])'), true);
  assert.strictEqual(run('Object.keys(LESSON_ORDER).every(c => lessonOrder_(c) === LESSON_ORDER[c])'), true);
  assert.strictEqual(run('lessonGet_("0000-NONE")'), undefined);
  assert.strictEqual(run('JSON.stringify(lessonOrder_("0000"))'), '[]');
});

test('in a project without the generated data, the accessor says so without throwing', () => {
  const { sandbox } = loadGasFiles([S('55c_Lessons.js')], []);
  const run = (expr) => require('vm').runInContext(expr, sandbox);
  ['lessonAll_()', 'lessonOrderAll_()', 'lessonPartsAll_()', 'dashLessonInfoAll_()', 'dashLessonOrderAll_()']
    .forEach((e) => assert.strictEqual(run(e), null, e));
  assert.strictEqual(run('lessonGet_("8175-L01")'), undefined);
  assert.strictEqual(run('JSON.stringify(lessonOrder_("8175"))'), '[]');
  assert.strictEqual(run('lessonParts_("8175-L01")'), undefined);
});
