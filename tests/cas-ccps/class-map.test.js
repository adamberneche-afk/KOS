'use strict';
// The class map (84, D12 Thread A): per course, each student against each
// competency with evidence this school year. Computed from CompetencyEvidence
// on request; nothing stored. Made-up students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const load = () => loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
  S('00e_StudentDashboardShared.js'), S('80_WarmUpPoints.js'), S('07_TeacherDashboard.js'), S('84_ClassMap.js'), S('52c_Unenrolled.js'), S('52f_PracticeAccounts.js'), S('97_ClassSchedule.js'), S('57b_StudentRecords.js'), S('56_LessonPacing.js')], ['classMap_', 'getClassMap']).exported;
const plain = (x) => JSON.parse(JSON.stringify(x));
const ev = (email, comp, key, outcome, at) => ({ email, comp, key, outcome, at: at === undefined ? '' : at });

test('a cell counts one piece per assignment at its best check, and reads Shown, Partly shown or Not shown yet', () => {
  const { classMap_ } = load();
  const roster = [
    { email: 'amy@example.invalid', name: 'Amy', course: '8175', period: '2' },
    { email: 'ben@example.invalid', name: 'Ben', course: '8175', period: '4' },
  ];
  const out = plain(classMap_(roster, [
    ev('amy@example.invalid', '8175-12', 'A1', 'NOT_MET'), ev('amy@example.invalid', '8175-12', 'A1', 'MET'), // best of A1: MET
    ev('amy@example.invalid', '8175-12', 'A2', 'NOT_MET'),
    ev('amy@example.invalid', '8175-3', 'A1', 'PARTIALLY_MET'),
    ev('ben@example.invalid', '8175-12', 'A1', 'NOT_MET'), ev('ben@example.invalid', '8175-12', 'A2', 'NOT_MET'),
    ev('ben@example.invalid', '8177-5', 'A9', 'MET'), // another course: not on 8175's map
    ev('ben@example.invalid', '8175-99', 'A1', 'MET'),
  ], { '8175-12': 'Explain sponsorship', '8175-3': 'Describe brands' }, ''));
  assert.equal(out.success, true);
  const c = out.courses[0];
  assert.equal(c.course, '8175');
  assert.deepEqual(c.competencies.map((k) => k.id), ['8175-3', '8175-12', '8175-99'], 'numeric order');
  assert.equal(c.competencies[1].text, 'Explain sponsorship');
  assert.equal(c.competencies[2].text, '8175-99', 'no text: the ID');
  const amy = c.students.find((s) => s.name === 'Amy');
  assert.deepEqual(amy.cells['8175-12'], { met: 1, partly: 0, notMet: 1, state: 'SHOWN' }, 'half met is Shown');
  assert.deepEqual(amy.cells['8175-3'], { met: 0, partly: 1, notMet: 0, state: 'PARTLY' });
  assert.equal(amy.cells['8175-99'], undefined, 'no evidence: no cell, not a gap');
  const ben = c.students.find((s) => s.name === 'Ben');
  assert.equal(ben.cells['8175-12'].state, 'NOT_YET');
  assert.equal(ben.cells['8177-5'], undefined);
});

test('only this school year, students sorted by name, and DECA and work-based learning left out', () => {
  const { classMap_ } = load();
  const roster = [{ email: 'zed@example.invalid', name: 'Zed', course: '8175', period: '1' },
    { email: 'amy@example.invalid', name: 'Amy', course: '8175', period: '1' }];
  const out = plain(classMap_(roster, [
    ev('zed@example.invalid', '8175-1', 'A1', 'MET', new Date(2025, 9, 1)), // last school year
    ev('zed@example.invalid', '8175-2', 'A1', 'MET', new Date(2026, 9, 1)),
  ], {}, '2026-27'));
  assert.deepEqual(out.courses[0].students.map((s) => s.name), ['Amy', 'Zed']);
  assert.deepEqual(out.courses[0].competencies.map((k) => k.id), ['8175-2']);
});

test('the map is the teacher\'s only', () => {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
    S('00e_StudentDashboardShared.js'), S('80_WarmUpPoints.js'), S('07_TeacherDashboard.js'), S('84_ClassMap.js'), S('52c_Unenrolled.js'), S('52f_PracticeAccounts.js'), S('97_ClassSchedule.js'), S('57b_StudentRecords.js'), S('56_LessonPacing.js')], ['getClassMap']);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'someone.else@example.invalid');
  assert.deepEqual(plain(env.exported.getClassMap()), { success: false, error: 'Not authorized.' });
});

function panel() {
  const html = fs.readFileSync(S('84b_ClassMapPanel.html'), 'utf8');
  const els = { 'cmap-modal-body': { innerHTML: '' } };
  const ctx = {
    document: { getElementById: (id) => els[id] || null },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    _openPanel() {}, _closePanel() {}, Array, Set,
    google: { script: { run: { withSuccessHandler(f) { ctx.ok = f; return this; }, withFailureHandler(f) { ctx.fail = f; return this; }, getClassMap() { ctx.called = true; } } } },
  };
  vm.runInNewContext(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), ctx);
  return { ctx, body: () => els['cmap-modal-body'].innerHTML };
}

test('the panel draws each student\'s row with a colored, counted cell and a word for screen readers', () => {
  const { ctx, body } = panel();
  ctx.openClassMap();
  assert.equal(ctx.called, true);
  ctx.ok({ success: true, courses: [{ course: '8175', competencies: [{ id: '8175-12', text: 'Explain <sponsorship>' }],
    students: [{ name: 'Amy', period: '2', cells: { '8175-12': { met: 1, partly: 0, notMet: 1, state: 'SHOWN' } } },
      { name: 'Ben', period: '4', cells: {} }] }, { course: '8177', competencies: [], students: [] }] });
  const h = body();
  assert.match(h, /<th scope="col" title="Explain &lt;sponsorship&gt;"[^>]*>12<\/th>/);
  assert.match(h, /<th scope="row"[^>]*>Amy <span[^>]*>P2<\/span><\/th><td title="8175-12: Shown \(1 met, 0 partly, 1 not yet\)"[^>]*background:#ceead6[^>]*><span[^>]*>Shown, <\/span>2<\/td>/);
  assert.match(h, /Ben <span[^>]*>P4<\/span><\/th><td style="border:1px solid var\(--neutral-100\)"><\/td>/, 'no evidence: an empty cell');
  assert.match(h, /<option>2<\/option><option>4<\/option>/, 'a period choice when there is more than one');
  ctx._cmapSet('period', '4');
  assert.doesNotMatch(body(), /Amy/);
  ctx._cmapSet('course', '8177');
  assert.match(body(), /No evidence in 8177 this school year yet\./);
  ctx.ok({ success: false, error: 'The class map could not be loaded. Try again in a minute.' });
  assert.match(body(), /could not be loaded/);
});
