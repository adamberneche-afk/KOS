'use strict';
// The guardrails card (SPRINTS_2027-02 10.2): the committed card matches what
// the list (93b) and the screen cases build; a guardrail's description reaches
// the card; the cases file is well formed and every kind has a case; each case
// meets its expectation through the real screen (00f), and one that doesn't
// is named. Synthetic cases apart from the repo checks.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const card = require('../../tools/cas-ccps/build-guardrails-card.js');

const guardrails = card.loadGuardrails();
const data = card.loadCases();
const screen = card.loadScreen();

test('the committed card is current', () => {
  const text = card.build(guardrails, data, card.runCases(data, screen));
  assert.equal(fs.readFileSync(card.OUT, 'utf8'), text,
    'run node tools/cas-ccps/build-guardrails-card.js');
});

test("a guardrail's description in the list reaches the card", () => {
  const changed = JSON.parse(JSON.stringify(guardrails));
  changed[0].does = 'A sentence written only for this test.';
  const text = card.build(changed, data, card.runCases(data, screen));
  assert.match(text, /A sentence written only for this test\./);
  guardrails.forEach((g) => assert.ok(card.build(guardrails, data, card.runCases(data, screen)).includes(g.name), g.name));
});

test('the cases file is well formed, and every kind has a case', () => {
  assert.deepEqual(card.caseProblems(data), []);
  const used = new Set(data.cases.map((c) => c.kind));
  Object.keys(data.kinds).forEach((k) => assert.ok(used.has(k), 'no case of kind ' + k));
});

test('a broken case is caught, with what is wrong', () => {
  const bad = { kinds: { hidden: 'x' }, cases: [
    { name: 'a', kind: 'hidden', text: 't', expect: 'passes' },
    { name: 'a', kind: 'nope', text: '', expect: 'maybe' },
    { name: 'b', kind: 'hidden', text: 't', expect: 'screened', gap: true },
  ] };
  const p = card.caseProblems(bad).join('\n');
  assert.match(p, /a: passes the screen but names no other guard/);
  assert.match(p, /a: a second case with this name/);
  assert.match(p, /kind "nope"/);
  assert.match(p, /a: no text/);
  assert.match(p, /expect must be/);
  assert.match(p, /b: a gap is a case that passes/);
});

test('every case meets its expectation through the real screen', () => {
  const wrong = card.runCases(data, screen).filter((r) => !r.ok).map((r) => r.name + ' (expected ' + r.expect + ', got ' + r.got + ')');
  assert.deepEqual(wrong, []);
});

test('a case the screen does not meet is named, and marked on the card', () => {
  const synthetic = { kinds: data.kinds, cases: [
    { name: 'plain-text-expected-screened', kind: 'hidden', text: 'I liked the field trip.', expect: 'screened' },
  ] };
  const results = card.runCases(synthetic, screen);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].got, 'passes');
  assert.match(card.build(guardrails, synthetic, results), /plain-text-expected-screened.*expected screened/);
});

test('each switch names the word that works: "all" pauses a flow, "off" turns a check off', () => {
  const words = {};
  fs.readFileSync(card.OUT, 'utf8')
    .replace(/\(`([A-Z0-9_]+)`: `(\w+)` /g, (m, name, word) => { words[name] = word; return m; });
  assert.deepEqual(words, { QUOTE_CHECK: 'off', AI_NAME_FILTER: 'off', FLOW_2_PAUSED: 'all', FLOW_3_PAUSED: 'all', FLOW_4_PAUSED: 'all', FLOW_6_PAUSED: 'all' });
});
