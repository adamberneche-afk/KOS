'use strict';
// Warm-up points (80_WarmUpPoints.js, 80b_WarmUpPointsPanel.js): every
// warm-up with a score is worth 10 (no answer is scored 0); one with no score
// yet, or that the AI couldn't check, is left out until it has one (audit
// finding 15); extra credit is counted apart; the grade is the points up to the teacher's
// goal for the term (set in the panel, 100 unless set) plus extra credit. The
// teacher sees every student by term, a student sees only their own grade
// and goal per term, and the Warm-ups tab shows no per-warm-up score. A
// student in two courses has a total for each, everywhere (2026-12-27).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { extractInlineScripts } = require('../../tools/html-lint/check.js');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js', '00e_StudentDashboardShared.js',
  '80_WarmUpPoints.js', '07_TeacherDashboard.js', '07c_DashboardPack.js', '80b_WarmUpPointsPanel.js', '81_FragileConcepts.js', '82_DoneForYou.js', '87b_SettingProblems.js', '36b_LastWeekParentReport.js', '83_FamilyContactLog.js', '85_HomeLanguage.js', '90_FeedbackHistory.js', '91_TalkRequests.js', '91d_TalkRequestTeacher.js', '96_WritingAlerts.js', '96d_WritingAlertTeacher.js', '94_ResultCorrections.js', '94b_ResultCorrectionTeacher.js', '95_CompetencyRatings.js', '74_TurnInCanvasCheck.js', '84_ClassMap.js', '97_ClassSchedule.js', '57b_StudentRecords.js', '98b_UpdateNotice.js', '56_LessonPacing.js', '39i_HeldFeedbackTeacher.js'].map(S);
const EXPOSE = ['warmUpPointsTally_', 'studentWarmUpPoints_', 'warmUpPointsPayload_', 'getWarmUpPoints', 'setWarmUpGoal',
  'warmUpGoalFor_', 'readWarmUpGoals_', 'buildDashboardHtml_', 'LEDGER'];
const TEACHER = 'teacher@example.com'; // the sandbox's default Session user
const A = 'a@ccpsnet.net';
const B = 'b@ccpsnet.net';
const NOW = new Date('2026-11-20T15:00:00Z'); // marking period 2 of 2026-27 (00's default table)

// A WarmUpRegistry row: [warmup_id, queue_id, lesson_id, lesson_date, email,
// name, teacher, doc_id, doc_url, generated_at, total, extra_credit, term, checked].
const plain = (v) => JSON.parse(JSON.stringify(v));
const reg = (email, name, date, total, ec, term, teacher) =>
  ['W', 'Q', 'L', date, email, name, teacher || TEACHER, '', '', '', total, ec, term || '', ''];

function setUp(viewer) {
  const env = loadGasFiles(FILES, EXPOSE, viewer ? { Session: {
    getActiveUser: () => ({ getEmail: () => viewer }), getEffectiveUser: () => ({ getEmail: () => viewer }),
    getScriptTimeZone: () => 'America/New_York' } } : undefined);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow(new Array(14).fill('h'));
  [
    reg(A, 'Avery', '2026-10-20', 9, 0, '2627_MP1'),
    reg(A, 'Avery', '2026-10-22', 11, 1, '2627_MP1'),  // 10 plus extra credit
    reg(A, 'Avery', '2026-11-17', 9, 1, ''),           // no term: its date's (MP2); 8 plus extra credit
    reg(A, 'Avery', '2026-11-18', '', '', '2627_MP2'), // delivered, no score yet: left out
    reg(A, 'Avery', '2026-11-20', 7, 0, '2627_MP2'),   // today: not counted yet
    reg(B, 'Blake', '2026-11-17', 6, 0, '2627_MP2'),
    reg(B, 'Blake', '2026-11-18', 5, 0, '2627_MP2', 'someone@else.net'), // another teacher's
    reg(B, 'Blake', '2025-11-18', 10, 0, '2526_MP2'),  // last school year
  ].forEach((r) => wr.appendRow(r));
  const L = env.exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(27).fill('h'));
  const lrow = (email, cls, period) => {
    const r = new Array(27).fill('');
    r[L.TIMESTAMP] = new Date(); r[L.GOOGLE_ID] = email; r[L.CLASS_NAME] = cls; r[L.PERIOD] = period; r[L.ACADEMIC_YEAR] = '2627_MP2';
    return r;
  };
  ledger.appendRow(lrow(A, '8175 Sports Marketing', '3'));
  ledger.appendRow(lrow(B, '8177 Sports Management', '5'));
  return Object.assign(env, { ss });
}

