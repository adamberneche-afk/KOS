'use strict';
// tools/cas-ccps/build-vocabulary.js writes the CAS vocabulary from
// cas-ccps/data/Vocabulary.json and scans the docs and student-facing strings
// for retired claims. These checks keep the source well formed, tie every claim
// that "can be said today" to files that still say it, keep the retired claims
// out of the public text, and keep the written file current.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build, load, scan, scanText, MD } = require('../../tools/cas-ccps/build-vocabulary.js');

const ROOT = path.join(__dirname, '..', '..');
const v = load();

test('there is a definition for each audience, and each says AI and CAS', () => {
  assert.deepEqual(Object.keys(v.definitions).sort(), ['district', 'family', 'student', 'teacher']);
  for (const [who, text] of Object.entries(v.definitions)) {
    assert.match(text, /\bAI\b/, who + ' says AI');
    assert.match(text, /\bCAS\b/, who + ' says CAS');
  }
});

test('the name: families, teachers and the district get its definition; students get the AI feedback helper (12-07)', () => {
  for (const who of ['family', 'teacher', 'district']) {
    assert.match(v.definitions[who], /Classroom Agency System, is an AI system built to protect student and teacher agency/, who);
  }
  assert.match(v.definitions.student, /AI feedback helper/);
  assert.doesNotMatch(v.definitions.student, /Agency/, 'students are not asked to parse the name');
  assert.match(v.structure.cas, /an AI system built to protect student and teacher agency/);
});

test('students, families and teachers are told the teacher decides', () => {
  for (const who of ['student', 'family', 'teacher']) assert.match(v.definitions[who], /decid|decision/i, who);
});

test('every term has a meaning, a way to say it and a thing to avoid', () => {
  assert.ok(v.terms.length >= 10);
  for (const t of v.terms) for (const k of ['term', 'means', 'say', 'avoid']) assert.ok(String(t[k] || '').trim(), t.term + ' ' + k);
});

test('every claim that can be said today names real files, and its proof still matches', () => {
  assert.ok(v.claims.today.length >= 5);
  for (const c of v.claims.today) {
    assert.ok(c.files.length > 0, c.claim);
    for (const f of c.files) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' exists');
    assert.ok(c.proof && c.proof.length > 0, c.claim + ' has a proof');
    for (const p of c.proof) {
      assert.ok(c.files.includes(p.file), p.file + ' is one of the claim\'s files');
      const text = fs.readFileSync(path.join(ROOT, p.file), 'utf8');
      assert.match(text, new RegExp(p.pattern, 'i'), c.claim + ': re-check, "' + p.pattern + '" is gone from ' + p.file);
    }
  }
});

test('pending claims say what they are waiting on', () => {
  for (const c of v.claims.pending) assert.ok(c.needs && c.needs.length > 10, c.claim);
});

test('retired claims compile, say why, and are not used by the claims or definitions', () => {
  for (const r of v.retired) {
    assert.ok(['fail', 'review'].includes(r.severity), r.id);
    assert.ok(r.why && r.say_instead, r.id);
    const re = new RegExp(r.pattern, 'i');
    for (const text of [...Object.values(v.definitions), ...v.claims.today.map((c) => c.claim), ...v.labels.map((l) => l.wording)]) {
      assert.ok(!re.test(text), '"' + text + '" uses the retired claim ' + r.id);
    }
  }
});

test('the scanner finds a planted retired claim and a planted review phrase', () => {
  const fail = scanText(v, 'CAS is a zero-server platform.', 'x.md');
  assert.equal(fail.length, 1);
  assert.equal(fail[0].severity, 'fail');
  const review = scanText(v, 'a FERPA-scoped system', 'x.md');
  assert.equal(review[0].severity, 'review');
  assert.deepEqual(scanText(v, 'CAS suggests; your teacher decides.', 'x.md'), []);
  // The sentences the dashboards, guides and impact page used to say (2026-12-24).
  for (const [id, text] of [
    ['teacher-decides-score', 'AI feedback. Your teacher decides your score.'],
    ['teacher-decides-score', 'Your teacher decides your scores and ratings.'],
    ['teacher-decides-score', 'The teacher decides every score.'],
    ['teacher-decides-score', 'the teacher reviews it and decides the score.'],
    ['suggests-scores', 'It drafts feedback, finds evidence and suggests scores and ratings; you review and decide.'],
  ]) assert.deepEqual(scanText(v, text, 'x.md').map((h) => h.id), [id], text);
  assert.deepEqual(scanText(v, 'Your teacher decides your ratings and can change any score. It scores warm-ups and suggests ratings.', 'x.md'), []);
});

test('no retired claim (severity fail) is in the docs or student-facing strings', () => {
  const fails = scan(v).filter((h) => h.severity === 'fail');
  assert.deepEqual(fails.map((h) => h.id + ' ' + h.file + ':' + h.line), []);
});

test('the written vocabulary matches what the generator produces now', () => {
  const file = path.join(ROOT, 'cas-ccps', 'docs', 'compliance', MD);
  assert.ok(fs.existsSync(file), MD + ' exists: run node tools/cas-ccps/build-vocabulary.js');
  assert.equal(fs.readFileSync(file, 'utf8'), build().outputs[MD], MD + ' is out of date: run node tools/cas-ccps/build-vocabulary.js');
});
