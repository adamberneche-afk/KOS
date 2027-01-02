'use strict';
// A course's lesson map in the Teacher Dashboard (55h): built when opened,
// from the lessons, drafts, schedule and competencies as they are now, with
// the Canvas column from the LessonMap tab's last nightly write; it writes
// nothing. The files are the Teacher Dashboard project's
// (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:teacher-dashboard'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const plain = (o) => JSON.parse(JSON.stringify(o));

function setUp(opts) {
  const o = opts || {};
  const env = loadGasFiles(FILES, ['getLessonMap', 'pairCanvasAssignment', 'lessonMapCanvasFromTab_', '_lmUnsureText_', '_lmUnsureOf_', 'LESSON_MAP_HEADERS', 'LESSON_MAP_NEXT',
    'LESSON_ORDER', 'LESSON_ASSIGNMENTS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', o.teacher || 'teacher@example.com');
  return Object.assign(env, { ss });
}

test('only the teacher, and only a course this install teaches', () => {
  assert.deepEqual(plain(setUp({ teacher: 'someone.else@example.com' }).exported.getLessonMap('8177')),
    { success: false, error: 'Not authorized.' });
  assert.deepEqual(plain(setUp().exported.getLessonMap('9999')), { success: false, error: 'No course 9999.' });
});

test('the map is as of now for what the teacher changes, with Canvas from the last nightly write; it writes nothing', () => {
  const env = setUp();
  const { exported: x, ss } = env;
  const H = x.LESSON_MAP_HEADERS, N = x.LESSON_MAP_NEXT;
  const [a, b, c] = x.LESSON_ORDER['8177'];
  const L = x.LESSON_ASSIGNMENTS;
  // Last night's tab: a on Canvas, b unsure, one Canvas-only assignment; 8175 had no export.
  const tab = ss.insertSheet('LessonMap');
  tab.appendRow(H.slice());
  const row = (course, key, title, source, canvas) => tab.appendRow([course, key, title, source, '', '', '', '', canvas, '']);
  row('8177', a, L[a].unitName, 'built in', 'on Canvas: ' + L[a].unitName);
  row('8177', b, L[b].unitName, 'built in', "can't tell: Review or Review 2");
  row('8177', '', 'Field Trip Permission', 'Canvas only (ID 501)', 'on Canvas');
  row('8177', '8177-gone', 'An old draft', 'draft d1', 'after it is live');
  row('8175', '8175-L01', 'x', 'built in', 'no export');
  const fromTab = plain(x.lessonMapCanvasFromTab_(ss));
  assert.deepEqual(fromTab['8175'], null);
  assert.deepEqual(fromTab['8177'], { pairs: { [a]: { status: 'PAIRED', title: L[a].unitName },
    [b]: { status: 'UNSURE', titles: ['Review', 'Review 2'] } }, unpaired: [{ id: '501', title: 'Field Trip Permission' }] });
  // Today: a is scheduled, a draft was started, and the rollout ran last night.
  const ls = ss.insertSheet('LessonSchedule');
  ls.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release']);
  ls.appendRow(['8177', a, L[a].unitName, '2026-12-01', '', '', '']);
  const drafts = ss.insertSheet('LessonDrafts');
  drafts.appendRow(['draft_id', 'kind', 'course', 'lesson_key', 'status', 'submitted_by', 'created_at', 'updated_at', 'fields_json']);
  drafts.appendRow(['d9', 'NEW', '8177', '8177-pop-up', 'DRAFT', '', '', '', JSON.stringify({ title: 'Pop-up' })]);
  const log = ss.insertSheet('RolloutLog');
  log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
  log.appendRow([new Date('2026-12-19T21:05:00-05:00'), 'APPLY', '8177', '', 'SEED', 0, '']);
  const before = ss.getSheets().map((s) => s.getName() + ':' + JSON.stringify(s.getDataRange().getValues()));

  const res = x.getLessonMap('8177');
  assert.equal(res.success, true);
  assert.deepEqual(plain(res.headers), H.slice(1), 'the course column is the panel\'s heading');
  assert.match(res.canvasAsOf, /^Sat Dec 19, 9:05 PM$/);
  const of = (k) => res.rows.find((r) => r[0] === k);
  const at = (r, h) => r[H.indexOf(h) - 1];
  assert.equal(at(of(a), 'Scheduled'), '2026-12-01');
  assert.equal(at(of(a), 'Canvas'), 'on Canvas: ' + L[a].unitName);
  assert.equal(at(of(b), 'Canvas'), "can't tell: Review or Review 2");
  assert.equal(at(of(c), 'Canvas'), 'not yet');
  assert.equal(at(of(c), 'Next step'), N.schedule, 'no date yet');
  assert.ok(res.rows.some((r) => at(r, 'Source') === 'draft d9'), 'the draft started today');
  assert.ok(!res.rows.some((r) => at(r, 'Source') === 'draft d1'), 'last night\'s draft rows are not reused');
  assert.ok(res.rows.some((r) => at(r, 'Source') === 'Canvas only (ID 501)'));
  assert.deepEqual(ss.getSheets().map((s) => s.getName() + ':' + JSON.stringify(s.getDataRange().getValues())), before,
    'nothing written');
});

test('the next steps point at the dashboard, not the Ledger\'s tabs', () => {
  const { exported: x } = setUp();
  const steps = Object.values(x.LESSON_MAP_NEXT);
  assert.deepEqual(steps.filter((t) => /LessonSchedule|CanvasAssignments|tab\b/.test(t)), []);
});

test('the panel: each course heading has a Lesson map button and box, and the script is in the page', () => {
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /data-ld="lm" data-course="' \+ esc\(c\.code\) \+ '">Lesson map<\/button>/);
  assert.match(page, /<\/h3><div id="lm-' \+ esc\(c\.code\) \+ '"><\/div>'/);
  assert.match(page, /if \(act === "lm"\) return lmToggle\(el\.getAttribute\("data-course"\)\);/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /pageScriptJs_\("55h_LessonMapScript"\)/);
  assert.match(fs.readFileSync(S('55h_LessonMapScript.html'), 'utf8'), /\.getLessonMap\(course\);/);
  assert.match(page, /if \(act === "lm-pair"\) return lmPair\(el\);/);
  assert.match(fs.readFileSync(S('55h_LessonMapScript.html'), 'utf8'), /data-ld="lm-pair"[^]*\.pairCanvasAssignment\(\{ course: course, key: key, id: el\.getAttribute\("data-id"\) \}\);/);
});

test('a lesson the map can\'t pair: its candidates by Canvas ID, read back from the tab, even two with one title or a title with "or"', () => {
  const { exported: x } = setUp();
  const p = { status: 'UNSURE', titles: ['Pitch', 'Buy or Rent'],
    choices: [{ id: '8', title: 'Pitch' }, { id: '9', title: 'Pitch' }, { id: '12', title: 'Buy or Rent' }] };
  const text = x._lmUnsureText_(p);
  assert.equal(text, 'Pitch (ID 8) or Pitch (ID 9) or Buy or Rent (ID 12)');
  assert.deepEqual(plain(x._lmUnsureOf_(text)), p);
  assert.deepEqual(plain(x._lmUnsureOf_('A or B')), { status: 'UNSURE', titles: ['A', 'B'] }, 'a tab written before the IDs');
});

test('choosing one: a TEACHER row kept by Canvas ID, the map paired at once; only a candidate, only the teacher', () => {
  const env = setUp();
  const { exported: x, ss } = env;
  const H = x.LESSON_MAP_HEADERS;
  const [a, b] = x.LESSON_ORDER['8177'];
  const tab = ss.insertSheet('LessonMap');
  tab.appendRow(H.slice());
  tab.appendRow(['8177', a, 'x', 'built in', '', '', '', '', "can't tell: Pitch (ID 8) or Pitch (ID 9)", '']);
  tab.appendRow(['8177', b, 'y', 'built in', '', '', '', '', 'not yet', '']);
  const ca = ss.insertSheet('CanvasAssignments');
  ca.appendRow(['LessonKey', 'Course', 'CanvasId', 'CanvasTitle', 'PairedBy', 'PairedAt', 'Note']);
  ca.appendRow([b, '8177', '3', 'Other', 'AUTO', '', '']);

  const before = x.getLessonMap('8177');
  assert.deepEqual(plain(before.choices), { [a]: [{ id: '8', title: 'Pitch' }, { id: '9', title: 'Pitch' }] });
  assert.equal(x.pairCanvasAssignment({ course: '8177', key: a, id: '7' }).success, false, 'not a candidate');
  assert.equal(x.pairCanvasAssignment({ course: '8177', key: b, id: '8' }).success, false, 'not this lesson\'s candidate');
  assert.deepEqual(plain(x.pairCanvasAssignment({ course: '8177', key: a, id: '9' })), { success: true, title: 'Pitch' });
  const rows = ca.getDataRange().getValues().slice(1);
  assert.equal(rows.length, 2, 'one new row; the other lesson\'s kept');
  assert.deepEqual(rows[1].slice(0, 5), [a, '8177', '9', 'Pitch', 'TEACHER']);
  const after = x.getLessonMap('8177');
  assert.deepEqual(plain(after.choices), {}, 'no buttons once chosen');
  assert.equal(after.rows.find((r) => r[0] === a)[H.indexOf('Canvas') - 1], 'on Canvas: Pitch');
  // Choosing again re-points the same row.
  x.pairCanvasAssignment({ course: '8177', key: a, id: '9' });
  assert.equal(ca.getDataRange().getValues().length, 3);
  assert.deepEqual(plain(setUp({ teacher: 'someone.else@example.com' }).exported.pairCanvasAssignment({ course: '8177', key: a, id: '9' })),
    { success: false, error: 'Not authorized.' });
});