test('the tally: scored warm-ups whose day has passed; extra credit apart; one with no score adds no points and no 0', () => {
  const env = setUp();
  const rows = env.ss.getSheetByName('WarmUpRegistry').getDataRange().getValues().slice(1);
  const of = (t, email) => plain(t.totals.filter((s) => s.email === email));
  const t = env.exported.warmUpPointsTally_(rows, { today: '2026-11-20', teacherEmail: TEACHER, schoolYear: '2026-27',
    termOf: (d) => (d <= '2026-10-30' ? '2627_MP1' : '2627_MP2') });
  assert.deepEqual(t.terms, ['2627_MP1', '2627_MP2']);
  assert.deepEqual(of(t, A).map((s) => [s.name, s.course, s.split]), [['Avery', '', false]], 'no course recorded: one total');
  assert.deepEqual(of(t, A)[0].terms, {
    '2627_MP1': { delivered: 2, scored: 2, notChecked: 0, earned: 19, extra: 1 },
    '2627_MP2': { delivered: 2, scored: 1, notChecked: 0, earned: 8, extra: 1 },
  });
  assert.deepEqual(of(t, B).map((s) => s.terms), [{ '2627_MP2': { delivered: 1, scored: 1, notChecked: 0, earned: 6, extra: 0 } }],
    'another teacher\'s row and last year\'s are left out');
});

test('a student sees their own grade and goal per term, earned plus extra credit, the current term first', () => {
  const env = setUp();
  const pts = env.exported.studentWarmUpPoints_(env.ss, { tabs: { warmUpRegistry: 'WarmUpRegistry' } }, A.toUpperCase(), NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(pts)), [
    { term: '2627_MP2', label: 'Marking period 2, 2026–27', current: true, points: 9, goal: 100, course: '' },
    { term: '2627_MP1', label: 'Marking period 1, 2026–27', current: false, points: 20, goal: 100, course: '' },
  ]);
  const none = env.exported.studentWarmUpPoints_(env.ss, { tabs: { warmUpRegistry: 'WarmUpRegistry' } }, 'new@ccpsnet.net', NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(none)), [{ term: '2627_MP2', label: 'Marking period 2, 2026–27', current: true, points: 0, goal: null, course: '' }],
    'a student with none yet still sees this term, at 0');
});

test('the goal: the teacher sets it per term; points count up to it, extra credit on top; each teacher\'s own', () => {
  const env = setUp();
  const x = env.exported;
  assert.equal(x.getWarmUpPoints().terms.find((t) => t.term === '2627_MP2').goal, 100, '100 until set');
  const d = x.setWarmUpGoal('2627_mp1', 15);
  assert.equal(d.success, true);
  const mp1 = d.terms.find((t) => t.term === '2627_MP1');
  assert.deepEqual([mp1.goal, mp1.goalSet], [15, true]);
  const mp2 = d.terms.find((t) => t.term === '2627_MP2');
  assert.deepEqual([mp2.goal, mp2.goalSet], [15, false], 'a later term keeps the latest earlier goal until set');
  const avery = d.students.find((s) => s.name === 'Avery').terms['2627_MP1'];
  assert.deepEqual([avery.earned, avery.extra, avery.toward, avery.grade, avery.goal], [19, 1, 15, 16, 15],
    '19 earned counts as 15, then the extra credit');
  assert.equal(x.setWarmUpGoal('2627_MP2', 40).terms.find((t) => t.term === '2627_MP2').goal, 40);
  assert.equal(x.setWarmUpGoal('2627_MP2', 30).terms.find((t) => t.term === '2627_MP2').goal, 30, 'the latest row wins');
  const tab = env.ss.getSheetByName('WarmUpGoals').getDataRange().getValues();
  assert.deepEqual(tab[0], ['TeacherEmail', 'Term', 'Goal', 'SetAt']);
  assert.equal(tab.length, 4, 'one row per change');
  for (const [term, goal] of [['*', 50], ['', 50], ['2627_MP2', 0], ['2627_MP2', 2.5], ['2627_MP2', 'ten'], ['2627_MP2', 20000]]) {
    assert.equal(x.setWarmUpGoal(term, goal).success, false, JSON.stringify([term, goal]));
  }
  assert.equal(env.ss.getSheetByName('WarmUpGoals').getLastRow(), 4, 'a bad goal writes nothing');
  // The student sees the grade against their teacher's goal; another teacher's goal does not apply to them.
  env.ss.getSheetByName('WarmUpGoals').appendRow(['someone@else.net', '2627_MP1', 5, new Date()]);
  const pts = x.studentWarmUpPoints_(env.ss, { tabs: { warmUpRegistry: 'WarmUpRegistry' } }, A, NOW);
  assert.deepEqual(pts.map((p) => [p.term, p.points, p.goal]), [['2627_MP2', 9, 30], ['2627_MP1', 16, 15]]);
});

