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

// ── The Lessons tab (phase 2) ───────────────────────────────────────────────

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const projectFiles = (p) => MAP[p].files.map((f) => path.join(ROOT, f));
const HEADERS = ['key', 'course', 'status', 'position', 'record_json', 'parts_json', 'card_json', 'updated_at', 'updated_by', 'note'];

// A project loaded whole, with a Ledger whose Lessons tab holds `rows`.
function withTab(project, rows, expose) {
  const env = loadGasFiles(projectFiles(project), expose || []);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  if (rows) {
    const tab = ss.insertSheet('Lessons');
    tab.appendRow(HEADERS);
    rows.forEach((r) => tab.appendRow(HEADERS.map((h) => (r[h] === undefined ? '' : r[h]))));
  }
  env.ss = ss;
  env.run = (expr) => require('vm').runInContext(expr, env.sandbox);
  return env;
}

// A real 55b record, changed: what a teacher's own version of a lesson looks like.
function recordLike(key, changes) {
  const vm = require('vm');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(S('55b_LessonAssignmentData.js'), 'utf8').replace(/^const /mg, 'var '), ctx);
  return Object.assign(JSON.parse(JSON.stringify(ctx.LESSON_ASSIGNMENTS['8175-L02'])), { key, code: key.split('-')[0] }, changes || {});
}
const live = (key, extra) => Object.assign({ key, course: key.split('-')[0], status: 'LIVE',
  record_json: JSON.stringify(recordLike(key, { unitName: 'Our own ' + key })) }, extra || {});

test('Lessons tab: no LIVE row leaves every reader on the generated data itself', () => {
  const env = withTab('cas-ccps:central-ledger', [live('8175-L02', { status: 'DRAFT' }), live('8175-L77', { status: 'OFF' })]);
  assert.strictEqual(env.run('lessonAll_() === LESSON_ASSIGNMENTS'), true);
  assert.strictEqual(env.run('lessonOrderAll_() === LESSON_ORDER'), true);
  assert.strictEqual(env.run('lessonPartsAll_() === LESSON_PARTS'), true);
  assert.strictEqual(env.run('lessonsTabProblems_().length'), 0);
});

test('Lessons tab: a LIVE row replaces a built-in lesson in place; the rest are the generated objects', () => {
  const env = withTab('cas-ccps:central-ledger', [live('8175-L02')]);
  assert.strictEqual(env.run('lessonGet_("8175-L02").unitName'), 'Our own 8175-L02');
  assert.strictEqual(env.run('lessonGet_("8175-L03") === LESSON_ASSIGNMENTS["8175-L03"]'), true);
  assert.strictEqual(env.run('lessonAll_() === LESSON_ASSIGNMENTS'), false);
  assert.strictEqual(env.run('JSON.stringify(lessonOrder_("8175")) === JSON.stringify(LESSON_ORDER["8175"])'), true,
    'a replaced lesson keeps its place');
  assert.strictEqual(env.run('lessonOrder_("8177") === LESSON_ORDER["8177"]'), true, 'another course is untouched');
  assert.strictEqual(env.run('LESSON_ASSIGNMENTS["8175-L02"].unitName === "Our own 8175-L02"'), false, 'the generated data is not changed');
});

test('Lessons tab: a new lesson goes at its position, or last; its parts are its own', () => {
  const parts = [{ key: '8175-L90-P1', part: 1, objective: 'Plan it' }, { key: '8175-L90-P2', part: 2, objective: 'Make it' }];
  const env = withTab('cas-ccps:central-ledger', [
    live('8175-L90', { position: 2, parts_json: JSON.stringify(parts) }),
    live('8175-L91'),
    live('8175-L01'), // replaces a lesson that has parts, and gives none
  ]);
  const order = env.run('JSON.stringify(lessonOrder_("8175"))');
  const list = JSON.parse(order);
  assert.deepStrictEqual(list.slice(0, 3), ['8175-L01', '8175-L90', '8175-L02']);
  assert.strictEqual(list[list.length - 1], '8175-L91');
  assert.strictEqual(env.run('lessonParts_("8175-L90").length'), 2);
  assert.strictEqual(env.run('lessonParts_("8175-L01")'), undefined, 'a row without parts_json has none');
  assert.strictEqual(env.run('lessonParts_("8175-L15") === LESSON_PARTS["8175-L15"]'), true);
});

