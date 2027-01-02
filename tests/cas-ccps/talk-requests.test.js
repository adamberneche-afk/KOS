'use strict';
// "Talk with my teacher about this" (91, 91b, 91d; sprint 6.1, the operator's
// decisions of 2026-12-12): a sign-up for a face-to-face conversation, not a
// message. Only after the second Revise on the same work, one active request
// at a time, three per marking period, a fixed reason and no text; the
// teacher's list, oldest first, marked Talked with an outcome. Made-up
// students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js',
  '00e_StudentDashboardShared.js', '13_StudentDashboard.js', '91_TalkRequests.js', '91b_TalkRequestStudent.js',
  '13g_StudentDashboardCards.js', '94_ResultCorrections.js', '13e_StudentDashboardWarmUpCue.js', '13c_StudentDashboardLessons.js', '71_TurnInCodes.js',
  '71b_TurnInStudent.js', '07_TeacherDashboard.js', '22_LessonContextHandler.js', '80_WarmUpPoints.js', '80b_WarmUpPointsPanel.js',
  '81_FragileConcepts.js', '82_DoneForYou.js', '87b_SettingProblems.js', '36b_LastWeekParentReport.js', '83_FamilyContactLog.js', '85_HomeLanguage.js',
  '90_FeedbackHistory.js', '91d_TalkRequestTeacher.js', '94b_ResultCorrectionTeacher.js', '95_CompetencyRatings.js', '84_ClassMap.js', '97_ClassSchedule.js', '57b_StudentRecords.js', '56_LessonPacing.js'].map(S);
const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const AMY = ['1234567', 'example.invalid'].join('@');
const BEN = ['7654321', 'example.invalid'].join('@');

const plain = (x) => JSON.parse(JSON.stringify(x));

function setUp() {
  const env = loadGasFiles(FILES, ['talkAttach_', '_talkRequest_', 'requestTeacherTalk', 'getTalkList', 'markTalked',
    'talkOpenSummary_', 'currentTerm_', 'LEDGER', 'LEDGER_COL_COUNT', 'TALK_HEADERS', 'TK', 'TALK_PER_TERM']);
  const { sandbox, exported } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const L = exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(exported.LEDGER_COL_COUNT).fill('h'));
  // work: [configId, fileId, lastResult, checks, firstPassedAt]
  const row = (email, w, teacher) => {
    const r = new Array(exported.LEDGER_COL_COUNT).fill('');
    r[L.TIMESTAMP] = new sandbox.Date(); r[L.GOOGLE_ID] = email; r[L.TEACHER_EMAIL] = teacher || TEACHER;
    r[L.CONFIG_ID] = w[0]; r[L.FILE_ID] = w[1]; r[L.LAST_RESULT] = w[2]; r[L.CHECK_COUNT] = w[3];
    r[L.FIRST_PASSED_AT] = w[4] || ''; r[L.STUDENT_NAME] = 'Made Up ' + email.slice(0, 3); r[L.PERIOD] = '2';
    r[L.COURSE_NAME] = 'Lesson ' + w[0]; r[L.ADMIN_FILE_URL] = 'https://docs.google.com/document/d/' + w[1] + '/edit';
    return r;
  };
  const WORK = {
    A: ['cfgA', 'fileA', 'NEEDS_REVISION', 2],          // revised twice: may ask
    B: ['cfgB', 'fileB', 'NEEDS_REVISION', 1],          // first Revise: not yet
    C: ['cfgC', 'fileC', 'NEEDS_REVISION', 2, new sandbox.Date()], // passed, then one Revise
    D: ['cfgD', 'fileD', 'NEEDS_REVISION', 3],          // revised three times
  };
  Object.keys(WORK).forEach((k) => ledger.appendRow(row(AMY, WORK[k])));
  ledger.appendRow(row(BEN, ['cfgE', 'fileE', 'NEEDS_REVISION', 2]));
  const log = ss.insertSheet('EvaluationLog');
  log.appendRow(['EvaluatedAt', 'ConfigID', 'StudentFileID', 'Attempt', 'Result']);
  const result = (w, r) => log.appendRow([new sandbox.Date(), w[0], w[1], '', r]);
  result(WORK.A, 'NEEDS_REVISION'); result(WORK.A, 'NEEDS_REVISION');
  result(WORK.B, 'NEEDS_REVISION');
  result(WORK.C, 'PASSED'); result(WORK.C, 'NEEDS_REVISION');
  result(WORK.D, 'NEEDS_REVISION'); result(WORK.D, 'NEEDS_REVISION'); result(WORK.D, 'ERROR_HARVEST_FAILED');
  result(['cfgE', 'fileE'], 'NEEDS_REVISION'); result(['cfgE', 'fileE'], 'NEEDS_REVISION');
  const cards = () => Object.keys(WORK).map((k) => ({ configId: WORK[k][0], fileId: WORK[k][1], statusClass: 'NEEDS_ACTION', unitName: 'Lesson ' + k }));
  const attach = (email) => {
    const list = email === BEN ? [{ configId: 'cfgE', fileId: 'fileE', statusClass: 'NEEDS_ACTION', unitName: 'Lesson E' }] : cards();
    exported.talkAttach_(ss, email || AMY, ledger.getDataRange().getValues(), list, new sandbox.Date());
    return Object.fromEntries(list.map((c) => [c.unitName.slice(-1), c.talk ? plain(c.talk) : null]));
  };
  const ask = (w, reason, who) => plain(exported._talkRequest_(who || AMY, w[1], w[0], reason || 'UNCLEAR', new sandbox.Date()));
  return Object.assign(env, { ss, WORK, attach, ask, tab: () => ss.getSheetByName('TalkRequests') });
}