test('setWarmUpGoal answers only the teacher', () => {
  const env = setUp(A);
  assert.deepEqual(JSON.parse(JSON.stringify(env.exported.setWarmUpGoal('2627_MP2', 1))), { success: false, error: 'Not authorized.' });
  assert.equal(env.ss.getSheetByName('WarmUpGoals'), null);
});

test('the teacher\'s payload: every student by term, with course and period from the Ledger', () => {
  const env = setUp();
  const cfg = { teacherEmail: TEACHER, tabs: { warmUpRegistry: 'WarmUpRegistry', ledger: 'Ledger' } };
  const d = JSON.parse(JSON.stringify(env.exported.warmUpPointsPayload_(env.ss, cfg, NOW)));
  assert.equal(d.success, true);
  assert.equal(d.currentTerm, '2627_MP2');
  assert.deepEqual(d.terms.map((t) => [t.term, t.goal, t.goalSet]), [['2627_MP1', 100, false], ['2627_MP2', 100, false]]);
  assert.deepEqual(d.students.map((s) => [s.name, s.courses, s.periods]), [['Avery', ['8175'], ['3']], ['Blake', ['8177'], ['5']]]);
  assert.deepEqual(d.students[0].terms['2627_MP2'], { delivered: 2, scored: 1, notChecked: 0, earned: 8, extra: 1, possible: 10, percent: 80,
    goal: 100, toward: 8, grade: 9 });
  assert.equal(JSON.stringify(d).indexOf('@'), -1, 'no email addresses in the payload');
});

test('getWarmUpPoints answers only the teacher', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(setUp(A).exported.getWarmUpPoints())), { success: false, error: 'Not authorized.' });
  assert.equal(setUp().exported.getWarmUpPoints().success, true);
});

