'use strict';
// The Student Dashboard's demo mode (operator's decisions, 2026-11-07): a
// teacher opens the page as a made-up student ("Demo Student", 0000000) on
// their real lessons, from "View as a student" on the Teacher Dashboard or
// a bookmarked ?demo=1. Anyone else gets their own page, the demo page
// makes one server call (getDemoDashboardData), and nothing is saved.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles, makeHtmlServiceMock } = require('../harness/gas-sandbox');
const { extractInlineScripts } = require('../../tools/html-lint/check.js');
const demoLessons = require('../../tools/cas-ccps/build-dashboard-demo-lessons.js');
const ALLOW = require('../../tools/gas-lint/webapp-public-allow.json');

const SCRIPTS = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const SD = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js', '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '00b_ScriptOwnerGuard.js', '00k_FlowPause.js', '13_StudentDashboard.js', '13g_StudentDashboardCards.js', '94_ResultCorrections.js', '91_TalkRequests.js', '91b_TalkRequestStudent.js', '13e_StudentDashboardWarmUpCue.js', '13b_StudentDashboardDemoLessons.js', '13c_StudentDashboardLessons.js', '55c_Lessons.js', '13d_StudentDashboardReview.js',
  '63_DocHeader.js', '71_TurnInCodes.js', '71b_TurnInStudent.js'].map((f) => path.join(SCRIPTS, f));
const OWNER = 'teacher@ccpsnet.net';
const KID = 'kid@ccpsnet.net';

// Any touch of these services from the demo path fails the test.
function tripwire(name, touched) {
  return new Proxy({}, { get(_, k) { touched.push(name + '.' + String(k)); return () => { throw new Error(name + ' touched'); }; } });
}

function load(viewer, opts = {}) {
  const touched = [];
  const globals = {
    Session: { getActiveUser: () => ({ getEmail: () => viewer }), getEffectiveUser: () => ({ getEmail: () => OWNER }),
      getScriptTimeZone: () => 'America/New_York' },
    // The real page templates (makeHtmlServiceMock), with createHtmlOutput kept
    // as this test's own, so doGet's page is readable as .html.
    HtmlService: Object.assign(makeHtmlServiceMock(SD), {
      createHtmlOutput: (html) => ({ html, setTitle(t) { this.title = t; return this; } }) }),
  };
  for (const s of ['SpreadsheetApp', 'DocumentApp', 'DriveApp', 'MailApp', 'UrlFetchApp', 'LockService']) {
    globals[s] = tripwire(s, touched);
  }
  const env = loadGasFiles(SD, ['getDemoDashboardData', 'doGet', 'buildStudentDashboardHtml_', 'DASH_DEMO_LESSONS', 'DASH_DEMO_PARTS_LESSON', 'DASH_DEMO_SLIDES_LESSON', 'DASH_DEMO_SHEET_LESSON', 'dashClassHeading_'], globals);
  if (opts.teacherEmail) env.sandbox.PropertiesService.getScriptProperties().setProperty('TEACHER_EMAIL', opts.teacherEmail);
  return Object.assign(env, { touched });
}

const pillsOf = (d) => d.dashboard.assignments.map((a) => a.statusPill);

test('the demo lessons file is up to date with 55b and the competency registry', () => {
  assert.equal(fs.readFileSync(demoLessons.TARGET_PATH, 'utf8'), demoLessons.expected(),
    'run: node tools/cas-ccps/build-dashboard-demo-lessons.js');
});

test('a class is headed by its period, course and teacher, not the Drive folder label', () => {
  const { exported } = load(OWNER);
  const h = exported.dashClassHeading_;
  assert.equal(h('3O', '8177 Sports & Entertainment Management', 'Teacher'),
    'Period 3, odd days · 8177 Sports & Entertainment Management · Teacher');
  assert.equal(h('BLOCK 3-Even', 'C', 'T'), 'Period 3, even days · C · T');
  assert.equal(h('1', 'C', ''), 'Period 1 · C');
  assert.equal(h('Lab', 'C', 'T'), 'Block Lab · C · T', 'a block with no period is shown as written');
  const d = JSON.parse(JSON.stringify(exported.getDemoDashboardData()));
  const card = d.dashboard.assignments.find((a) => a.block === '3O');
  assert.equal(card.classHeading, 'Period 3, odd days · ' + card.className + ' · Your teacher');
});