test('the button shows only after the second Revise on the same work', () => {
  const { attach } = setUp();
  const c = attach();
  assert.equal(c.A.state, 'ASK');
  assert.deepEqual(c.A.reasons.map((r) => r.label), ["I don't understand it", "I think it's wrong", 'Something else']);
  assert.equal(c.B, null, 'one Revise: revise first');
  assert.equal(c.C, null, 'passed, then one Revise: not two');
  assert.equal(c.D.state, 'ASK', 'a failed check is not a Revise, but two Revise results are there');
});

test('a request is one row with the term, the attempt and the fixed reason, and no text', () => {
  const { ask, tab, exported, WORK } = setUp();
  assert.equal(ask(WORK.A, 'TELL_THEM').code, 'REASON', 'only the three reasons');
  assert.equal(ask(WORK.B).code, 'NOT_YET');
  assert.equal(ask(WORK.C).code, 'NOT_YET');
  const res = ask(WORK.A, 'WRONG');
  assert.deepEqual(res, { ok: true, talk: { state: 'ON_LIST' } });
  const rows = tab().getDataRange().getValues();
  assert.deepEqual(rows[0], exported.TALK_HEADERS);
  assert.equal(rows.length, 2);
  const T = exported.TK;
  assert.equal(rows[1][T.STUDENT_EMAIL], AMY);
  assert.equal(rows[1][T.ATTEMPT], 2);
  assert.equal(rows[1][T.REASON], 'WRONG');
  assert.equal(rows[1][T.STATUS], 'OPEN');
  assert.equal(rows[1][T.TERM], exported.currentTerm_());
  assert.equal(rows[1][T.TEACHER_EMAIL], TEACHER);
  assert.deepEqual(ask(WORK.A), { ok: true, already: true, talk: { state: 'ON_LIST' } }, 'a second tap writes nothing');
  assert.equal(tab().getLastRow(), 2);
});

