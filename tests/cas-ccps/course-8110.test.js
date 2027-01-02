'use strict';
// 8110 (D20): the rebuilt course, approved by the operator 2026-11-30. Every
// lesson's prompt is approved and builds, in the pacing guide's order; no
// lesson rates DECA (31-33) or WBL (35-38); together they cover the 94
// competencies rated in CAS; every lesson's tiers and "I can" criteria are in
// the shared files, within its own competencies; and every lesson but the DECA
// one is in parts. The interview simulation has its own persona (the interviewer).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const LESSONS = path.join(__dirname, '..', '..', 'cas-ccps', 'curriculum', 'lessons');
const DIR = path.join(LESSONS, '8110');
const OUTSIDE = new Set([31, 32, 33, 35, 36, 37, 38].map((n) => '8110-' + n));
const lessons = fs.readdirSync(DIR).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).map((f) => f.replace(/\.md$/, ''));
const comps = (slug) => fs.readFileSync(path.join(DIR, slug + '.md'), 'utf8').split('\n')
  .map((l) => /^\s*-\s*\*\*Competency\s+(\d+):\*\*/.exec(l)).filter(Boolean).map((m) => '8110-' + m[1]);
const built = require('../../tools/cas-ccps/build-lesson-assignments.js').build();

test('26 lessons, every prompt approved, all built in the pacing guide\'s order', () => {
  assert.equal(lessons.length, 26);
  lessons.forEach((s) => {
    const p = fs.readFileSync(path.join(DIR, 'prompts', s + '.md'), 'utf8');
    assert.match(p, /<!-- status: approved 2026-11-30 /, s);
    assert.doesNotMatch(p, /\*\*Part \d+:/, s + ': a part starts "Part n:" unbolded, as the builder splits parts on it');
  });
  const guide = fs.readFileSync(path.join(DIR, 'PACING_GUIDE.md'), 'utf8');
  const named = [...guide.matchAll(/Lesson:\*?\s*\*\*([^*]+)\*\*/g)].map((m) => '8110-' + m[1].toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-'));
  assert.deepEqual(built.order['8110'], named);
  assert.equal(named[0], '8110-value-is-personal');
});

test('no lesson rates DECA or WBL, and together they cover the 94 competencies rated in CAS', () => {
  const all = new Set();
  lessons.forEach((s) => {
    const c = comps(s);
    assert.ok(c.length, s + ' has competency lines');
    c.forEach((id) => { assert.ok(!OUTSIDE.has(id), s + ' lists ' + id); all.add(id); });
  });
  assert.equal(all.size, 94);
});

test('each lesson\'s tiers and criteria are in the shared files, within its own competencies', () => {
  const tiers = JSON.parse(fs.readFileSync(path.join(LESSONS, 'COMPETENCY_TIERS.json'), 'utf8'));
  const crit = JSON.parse(fs.readFileSync(path.join(LESSONS, 'STUDENT_CRITERIA.json'), 'utf8'));
  lessons.map((s) => '8110-' + s).forEach((k) => {
    const own = new Set(comps(k.slice(5)));
    const t = tiers[k];
    assert.ok(t, k + ' has tiers');
    [t.primary].concat(t.secondary, t.tertiary).forEach((id) => assert.ok(own.has(id) && !OUTSIDE.has(id), k + ': ' + id));
    assert.ok(crit[k], k + ' has criteria');
    Object.keys(crit[k]).forEach((id) => assert.ok(own.has(id), k + ' criteria: ' + id));
  });
  assert.ok(!fs.existsSync(path.join(DIR, 'REVIEW')), 'the review drafts moved into the shared files');
});

test('every lesson but the DECA one is in parts', () => {
  const inParts = Object.keys(built.parts).filter((k) => k.startsWith('8110-')).sort();
  assert.deepEqual(inParts, lessons.filter((s) => s !== 'deca-leadership-and-digital-safety').map((s) => '8110-' + s).sort());
});

test('the interview simulation\'s feedback speaks as the interviewer; other lessons keep the course persona', () => {
  const courseP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'cas-ccps', 'data', 'courses', 'courses.json'), 'utf8'))
    .courses.find((c) => c.code === '8110').persona;
  const lesson = built.assignments['8110-interview-skills'];
  const parts = built.parts['8110-interview-skills'];
  assert.equal(parts.length, 7);
  [lesson].concat(parts).forEach((a) => {
    assert.match(a.persona, /^A hiring manager/, a.key);
    assert.match(a.persona, /follow-up question/, a.key);
    assert.doesNotMatch(a.promptText, /hiring manager/i, a.key + ': the persona is never shown to the student');
  });
  assert.equal(built.assignments['8110-value-is-personal'].persona, courseP);
});