test('the teacher gets the fixture: both courses, every card state, the real lessons', () => {
  const { exported, touched } = load(OWNER);
  const d = JSON.parse(JSON.stringify(exported.getDemoDashboardData()));
  assert.equal(d.error, undefined);
  assert.equal(d.dashboard.googleId, 'demo', 'the header shows "demo", no address');
  assert.deepEqual(d.student, { name: 'Demo Student', id: '0000000', account: 'demo' });
  for (const pill of ['Not started', 'Being checked', 'Revise', 'Couldn’t be checked ⚠', 'Passed ✓']) {
    assert.ok(pillsOf(d).includes(pill), 'a card that is ' + pill);
  }
  const lessons = exported.DASH_DEMO_LESSONS;
  assert.deepEqual(lessons.map((c) => c.code), ['8175', '8177']);
  const courses = new Set(d.dashboard.assignments.map((a) => a.className));
  assert.equal(courses.size, 2);
  // Each card is one of the teacher's lessons, by its real title.
  const titles = new Set(lessons.flatMap((c) => c.lessons.map((l) => l.unitName))
    .concat(exported.DASH_DEMO_PARTS_LESSON.parts.map((p) => p.unitName))
    .concat(exported.DASH_DEMO_SLIDES_LESSON.parts.map((p) => p.unitName))
    .concat(exported.DASH_DEMO_SHEET_LESSON.parts.map((p) => p.unitName)));
  d.dashboard.assignments.forEach((a) => assert.ok(titles.has(a.unitName), a.unitName));
  d.dashboard.assignments.filter((a) => a.statusPill === 'Revise')
    .forEach((a) => assert.ok(a.notYet.length > 10, 'a card to revise says what is not met yet'));
  d.dashboard.assignments.forEach((a) => {
    assert.equal(a.docUrl, null, 'no document behind any card');
    assert.equal(a.teacherEmail, '');
    assert.equal(a.studentName, 'Demo Student');
  });
  assert.ok(d.dashboard.warmUps[0].current && d.dashboard.warmUps[0].previous);
  assert.equal(d.tabs.competencies.success, true);
  assert.ok(d.tabs.competencies.courses.every((c) => c.areas.length > 0));
  assert.ok(d.tabs.warmups.warmUps.length >= 3);
  assert.ok(d.tabs.context.context.weeks.length >= 1);
  assert.doesNotMatch(JSON.stringify(d), /@|docs\.google\.com/, 'no address and no document link anywhere');
  assert.deepEqual(touched, [], 'the demo opens no sheet, doc or file, and sends nothing');
});

test('a teacher named by this project\'s TEACHER_EMAIL gets the fixture too', () => {
  const { exported } = load('colleague@ccpsnet.net', { teacherEmail: 'colleague@ccpsnet.net' });
  assert.ok(exported.getDemoDashboardData().dashboard);
});

test('anyone else gets no fixture: a refusal from the server, their own page from ?demo=1', () => {
  for (const [viewer, opts] of [[KID, {}], [KID, { teacherEmail: 'colleague@ccpsnet.net' }], ['', {}]]) {
    const { exported, sandbox, touched } = load(viewer, opts);
    const d = exported.getDemoDashboardData();
    assert.ok(d.error, 'refused for ' + (viewer || 'no address'));
    assert.equal(d.dashboard, undefined);
    assert.equal(d.assignments, undefined);
    const page = sandbox.doGet({ parameter: { demo: '1' } });
    assert.match(page.html, /const DEMO = false;/);
    assert.doesNotMatch(page.html, /Demo: a made-up student/);
    assert.equal(page.title, 'My Assignments');
    assert.deepEqual(touched, []);
  }
});

test('the teacher\'s ?demo=1 is the demo page; without it, the normal page', () => {
  const { sandbox } = load(OWNER);
  const demo = sandbox.doGet({ parameter: { demo: '1' } });
  assert.match(demo.html, /const DEMO = true;/);
  assert.match(demo.html, />Demo: a made-up student\. Nothing here is saved\.</);
  assert.equal(demo.title, 'My Assignments (demo)');
  const plain = sandbox.doGet({ parameter: {} });
  assert.match(plain.html, /const DEMO = false;/);
  assert.match(sandbox.doGet(undefined).html, /const DEMO = false;/);
});

