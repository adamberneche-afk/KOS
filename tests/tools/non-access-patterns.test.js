'use strict';
// The AI saying it couldn't read its input (shared/flow-harness/
// plausibility-phrases.json's nonAccessPatterns, copied into all three
// systems) against sentences that say so and ordinary output that only uses
// the same words. non-access-sentences.json holds both, all made up; most
// were written by someone who hadn't seen the patterns. A sentence that goes
// wrong live belongs in that file before the pattern changes. knownMisses
// are reports the patterns let through: one that starts matching moves up
// to reports. knownAlarms are ordinary sentences the patterns still stop: the
// cost is one more ask, so a report is never let through to spare one.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { renderPatternArray, SPEC_PATH } = require('../../tools/flow-harness-sync/sync-plausibility-phrases.js');

const S = JSON.parse(fs.readFileSync(path.join(__dirname, 'non-access-sentences.json'), 'utf8'));
const PATTERNS = new Function(renderPatternArray('P', JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'))) + ' return P;')();
const hits = (text) => PATTERNS.map((re) => (re.exec(text) || [])[1]).filter(Boolean);

test('every report in the list is caught', () => {
  assert.deepEqual(S.reports.filter((t) => !hits(t).length), []);
});

test('ordinary feedback, persona voices, quotes, questions, emails and notes pass', () => {
  assert.deepEqual(S.ordinary.map((t) => [t, hits(t)]).filter((x) => x[1].length), []);
});

test('the known misses are still misses', () => {
  assert.deepEqual(S.knownMisses.filter((t) => hits(t).length), []);
});

test('the known false alarms are still raised', () => {
  assert.deepEqual(S.knownAlarms.filter((t) => !hits(t).length), []);
});

test('a reason can only show a listed phrase, never the words around it', () => {
  S.reports.forEach((t) => hits(t).forEach((h) => assert.ok(h.split(/\s+/).length <= 5 && !/student|document/i.test(h), h)));
});

test('long or odd text stays fast', () => {
  const slow = [S.ordinary.join('\n').repeat(10), '\n'.repeat(50000), 'i ' + ' '.repeat(50000), '"'.repeat(50000),
    'i am also still '.repeat(5000), 'i cannot access a b c '.repeat(5000), 'not enough context '.repeat(5000),
    'came through '.repeat(8000), 'the file is '.repeat(8000)];
  slow.forEach((t) => {
    const t0 = Date.now();
    hits(t);
    assert.ok(Date.now() - t0 < 1500, JSON.stringify(t.slice(0, 30)) + ' took ' + (Date.now() - t0) + ' ms');
  });
});