test('one active request at a time; only the caller\'s own work', () => {
  const { ask, attach, WORK } = setUp();
  ask(WORK.A);
  assert.equal(ask(WORK.D).code, 'OPEN_ELSEWHERE');
  const c = attach();
  assert.equal(c.A.state, 'ON_LIST');
  assert.deepEqual(c.D, { state: 'OPEN_ELSEWHERE', lesson: 'Lesson A' });
  assert.equal(ask(WORK.A, 'UNCLEAR', BEN).code, 'NOT_YOURS', 'another student\'s work');
  assert.equal(ask(['cfgE', 'fileE'], 'UNCLEAR', BEN).ok, true, 'a different student has their own one');
});

test('the public call takes the student from the session, never from the page', () => {
  const { sandbox, exported, WORK } = setUp();
  sandbox.Session.getActiveUser = () => ({ getEmail: () => AMY });
  assert.equal(plain(exported.requestTeacherTalk(WORK.A[1], WORK.A[0], 'OTHER')).ok, true);
  sandbox.Session.getActiveUser = () => ({ getEmail: () => '' });
  assert.equal(plain(exported.requestTeacherTalk(WORK.D[1], WORK.D[0], 'OTHER')).code, 'NO_USER');
});

test('the teacher\'s list, oldest first; Talked with an outcome; the card then says so', () => {
  const { ask, attach, exported, tab, WORK } = setUp();
  ask(['cfgE', 'fileE'], 'UNCLEAR', BEN);
  ask(WORK.A, 'WRONG');
  let list = plain(exported.getTalkList());
  assert.equal(list.success, true);
  assert.deepEqual(list.open.map((q) => [q.studentEmail, q.attempt, q.reason, q.period, q.usedThisTerm]),
    [[BEN, 2, "I don't understand it", '2', 1], [AMY, 2, "I think it's wrong", '2', 1]]);
  assert.equal(list.open[1].workUrl, 'https://docs.google.com/document/d/fileA/edit');
  assert.equal(list.open[1].workType, 'doc', 'the button names what it opens');
  assert.equal(list.cap, exported.TALK_PER_TERM);
  const amy = list.open[1].id;
  assert.equal(plain(exported.markTalked(amy, 'APPROVE')).success, false, 'only the three outcomes');
  assert.equal(plain(exported.markTalked(amy, '')).error, 'Choose how the conversation came out.');
  list = plain(exported.markTalked(amy, 'STANDS', true));
  assert.deepEqual(list.open.map((q) => q.studentEmail), [BEN]);
  assert.equal(list.talkedThisTerm, 1);
  const T = exported.TK;
  const row = tab().getDataRange().getValues()[2];
  assert.equal(row[T.STATUS], 'TALKED');
  assert.equal(row[T.OUTCOME], 'STANDS');
  assert.equal(row[T.CONCERN], 'YES');
  assert.match(plain(exported.markTalked(amy, 'STANDS')).note, /already/);
  const c = attach();
  assert.equal(c.A.state, 'TALKED', 'talked about this attempt');
  assert.equal(c.D.state, 'ASK', 'the next work may ask now');
  assert.equal(ask(WORK.A).code, 'TALKED', 'not twice for one attempt');
});

