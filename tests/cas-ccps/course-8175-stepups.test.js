'use strict';
// 8175's D20 step-up drafts (8175/REVIEW/): each revises a lesson that is
// live and approved, so nothing in REVIEW is built until the operator
// approves it; the parts checker builds each draft as if approved, reading the
// REVIEW prompt, tiers and criteria in place of the live ones; and the "I can"
// lines keep the shared files' rules.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { check, draftsIn, buildWith, DRAFTS_FILE } = require('../../tools/cas-ccps/check-parts-drafts.js');

const LESSONS = path.join(__dirname, '..', '..', 'cas-ccps', 'curriculum', 'lessons');
const REVIEW = path.join(LESSONS, '8175', 'REVIEW');
const drafts = fs.readdirSync(path.join(REVIEW, 'prompts')).map((f) => f.replace(/\.md$/, ''));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('each draft revises a live approved lesson and is itself a draft', () => {
  assert.deepEqual(drafts.sort(), ['L25', 'L26', 'L33', 'L34', 'L35']);
  drafts.forEach((l) => {
    assert.match(fs.readFileSync(path.join(LESSONS, '8175', 'prompts', l + '.md'), 'utf8'), /status:\s*approved/, l + ' is live');
    const p = fs.readFileSync(path.join(REVIEW, 'prompts', l + '.md'), 'utf8');
    assert.match(p, /<!-- status: draft \d+, \d{4}-\d{2}-\d{2} /, l);
    assert.match(p, /In Marketing Exploration you /, l + ' carries its recap');
  });
});

test('L34\'s and L35\'s redrafted teacher plans keep their competencies and drop the video and Google Interview Warmup', () => {
  const comps = (t) => [...t.matchAll(/^\s*-\s*\*\*(\d{3}):\*\*/mg)].map((m) => m[1]);
  ['L34', 'L35'].forEach((l) => {
    const now = fs.readFileSync(path.join(LESSONS, '8175', l + '.md'), 'utf8');
    const plan = fs.readFileSync(path.join(REVIEW, l + '.md'), 'utf8');
    assert.match(plan, /<!-- status: draft \d+, \d{4}-\d{2}-\d{2} /, l);
    assert.deepEqual(comps(plan), comps(now), l);
    assert.doesNotMatch(plan, /Google Interview|Interview Warmup|the video/i, l);
  });
});

test('the drafts\' tiers, criteria and parts cover the same lessons, and none is live yet', () => {
  const keys = drafts.map((l) => '8175-' + l).sort();
  assert.deepEqual(Object.keys(read(path.join(REVIEW, 'COMPETENCY_TIERS.json'))).sort(), keys);
  assert.deepEqual(Object.keys(read(path.join(REVIEW, 'STUDENT_CRITERIA.json'))).sort(), keys);
  assert.deepEqual(Object.keys(draftsIn(DRAFTS_FILE)).filter((k) => k.startsWith('8175-')).sort(), keys);
  const built = require('../../tools/cas-ccps/build-lesson-assignments.js').build();
  keys.forEach((k) => assert.ok(!built.parts[k], k + ': the live lesson is not in parts'));
});

test('the checker builds each draft from REVIEW: its parts, and L35\'s interviewer', () => {
  const r = check();
  keys8175(r).forEach((l) => assert.deepEqual(l.problems, [], l.key));
  assert.deepEqual(keys8175(r).map((l) => l.parts), [3, 3, 4, 3, 5]);
  const all = draftsIn(DRAFTS_FILE);
  const b = buildWith({ '8175-L35': all['8175-L35'] });
  b.parts['8175-L35'].forEach((p) => {
    assert.match(p.persona, /^A hiring manager at a sports, entertainment or event organization/, p.key);
    assert.doesNotMatch(p.promptText, /hiring manager at/, p.key + ': the persona is never shown');
  });
});

test('each "I can" line: at most 30 words, no "you", no system words', () => {
  Object.entries(read(path.join(REVIEW, 'STUDENT_CRITERIA.json'))).forEach(([k, c]) => Object.entries(c).forEach(([id, t]) => {
    assert.match(t, /^I can /, k + ' ' + id);
    assert.ok(t.split(/\s+/).length <= 30, k + ' ' + id);
    assert.doesNotMatch(t, /\byou\b|demonstrat|competenc|milestone|rubric|VDOE/i, k + ' ' + id);
  }));
});

function keys8175(r) { return r.lessons.filter((l) => l.key.startsWith('8175-')); }
