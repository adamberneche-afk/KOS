'use strict';
// Every rubric's skill_questions are questions: the Canvas exports put the
// teacher resources (handouts, "Teacher Notes") right after them, and an
// earlier import let those through for 8175/8177 tasks 24, 25 and 27.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseCsv } = require('../../tools/cas-ccps/sync-pacing-vocabulary.js');
const { loadGasFiles } = require('../harness/gas-sandbox');

const { lessonEvidenceLines_ } = loadGasFiles([path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '55d_LessonRules.js')], ['lessonEvidenceLines_']).exported;

const ROOT = path.join(__dirname, '..', '..');
const FILES = ['cas-ccps/data/CompetencyRubrics.json'];

FILES.forEach((rel) => {
  test(rel + ': every skill question is a question', () => {
    const rows = require(path.join(ROOT, rel)).competency_rubrics;
    const bad = [];
    Object.values(rows).forEach((r) => (r.skill_questions || []).forEach((q) => {
      if (!/\?\s*$/.test(q)) bad.push(r.competency_id + ': ' + q);
    }));
    assert.deepStrictEqual(bad, []);
  });
});

// A competency reads the same wherever a teacher, student or family meets it:
// lessons and AI prompts take the rubrics' wording, dashboards and the parent
// report the registry's. Words only: punctuation, spacing and an "(Optional)"
// in front don't count.
const words = (s) => String(s).toLowerCase().replace(/^\s*\(optional\)/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const wordingOf = (rel, id, text) => {
  const [head, ...rows] = parseCsv(fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, ''));
  const at = [id, text].map((n) => head.findIndex((h) => h.trim() === n));
  return Object.fromEntries(rows.filter((r) => r[at[0]]).map((r) => [r[at[0]].trim(), r[at[1]]]));
};

test('every competency is worded the same in the registry, the rubrics and the state\'s 8177 list', () => {
  const registry = wordingOf('cas-ccps/data/CompetencyRegistry.csv', 'competency_id', 'competency_text');
  const state = wordingOf('cas-ccps/data/sol-correlations/8177_SOL_Official.csv', 'task_id', 'task_text');
  const rubrics = require(path.join(ROOT, FILES[0])).competency_rubrics;
  const bad = [];
  rubrics.forEach((r) => ['competency_text', 'demonstration_standard'].forEach((k) => {
    if (words(r[k]) !== words(registry[r.competency_id])) bad.push(r.competency_id + ' ' + k + ': ' + r[k]);
  }));
  Object.keys(state).filter((id) => registry[id]).forEach((id) => {
    if (words(state[id]) !== words(registry[id])) bad.push(id + ' state list: ' + state[id]);
  });
  assert.deepStrictEqual(bad, []);
  assert.deepStrictEqual(rubrics.map((r) => r.competency_id).sort(), Object.keys(registry).sort());
  assert.ok(Object.keys(state).filter((id) => registry[id]).length > 100);

  // Its place too: the duty area. Task 33 is the one pair still filed apart.
  const strand = wordingOf('cas-ccps/data/CompetencyRegistry.csv', 'competency_id', 'strand');
  assert.deepStrictEqual(rubrics.filter((r) => words(r.duty_area) !== words(strand[r.competency_id])).map((r) => r.competency_id).sort(),
    ['8175-33', '8177-33']);
});

// 8177-74 and 8177-80 are worded alike in the state's list, so what the work
// must show is all that tells them apart to the AI that checks it.
test('no two competencies of a course ask for the same evidence', () => {
  const seen = {}, bad = [];
  require(path.join(ROOT, FILES[0])).competency_rubrics.forEach((r) => {
    // The examples only: not every competency has the line that introduces them.
    const asks = words(lessonEvidenceLines_(r).filter((l) => /^\s*\*/.test(l)).join(' '));
    const key = r.course + ' ' + asks;
    if (asks && seen[key]) bad.push(seen[key] + ' and ' + r.competency_id);
    seen[key] = r.competency_id;
  });
  assert.deepStrictEqual(bad, []);
});