// The student's request and the teacher's mark, as they are saved, read by the
// Ledger's own weekly count (91f): the pilot's count of wrong feedback.
test('the weekly count reads the reasons and outcomes these pages save', () => {
  const { ask, exported, ss, WORK } = setUp();
  ask(['cfgE', 'fileE'], 'UNCLEAR', BEN);
  ask(WORK.A, 'WRONG');
  const [ben, amy] = plain(exported.getTalkList()).open.map((q) => q.id);
  assert.equal(plain(exported.markTalked(ben, 'RETEACH')).success, true);
  assert.equal(plain(exported.markTalked(amy, 'WRONG')).success, true);
  const root = path.join(__dirname, '..', '..');
  const ledger = loadGasFiles(require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'].files.map((f) => path.join(root, f)), ['talkMeasures_', 'TKM_HEADERS']);
  const now = new Date(), out = ledger.exported.talkMeasures_(ss, { cfgA: '8175', cfgE: '8175' }, now, new Date(now - 14 * 86400000), () => 4);
  const got = Object.fromEntries(ledger.exported.TKM_HEADERS.map((h, i) => [h, out.rows[0][i]]));
  assert.deepEqual([got.Unclear, got.Wrong, got.OtherReason, got.Stands, got.FeedbackWrong, got.Reteach], [1, 1, 0, 0, 1, 1]);
  assert.match(out.line, /2 talked .*; 1 found the feedback wrong\./);
});

test('three per marking period, counted by the term stored with each request', () => {
  const { ask, attach, exported, tab, WORK } = setUp();
  ask(WORK.A);
  const T = exported.TK;
  const sheet = tab();
  const base = sheet.getDataRange().getValues()[1];
  const old = base.slice(); old[T.ID] = 'x0'; old[T.TERM] = '2526_MP4'; old[T.STATUS] = 'TALKED';
  sheet.appendRow(old); // last year's: not counted
  sheet.getRange(2, T.STATUS + 1).setValue('TALKED');
  ['x1', 'x2'].forEach((id) => { const r = base.slice(); r[T.ID] = id; r[T.STATUS] = 'TALKED'; r[T.CONFIG_ID] = 'cfgB'; sheet.appendRow(r); });
  const c = attach();
  assert.deepEqual(c.D, { state: 'USED_UP', cap: 3 });
  assert.equal(ask(WORK.D).code, 'USED_UP');
});

test('another teacher\'s requests are not on the list and can\'t be marked; the morning check counts the open ones', () => {
  const { ask, exported, tab, ss, WORK } = setUp();
  ask(WORK.A);
  tab().getRange(2, exported.TK.TEACHER_EMAIL + 1).setValue('someone.else@example.com');
  assert.deepEqual(plain(exported.getTalkList()).open, []);
  assert.equal(plain(exported.markTalked(tab().getRange(2, 1).getValue(), 'STANDS')).success, false);
  assert.equal(plain(exported.talkOpenSummary_(ss)).open, 1);
});

// What talkClientJs_ hands the page: the file through renderPageTemplate_
// (here, its text as is), its own <script> tags taken off.
function talkClientJs() {
  const { sandbox, exported } = loadGasFiles(FILES, ['talkClientJs_']);
  sandbox.renderPageTemplate_ = (file) => fs.readFileSync(S(file + '.html'), 'utf8');
  return exported.talkClientJs_();
}

test('every template file is HTML at its top level, so HtmlService will parse it', () => {
  // Bare JS that builds markup ('<div class="tk" id="' + id) is refused as
  // "Malformed HTML content" when the template is evaluated, and the whole
  // Student Dashboard fails to load (91c, 12-14). Script goes inside <script>.
  const dirs = ['cas-ccps/scripts', 'kos-personal', 'leader-hub'].map((d) => path.join(__dirname, '..', '..', d));
  for (const dir of dirs) {
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.html'))) {
      assert.match(fs.readFileSync(path.join(dir, f), 'utf8'), /^\s*</, `${f} starts with a tag`);
    }
  }
});

test('the card script reaches the page without its own <script> tags', () => {
  const js = talkClientJs();
  assert.doesNotMatch(js, /<\/?script/i, 'the page\'s script block is already open');
  assert.match(js, /function talkCardHtml\(a\)/);
});

