'use strict';
// tools/cas-ccps/build-sol-alignment.js writes the SOL alignment record
// (cas-ccps/docs/compliance/). These checks run it in memory against the real
// data: every competency gets exactly one status, "by design" is only the
// framework's participation-assessed tasks, a correlated competency lists real
// standards and an uncorrelated one lists none, every lesson names competencies
// that exist, and the files on disk are current.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build, status, BY_DESIGN_FIRST, BY_DESIGN_LAST, BY_DESIGN_COURSES, MD, CSV } = require('../../tools/cas-ccps/build-sol-alignment.js');

const ROOT = path.join(__dirname, '..', '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRubrics.json'), 'utf8'));
const { analysis, outputs } = build();

test('every competency has one status, and the course counts add up', () => {
  assert.equal(analysis.rows.length, data.competency_rubrics.length);
  for (const r of analysis.rows) assert.ok(['correlated', 'by design', 'none listed', 'needs source'].includes(r.status), r.id);
  for (const s of analysis.summary) assert.equal(s.correlated + s.byDesign + s.noneListed + s.needsSource, s.total, s.course);
  assert.equal(analysis.summary.reduce((n, s) => n + s.total, 0), analysis.rows.length);
});

test('"by design" is only tasks 24 to 38 of 8175 and 8177, and matches the data file\'s own list', () => {
  const designed = analysis.rows.filter((r) => r.status === 'by design');
  for (const r of designed) {
    assert.ok(BY_DESIGN_COURSES.includes(r.course), r.id + ' course');
    assert.ok(Number(r.task) >= BY_DESIGN_FIRST && Number(r.task) <= BY_DESIGN_LAST, r.id + ' task');
  }
  const listed = data.metadata.sol_correlations.no_sol_8175;
  const mine = designed.filter((r) => r.course === '8175').map((r) => r.id).sort();
  assert.deepEqual(mine, listed.slice().sort(), 'the 8175 list in the data file');
});

test('a correlated competency lists standards, and an uncorrelated one lists none', () => {
  for (const r of analysis.rows) {
    if (r.status === 'correlated') {
      assert.ok(r.subjects.length > 0 && r.standards.length > 0, r.id);
    } else {
      assert.equal(r.subjects.length, 0, r.id);
      assert.equal(r.standards, '', r.id);
    }
  }
});

test('status() never calls a competency outside the framework tasks "by design"', () => {
  assert.equal(status({ course: '8110', task_number: 30, sol_correlations: {} }), 'needs source');
  assert.equal(status({ course: '8175', task_number: 10, sol_correlations: {} }), 'needs source');
  assert.equal(status({ course: '8175', task_number: 30, sol_correlations: {} }), 'by design');
  assert.equal(status({ course: '8175', task_number: 30, sol_correlations: { English: ['9.C'] } }), 'correlated');
});

test('"none listed" is only what the state\'s document leaves blank', () => {
  const blank = analysis.rows.filter((r) => r.status === 'none listed').map((r) => r.id);
  assert.deepEqual(blank, data.metadata.sol_correlations.none_listed_8110);
  assert.equal(status({ course: '8110', task_number: 84, sol_correlations: {}, sol_none_listed: true }), 'none listed');
});

test('the data file holds what the state\'s document says, competency by competency', () => {
  for (const course of ['8110', '8177']) {
    const csv = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'data', 'sol-correlations', course + '_SOL_Official.csv'), 'utf8');
    const printed = {};
    for (const m of csv.matchAll(/^\d{4},(\d{4}-\d+),(?:"(?:[^"]|"")*"|[^,"]*),(?:"([^"]*)"|([^,"]*)),/gm)) printed[m[1]] = (m[2] || m[3] || '').replace(/\r/g, '');
    const mine = data.competency_rubrics.filter((c) => c.course === course);
    assert.equal(Object.keys(printed).length, mine.length, course);
    for (const c of mine) {
      assert.equal(c.sol_correlations_raw || '', printed[c.competency_id], c.competency_id);
      if (course !== '8110') continue;
      const codes = Object.values(c.sol_correlations).flat();
      assert.equal(codes.length > 0, printed[c.competency_id] !== '', c.competency_id);
      for (const code of codes) {
        assert.match(code, /^(?:[A-Z]+|\d+)\.\d+\*?$/, c.competency_id);
        assert.ok(printed[c.competency_id].includes(code.split('.')[1]), c.competency_id + ' ' + code);
      }
    }
  }
});

test('every competency a lesson names exists in the competency data', () => {
  const known = new Set(analysis.rows.map((r) => r.id));
  const vm = require('vm');
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', '55b_LessonAssignmentData.js'), 'utf8');
  const lessons = vm.runInNewContext(src + '\n;LESSON_ASSIGNMENTS', {});
  const orphans = [];
  for (const key of Object.keys(lessons)) for (const id of lessons[key].competencyIds || []) if (!known.has(id)) orphans.push(key + ' -> ' + id);
  assert.deepEqual(orphans, []);
});

test('same-text leads are never counted as correlations', () => {
  for (const r of analysis.rows) if (r.sameTextAs.length) assert.equal(r.status, 'needs source', r.id);
});

test('the written record matches what the generator produces now', () => {
  for (const name of [MD, CSV]) {
    const file = path.join(ROOT, 'cas-ccps', 'docs', 'compliance', name);
    assert.ok(fs.existsSync(file), name + ' exists: run node tools/cas-ccps/build-sol-alignment.js');
    assert.equal(fs.readFileSync(file, 'utf8'), outputs[name], name + ' is out of date: run node tools/cas-ccps/build-sol-alignment.js');
  }
});
