'use strict';
// The Teacher Dashboard's "fragile three" (81_FragileConcepts.js, the audit's
// 1A; three pieces of evidence, the operator, 2026-11-28): per course, the
// competencies met least this school year. A piece is one student's best
// outcome on one assignment, as the SCR rule counts it; a competency needs
// three pieces to show; all-MET is never fragile; DECA and work-based
// learning are left out; only the teacher may call it; the card shows
// counts and never a student.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const load = () => loadGasFiles([path.join(CC, '00_SharedConfig.js'), path.join(CC, '81_FragileConcepts.js')],
  ['fragileConcepts_', 'FRAGILE_MIN_EVIDENCE']).exported;

const ev = (email, comp, outcome, key, at) => ({ email, comp, outcome, key: key || 'config:' + email + comp, at: at || '2026-11-10' });

test('a competency needs three pieces; one student\'s best outcome per assignment is one piece', () => {
  const { fragileConcepts_, FRAGILE_MIN_EVIDENCE } = load();
  assert.equal(FRAGILE_MIN_EVIDENCE, 3);
  const out = fragileConcepts_([
    ev('a', '8175-10', 'NOT_MET', 'k1'), ev('a', '8175-10', 'MET', 'k1'), // the same piece, best MET
    ev('b', '8175-10', 'NOT_MET'), ev('c', '8175-10', 'PARTIALLY_MET'),
    ev('a', '8175-11', 'NOT_MET'), ev('b', '8175-11', 'NOT_MET'), // two pieces: too few
  ], { '8175-10': 'Explain sponsorship' }, '2026-27');
  const c = out.courses[0];
  assert.equal(c.course, '8175');
  assert.deepEqual(c.concepts, [{ id: '8175-10', text: 'Explain sponsorship', pieces: 3, met: 1, partly: 1, notMet: 1, students: 3 }]);
  assert.equal(c.tooFew, 1);
});

test('least met first, then most not met; all met is never fragile; three shown per course', () => {
  const { fragileConcepts_ } = load();
  const rows = [];
  const add = (comp, outcomes) => outcomes.forEach((o, i) => rows.push(ev('s' + i, comp, o)));
  add('8175-1', ['MET', 'MET', 'MET']);
  add('8175-2', ['MET', 'PARTIALLY_MET', 'PARTIALLY_MET']);
  add('8175-3', ['MET', 'NOT_MET', 'NOT_MET']);
  add('8175-4', ['NOT_MET', 'NOT_MET', 'NOT_MET', 'MET']);
  add('8175-5', ['PARTIALLY_MET', 'PARTIALLY_MET', 'PARTIALLY_MET']);
  add('8177-2', ['NOT_MET', 'MET', 'MET']);
  const out = fragileConcepts_(rows, {}, '2026-27');
  assert.deepEqual(out.courses.map((c) => [c.course, c.concepts.map((k) => k.id)]), [
    ['8175', ['8175-5', '8175-4', '8175-3']],
    ['8177', ['8177-2']],
  ]);
  assert.equal(out.courses[0].concepts.find((k) => k.id === '8175-5').text, '8175-5', 'the ID when the registry has no text');
});

test('last school year\'s evidence and the competencies no lesson measures are left out', () => {
  const { fragileConcepts_ } = load();
  const out = fragileConcepts_([
    ev('a', '8175-12', 'NOT_MET', '', '2026-03-01'), ev('b', '8175-12', 'NOT_MET', '', '2026-03-02'),
    ev('c', '8175-12', 'NOT_MET'),
    ev('a', '8175-31', 'NOT_MET'), ev('b', '8175-31', 'NOT_MET'), ev('c', '8175-31', 'NOT_MET'),
  ], {}, '2026-27');
  assert.deepEqual(out.courses, [{ course: '8175', concepts: [], tooFew: 1 }]);
});

test('the server answers only the teacher and returns counts; the card names no student', () => {
  const server = fs.readFileSync(path.join(CC, '81_FragileConcepts.js'), 'utf8');
  assert.match(server, /if \(!_isAuthorizedTeacher_\(cfg\)\) return \{ success: false, error: "Not authorized\." \};/);
  const card = fs.readFileSync(path.join(CC, '81_FragileConceptsCard.html'), 'utf8');
  assert.doesNotMatch(card, /email|\.name\b/);
  assert.match(card, /getFragileConcepts\(\)/);
  const page = fs.readFileSync(path.join(CC, '07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /<\?!= fragileCard \?>/);
});

// Dashboard UX audit #3: ↻ Refresh reloads the card; a reload that fails keeps it.
test('↻ Refresh reloads the card, and a failed reload keeps what it showed', () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(CC, '81_FragileConceptsCard.html'), 'utf8');
  const nodes = { main: { parentNode: { insertBefore(n) { nodes[n.id] = n; } } } };
  const calls = [];
  let click = null;
  const run = (h) => new Proxy({}, { get: (_, n) => n === 'withSuccessHandler' ? (f) => run(Object.assign({}, h, { ok: f }))
    : n === 'withFailureHandler' ? (f) => run(Object.assign({}, h, { fail: f })) : () => calls.push(h) });
  const ctx = { esc: String, document: { getElementById: (id) => nodes[id] || null,
    createElement: () => ({ style: {}, setAttribute() {} }), addEventListener: (t, f) => { if (t === 'click') click = f; } },
    google: { script: { get run() { return run({}); } } } };
  vm.createContext(ctx);
  vm.runInContext(src.slice(src.indexOf('<script>') + 8, src.lastIndexOf('</script>')), ctx);
  calls[0].ok({ success: true, minEvidence: 3, courses: [{ course: '8175', tooFew: 1, concepts: [] }] });
  const shown = nodes['fragile-card'].innerHTML;
  assert.match(shown, /Not enough evidence yet/);
  click({ target: { closest: (s) => (s === '#refresh-btn' ? {} : null) } });
  assert.equal(calls.length, 2);
  calls[1].fail(new Error('network'));
  assert.equal(nodes['fragile-card'].innerHTML, shown);
  assert.notEqual(nodes['fragile-card'].style.display, 'none');
});