test('the card has no text box: a fixed reason only, and each state reads plainly', () => {
  const js = talkClientJs();
  assert.doesNotMatch(js, /<textarea|type="text"/, 'nothing to type');
  const ctx = { esc: (s) => String(s), document: {} };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  const html = (talk) => ctx.talkCardHtml({ configId: 'cfgA', fileId: 'fileA', talk });
  assert.equal(html(undefined), '');
  assert.match(html({ state: 'ASK', reasons: [] }), /Talk with my teacher about this/);
  // The page's own button look (13's .act), which carries its size on a phone.
  assert.match(html({ state: 'ASK', reasons: [] }), /<button type="button" class="act act-secondary"/);
  assert.match(fs.readFileSync(S('13_StudentDashboardPage.html'), 'utf8'), /^\s*\.act-secondary\{/m);
  assert.match(html({ state: 'ON_LIST' }), /on your teacher.s list\. Bring this work to class/);
  assert.match(html({ state: 'USED_UP', cap: 3 }), /used your 3 talk requests this marking period/);
  assert.match(html({ state: 'OPEN_ELSEWHERE', lesson: 'Lesson B' }), /list for Lesson B/);
});

test('both pages place it, and the morning check carries the line', () => {
  assert.match(fs.readFileSync(S('13_StudentDashboardPage.html'), 'utf8'), /\$\{talkCardHtml\(a\)\}/);
  assert.match(fs.readFileSync(S('13_StudentDashboard.js'), 'utf8'), /talkClientJs_\(\)/);
  assert.match(fs.readFileSync(S('13g_StudentDashboardCards.js'), 'utf8'), /talkAttach_\(ss, ctx\.googleId, ctx\.data, assignments, ctx\.now\)/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /talkListPanelHtml_\(\)/);
  assert.match(fs.readFileSync(S('91e_TalkListPanel.html'), 'utf8'), /\.markTalked\(q\.id, outcome, concern\)/);
  assert.match(fs.readFileSync(S('86_MorningCheck.js'), 'utf8'), /talkOpenSummary_\(ss, now\)/);
});

// Dashboard UX audit #3 and #13: the teacher's talk list reloads on ↻ Refresh
// and on a timer, says when a load fails, and keeps the "Marked" message
// after the last student goes.
function talkPanel(safeDocUrl = () => '') {
  const src = fs.readFileSync(S('91e_TalkListPanel.html'), 'utf8');
  const js = src.slice(src.indexOf('<script>') + 8, src.lastIndexOf('</script>'));
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, hidden: false, innerHTML: '', style: {}, setAttribute() {}, focus() {},
    disabled: false, textContent: '', value: '', checked: false, parentNode: { insertBefore(n) { els[n.id] = n; } } });
  el('main');
  const calls = [];
  const listeners = {};
  const timers = [];
  const run = (h) => new Proxy({}, { get: (_, n) => n === 'withSuccessHandler' ? (f) => run(Object.assign({}, h, { ok: f }))
    : n === 'withFailureHandler' ? (f) => run(Object.assign({}, h, { fail: f })) : (...args) => calls.push(Object.assign({ name: n, args }, h)) });
  const document = { hidden: false, getElementById: (id) => els[id] || null, createElement: () => ({ style: {}, setAttribute() {} }),
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); } };
  const ctx = { document, google: { script: { get run() { return run({}); } } }, setInterval: (f, ms) => timers.push({ f, ms }),
    esc: (s) => String(s), escNum: (n) => String(n), jsAttr: (s) => String(s), safeDocUrl,
    workTypeShort: (t) => (['form', 'slides', 'sheet'].includes(t) ? t : '') };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  const click = (id) => (listeners.click || []).forEach((f) => f({ target: { closest: (sel) => (sel === '#' + id ? {} : null) } }));
  const last = (name) => calls.filter((c) => c.name === name).at(-1);
  return { ctx, els, calls, click, timers, last, document };
}
const ONE = { success: true, cap: 3, outcomes: [{ key: 'TALKED', label: 'Talked' }],
  open: [{ id: 'TR-1', name: 'Student A', studentEmail: 'student1@example.invalid', assignment: 'Lesson A', attempt: 3, reason: 'r', requestedAt: 'Mon', days: 0, usedThisTerm: 1 }] };

