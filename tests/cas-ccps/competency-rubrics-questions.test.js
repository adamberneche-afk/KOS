'use strict';
// Every rubric's skill_questions are questions: the Canvas exports put the
// teacher resources (handouts, "Teacher Notes") right after them, and an
// earlier import let those through for 8175/8177 tasks 24, 25 and 27.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FILES = ['cas-ccps/data/CompetencyRubrics.json', 'cas-ccps/data/courses/8110/CompetencyRubrics.json'];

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