test('Lessons tab: a row that cannot be used is skipped whole and named', () => {
  const env = withTab('cas-ccps:central-ledger', [
    live('8175-L02', { record_json: '{not json' }),
    live('8175-L03', { course: '8177' }),
    live('8175-L04', { record_json: JSON.stringify(recordLike('8175-L05')) }),
    live('8175-L06', { parts_json: JSON.stringify([{ key: '8175-L07-P1' }]) }),
    live('8175-L08', { position: 'second' }),
    live('8175-L09'),
    live('8175-L09'),
  ]);
  const problems = JSON.parse(env.run('JSON.stringify(lessonsTabProblems_())'));
  assert.deepStrictEqual(problems.map((p) => p.row), [2, 3, 4, 5, 6, 8]);
  assert.ok(problems.every((p) => p.why));
  assert.strictEqual(env.run('lessonGet_("8175-L02") === LESSON_ASSIGNMENTS["8175-L02"]'), true, 'the built-in lesson stays');
  assert.strictEqual(env.run('lessonGet_("8175-L09").unitName'), 'Our own 8175-L09', 'the first LIVE row for a key is used');
});

test('Lessons tab: a header without its columns is one problem and no row is used', () => {
  const env = loadGasFiles(projectFiles('cas-ccps:central-ledger'), []);
  const run = (expr) => require('vm').runInContext(expr, env.sandbox);
  const r = JSON.parse(run('JSON.stringify(lessonsTabParse_([["key", "status"], ["8175-L02", "LIVE"]]))'));
  assert.strictEqual(r.rows.length, 0);
  assert.strictEqual(r.problems.length, 1);
  assert.match(r.problems[0].why, /course, record_json/);
});

test('Lessons tab, Student Dashboard: cards follow the tab, numbered in teaching order; no lesson records there', () => {
  const env = withTab('cas-ccps:student-dashboard', [live('8175-L90', { position: 1 })]);
  assert.strictEqual(env.run('lessonAll_()'), null, 'the Student Dashboard has no 55b');
  const card = JSON.parse(env.run('JSON.stringify(dashLessonInfoAll_()["8175-L90"])'));
  assert.strictEqual(card.n, 1);
  assert.strictEqual(card.task, recordLike('8175-L90').promptText.split('\n')[0].replace(/^Assignment\s*:\s*/i, '').trim());
  assert.ok(card.iCan.length > 0 && card.iCan.every((m) => m.text === ''), 'a plain card names competencies without words');
  assert.strictEqual(env.run('dashLessonInfoAll_()["8175-L02"].n'), 3, 'the lessons after it move down');
  assert.strictEqual(env.run('dashLessonInfoAll_()["8175-L02"].task === DASH_LESSON_INFO["8175-L02"].task'), true);
  assert.strictEqual(env.run('DASH_LESSON_INFO["8175-L02"].n'), 2, 'the generated cards are not changed');
});

test('Lessons tab: read once a run, then from the cache until it is forgotten', () => {
  const env = withTab('cas-ccps:central-ledger', [live('8175-L02')]);
  let opens = 0;
  const realOpen = env.sandbox.SpreadsheetApp.openById.bind(env.sandbox.SpreadsheetApp);
  env.run('getConfig_()'); // the shared settings' own read, before counting
  env.sandbox.SpreadsheetApp.openById = (id) => { opens++; return realOpen(id); };
  env.run('lessonGet_("8175-L02"); lessonGet_("8175-L03"); lessonOrder_("8175");');
  assert.strictEqual(opens, 1, 'one read for the run');
  env.run('_lessonsTabMemo_ = null; _lessonsMergedMemo_ = null; lessonGet_("8175-L02")');
  assert.strictEqual(opens, 1, 'the next run reads the cache');
  env.ss.getSheetByName('Lessons').getRange(2, 3).setValue('OFF');
  env.run('lessonsTabForget_()');
  assert.strictEqual(env.run('lessonGet_("8175-L02") === LESSON_ASSIGNMENTS["8175-L02"]'), true);
  assert.strictEqual(opens, 2);
});

test('Lessons tab: the data axioms name each row that cannot be used (R7)', () => {
  const env = withTab('cas-ccps:central-ledger', [live('8175-L02', { record_json: '{' }), live('8175-L03')],
    ['dataAxiomsReport_']);
  const r7 = env.exported.dataAxiomsReport_(env.ss, {}, '2026-12-21').axioms.find((a) => a.id === 'R7');
  assert.deepStrictEqual(r7.violations.map((v) => v.where), ['Lessons row 2 (8175-L02)']);
  assert.strictEqual(r7.violations[0].hard, false);
});
