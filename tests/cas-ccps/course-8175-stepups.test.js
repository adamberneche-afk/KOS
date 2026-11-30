'use strict';
// 8175's D20 step-ups, approved by the operator 2026-11-30: where an 8175
// lesson repeated an activity 8110 now teaches, it became the step-up (L25,
// L26, L33, L34, L35). Each is approved, built in parts and opens with its
// recap of the 8110 lesson; L35 is the interview simulation with its
// interviewer; L34's and L35's teacher plans no longer name the video or
// Google Interview Warmup; and every 8175/8177 lesson that extends an 8110
// one carries its one-line recap.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const LESSONS = path.join(__dirname, '..', '..', 'cas-ccps', 'curriculum', 'lessons');
const STEPUPS = ['L25', 'L26', 'L33', 'L34', 'L35'];
const RECAP = 'In Marketing Exploration you ';
const prompt = (course, lesson) => fs.readFileSync(path.join(LESSONS, course, 'prompts', lesson + '.md'), 'utf8');
const built = require('../../tools/cas-ccps/build-lesson-assignments.js').build();

test('the five step-ups are approved, built in parts, and open with their recap', () => {
  STEPUPS.forEach((l) => {
    const p = prompt('8175', l);
    assert.match(p, /<!-- status: approved 2026-11-30 \(the operator, the D20 step-up batch/, l);
    assert.match(p, new RegExp('## Background\\n\\n' + RECAP), l + ': the recap opens the background');
  });
  assert.deepEqual(STEPUPS.map((l) => (built.parts['8175-' + l] || []).length), [3, 3, 4, 3, 5]);
  assert.ok(!fs.existsSync(path.join(LESSONS, '8175', 'REVIEW')), 'the drafts moved into place');
});

test('L35\'s parts carry the interviewer, never shown to the student', () => {
  built.parts['8175-L35'].forEach((p) => {
    assert.match(p.persona, /^A hiring manager at a sports, entertainment or event organization/, p.key);
    assert.doesNotMatch(p.promptText, /hiring manager at/, p.key);
  });
});

test('L34\'s and L35\'s teacher plans name no video or Google Interview Warmup', () => {
  ['L34', 'L35'].forEach((l) => {
    const plan = fs.readFileSync(path.join(LESSONS, '8175', l + '.md'), 'utf8');
    assert.doesNotMatch(plan, /Google Interview|Interview Warmup|the video/i, l);
  });
  assert.ok(!('8175-L34' in JSON.parse(fs.readFileSync(path.join(LESSONS, 'VIDEO_LINKS.json'), 'utf8'))), 'L34 waits on no video');
});

test('every 8175/8177 lesson that extends an 8110 one carries one recap line', () => {
  const extend = {
    8175: ['L01', 'L02', 'L03', 'L08', 'L09', 'L10', 'L11', 'L14', 'L15', 'L16', 'L17', 'L18', 'L19', 'L22', 'L24'],
    8177: ['the-4-ps-of-the-fan-experience', 'the-business-of-the-game', 'the-economics-of-the-arena', 'the-millionaire-s-strike',
      'the-stadium-economy', 'brand-board', 'product-pitch-financial-analysis', 'promotional-flyer-design', 'the-hype-machine',
      'the-ticket-office', 'the-front-lines', 'tournament-sponsorship-proposal', 'the-final-whistle', 'chhs-school-store-company-description'],
  };
  Object.entries(extend).forEach(([c, ls]) => ls.forEach((l) => {
    assert.equal(prompt(c, l).split(RECAP).length - 1, 1, c + ' ' + l);
    assert.match(built.assignments[c + '-' + l].promptText, new RegExp(RECAP), c + ' ' + l + ': the student sees it');
  }));
});

test('each step-up\'s "I can" line: at most 30 words, no "you", no system words', () => {
  const crit = JSON.parse(fs.readFileSync(path.join(LESSONS, 'STUDENT_CRITERIA.json'), 'utf8'));
  STEPUPS.forEach((l) => Object.entries(crit['8175-' + l]).forEach(([id, t]) => {
    assert.match(t, /^I can /, l + ' ' + id);
    assert.ok(t.split(/\s+/).length <= 30, l + ' ' + id);
    assert.doesNotMatch(t, /\byou\b|demonstrat|competenc|milestone|rubric|VDOE/i, l + ' ' + id);
  }));
});