test('the talk list reloads on ↻ Refresh and every few minutes while the page is in view', () => {
  const p = talkPanel();
  assert.equal(p.calls.filter((c) => c.name === 'getTalkList').length, 1, 'loads once at start');
  p.last('getTalkList').ok({ success: true, open: [], cap: 3, outcomes: [] });
  assert.equal(p.els['talk-list'], undefined, 'no one waiting: nothing shown');
  p.click('refresh-btn');
  assert.equal(p.calls.filter((c) => c.name === 'getTalkList').length, 2, '↻ Refresh reloads it');
  p.last('getTalkList').ok(ONE);
  assert.match(p.els['talk-list'].innerHTML, /Talk to: 1 student/, 'a student who asked during class appears');
  p.click('other-btn');
  assert.equal(p.calls.filter((c) => c.name === 'getTalkList').length, 2, 'another click does not');
  assert.equal(p.timers.length, 1);
  assert.equal(p.timers[0].ms, 5 * 60 * 1000);
  p.timers[0].f();
  assert.equal(p.calls.filter((c) => c.name === 'getTalkList').length, 3, 'the timer reloads it');
  p.document.hidden = true;
  p.timers[0].f();
  assert.equal(p.calls.filter((c) => c.name === 'getTalkList').length, 3, 'not while the page is out of view');
});