test('getDemoDashboardData is owner-checked, so it is not on the public allowlist', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(ALLOW['cas-ccps:student-dashboard'], 'getDemoDashboardData'), false);
  const src = fs.readFileSync(path.join(SCRIPTS, '13_StudentDashboard.js'), 'utf8');
  assert.match(src, /function _dashDemoAllowed_\(\) \{[\s\S]*?requireScriptOwner_\(\)/);
});

// ── The page itself, with a fake DOM and timers ────────────────────────────

function demoPage(fixture, demo = true) {
  const { exported } = load(OWNER);
  const els = {};
  const el = (id) => els[id] || (els[id] = { id, style: {}, innerHTML: '', textContent: '', value: 'ALL', options: [],
    setAttribute() {}, getAttribute() { return null; }, appendChild() {}, classList: { add() {}, remove() {} } });
  const calls = [];
  let timers = [];
  let now = 0;
  const run = new Proxy({}, {
    get(_, name) {
      if (name === 'withSuccessHandler' || name === 'withFailureHandler') {
        return function (f) { const r = Object.create(this); r['_' + name] = f; return r; };
      }
      return function (...args) {
        calls.push(name);
        const ok = this._withSuccessHandler;
        if (name === 'getDemoDashboardData' && ok) ok(JSON.parse(JSON.stringify(fixture)));
      };
    },
  });
  const ctx = {
    document: { getElementById: el, addEventListener() {}, querySelectorAll: () => [], createElement: () => el('x') },
    google: { script: { run } },
    console, navigator: {},
    setTimeout(fn, ms) { timers.push({ at: now + (ms || 0), fn }); }, setInterval() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  extractInlineScripts(exported.buildStudentDashboardHtml_({ demo })).forEach((code) => vm.runInContext(code, ctx));
  // Runs the timers due in the next ms, in time order, each at its own time.
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  // The page's own variables (let/const aren't properties of the context).
  const page = (expr) => vm.runInContext(expr, ctx);
  return { ctx, els, calls, advance, page };
}

function fixture() {
  return JSON.parse(JSON.stringify(load(OWNER).exported.getDemoDashboardData()));
}

test('the demo page calls only getDemoDashboardData, whatever is pressed', () => {
  const { ctx, els, calls, advance } = demoPage(fixture());
  advance(1000);
  assert.deepEqual(calls, ['getDemoDashboardData']);
  assert.equal(els['account-label'].textContent, 'demo');
  const main = els.main.innerHTML;
  assert.match(main, /Do next/);
  assert.match(main, /<b>Not yet:<\/b>/);
  for (const pill of ['Not started', 'Being checked', 'Revise', 'Couldn’t be checked ⚠', 'Passed ✓']) {
    assert.ok(main.includes('>' + pill + '<'), 'the page shows ' + pill);
  }
  assert.doesNotMatch(main, /href="https:/, 'no card links anywhere real');
  // The record tabs, Refresh, a warm-up save, My Info: all from the stubs.
  for (const tab of ['competencies', 'warmups', 'context']) { ctx.showTab(tab); advance(1000); }
  assert.match(els['panel-competencies'].innerHTML, /competencies done/);
  assert.match(els['panel-warmups'].innerHTML, /wu-feedback/);
  assert.match(els['panel-context'].innerHTML, /Week of /);
  ctx.refreshAll(); advance(1000);
  ctx.saveWarmUp({ getAttribute: (k) => ({ 'data-kind': 'answer', 'data-queue': 'DEMO-WU-4' })[k], textContent: 'Save answer' });
  advance(1000);
  ctx.toggleMyInfo();
  assert.match(els['my-info-panel'].innerHTML, /Demo Student/);
  assert.match(els['my-info-panel'].innerHTML, /0000000/);
  assert.doesNotMatch(els['my-info-panel'].innerHTML, /mailto:/);
  assert.deepEqual(calls, ['getDemoDashboardData'], 'no other server function was called');
});

test('Submit for Feedback walks the card through the reflection, being checked, then revise', () => {
  const { ctx, els, calls, advance, page } = demoPage(fixture());
  advance(1000);
  const card = page('_demoData').dashboard.assignments.find((a) => a.statusPill === 'Not started' && a.workType !== 'form');
  const btn = { attrs: { 'data-file': card.fileId, 'data-config': card.configId }, getAttribute(k) { return this.attrs[k]; } };
  ctx.submitWork(btn);
  advance(500);
  const r = page('_reflect')[card.fileId];
  assert.ok(r && r.questions.length >= 1, 'the reflection question is asked');
  assert.match(els.main.innerHTML, /Before you submit/);
  r.answers = r.questions.map(() => 'I compared each era and wrote one sentence for every era on the slides.');
  ctx.sendReflection(btn);
  advance(500);
  assert.equal(card.statusPill, 'Waiting for feedback');
  advance(1500);
  assert.equal(card.statusPill, 'Being checked');
  assert.equal(card.canSubmit, false);
  advance(3000);
  assert.equal(card.statusPill, 'Revise');
  assert.equal(card.statusClass, 'NEEDS_ACTION');
  assert.ok(card.notYet.length > 10);
  assert.match(els.main.innerHTML, /<b>Not yet:<\/b>/);
  // The result came the real page's way (2026-11-14): its check for news,
  // answered by the demo's stub, then the polite banner.
  advance(1000);
  assert.match(els['news-text'].textContent, /^Feedback is ready: /);
  assert.equal(card.waiting, false);
  assert.deepEqual(calls, ['getDemoDashboardData']);
});

test('Open My Document opens nothing: it says what the real page does', () => {
  const { ctx, els, advance, page } = demoPage(fixture());
  advance(1000);
  const card = page('_demoData').dashboard.assignments[0];
  assert.match(els.main.innerHTML, /onclick="demoOpenDoc\(this\)"/);
  ctx.demoOpenDoc({ getAttribute: () => card.fileId });
  assert.match(els.main.innerHTML, /In the real dashboard this opens the student&#39;s document\.|In the real dashboard this opens the student's document\./);
});

// Phase 4a/4b: the demo has a lesson in parts with a form part, so a teacher
// sees what a student sees: "Open your form", and a Submit that answers with
// a sample of the form reader's exact checks (Phase 4b). The demo has no
// form: nothing is read, and no server function is called.
test('the demo shows a form part: Open your form, a working Submit with a sample "Not yet", the later parts locked', () => {
  const f = fixture();
  const form = f.dashboard.assignments.filter((a) => a.workType === 'form');
  assert.equal(form.length, 1, 'one form part');
  assert.equal(form[0].canSubmit, true, 'Submit is on for a form part (Phase 4b)');
  assert.equal(form[0].part.n, 2);
  assert.match(form[0].unitName, /Build the Survey/);
  assert.ok(form[0].demoFormNotYet.length >= 2);
  assert.ok(f.dashboard.assignments.some((a) => a.part && a.part.n === 1 && a.workType === 'doc' && a.statusPill === 'Passed ✓'));
  assert.deepEqual(f.dashboard.lockedParts.filter((l) => l.lesson === form[0].part.lesson).map((l) => l.n), [3, 4, 5]);
  const { ctx, els, calls, advance } = demoPage(f);
  advance(1000);
  const main = els.main.innerHTML;
  assert.match(main, />Open your form</);
  assert.match(main, new RegExp('data-file="' + form[0].fileId + '"[^>]*onclick="submitWork\\(this\\)">Submit for Feedback'));
  assert.match(main, /class="form-note">Submit for Feedback reads your form&#39;s questions and settings|class="form-note">Submit for Feedback reads your form's questions and settings/);
  assert.doesNotMatch(main, /Checking forms comes next week/);
  assert.match(main, /1 of 5 parts done/);
  assert.match(main, /🔒 Part 3 of 5/);
  ctx.demoOpenDoc({ getAttribute: () => form[0].fileId });
  assert.match(els.main.innerHTML, /own copy of the form/);
  const btn = { attrs: { 'data-file': form[0].fileId, 'data-config': form[0].configId }, getAttribute(k) { return this.attrs[k]; } };
  ctx.submitWork(btn);
  advance(500);
  const h = els.main.innerHTML;
  assert.match(h, /Not yet\. Fix this in your form, then submit again:/);
  assert.match(h, /• Your form has 2 questions\. It needs at least 3\./);
  assert.match(h, /• Your form collects email addresses\./);
  assert.deepEqual(calls, ['getDemoDashboardData'], 'the demo reads no form');
});

// Phase 4c: a lesson in parts with a Slides part (the first planned one in
// teaching order), its card "Open your slides", its Submit a sample "Not yet".
test('the demo shows a Slides part: Open your slides, a sample "Not yet" naming the slide, nothing read', () => {
  const f = fixture();
  const deck = f.dashboard.assignments.filter((a) => a.workType === 'slides');
  assert.equal(deck.length, 1, 'one Slides part');
  assert.equal(deck[0].canSubmit, true);
  // The first Slides part in teaching order: the pitch's Part 6 since
  // 2026-11-09, its last part, so nothing after it is locked.
  assert.match(deck[0].unitName, /The Pitch/);
  const locked = f.dashboard.lockedParts.filter((l) => l.lesson === deck[0].part.lesson);
  assert.ok(locked.every((l) => l.n > deck[0].part.n), 'only later parts are locked');
  const { ctx, els, calls, advance } = demoPage(f);
  advance(1000);
  assert.match(els.main.innerHTML, />Open your slides</);
  assert.match(els.main.innerHTML, /reads the words on your slides and your speaker notes/);
  ctx.demoOpenDoc({ getAttribute: () => deck[0].fileId });
  assert.match(els.main.innerHTML, /own copy of the slides/);
  const btn = { attrs: { 'data-file': deck[0].fileId, 'data-config': deck[0].configId }, getAttribute(k) { return this.attrs[k]; } };
  ctx.submitWork(btn);
  advance(500);
  const h = els.main.innerHTML;
  assert.match(h, /Not yet\. Fix this in your slides, then submit again:/);
  assert.match(h, /• Slide 2 has 8 lines of text, not counting its title; this part allows 6\. Cut 2\./);
  assert.deepEqual(calls, ['getDemoDashboardData'], 'the demo reads no deck');
});

// Phase 4d: a lesson in parts with a Sheets part, its card "Open your sheet".
test('the demo shows a Sheets part: Open your sheet, a sample "Not yet", nothing read', () => {
  const f = fixture();
  const sheet = f.dashboard.assignments.filter((a) => a.workType === 'sheet');
  assert.equal(sheet.length, 1, 'one Sheets part');
  assert.ok(f.dashboard.assignments.some((a) => a.part && a.part.lesson === sheet[0].part.lesson && a.part.n < sheet[0].part.n &&
    a.statusPill === 'Passed ✓'), 'the parts before it passed');
  const { ctx, els, calls, advance } = demoPage(f);
  advance(1000);
  assert.match(els.main.innerHTML, />Open your sheet</);
  ctx.demoOpenDoc({ getAttribute: () => sheet[0].fileId });
  assert.match(els.main.innerHTML, /own copy of the sheet/);
  const btn = { attrs: { 'data-file': sheet[0].fileId, 'data-config': sheet[0].configId }, getAttribute(k) { return this.attrs[k]; } };
  ctx.submitWork(btn);
  advance(500);
  assert.match(els.main.innerHTML, /Not yet\. Fix this in your sheet, then submit again:/);
  assert.match(els.main.innerHTML, /• Your sheet has 4 rows filled in\. It needs at least 5\./);
  assert.deepEqual(calls, ['getDemoDashboardData'], 'the demo reads no sheet');
});

test('the real page never asks for the demo fixture', () => {
  const { calls, advance } = demoPage(fixture(), false);
  advance(1000);
  assert.deepEqual(calls, ['getStudentDashboardData']);
});

test('the Teacher Dashboard has "View as a student", opening the Student Dashboard with ?demo=1', () => {
  const { exported } = loadGasFiles([path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00i_CasTheme.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'), path.join(SCRIPTS, '80_WarmUpPoints.js'), path.join(SCRIPTS, '07_TeacherDashboard.js'), path.join(SCRIPTS, '07c_DashboardPack.js'), path.join(SCRIPTS, '80b_WarmUpPointsPanel.js'), path.join(SCRIPTS, '81_FragileConcepts.js'), path.join(SCRIPTS, '82_DoneForYou.js'), path.join(SCRIPTS, '87b_SettingProblems.js'), path.join(SCRIPTS, '36b_LastWeekParentReport.js'), path.join(SCRIPTS, '83_FamilyContactLog.js'), path.join(SCRIPTS, '85_HomeLanguage.js'), path.join(SCRIPTS, '90_FeedbackHistory.js'), path.join(SCRIPTS, '91_TalkRequests.js'), path.join(SCRIPTS, '91d_TalkRequestTeacher.js'), path.join(SCRIPTS, '96_WritingAlerts.js'), path.join(SCRIPTS, '96d_WritingAlertTeacher.js'), path.join(SCRIPTS, '94_ResultCorrections.js'), path.join(SCRIPTS, '94b_ResultCorrectionTeacher.js'), path.join(SCRIPTS, '95_CompetencyRatings.js'), path.join(SCRIPTS, '74_TurnInCanvasCheck.js'), path.join(SCRIPTS, '84_ClassMap.js'), path.join(SCRIPTS, '97_ClassSchedule.js'), path.join(SCRIPTS, '57b_StudentRecords.js'), path.join(SCRIPTS, '98b_UpdateNotice.js'), path.join(SCRIPTS, '56_LessonPacing.js'), path.join(SCRIPTS, '39i_HeldFeedbackTeacher.js')],
    ['buildDashboardHtml_', 'studentDemoUrl_']);
  const url = 'https://script.google.com/a/macros/example.net/s/AKfyDEMO_url-1/exec';
  const html = exported.buildDashboardHtml_({ studentDashboardUrl: url });
  // An item of the header's More ▾ menu since 2026-11-08; the same link.
  assert.ok(html.includes('<a id="demo-student-btn" role="menuitem" tabindex="-1" href="' + url + '?demo=1" target="_blank" rel="noopener"'));
  assert.match(html, /<span aria-hidden="true">👁<\/span> View as a student<\/a>/);
  const unset = exported.buildDashboardHtml_({ studentDashboardUrl: '' });
  assert.match(unset, /<button id="demo-student-btn"[^>]*STUDENT_DASHBOARD_URL/);
  assert.equal(exported.studentDemoUrl_({ studentDashboardUrl: 'javascript:alert(1)' }), '');
  assert.equal(exported.studentDemoUrl_({ studentDashboardUrl: 'https://script.google.com/x" onmouseover="y' }), '');
});

// 2026-11-18: the turn-in code in the demo. "View as a student" showed no
// turn-in card, so a teacher couldn't try the steps the tutorial teaches.
test('the demo shows turn-in cards: one code ready, the other shown feedback asking its question', () => {
  const d = fixture();
  const cards = d.dashboard.assignments;
  const env = loadGasFiles(SD, ['turnInCodeValid_']);
  assert.ok(cards.every((a) => a.turnInOn), 'codes are on for every card, as where a teacher turns them on');
  const ready = cards.filter((a) => a.turnIn && a.turnIn.state === 'READY');
  assert.equal(ready.length, 1, 'one card already has its code');
  assert.equal(ready[0].statusClass, 'DONE');
  assert.equal(env.exported.turnInCodeValid_(ready[0].turnIn.code), ready[0].turnIn.code, 'a well-formed code');
  const asking = cards.filter((a) => a.turnIn && a.turnIn.state === 'ANSWER');
  assert.ok(asking.some((a) => a.turnIn.kind === 'NOT_YET'), 'a Revise card asks what will change');
  assert.ok(asking.some((a) => a.turnIn.kind === 'PASSED'), 'a passed card asks what it connects to');
  asking.forEach((a) => {
    assert.ok(a.statusClass === 'NEEDS_ACTION' || a.statusClass === 'DONE', 'only where feedback shows');
    assert.ok(a.turnIn.question.length > 10 && a.turnIn.goals.length >= 1);
    assert.ok(a.demoTurnInCode, 'the code it earns');
  });
  const revise = asking.find((a) => a.turnIn.kind === 'NOT_YET');
  assert.equal(revise.turnIn.goals[0].label, 'Not yet');
  assert.equal(revise.turnIn.goals[0].text, revise.notYet.replace(/\.\s*$/, ''));
  cards.filter((a) => a.turnIn === undefined).forEach((a) => {
    assert.ok(!(a.statusClass === 'DONE' && a.demoLastResult === 'PASSED' && a.demoGoals.length), 'a passed card without a turn-in card: ' + a.configId);
  });
});

test('Send answer in the demo: being checked, then the code, with no server call', () => {
  const { ctx, els, calls, advance, page } = demoPage(fixture());
  advance(1000);
  const main = els.main.innerHTML;
  assert.match(main, /Turn-in code/);
  assert.match(main, /class="ti-code"/);
  assert.doesNotMatch(main, /Open Canvas/, 'no Open Canvas button: the demo links nowhere real');
  const card = page('_demoData').dashboard.assignments.find((a) => a.turnIn && a.turnIn.state === 'ANSWER');
  const want = card.demoTurnInCode;
  ctx.turnInInput({ id: 'x', value: 'I will add two real ticket prices to my second paragraph and explain how each one changes what the fans pay.',
    getAttribute: (k) => ({ 'data-config': card.configId, 'data-min': '10' })[k] });
  const btn = { attrs: { 'data-config': card.configId, 'data-min': '10' }, getAttribute(k) { return this.attrs[k]; } };
  ctx.turnInSend(btn);
  advance(500);
  const now = () => page('_lastDashData').assignments.find((a) => a.configId === card.configId);
  assert.equal(now().turnIn.state, 'PENDING_CHECK');
  assert.match(els.main.innerHTML, /Checking your answer/);
  advance(3000);
  assert.equal(now().turnIn.state, 'READY');
  assert.equal(now().turnIn.code, want);
  assert.ok(els.main.innerHTML.includes(want), 'the code shows on the card');
  assert.deepEqual(calls, ['getDemoDashboardData'], 'no other server function was called');
});

// 2026-11-19, the operator: due dates, and My Context readable. The demo
// shows them as a student would see them, with no calendar opened.
test('due dates and Coming up: on the cards, and soonest first on My Context; the weeks in student words', () => {
  const d = fixture();
  const cards = d.dashboard.assignments;
  const due = cards.filter((a) => a.dueText);
  assert.ok(due.length >= 3, 'cards with a due date');
  due.forEach((a) => {
    assert.match(a.dueText, /^(Due today|Due (Mon|Tue|Wed|Thu|Fri), [A-Z][a-z]{2} \d{1,2}|Was due .+)$/);
    assert.match(a.dueOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.notEqual(new Date(a.dueOn + 'T12:00:00Z').getUTCDay() % 6, 0, 'a school day, not a weekend');
  });
  assert.ok(cards.filter((a) => a.statusClass === 'DONE').every((a) => !a.dueText), 'a done card says no due date');
  const week = d.tabs.context.context.weeks[0];
  // A week that runs into a new year names both years: "Dec 26, 2026 – Jan 1, 2027".
  assert.match(week.label, /^Week of [A-Z][a-z]{2} \d{1,2}(, \d{4})? – /);
  const texts = week.items.map((it) => it.text);
  assert.ok(texts.includes('Your assignments'));
  assert.ok(texts.some((t) => / — Passed ✓ · checked [A-Z][a-z]{2} \d{1,2}$/.test(t)));
  assert.ok(week.items.some((it) => it.level === 1 && /^Part \d+: /.test(it.text)), 'a part nested under its lesson');
  assert.doesNotMatch(texts.join('\n'), /COMPLETE|PENDING_TEACHER_REVIEW|evaluated|\d:\d\d/);

  const { ctx, els, calls, advance, page } = demoPage(d);
  advance(1000);
  assert.match(els.main.innerHTML, /<div class="due-line">Due /);
  ctx.showTab('context'); advance(1000);
  const html = els['panel-context'].innerHTML;
  assert.match(html, /<h3 id="ctx-up-h">Coming up<\/h3>/);
  const order = [...html.matchAll(/<li><b>Due ([^<]+)<\/b>/g)].map((m) => m[1]);
  const dueOn = page('comingUp()').map((a) => a.dueOn);
  assert.deepEqual(dueOn, dueOn.slice().sort(), 'soonest first');
  assert.equal(order.length, dueOn.length);
  assert.match(html, /<p class="ctx-li l1">Part \d+: /);
  assert.deepEqual(calls, ['getDemoDashboardData']);
});
