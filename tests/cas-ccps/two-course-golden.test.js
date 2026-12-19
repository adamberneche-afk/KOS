'use strict';
// Phase A (D20), PR 1: today's two-course behavior, pinned before CAS learns
// a third course. Each test compares the code's answers on the repo's real
// data with a committed snapshot (tests/cas-ccps/golden/), so a refactor
// that changes any of them fails here. A deliberate change regenerates the
// snapshot: UPDATE_GOLDEN=1 node --test tests/cas-ccps/two-course-golden.test.js
// (and the diff is read before committing). See meta/D20_INVENTORY_2026-11.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
const GOLDEN = path.join(__dirname, 'golden');
const plain = (x) => JSON.parse(JSON.stringify(x));

function golden(name, actual) {
  const file = path.join(GOLDEN, name);
  const text = JSON.stringify(actual, null, 2) + '\n';
  if (process.env.UPDATE_GOLDEN === '1') { fs.writeFileSync(file, text); return; }
  assert.ok(fs.existsSync(file), name + ' is missing: run with UPDATE_GOLDEN=1 once');
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(file, 'utf8')), name + ' changed');
}

test('the pacing guide: what each unit resolves to for each course, and its warm-up anchor', () => {
  const { exported, sandbox } = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
    S('00e_StudentDashboardShared.js'), S('22_LessonContextHandler.js'), S('31_PacingGuideManager.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('55_LessonSchedule.js')], ['resolveUnitForCourseDate_', 'getWarmUpAnchor_', 'PG_HEADERS', 'schoolCourseOf_']);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const units = JSON.parse(fs.readFileSync(path.join(ROOT, 'cas-ccps/curriculum/PacingGuide_CAS_Context.json'), 'utf8')).pacing_guide;
  const pg = ss.insertSheet('PacingGuide');
  pg.appendRow(exported.PG_HEADERS.slice());
  units.forEach((u) => pg.appendRow(exported.PG_HEADERS.map((h) => (u[h] === undefined ? '' : (typeof u[h] === 'string' ? u[h] : JSON.stringify(u[h]))))));
  const names = { 8175: 'Sports Entertainment and Event Marketing', 8177: 'Sports Entertainment and Event Management' };
  const out = {};
  units.forEach((u) => {
    [u.approx_start, u.approx_end].forEach((date) => {
      ['8175', '8177'].forEach((course) => {
        const r = exported.resolveUnitForCourseDate_(date, course);
        const a = exported.getWarmUpAnchor_(date, names[course]);
        out[date + ' ' + course] = { unit: r ? r.lesson_unit_id : null, objective: r ? r['objective_' + course] : null,
          competencies: r ? r['competency_ids_' + course] : null, anchorUnit: a ? a.unit_id : null, anchor: a ? a.anchor : null };
      });
    });
  });
  out.courseOf = Object.fromEntries(Object.values(names).concat(['Marketing Exploration', 'Sports Marketing', 'Event Management', 'Algebra'])
    .map((n) => [n, exported.schoolCourseOf_(n)]));
  golden('two-course-pacing.json', plain(out));
});

test('the per-course constants', () => {
  const { exported } = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
    S('00e_StudentDashboardShared.js'), S('51_CourseYearBuilder.js'), S('31_PacingGuideManager.js')],
  ['COMPETENCIES_OUTSIDE_LESSONS', 'COURSE_DATA_EXPECTED', 'PG_HEADERS', 'SCHOOL_DEFAULTS']);
  golden('two-course-constants.json', plain({
    outsideLessons: exported.COMPETENCIES_OUTSIDE_LESSONS, expected: exported.COURSE_DATA_EXPECTED,
    pacingHeaders: exported.PG_HEADERS, schoolCourses: exported.SCHOOL_DEFAULTS.SCHOOL_COURSES }));
});

test('every course-content generator\'s committed output is current', () => {
  ['build-lesson-assignments.js', 'build-unit-rubrics.js', 'build-dashboard-lessons.js', 'build-dashboard-demo-lessons.js',
    'build-dashboard-review.js', 'build-canvas-cartridge.js', 'build-zero-shot-answers.js', 'sync-pacing-vocabulary.js', 'sync-course-table.js']
    .forEach((tool) => {
      assert.doesNotThrow(() => execFileSync(process.execPath, [path.join(ROOT, 'tools', 'cas-ccps', tool), '--check'], { stdio: 'pipe' }),
        tool + ' --check: its output is not what it would generate');
    });
});