// The panel's client code, run against the payload.
function panel(env) {
  const html = env.exported.buildDashboardHtml_({ teacherEmail: TEACHER });
  assert.match(html, /id="warmup-points-btn"[^>]*onclick="openWarmUpPoints\(\)"/, 'More ▾ opens the panel');
  assert.match(html, /id="wup-modal-backdrop"/);
  const script = extractInlineScripts(html).filter((code) => /let _wup = null;/.test(code))[0];
  const body = { innerHTML: '' };
  const ctx = vm.createContext({ document: { getElementById: () => body },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') });
  vm.runInContext(script + '\n;globalThis.show = function (d, term, course) { _wup = d; _wupTerm = term; _wupCourse = course || ""; renderWarmUpPoints(); };', ctx);
  return { show: (d, term, course) => { ctx.show(d, term, course); return body.innerHTML; } };
}

test('the panel: points out of the possible, the percentage and the class total; whole year and course filters', () => {
  const env = setUp();
  const cfg = { teacherEmail: TEACHER, tabs: { warmUpRegistry: 'WarmUpRegistry', ledger: 'Ledger' } };
  const d = JSON.parse(JSON.stringify(env.exported.warmUpPointsPayload_(env.ss, cfg, NOW)));
  const p = panel(env);
  const mp2 = p.show(d, '2627_MP2');
  assert.match(mp2, /Avery<\/button><\/td><td[^>]*>3<\/td><td[^>]*>8 \/ 10<\/td><td[^>]*>80%<\/td><td[^>]*>1 of 2<\/td><td[^>]*>\+1<\/td><td[^>]*>9 \/ 100<\/td>/);
  assert.match(mp2, /id="wup-goal"[^>]*value="100"[\s\S]*Save goal[\s\S]*Not set for this term yet: using 100/, 'the goal box for one term');
  assert.doesNotMatch(p.show(d, '*'), /id="wup-goal"/, 'no goal box for the whole year');
  assert.match(mp2, /Blake<\/button><\/td><td[^>]*>5<\/td><td[^>]*>6 \/ 10<\/td><td[^>]*>60%/);
  assert.match(mp2, /Class<\/td><td><\/td><td[^>]*>14 \/ 20<\/td><td[^>]*>70%/);
  assert.match(p.show(d, '*'), /Avery<\/button><\/td><td[^>]*>3<\/td><td[^>]*>27 \/ 30<\/td><td[^>]*>90%/, 'whole school year sums the terms');
  const only8177 = p.show(d, '2627_MP2', '8177');
  assert.ok(!/Avery/.test(only8177) && /Blake/.test(only8177), 'the course filter');
  assert.match(p.show(d, '2627_MP1', '8177'), /No warm-ups delivered/);
});

// Audit finding 15: a warm-up the AI couldn't check (EVAL_ERROR) counted 0 of
// 10, and nothing told the teacher.
test('no answer counts 0; one the AI couldn\'t check is left out, and the panel names the student until it has a score', () => {
  const env = setUp();
  const cfg = { teacherEmail: TEACHER, tabs: { warmUpRegistry: 'WarmUpRegistry', warmUpQueue: 'WarmUpQueue', ledger: 'Ledger' } };
  const wr = env.ss.getSheetByName('WarmUpRegistry');
  const add = (id, email, name, date, total) => { const r = reg(email, name, date, total, '', '2627_MP2'); r[1] = id; wr.appendRow(r); };
  add('Q-BLANK', B, 'Blake', '2026-11-16', 0);        // no answer: 25 scores it 0
  add('Q-FAILED', B, 'Blake', '2026-11-13', '');
  add('Q-WAITING', B, 'Blake', '2026-11-19', '');
  add('Q-TODAY', B, 'Blake', '2026-11-20', '');
  const wq = env.ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(19).fill('h'));
  const queue = (id, status) => { const r = new Array(19).fill(''); r[0] = id; r[8] = status; wq.appendRow(r); };
  [['Q-BLANK', 'INCOMPLETE'], ['Q-FAILED', 'EVAL_ERROR'], ['Q-WAITING', 'PENDING_EVAL'], ['Q-TODAY', 'EVAL_ERROR']].forEach((q) => queue(...q));
  const payload = () => JSON.parse(JSON.stringify(env.exported.warmUpPointsPayload_(env.ss, cfg, NOW)));
  const blake = (d) => { const t = d.students.find((s) => s.name === 'Blake').terms['2627_MP2']; return [t.delivered, t.scored, t.notChecked, t.earned, t.possible, t.percent]; };
  assert.deepEqual(blake(payload()), [4, 2, 1, 6, 20, 30], '6 of 10 and 0 of 10; the other two are left out');
  const p = panel(env), html = p.show(payload(), '2627_MP2');
  assert.match(html, /The AI couldn't check 1 warm-up\.<\/b> It is left out of the points until you give it a score: <button[^>]*>Blake<\/button><\/p>/);
  assert.match(html, /One with no answer counts 0; one with no score yet is left out until it has one\./);
  // The overnight email counts the whole year's: another term's view says where they are.
  const mp1 = p.show(payload(), '2627_MP1');
  assert.doesNotMatch(mp1, /id="wup-not-checked"/, 'names only the chosen term\'s');
  assert.match(mp1, /The AI couldn't check 1 warm-up this school year, in another marking period or course\. <button[^>]*onclick="wupShowYear\(\)">Show the whole school year<\/button>/);
  assert.match(p.show(payload(), '2627_MP1', '8177'), /wup-not-checked-other[\s\S]*No warm-ups delivered/, 'said even with nobody in the table');
  assert.doesNotMatch(p.show(payload(), '*'), /wup-not-checked-other/, 'the whole year names them all');
  add('Q-FAILED2', B, 'Blake', '2026-11-12', ''); queue('Q-FAILED2', 'EVAL_ERROR');
  assert.match(p.show(payload(), '2627_MP2'), /couldn't check 2 warm-ups\.<\/b> They are left out of the points until you give each a score: <button[^>]*>Blake<\/button> \(2\)<\/p>/);
  // The teacher scores both (80d): counted, and the line goes.
  const rows = wr.getDataRange().getValues();
  rows.forEach((r, i) => { if (/^Q-FAILED/.test(r[1])) wr.getRange(i + 1, 11).setValue(7); });
  assert.deepEqual(blake(payload()), [5, 4, 0, 20, 40, 50]);
  assert.doesNotMatch(p.show(payload(), '2627_MP2'), /wup-not-checked/);
});

test('the Warm-ups tab shows the points by term above the past warm-ups', () => {
  const page = require('fs').readFileSync(S('13_StudentDashboardPage.html'), 'utf8');
  const fn = /function renderWarmUpHistory\(d\) \{[\s\S]*?\n\}\n/.exec(page)[0];
  const ctx = vm.createContext({ esc: (s) => String(s), _wuPrevious: (w) => '<div>' + w.queueId + '</div>' });
  vm.runInContext(fn, ctx);
  const html = ctx.renderWarmUpHistory({ points: [
    { term: '2627_MP2', label: 'Marking period 2, 2026–27', current: true, points: 9, goal: 100 },
    { term: '2627_MP1', label: 'Marking period 1, 2026–27', current: false, points: 20, goal: null }], warmUps: [{ queueId: 'Q1' }] });
  assert.match(html, /Your warm-up points[\s\S]*<b>9 of 100 points<\/b> · this marking period[\s\S]*<b>20 points<\/b> · Marking period 1/);
  assert.match(html, /Warm-ups are practice\. Points count up to your teacher's goal, and extra credit adds on top\./);
  assert.match(html, /Q1/);
  assert.match(ctx.renderWarmUpHistory({ points: [], warmUps: [] }), /No past warm-ups yet/);
});

test('the term report (25) uses the same tally: extra credit is no longer counted in the points as well', () => {
  const env = loadGasFiles(['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js', '00e_StudentDashboardShared.js',
    '80_WarmUpPoints.js', '22_LessonContextHandler.js', '25_WarmUpWriter.js'].map(S), ['generateWarmUpReport']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  props.setProperty('CURRENT_TERM', '2627_MP2');
  props.setProperty('MARKING_PERIOD_ENDS', '2627_MP1=2026-10-30,2627_MP2=2099-01-22');
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow(new Array(14).fill('h'));
  wr.appendRow(reg(A, 'Avery', '2026-11-17', 9, 1, '2627_MP2'));
  wr.appendRow(reg(A, 'Avery', '2026-11-18', '', '', '2627_MP2'));
  const r = env.exported.generateWarmUpReport();
  const text = env.sandbox.DocumentApp.openById(r.docId).getBody().getText();
  assert.match(text, /Avery {3}grade 9\/100 {3}8\/10 pts \(80%\) \(\+1 EC\) {3}1\/2 scored \(50%\) {3}left out of the points: 1 not checked yet/);
});

// ── A total for each course (the operator, 2026-12-27) ───────────────────────

const SEM = 'Sports Entertainment and Event Marketing', SEMM = 'Sports and Entertainment Management';
const inCourse = (course, id, row) => { const r = row.slice(); r[1] = id; r[14] = course; return r; };
// Avery is in two courses, 8175 (3rd) and 8177 (4th); Blake in one.
function twoCourses() {
  const env = setUp();
  const wr = env.ss.getSheetByName('WarmUpRegistry'), L = env.exported.LEDGER;
  wr.getRange(2, 1, wr.getLastRow() - 1, wr.getLastColumn()).clearContent();
  const rows = [
    inCourse(SEM, 'S1', reg(A, 'Avery', '2026-11-16', 9, 0, '2627_MP2')), inCourse(SEM, 'S2', reg(A, 'Avery', '2026-11-17', 8, 1, '2627_MP2')),
    inCourse(SEMM, 'M1', reg(A, 'Avery', '2026-11-16', 4, 0, '2627_MP2')), inCourse(SEMM, 'M2', reg(A, 'Avery', '2026-10-20', 6, 0, '2627_MP1')),
    inCourse(SEMM, 'B1', reg(B, 'Blake', '2026-11-16', 5, 0, '2627_MP2')), inCourse('', 'B2', reg(B, 'Blake', '2026-11-17', 7, 0, '2627_MP2')),
  ];
  wr.getRange(2, 1, rows.length, 15).setValues(rows);
  const second = new Array(27).fill('');
  Object.assign(second, { [L.TIMESTAMP]: new Date(), [L.GOOGLE_ID]: A, [L.CLASS_NAME]: '8177 Sports Management', [L.PERIOD]: '4', [L.ACADEMIC_YEAR]: '2627_MP2' });
  env.ss.getSheetByName('Ledger').appendRow(second);
  const cfg = { teacherEmail: TEACHER, tabs: { warmUpRegistry: 'WarmUpRegistry', warmUpQueue: 'WarmUpQueue', ledger: 'Ledger' } };
  return Object.assign(env, { cfg, wr, payload: () => plain(env.exported.warmUpPointsPayload_(env.ss, cfg, NOW)) });
}

test('a student in two courses has a row for each, with its own points, period and the whole goal', () => {
  const env = twoCourses();
  env.exported.setWarmUpGoal('2627_MP2', 10);
  const d = env.payload(), row = (s) => [s.name, s.course, s.ref, s.courses, s.periods, s.offRoster, s.terms['2627_MP2'].earned, s.terms['2627_MP2'].grade];
  assert.deepEqual(d.students.map(row), [
    ['Avery', '8175', 'S1', ['8175'], ['3'], false, 16, 11],
    ['Avery', '8177', 'M1', ['8177'], ['4'], false, 4, 4],
    ['Blake', '', 'B1', ['8177'], ['5'], false, 12, 10]], 'Blake\'s, with one course, is one row as before');
  const p = panel(env), all = p.show(d, '2627_MP2');
  assert.match(all, /Avery · 8175<\/button><\/td><td[^>]*>3<\/td><td[^>]*>16 \/ 20<\/td>/);
  assert.match(all, /Avery · 8177<\/button><\/td><td[^>]*>4<\/td><td[^>]*>4 \/ 10<\/td>/);
  assert.match(all, /A student in two of your courses has a row for each, with its own points and the whole goal\./);
  const one = p.show(d, '2627_MP2', '8175');
  assert.match(one, /Avery · 8175/);
  assert.doesNotMatch(one, /Avery · 8177|Blake/, 'the course filter keeps the other total out');
  d.students = d.students.filter((s) => s.name === 'Blake');
  assert.doesNotMatch(p.show(d, '2627_MP2'), /two of your courses/, 'not said when nobody is');
});

test('a course the student left keeps its total and says so; warm-ups with no course recorded stay in one total', () => {
  const env = twoCourses(), ledger = env.ss.getSheetByName('Ledger');
  ledger.deleteRow(ledger.getLastRow());
  const d = env.payload();
  assert.deepEqual(d.students.map((s) => [s.course, s.offRoster]), [['8175', false], ['8177', true], ['', false]]);
  assert.match(panel(env).show(d, '2627_MP2'), /Avery · 8177<\/button> <span[^>]*>\(not on the roster\)/);
  // Before 25 fills the course in, every total is as it was.
  env.wr.getRange(2, 15, env.wr.getLastRow() - 1, 1).clearContent();
  assert.deepEqual(env.payload().students.map((s) => [s.name, s.course, s.terms['2627_MP2'].earned]), [['Avery', '', 20], ['Blake', '', 12]]);
});

test('a class name that is no configured course\'s never splits a student in two', () => {
  const env = twoCourses(), names = env.wr.getRange(2, 15, 6, 1);
  names.setValues([['SEEM'], [SEM], ['Sports Mgmt'], [SEM], ['SEEM'], [SEMM]]);
  assert.deepEqual(env.payload().students.map((s) => [s.name, s.course, s.terms['2627_MP2'].earned]), [['Avery', '', 20], ['Blake', '', 12]]);
});

test('the student sees a total for each course, and one with one course sees no course name', () => {
  const env = twoCourses(), mine = (who) => plain(env.exported.studentWarmUpPoints_(env.ss, env.cfg, who, NOW)).map((p) => [p.term, p.course, p.points, p.goal]);
  assert.deepEqual(mine(A), [['2627_MP2', SEMM, 4, 100], ['2627_MP2', SEM, 17, 100], ['2627_MP1', SEMM, 6, 100]]);
  assert.deepEqual(mine(B), [['2627_MP2', '', 12, 100]]);
  const page = require('fs').readFileSync(S('13_StudentDashboardPage.html'), 'utf8');
  const ctx = vm.createContext({ esc: (s) => String(s), _wuPrevious: () => '' });
  vm.runInContext(/function renderWarmUpHistory\(d\) \{[\s\S]*?\n\}\n/.exec(page)[0], ctx);
  const show = (who) => ctx.renderWarmUpHistory({ points: plain(env.exported.studentWarmUpPoints_(env.ss, env.cfg, who, NOW)), warmUps: [] });
  assert.match(show(A), new RegExp('<b>4 of 100 points</b> · ' + SEMM + ' · this marking period'));
  assert.match(show(A), /Each class has its own points and goal\./);
  assert.match(show(B), /<b>12 of 100 points<\/b> · this marking period/);
  assert.doesNotMatch(show(B), /Each class has its own/);
});

test('the term report: a line for each course, one student counted once, and no 0% when nothing has a score', () => {
  const env = loadGasFiles(['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js', '00e_StudentDashboardShared.js',
    '80_WarmUpPoints.js', '22_LessonContextHandler.js', '25_WarmUpWriter.js'].map(S), ['generateWarmUpReport']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  Object.entries({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: TEACHER, CURRENT_TERM: '2627_MP2',
    MARKING_PERIOD_ENDS: '2627_MP1=2026-10-30,2627_MP2=2099-01-22' }).forEach(([k, v]) => env.sandbox.PropertiesService.getScriptProperties().setProperty(k, v));
  const wr = ss.insertSheet('WarmUpRegistry'), wq = ss.insertSheet('WarmUpQueue');
  wr.appendRow(new Array(15).fill('h'));
  wq.appendRow(new Array(19).fill('h'));
  [inCourse(SEM, 'S1', reg(A, 'Avery', '2026-11-17', 9, 0, '2627_MP2')), inCourse(SEMM, 'M1', reg(A, 'Avery', '2026-11-17', 4, 0, '2627_MP2')),
    inCourse(SEM, 'B1', reg(B, 'Blake', '2026-11-17', '', '', '2627_MP2'))].forEach((r) => wr.appendRow(r));
  const failed = new Array(19).fill('');
  Object.assign(failed, { 0: 'B1', 8: 'EVAL_ERROR' });
  wq.appendRow(failed);
  const text = env.sandbox.DocumentApp.openById(env.exported.generateWarmUpReport().docId).getBody().getText();
  assert.match(text, /2 students · 3 warm-ups generated · 2 scored · 13\/20 total points/);
  assert.match(text, /Avery \(8175\) {3}grade 9\/100 {3}9\/10 pts \(90%\)/);
  assert.match(text, /Avery \(8177\) {3}grade 4\/100 {3}4\/10 pts \(40%\)/);
  assert.match(text, /Blake {3}grade 0\/100 {3}0\/0 pts \(no score yet\) {3}0\/1 scored \(0%\) {3}left out of the points: 1 the AI couldn't check/);
  assert.match(text, /One with no score is left out until it has one/);
});