test('a talk list that fails to load says so, and keeps the list it had', () => {
  let p = talkPanel();
  p.last('getTalkList').fail(new Error('network'));
  assert.equal(p.els['talk-list'].hidden, false);
  assert.match(p.els['talk-list'].innerHTML, /Couldn't load the talk list, so someone who asked may be missing\. Press ↻ Refresh to try again\./);
  p = talkPanel();
  p.last('getTalkList').ok(ONE);
  p.click('refresh-btn');
  p.last('getTalkList').ok({ success: false, error: 'The talk list could not be read.' });
  assert.match(p.els['talk-list'].innerHTML, /Couldn't load the talk list/);
  assert.match(p.els['talk-list'].innerHTML, /Talk to: 1 student/, 'the list it had stays');
  p.click('refresh-btn');
  p.last('getTalkList').ok(ONE);
  assert.doesNotMatch(p.els['talk-list'].innerHTML, /Couldn't load/, 'a good load clears it');
});

test('marking the last student keeps the panel for its "Marked" message until the next load', () => {
  const p = talkPanel();
  p.last('getTalkList').ok(ONE);
  p.els['tk-out-0'] = { value: 'TALKED' };
  p.els['tk-concern-0'] = { checked: false };
  p.ctx.markTalkedFromList({ getAttribute: () => '0' });
  p.last('markTalked').ok({ success: true, open: [], cap: 3, outcomes: [] });
  assert.equal(p.els['talk-list'].hidden, false);
  assert.match(p.els['talk-list'].innerHTML, /Marked: talked with Student A\./);
  assert.doesNotMatch(p.els['talk-list'].innerHTML, /Talk to:/);
  p.click('refresh-btn');
  p.last('getTalkList').ok({ success: true, open: [], cap: 3, outcomes: [] });
  assert.equal(p.els['talk-list'].hidden, true, 'read, and gone on the next load');
});

// Audit finding 27: "The feedback stands" was picked for the teacher.
const OUTCOMES = [['STANDS', 'The feedback stands'], ['WRONG', 'The feedback was wrong'], ['RETEACH', 'Reteach']].map(([key, label]) => ({ key, label }));
const TWO = Object.assign({}, ONE, { outcomes: OUTCOMES, open: [ONE.open[0], Object.assign({}, ONE.open[0], { id: 'TR-2', name: 'Student B' })] });
// Row i's controls, as the last draw left them.
function row(p, i) {
  const li = p.els['talk-list'].innerHTML.split('<li>')[i + 1];
  const picked = (li.match(/<option value="([^"]*)" selected>/) || [])[1];
  p.els['tk-out-' + i] = { value: picked || li.match(/<option value="([^"]*)"/)[1], focused: 0, focus() { this.focused++; } };
  p.els['tk-concern-' + i] = { checked: / checked>/.test(li) };
  p.els['tk-need-' + i] = { textContent: '' };
  return { out: p.els['tk-out-' + i], concern: p.els['tk-concern-' + i], need: p.els['tk-need-' + i],
    pick(v) { this.out.value = v; p.ctx.keepTalkPick(i); }, talked() { p.ctx.markTalkedFromList({ getAttribute: () => String(i) }); } };
}

test('no outcome is picked for the teacher: Talked asks for one, beside the button, and saves nothing', () => {
  const p = talkPanel();
  p.last('getTalkList').ok(TWO);
  assert.match(p.els['talk-list'].innerHTML, /<select[^>]*><option value="">Choose…<\/option><option value="STANDS">The feedback stands</);
  assert.doesNotMatch(p.els['talk-list'].innerHTML, / selected| checked/);
  const r = row(p, 1);
  r.talked();
  assert.equal(p.last('markTalked'), undefined);
  assert.equal(r.need.textContent, 'Choose how it came out first.');
  assert.equal(r.out.focused, 1);
  r.pick('RETEACH');
  assert.equal(r.need.textContent, '', 'picking one clears it');
  r.talked();
  assert.deepEqual(p.last('markTalked').args, ['TR-2', 'RETEACH', false]);
});

test('a pick stays through the five-minute reload and a save that failed, on its own student, and goes once saved', () => {
  const p = talkPanel();
  p.last('getTalkList').ok(TWO);
  let r = row(p, 1);
  r.concern.checked = true;
  r.pick('WRONG');
  p.timers[0].f();
  p.last('getTalkList').ok(TWO);
  r = row(p, 1);
  assert.deepEqual([r.out.value, r.concern.checked], ['WRONG', true]);
  assert.deepEqual([row(p, 0).out.value, row(p, 0).concern.checked], ['', false]);
  r.talked();
  p.last('markTalked').ok({ success: false, error: 'Busy: try again in a moment.' });
  r = row(p, 1);
  r.talked();
  assert.deepEqual(p.last('markTalked').args, ['TR-2', 'WRONG', true], 'pressing it again sends the same answer');
  // The first student goes: the pick follows its student up the list.
  p.last('getTalkList').ok(Object.assign({}, TWO, { open: [TWO.open[1]] }));
  assert.equal(row(p, 0).out.value, 'WRONG');
  p.last('markTalked').ok(TWO);
  assert.equal(row(p, 1).out.value, '', 'saved: nothing kept');
});

// The operator, 12-14: a button on each student in the list that opens the
// work they asked about, in a new tab, labeled as the class list labels it.
test('each student on the talk list has a button that opens their work', () => {
  const real = (u) => (/^https:\/\/(docs|drive)\.google\.com\//.test(String(u || '')) ? String(u) : '');
  const p = talkPanel(real);
  const q = (over) => Object.assign({}, ONE.open[0], over);
  p.last('getTalkList').ok(Object.assign({}, ONE, { open: [
    q({ workUrl: 'https://docs.google.com/document/d/fileA/edit', workType: 'doc' }),
    q({ id: 'TR-2', name: 'Student B', workUrl: 'https://docs.google.com/presentation/d/fileB/edit', workType: 'slides' }),
    q({ id: 'TR-3', name: 'Student C', workUrl: 'javascript:alert(1)', workType: 'doc' }),
    q({ id: 'TR-4', name: 'Student D', workUrl: '' })] }));
  const items = p.els['talk-list'].innerHTML.split('<li>').slice(1);
  assert.match(items[0], /<a class="tk-open" href="https:\/\/docs\.google\.com\/document\/d\/fileA\/edit" target="_blank" rel="noopener" aria-label="Open Student A's document \(new tab\)"[^>]*>Open document ↗<\/a>/);
  assert.ok(items[0].indexOf('Open document') < items[0].indexOf('Lesson A'), 'beside the name, before the details');
  assert.match(items[1], /href="https:\/\/docs\.google\.com\/presentation\/d\/fileB\/edit"[^>]*>Open slides ↗<\/a>/);
  assert.doesNotMatch(items[2], /<a /, 'a link that is not Google Drive is not shown');
  assert.doesNotMatch(items[3], /<a /, 'no work file, no button');
  assert.doesNotMatch(p.els['talk-list'].innerHTML, /their work/, 'the old inline link is gone');
});
