'use strict';
// 8110's lessons (D20): written from the operator's Marketing Exploration course
// (meta/D20_8110_SCOPE_2026-11.md), with the package's lessons until replaced, wait
// for the operator's review batch: every prompt is a draft (so
// nothing builds), the order comes from its pacing guide, no lesson or draft
// rates DECA (31-33) or WBL (35-38), and the draft tiers and criteria cover
// exactly the lessons, within each lesson's own competencies.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'cas-ccps', 'curriculum', 'lessons', '8110');
const OUTSIDE = new Set([31, 32, 33, 35, 36, 37, 38].map((n) => '8110-' + n));
const lessons = fs.readdirSync(DIR).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).map((f) => f.replace(/\.md$/, ''));
const comps = (slug) => fs.readFileSync(path.join(DIR, slug + '.md'), 'utf8').split('\n')
  .map((l) => /^\s*-\s*\*\*Competency\s+(\d+):\*\*/.exec(l)).filter(Boolean).map((m) => '8110-' + m[1]);

test('every lesson has a draft prompt, so none is built yet', () => {
  lessons.forEach((s) => {
    const p = fs.readFileSync(path.join(DIR, 'prompts', s + '.md'), 'utf8');
    assert.match(p, /<!-- status: draft /, s);
    assert.doesNotMatch(p, /\*\*Part \d+:/, s + ': a part starts "Part n:" unbolded, as the builder splits parts on it');
    assert.match(p, /^Part 1: /m, s);
    assert.doesNotMatch(p, /status:\s*approved/, s);
  });
  const built = require('../../tools/cas-ccps/build-lesson-assignments.js').build();
  assert.deepEqual(built.order['8110'], []);
});

test('every lesson has competency lines in the builder\'s form, none outside CAS, and together they cover the 94 rated in CAS', () => {
  const all = new Set();
  lessons.forEach((s) => {
    const c = comps(s);
    assert.ok(c.length, s + ' has competency lines');
    c.forEach((id) => { assert.ok(!OUTSIDE.has(id), s + ' lists ' + id); all.add(id); });
    assert.doesNotMatch(fs.readFileSync(path.join(DIR, s + '.md'), 'utf8'), /^####\s*\*\*Days?\s+\d/m, s + ': day headings split into a day line and its blocks');
  });
  assert.equal(all.size, 94);
});

test('the pacing guide names every lesson once, in order the builder reads', () => {
  const guide = fs.readFileSync(path.join(DIR, 'PACING_GUIDE.md'), 'utf8');
  const named = [...guide.matchAll(/Lesson:\*?\s*\*\*([^*]+)\*\*/g)].map((m) => m[1].toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-'));
  assert.deepEqual(named.slice().sort(), lessons.slice().sort());
  assert.equal(named[0], 'value-is-personal', 'the scope map\'s order: Value Is Personal first');
});

test('the draft tiers and criteria cover exactly the lessons, within each lesson\'s competencies', () => {
  const tiers = JSON.parse(fs.readFileSync(path.join(DIR, 'REVIEW', 'COMPETENCY_TIERS.json'), 'utf8'));
  const crit = JSON.parse(fs.readFileSync(path.join(DIR, 'REVIEW', 'STUDENT_CRITERIA.json'), 'utf8'));
  const keys = lessons.map((s) => '8110-' + s).sort();
  assert.deepEqual(Object.keys(tiers).filter((k) => k[0] !== '_').sort(), keys);
  assert.deepEqual(Object.keys(crit).filter((k) => k[0] !== '_').sort(), keys);
  keys.forEach((k) => {
    const own = new Set(comps(k.slice(5)));
    const t = tiers[k];
    [t.primary].concat(t.secondary, t.tertiary).forEach((id) => assert.ok(own.has(id) && !OUTSIDE.has(id), k + ': ' + id));
    Object.keys(crit[k]).forEach((id) => assert.ok(own.has(id) && !OUTSIDE.has(id), k + ' criteria: ' + id));
  });
});
