'use strict';
// Syntax-checks the client-side JavaScript the Teacher Dashboard actually
// serves to a browser.
//
// leader-hub's single-file app has had this coverage since tools/html-lint
// landed, because its markup is a real .html file a linter can read.
// 07_TeacherDashboard.js's markup is a JS template literal instead, so the
// same class of bug — a stray quote or bracket in 72KB of inline
// <script> — was invisible to every check in the repo. Reading the source
// as text doesn't work either: the template contains \${...} escapes that
// emit a literal ${...}, and a ${CLIENT_ESC_JS} interpolation that only
// resolves when the template is evaluated.
//
// So this evaluates the template through the GAS sandbox to get the real
// HTML, then parses each inline block. A GAS syntax error in that block
// doesn't fail the server function that emits it — it fails silently in
// the teacher's browser, leaving a dashboard whose buttons do nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { extractInlineScripts } = require('../../tools/html-lint/check.js');

const SCRIPTS = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');

const renderDashboard = () => renderDashboard.env().exported;
renderDashboard.env = () => {
  return loadGasFiles(
    [path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00i_CasTheme.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'), path.join(SCRIPTS, '80_WarmUpPoints.js'), path.join(SCRIPTS, '07_TeacherDashboard.js'), path.join(SCRIPTS, '07c_DashboardPack.js'), path.join(SCRIPTS, '80b_WarmUpPointsPanel.js'), path.join(SCRIPTS, '81_FragileConcepts.js'), path.join(SCRIPTS, '82_DoneForYou.js'), path.join(SCRIPTS, '87b_SettingProblems.js'), path.join(SCRIPTS, '36b_LastWeekParentReport.js'), path.join(SCRIPTS, '83_FamilyContactLog.js'), path.join(SCRIPTS, '85_HomeLanguage.js'), path.join(SCRIPTS, '90_FeedbackHistory.js'), path.join(SCRIPTS, '91_TalkRequests.js'), path.join(SCRIPTS, '91d_TalkRequestTeacher.js'), path.join(SCRIPTS, '96_WritingAlerts.js'), path.join(SCRIPTS, '96d_WritingAlertTeacher.js'), path.join(SCRIPTS, '94_ResultCorrections.js'), path.join(SCRIPTS, '94b_ResultCorrectionTeacher.js'), path.join(SCRIPTS, '95_CompetencyRatings.js'), path.join(SCRIPTS, '74_TurnInCanvasCheck.js'), path.join(SCRIPTS, '84_ClassMap.js'), path.join(SCRIPTS, '97_ClassSchedule.js'), path.join(SCRIPTS, '57b_StudentRecords.js'), path.join(SCRIPTS, '98b_UpdateNotice.js'), path.join(SCRIPTS, '56_LessonPacing.js'), path.join(SCRIPTS, '39i_HeldFeedbackTeacher.js')],
    ['buildDashboardHtml_', 'buildMyContextHtml_'],
  );
};

test('the update notice is the only difference between a page with one and a page without, above the waiting strip', () => {
  const page = (kos) => {
    const { exported, sandbox } = renderDashboard.env();
    if (kos) sandbox.updateNoticeHtml_ = () => kos;
    return exported.buildDashboardHtml_();
  };
  const plain = page(), withOne = page('<section id="kos-update">x</section>');
  assert.doesNotMatch(plain, /kos-update/);
  assert.equal(withOne.replace('<section id="kos-update">x</section>', ''), plain);
  assert.ok(withOne.indexOf('id="kos-update"') < withOne.indexOf('id="wait-strip"'));
});

test('the teacher dashboard renders HTML with at least one inline script', () => {
  const html = renderDashboard().buildDashboardHtml_();
  assert.ok(html.length > 1000, 'expected a substantial HTML document');
  assert.ok(extractInlineScripts(html).length >= 1);
});

test('every inline <script> the teacher dashboard serves parses as valid JS', () => {
  const html = renderDashboard().buildDashboardHtml_();
  extractInlineScripts(html).forEach((code, i) => {
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: `dashboard-inline-${i}.js` }),
      `inline <script> block ${i} is not valid JavaScript`,
    );
  });
});

test('every inline <script> the student My Context page serves parses as valid JS', () => {
  // A student who isn't the authorized teacher gets this page instead
  // (doGet branches on _isAuthorizedTeacher_), so it needs the same check.
  const html = renderDashboard().buildMyContextHtml_();
  extractInlineScripts(html).forEach((code, i) => {
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: `mycontext-inline-${i}.js` }),
      `inline <script> block ${i} is not valid JavaScript`,
    );
  });
});

test('the parent-report controls reach server functions that exist', () => {
  // gas-lint's google.script.run check already covers this statically; this
  // asserts the two calls are actually present in the shipped markup, so
  // deleting a button without deleting its handler (or vice versa) shows up
  // as a test failure rather than a dead control.
  const html = renderDashboard().buildDashboardHtml_();
  assert.match(html, /getWeeklyParentReports\(\)/);
  assert.match(html, /teacherCopiedParentReport\(/);
  assert.match(html, /data-pr-copy="text"/);
  assert.match(html, /id="parent-report-btn"/);
  // D1 (2026-10-23): KOS writes the report and the teacher sends it.
  assert.doesNotMatch(html, /teacherSendWeeklyParentReport/);
});

// ── esc() / safeDocUrl() — FIXED by a third-party review's finding ─────────
// esc() only escaped &/</> and was used in HTML-attribute and inline-JS
// contexts; docUrl was interpolated into href="..." with no escaping or
// scheme check at all. Runs the real served inline script in a vm context
// so esc/safeDocUrl are the actual functions shipped to a browser, not a
// reimplementation of them here.

// A permissive stand-in for `document`/`window`/`google` — anything
// property-accessed or called on it returns another instance of itself, so
// arbitrary DOM/`google.script.run` chains used by top-level init code
// (document.getElementById(...).addEventListener(...), etc.) don't throw.
// This test only needs esc()/safeDocUrl() to be defined via function
// hoisting once the script finishes running — it doesn't need any of that
// init code to actually do anything.
function makeDomStub() {
  const fn = () => makeDomStub();
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === 'then') return undefined; // not thenable
      if (prop === Symbol.toPrimitive) return () => '';
      if (prop === 'toString' || prop === 'valueOf') return () => '';
      return makeDomStub();
    },
    set() { return true; },
  });
}

function runInlineScriptContext(code) {
  const context = vm.createContext({
    document: makeDomStub(), window: makeDomStub(), google: makeDomStub(), console,
  });
  new vm.Script(code, { filename: 'dashboard-inline-under-test.js' }).runInContext(context);
  return context;
}

function firstContextWith(html, names) {
  const blocks = extractInlineScripts(html);
  for (const code of blocks) {
    const context = runInlineScriptContext(code);
    if (names.every((n) => typeof context[n] === 'function')) return context;
  }
  throw new Error(`no inline script block defined all of: ${names.join(', ')}`);
}

test('esc() escapes quotes as well as &/</> in the served dashboard', () => {
  const html = renderDashboard().buildDashboardHtml_();
  const context = firstContextWith(html, ['esc']);
  assert.equal(context.esc('&'), '&amp;');
  assert.equal(context.esc('<'), '&lt;');
  assert.equal(context.esc('>'), '&gt;');
  assert.equal(context.esc('"'), '&quot;');
  assert.equal(context.esc("'"), '&#39;');
});

test('safeDocUrl() allowlists only real Google Docs/Drive URLs in the served dashboard', () => {
  const html = renderDashboard().buildDashboardHtml_();
  const context = firstContextWith(html, ['safeDocUrl']);
  assert.equal(context.safeDocUrl('javascript:alert(1)'), '');
  assert.equal(context.safeDocUrl('http://docs.google.com/document/d/abc/edit'), '', 'must reject non-https');
  assert.equal(context.safeDocUrl('https://evil.example.com/docs.google.com/'), '', 'must anchor at the start, not just contain the host');
  assert.equal(
    context.safeDocUrl('https://docs.google.com/document/d/abc123/edit'),
    'https://docs.google.com/document/d/abc123/edit',
  );
  assert.equal(
    context.safeDocUrl('https://drive.google.com/file/d/xyz789/view'),
    'https://drive.google.com/file/d/xyz789/view',
  );
});

// A student name comes from outside CAS (the roster), so treat it as untrusted. jsAttr()
// puts it inside onclick="f('...')": check the value survives the browser's
// entity decoding and the JS parser intact, and can't break out.
test('jsAttr() round-trips hostile names through a real onclick handler', () => {
  const html = renderDashboard().buildDashboardHtml_();
  const context = firstContextWith(html, ['jsAttr']);
  const names = [
    "O'Brien \"Ace\"",
    "\\');alert(1)//",
    'trailing backslash \\',
    '</script><img src=x onerror=alert(1)>',
    'two\nlines',
  ];
  names.forEach((name) => {
    const attr = "f('" + context.jsAttr(name) + "')";
    assert.ok(!/["<>]/.test(attr), 'nothing that can end the attribute or open a tag: ' + attr);
    // What the browser hands the JS parser after decoding the attribute.
    const decoded = attr.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const seen = [];
    vm.runInNewContext(decoded, { f: (v) => seen.push(v), alert: () => seen.push('ALERT') });
    assert.deepEqual(seen, [name]);
  });
});

test('the dashboard\'s onclick buttons use jsAttr() for names and ids', () => {
  const src = require('fs').readFileSync(path.join(SCRIPTS, '07_TeacherDashboardPage.html'), 'utf8'); // the page since audit 4.5
  ['wrIdSafe', 'wrNameSafe'].forEach((v) => {
    assert.match(src, new RegExp('const ' + v + '\\s*=\\s*jsAttr\\('), v);
  });
});

// The warm-up readiness strip's numbers filter the roster. wrButton() wires
// a click only on a <button>, and until 2026-10-22 the markup used spans, so
// no number could be clicked (walk-through finding 7).
test('the warm-up readiness numbers are buttons, and a click filters the roster', () => {
  const html = renderDashboard().buildDashboardHtml_();
  for (const id of ['wr-eval', 'wr-warmup', 'wr-confidence', 'wr-locked']) {
    assert.match(html, new RegExp('<button type="button" class="wr-stat" id="' + id + '">'), id);
  }
  const context = firstContextWith(html, ['renderWarmUpReadiness', 'applyWrFilter']);
  const els = {};
  context.document = { getElementById: (id) => (els[id] = els[id] || { id, tagName: 'BUTTON', style: {} }) };
  const applied = [];
  context.applyWrFilter = (bucket) => applied.push(bucket);
  context.renderWarmUpReadiness({ currentUnit: 'L06', total: 20, withEvalHistory: 5, withWarmUpHistory: 3,
    withShadowConfidence: 0, locked: 2 });
  assert.equal(els['wr-eval'].textContent, '5 of 20 students have had work checked');
  ['wr-eval', 'wr-warmup', 'wr-locked'].forEach((id) => els[id].onclick());
  assert.deepEqual(applied, ['eval', 'warmup', 'locked']);
  assert.equal(els['wr-confidence'].style.display, 'none', 'a zero count is hidden');
  assert.equal(els['wr-confidence'].onclick, null);
});

// ⚙ Settings (2026-10-27, replaced 💬 Feedback): a switch per feature and
// course and the marking period dates, kept in the panel until one Save.
function settingsPanel() {
  const html = renderDashboard().buildDashboardHtml_();
  // Under More ▾ since 2026-11-08 (teacher-dashboard-more-menu.test.js).
  assert.match(html, /id="settings-btn" type="button" role="menuitem" tabindex="-1" onclick="openSettingsModal\(\)"><span aria-hidden="true">⚙<\/span> Settings</);
  assert.doesNotMatch(html, /💬 Feedback|openFeedbackPlacementModal/);
  const context = firstContextWith(html, ['renderSettings', 'setSettingDraft', 'saveSettingsChanges']);
  const body = { innerHTML: '' };
  const bar = { innerHTML: '' };
  const listeners = {};
  context.document = {
    getElementById: (id) => (id === 'st-savebar' ? bar : body), querySelector: () => null, addEventListener() {},
    removeEventListener() {},
  };
  context.window = { confirm: () => context.__confirm, addEventListener(t, f) { listeners[t] = f; } };
  const calls = [];
  const closed = [];
  const run = { withSuccessHandler() { return run; }, withFailureHandler() { return run; },
    saveSettings(...a) { calls.push(a); }, getSettings() {} };
  context.google = { script: { run } };
  context._closePanel = (id) => closed.push(id);
  const data = { success: true, courses: ['8175', '8177'], log: [{ at: 'Oct 27', key: 'WARMUP_TEXT_BOX', from: 'off', to: 'all' }],
    settings: [{ key: 'FEEDBACK_AS_COMMENT', label: 'Feedback as a comment', on: 'It goes on as a comment.', off: 'It goes in the doc.',
      value: 'all', overriddenHere: false, courses: [{ code: '8175', on: true }, { code: '8177', on: true }] },
    { key: 'ROLLOUT_AUTO_APPLY', label: 'Nightly lesson rollout', on: 'Makes the docs.', off: 'Only records.',
      value: 'off', overriddenHere: true, courses: [{ code: '8175', on: false }, { code: '8177', on: false }] }],
    markingPeriods: { isDefault: true, overriddenHere: false, ends: [{ term: '2627_MP1', end: '2026-10-30' }] },
    scheduleDays: { overriddenHere: false, days: [{ date: '2026-11-05', schedule: 'DELAY' }],
      choices: [{ code: 'ACTIVITY', label: 'Activity schedule' }, { code: 'DELAY', label: '2-hour delay' }, { code: 'A', label: 'Schedule A' }] } };
  context.renderSettings(data);
  return { context, body, bar, calls, closed, data };
}

test('⚙ Settings lists each feature with a switch per course, what on and off do, and the dates', () => {
  const { body } = settingsPanel();
  const h = body.innerHTML;
  assert.match(h, /<legend>Feedback as a comment<\/legend>/);
  assert.match(h, /<strong>On:<\/strong> It goes on as a comment\.<br><strong>Off:<\/strong> It goes in the doc\./);
  assert.match(h, /data-st-key="FEEDBACK_AS_COMMENT" data-st-code="8177" checked/);
  assert.match(h, /data-st-key="ROLLOUT_AUTO_APPLY" data-st-code="8175">/, 'off: unchecked');
  assert.match(h, /own ROLLOUT_AUTO_APPLY Script Property/);
  assert.match(h, /Marking period 1, 2026–27 <input type="date" data-mp-i="0" value="2026-10-30">/);
  assert.match(h, /the district calendar's dates/);
  assert.match(h, /Oct 27: WARMUP_TEXT_BOX off → all/);
  assert.match(h, /All changes saved\.<\/span> <button type="button" class="st-yes" disabled>Save changes/);
  assert.doesNotMatch(h, /Save dates|Turn on<\/button>/, 'no per-switch confirm and no separate dates button');
});

test('⚙ Settings keeps changes until one Save, listing each with what it does; a box ticked back is no change', () => {
  const { context, bar, calls } = settingsPanel();
  context.setSettingDraft('ROLLOUT_AUTO_APPLY', '8175', true);
  context.setSettingDraft('FEEDBACK_AS_COMMENT', '8177', false);
  context.setMarkingPeriodDraft(0, '2026-11-02');
  assert.equal(calls.length, 0, 'nothing saved yet');
  assert.match(bar.innerHTML, /Not saved yet:/);
  assert.match(bar.innerHTML, /Turn <strong>Nightly lesson rollout<\/strong> on for 8175: Makes the docs\./);
  assert.match(bar.innerHTML, /Turn <strong>Feedback as a comment<\/strong> off for 8177: It goes in the doc\./);
  assert.match(bar.innerHTML, /The marking period dates/);
  context.setSettingDraft('FEEDBACK_AS_COMMENT', '8177', true);
  assert.doesNotMatch(bar.innerHTML, /Feedback as a comment/, 'back to saved');
  context.saveSettingsChanges();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[[{ key: 'ROLLOUT_AUTO_APPLY', code: '8175', on: true }],
    [{ term: '2627_MP1', end: '2026-11-02' }], null]]);
});

test('⚙ Settings: activity and delay days are listed, added, changed and removed, and go with the one Save', () => {
  const { context, body, bar, calls } = settingsPanel();
  let h = body.innerHTML;
  assert.match(h, /<legend>Activity and delay days<\/legend>/);
  assert.match(h, /<input type="date" data-sd-i="0" value="2026-11-05">/);
  assert.match(h, /<option value="DELAY" selected>2-hour delay<\/option>/);
  assert.match(h, /press Today's agenda in 📅 Lessons again/);
  context.addScheduleDay();
  h = body.innerHTML;
  assert.match(h, /data-sd-i="1" value="">/, 'a new row, its date to fill in');
  context.setScheduleDayDraft(1, 'date', '2026-11-12');
  assert.match(bar.innerHTML, /The activity and delay days/);
  context.setScheduleDayDraft(0, 'schedule', 'A');
  context.removeScheduleDay(1);
  context.removeScheduleDay(0);
  assert.match(body.innerHTML, /None set: every day runs its usual A or B schedule\./);
  context.addScheduleDay();
  context.setScheduleDayDraft(0, 'date', '2026-11-12');
  context.saveSettingsChanges();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[[], null, [{ date: '2026-11-12', schedule: 'ACTIVITY' }]]]);
});

test('⚙ Settings: a day put back as it was saved is no change', () => {
  const { context, bar } = settingsPanel();
  context.setScheduleDayDraft(0, 'schedule', 'A');
  assert.match(bar.innerHTML, /The activity and delay days/);
  context.setScheduleDayDraft(0, 'schedule', 'DELAY');
  assert.match(bar.innerHTML, /All changes saved\./);
  assert.equal(context._stUnsaved(), 0);
});

test('⚙ Settings asks before closing or leaving with changes not saved; Discard and a save clear them', () => {
  const { context, body, closed, data } = settingsPanel();
  context.setSettingDraft('ROLLOUT_AUTO_APPLY', '8177', true);
  context.__confirm = false;
  context.closeSettingsModal();
  assert.deepEqual(closed, [], 'Cancel keeps the panel open');
  context.__confirm = true;
  context.discardSettingsChanges();
  assert.match(body.innerHTML, /All changes saved\./);
  context.closeSettingsModal();
  assert.deepEqual(closed, ['settings-modal-backdrop'], 'nothing unsaved: closes without asking');
  context.setSettingDraft('ROLLOUT_AUTO_APPLY', '8177', true);
  context._settingsSaved(data);
  assert.equal(context._stUnsaved(), 0, 'a save clears the drafts');
  context._settingsSaved({ success: false, error: 'Unknown course: 9999' });
  assert.match(body.innerHTML, /Unknown course: 9999/);
  assert.match(renderDashboard().buildDashboardHtml_(),
    /addEventListener\("beforeunload", function \(ev\) \{\s*if \(!_stUnsaved\(\)\) return;\s*ev\.preventDefault\(\);/,
    'leaving the page with changes not saved asks too');
});

// Roster rendering (walk-through findings 3b, 16 and 18, 2026-10-22).
function renderedRoster(students, lessonView) {
  const html = renderDashboard().buildDashboardHtml_();
  const context = firstContextWith(html, ['render', 'setLessonView', 'backToDashboard']);
  // The page's blocks share one scope in a browser: the student page calls
  // 36c's lastWeekReportHtml, 83b's contactLogHtml, 85b's homeLanguageHtml, 90b's feedbackHistoryHtml and 57c's studentRecordsHtml;
  // the roster calls 39j's heldBannerHtml and 94c's correctionRowHtml.
  extractInlineScripts(html).filter((c) => /function (lastWeekReportHtml|contactLogHtml|homeLanguageHtml|feedbackHistoryHtml|studentRecordsHtml|heldBannerHtml|correctionRowHtml)\b/.test(c)).forEach((c) => vm.runInContext(c, context));
  const els = {};
  const el = (id) => (els[id] = els[id] || {
    id, style: {}, value: 'ALL', innerHTML: '', options: [], classList: { add() {}, remove() {} },
    appendChild() {}, querySelectorAll: () => [], setAttribute() {}, addEventListener() {},
  });
  context.document = { getElementById: el, createElement: () => el('x' + Math.random()),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: el('body') };
  const data = { students, lessons: [{ id: 'L06', name: 'L06', current: true }], activeTerm: 'ALL', availableTerms: [] };
  context.render(data);
  if (lessonView) context.setLessonView(lessonView);
  return { main: els.main.innerHTML, context, els, data };
}

const rosterStudent = (o) => Object.assign({
  name: 'A Student', googleId: 'a@example.invalid', period: '1', block: '1', subject: 'Marketing',
  assignmentId: 'L06', assignmentName: 'L06', isCurrentLesson: true, evalState: 'NOT_CHECKED', statusClass: 'not-started',
  status: 'Not started', checkCount: 0, lastEval: 'Never', submittedAt: '—', docUrl: null,
}, o);

test('a roster row shows when the work was submitted', () => {
  const { main } = renderedRoster([
    rosterStudent({ submittedAt: 'Oct 21, 2026 9:05 AM' }),
    rosterStudent({ name: 'B Student', googleId: 'b@example.invalid' }),
  ]);
  assert.match(main, /No checks yet · submitted Oct 21, 2026 9:05 AM/);
  assert.equal((main.match(/· submitted /g) || []).length, 1, 'no "submitted —" for work never submitted');
});

test('who hasn\'t submitted: a count under the cards that filters the roster, and clears again', () => {
  const students = [
    rosterStudent({ name: 'A Student', submittedAt: 'Oct 21, 2026 9:05 AM' }),
    rosterStudent({ name: 'B Student', googleId: 'b@example.invalid' }),
    rosterStudent({ name: 'C Student', googleId: 'c@example.invalid', submittedAt: undefined }),
    // Checked before SubmissionTS was recorded: no Submit on record, but not unsubmitted (dashboard audit #9).
    rosterStudent({ name: 'D Student', googleId: 'd@example.invalid', evalState: 'PASSED', checkCount: 2, statusClass: 'complete' }),
  ];
  const { main, context, els, data } = renderedRoster(students);
  assert.match(main, /onclick="toggleEvalFilter\('NOT_SUBMITTED'\)" aria-pressed="false">📭 2 haven't submitted yet<\/button>/);
  context.toggleEvalFilter('NOT_SUBMITTED');
  context.render(data); // the page re-renders from its last loaded data
  const filtered = els.main.innerHTML;
  assert.match(filtered, /Showing 2: haven&#39;t submitted yet/);
  assert.ok(filtered.includes('B Student') && filtered.includes('C Student'));
  assert.ok(!/>A Student</.test(filtered), 'a student who submitted is not listed');
  assert.ok(!/>D Student</.test(filtered), 'a checked row is not listed');
  context.toggleEvalFilter('NOT_SUBMITTED');
  context.render(data);
  assert.doesNotMatch(els.main.innerHTML, /Showing 2:/, 'a second click clears it');
  const all = renderedRoster([rosterStudent({ submittedAt: 'Oct 21, 2026 9:05 AM' })]).main;
  assert.doesNotMatch(all, /submitted yet<\/button>/, 'no control when everyone has submitted');
  assert.match(renderedRoster([students[1]]).main, /📭 1 hasn't submitted yet/);
});

test('"All assignments" counts assignments in its first card and says how many students', () => {
  const two = [rosterStudent({}), rosterStudent({ assignmentId: 'L05', assignmentName: 'L05', isCurrentLesson: false })];
  assert.match(renderedRoster(two).main, /<div class="count">1<\/div><div class="label">Students<\/div>/);
  assert.match(renderedRoster(two, 'ALL').main, /<div class="count">2<\/div><div class="label">Assignments · 1 student<\/div>/);
});

test('Student Context has a way back to the roster without a reload', () => {
  const html = renderDashboard().buildDashboardHtml_();
  assert.match(html, /id="context-tab-btn" onclick="showStudentContext\(\)">Student Context</);
  const { context, els } = renderedRoster([rosterStudent({})]);
  context.renderTeacherRoster({ generatedAt: 'now', roster: [] });
  assert.match(els['student-context-view'].innerHTML, /onclick="backToDashboard\(\)"[^>]*>← Back to dashboard</);
  els['student-context-view'].style.display = 'block';
  els.main.style.display = 'none';
  let reloaded = false;
  context.loadData = () => { reloaded = true; };
  context.backToDashboard();
  assert.equal(els['student-context-view'].style.display, 'none');
  assert.equal(els.main.style.display, 'block');
  assert.equal(reloaded, false);
});

// ── Course, period and student filters (2026-10-27) ─────────────────────
const filterRoster3 = () => [
  rosterStudent({ name: 'Amy', googleId: 'amy@example.invalid', courseCode: '8175', className: '8175 Sports Marketing', period: '1' }),
  rosterStudent({ name: 'Amy', googleId: 'amy@example.invalid', courseCode: '8175', className: '8175 Sports Marketing', period: '1',
    assignmentId: 'L05', assignmentName: 'L05', isCurrentLesson: false, evalState: 'PASSED', statusClass: 'compliant' }),
  rosterStudent({ name: 'Bo', googleId: 'bo@example.invalid', courseCode: '8175', className: '8175 Sports Marketing', period: '3' }),
  rosterStudent({ name: 'Cy', googleId: 'cy@example.invalid', courseCode: '8177', className: '8177 Sports Management', period: '2',
    assignmentId: 'M01', assignmentName: 'M01' }),
];
const names = (main) => [...main.matchAll(/<div class="student-name">(?:<button[^>]*>)?([^<]+)</g)].map((m) => m[1]);
const options = (main, id) => {
  const sel = new RegExp('<select id="' + id + '"[^>]*>(.*?)</select>').exec(main)[1];
  return [...sel.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
};

test('the roster filters list each course, then its periods, then their students', () => {
  const { main, context, els } = renderedRoster(filterRoster3(), 'ALL');
  assert.deepEqual(options(main, 'course-filter'), ['', '8175', '8177']);
  assert.match(main, /<option value="8175">8175 Sports Marketing<\/option>/);
  assert.deepEqual(options(main, 'period-filter'), ['', '1', '2', '3']);
  assert.match(main, /<option value="amy@example.invalid">Amy \(Period 1\)<\/option>/);
  assert.doesNotMatch(main, /Clear filters/, 'nothing to clear yet');

  context.setCourseFilter('8175');
  let after = els.main.innerHTML;
  assert.deepEqual(options(after, 'period-filter'), ['', '1', '3']);
  assert.deepEqual(options(after, 'student-filter'), ['', 'amy@example.invalid', 'bo@example.invalid']);
  assert.deepEqual(names(after).sort(), ['Amy', 'Bo']);
  assert.match(after, /onclick="clearRosterFilters\(\)">Clear filters</);
  assert.doesNotMatch(after, /<option value="M01"/, 'the lesson picker lists only the course\'s lessons');

  context.setPeriodFilter('3');
  after = els.main.innerHTML;
  assert.deepEqual(options(after, 'student-filter'), ['', 'bo@example.invalid']);
  assert.deepEqual(names(after), ['Bo']);

  context.clearRosterFilters();
  assert.deepEqual(names(els.main.innerHTML).sort(), ['Amy', 'Bo', 'Cy'], 'every course\'s current lesson again');
});

test('choosing one student shows all their assignments, and a wider filter change resets it', () => {
  const { context, els } = renderedRoster(filterRoster3());
  context.setStudentFilter('amy@example.invalid');
  const main = els.main.innerHTML;
  assert.deepEqual(names(main), ['Amy', 'Amy'], 'both assignments, not only the current lesson');
  assert.match(main, /<div class="count">2<\/div><div class="label">Assignments · 1 student<\/div>/);
  assert.match(main, /<option value="amy@example.invalid" selected>/);
  context.setCourseFilter('8177');
  assert.deepEqual(names(els.main.innerHTML), ['Cy']);
  assert.doesNotMatch(els.main.innerHTML, /<option value="amy@example.invalid"/);
});

test('a refresh that no longer has the filtered student drops the filter', () => {
  const { context, els } = renderedRoster(filterRoster3());
  context.setStudentFilter('bo@example.invalid');
  const data = { students: filterRoster3().filter((s) => s.name !== 'Bo'),
    lessons: [{ id: 'L06', name: 'L06', current: true }], activeTerm: 'ALL', availableTerms: [] };
  context.render(data);
  assert.deepEqual(names(els.main.innerHTML).sort(), ['Amy', 'Cy'], 'back to the current lesson, unfiltered');
});

test('the warm-up readiness numbers count only the filtered students', () => {
  const { context } = renderedRoster(filterRoster3());
  const r = { total: 3, withEvalHistory: 2, withWarmUpHistory: 3, withShadowConfidence: 0, locked: 1,
    withEvalEmails: ['amy@example.invalid', 'cy@example.invalid'], withWarmupEmails: ['AMY@example.invalid', 'bo@example.invalid', 'cy@example.invalid'],
    withConfEmails: [], lockedEmails: ['cy@example.invalid'] };
  assert.equal(context.scopedReadiness(r, filterRoster3()), r, 'no filter: the server\'s numbers as they are');
  context.setCourseFilter('8175');
  const scoped = context.scopedReadiness(r, context.filterRoster(filterRoster3()));
  assert.deepEqual([scoped.total, scoped.withEvalHistory, scoped.withWarmUpHistory, scoped.locked], [2, 1, 2, 0]);
});

// ── One student's page (2026-10-27, sprint PR 2) ─────────────────────────
// Handlers are kept per call: the student page also loads its contact log (83b).
function runStub(calls) {
  let ok = null, fail = null;
  const run = {
    withSuccessHandler(cb) { ok = cb; return run; },
    withFailureHandler(cb) { fail = cb; return run; },
    getStudentDetail(key) { calls.keys.push(key); calls.success = ok; calls.failure = fail; },
    getFamilyContacts(key) { (calls.contactLoads = calls.contactLoads || []).push({ key, ok, fail }); },
    logFamilyContact(key, contact) { (calls.contactSaves = calls.contactSaves || []).push({ key, contact, ok, fail }); },
    getStudentHomeLanguage(key) { (calls.hlLoads = calls.hlLoads || []).push({ key, ok, fail }); },
    setStudentHomeLanguage(key, code) { (calls.hlSaves = calls.hlSaves || []).push({ key, code, ok, fail }); },
    translateParentReport(key) { (calls.hlTranslations = calls.hlTranslations || []).push({ key, ok, fail }); },
  };
  return run;
}
const detail = () => ({
  success: true, studentEmail: 'amy@example.invalid', weekStart: 'October 26, 2026', weekEnd: 'October 30, 2026',
  report: { studentEmail: 'amy@example.invalid', studentName: 'Amy', itemCount: 2, openCount: 0, progressCount: 1,
    subject: 'Amy this week', preview: 'Dear family, Amy finished L06.', copiedAt: '' },
  competencies: [{ course: '8175', done: 12, total: 113 }],
  context: { docUrl: 'https://docs.google.com/document/d/abc/edit', lastUpdatedAt: 'Oct 26',
    weeks: [{ label: 'Week of October 26, 2026', bookmark: 'id.abc123', items: [{ text: 'Warm-Up Reflections', heading: true }, { text: 'Tickets.', heading: false }] },
      { label: 'Week of October 19, 2026', items: [{ text: 'Completed Assignments', heading: true }] }] },
});

test('the student page logs a family contact: loads the log, keeps a draft, saves, and says what went wrong', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('amy@example.invalid');
  calls.success(detail());
  const panel = () => els['student-panel'].innerHTML;
  assert.equal(calls.contactLoads.length, 1);
  assert.equal(calls.contactLoads[0].key, 'amy@example.invalid');
  assert.match(panel(), /Family contacts<\/h4><p[^>]*>Loading the contact log/);
  const how = ['Phone call', 'Email', 'Other'];
  calls.contactLoads[0].ok({ success: true, how, contacts: [
    { date: 'Nov 20, 2026', how: 'Phone call', guardian: 'mother', note: 'Talked about the <b>project</b>' }] });
  assert.equal(calls.contactLoads.length, 1, 'loaded once, not on every render');
  assert.match(panel(), /<li><strong>Nov 20, 2026<\/strong> · Phone call · mother<br>Talked about the &lt;b&gt;project&lt;\/b&gt;<\/li>/);
  assert.match(panel(), /<option>Phone call<\/option><option>Email<\/option><option>Other<\/option>/);

  // What's typed survives a re-render (another panel loading).
  context.fclDraft({ id: 'fcl-note', value: 'Asked about the <quiz>' });
  context.fclDraft({ id: 'fcl-how', value: 'Email' });
  context._refreshStudentPanel();
  assert.match(panel(), /oninput="fclDraft\(this\)">Asked about the &lt;quiz&gt;<\/textarea>/);
  assert.match(panel(), /<option selected>Email<\/option>/);

  // Save: the typed contact goes to the server; a refusal keeps it and says why.
  Object.assign(els['fcl-date'] = els['fcl-date'] || {}, { value: '2026-11-21' });
  Object.assign(els['fcl-how'] = els['fcl-how'] || {}, { value: 'Email' });
  Object.assign(els['fcl-guardian'] = els['fcl-guardian'] || {}, { value: 'father' });
  Object.assign(els['fcl-note'] = els['fcl-note'] || {}, { value: 'Asked about the quiz' });
  els['fcl-save'] = { disabled: false, textContent: 'Log this contact' };
  els['fcl-msg'] = { style: {}, textContent: '' };
  context.saveFamilyContact();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.contactSaves[0].contact)),
    { date: '2026-11-21', how: 'Email', guardian: 'father', note: 'Asked about the quiz' });
  assert.equal(els['fcl-save'].disabled, true);
  calls.contactSaves[0].ok({ success: false, error: 'The date is in the future.' });
  assert.equal(els['fcl-save'].disabled, false);
  assert.equal(els['fcl-msg'].textContent, 'The date is in the future.');
  assert.match(panel(), /Asked about the &lt;quiz&gt;/, 'the draft is kept');

  // A saved contact clears the form and shows the new list.
  context.saveFamilyContact();
  calls.contactSaves[1].ok({ success: true, how, contacts: [
    { date: 'Nov 21, 2026', how: 'Email', guardian: 'father', note: 'Asked about the quiz' }] });
  assert.match(panel(), /Logged\./);
  assert.match(panel(), /<li><strong>Nov 21, 2026<\/strong> · Email · father<br>Asked about the quiz<\/li>/);
  assert.doesNotMatch(panel(), /&lt;quiz&gt;/, 'the draft is cleared');
});

test('the student page: home language shows only with the switch on, saves, and translates on request', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('amy@example.invalid');
  calls.success(detail());
  const panel = () => els['student-panel'].innerHTML;
  assert.equal(calls.hlLoads.length, 1);
  calls.hlLoads[0].ok({ success: true, enabled: false });
  assert.doesNotMatch(panel(), /Home language/, 'off: nothing shows');

  const langs = [{ code: 'es', name: 'Spanish' }, { code: 'vi', name: 'Vietnamese' }];
  context.loadHomeLanguage('amy@example.invalid');
  calls.hlLoads[1].ok({ success: true, enabled: true, languages: langs, language: '', languageName: '' });
  assert.match(panel(), /<h4>Home language<\/h4>/);
  assert.match(panel(), /<option value="">Not set<\/option><option value="es">Spanish<\/option>/);
  assert.doesNotMatch(panel(), /Translated copy/, 'no language set: no translation offered');

  context.saveHomeLanguage('es');
  assert.deepEqual([calls.hlSaves[0].key, calls.hlSaves[0].code], ['amy@example.invalid', 'es']);
  calls.hlSaves[0].ok({ success: true, enabled: true, languages: langs, language: 'es', languageName: 'Spanish' });
  assert.match(panel(), /<option value="es" selected>Spanish<\/option>/);
  assert.match(panel(), /No one has checked it: the English report is the official one\./);
  assert.match(panel(), /Translated copy \(Spanish\)<\/button>/);
  assert.equal(calls.hlTranslations, undefined, 'nothing is translated until asked');

  els['hl-translate'] = { disabled: false, textContent: '' };
  context.translateReport();
  calls.hlTranslations[0].ok({ success: true, subject: 'Progreso <semanal>', text: 'Traducción automática...' });
  assert.match(panel(), /value="Progreso &lt;semanal&gt;"/);
  assert.match(panel(), /Traducción automática\.\.\.<\/textarea>/);
  assert.match(panel(), /Copy translated report<\/button>/);
});

test("the student page offers last week's report, builds it on request, and copies it to last week", () => {
  const { context, els } = renderedRoster(filterRoster3());
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('amy@example.invalid');
  calls.success(detail());
  const panel = () => els['student-panel'].innerHTML;
  assert.match(panel(), /onclick="loadLastWeekReport\('amy@example.invalid'\)">Last week's report<\/button>/);
  const lw = {};
  context.google = { script: { run: new Proxy({}, { get: (_, name) => name === 'withSuccessHandler' ? function (f) { lw.ok = f; return this; }
    : name === 'withFailureHandler' ? function () { return this; } : function (key) { lw.called = name; lw.key = key; } }) } };
  context.loadLastWeekReport('amy@example.invalid');
  assert.deepEqual([lw.called, lw.key], ['getLastWeekParentReport', 'amy@example.invalid']);
  assert.match(panel(), /Building last week's report/);
  lw.ok({ success: true, weekStart: 'October 19, 2026', weekEnd: 'October 25, 2026', report: {
    studentEmail: 'amy@example.invalid', studentName: 'Amy', itemCount: 1, openCount: 0, progressCount: 0,
    subject: 'Weekly progress for Amy, week of October 19', preview: 'Last week text', copiedAt: '' } });
  assert.match(panel(), /Last week's parent report/);
  assert.match(panel(), /Week of October 19, 2026 – October 25, 2026\. Stages and ratings as they stand today\./);
  assert.match(panel(), /data-pr-copy="text" data-pr-i="lw"/);
  assert.match(panel(), /id="pr-text-lw"[^>]*>Last week text</);
  lw.ok({ success: false, error: 'Last week\'s report could not be built.' });
  assert.match(panel(), /Last week&#39;s report could not be built\./, 'a failed build says so, escaped');
});

test('a tapped name goes to the filters and the student\'s page under them, and takes the focus', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const did = [];
  els['student-panel'] = { innerHTML: '', focus: (o) => did.push(['focus', o.preventScroll]) };
  context.document.querySelector = (q) => (q === '.roster-filters' ? { scrollIntoView: (o) => did.push(['scroll', o.block]) } : null);
  context.google = { script: { run: runStub({ keys: [] }) } };
  context.openStudent('amy@example.invalid');
  assert.deepEqual(did, [['focus', true], ['scroll', 'start']]);
  assert.match(els.main.innerHTML, /<section id="student-panel" class="student-panel" tabindex="-1" aria-labelledby="student-panel-name"><h3 id="student-panel-name">Amy<\/h3>/);
});

test('a tapped name outside the course or period chosen opens; one with no rows says why and keeps the filters', () => {
  const { context, els, data } = renderedRoster(filterRoster3());
  context.google = { script: { run: runStub({ keys: [] }) } };
  const roster = filterRoster3(), amy = roster.find((r) => r.googleId === 'amy@example.invalid');
  const other = roster.find((r) => r.period !== amy.period).period;
  context.setPeriodFilter(other);
  assert.doesNotMatch(els.main.innerHTML, /id="student-panel"/);
  context.openStudent(amy.googleId);
  assert.match(els.main.innerHTML, /<h3 id="student-panel-name">Amy</);
  assert.match(els.main.innerHTML, /<option value="" selected>All periods/);
  // Inside the period chosen, the filter stays.
  context.setPeriodFilter(amy.period);
  context.openStudent(amy.googleId);
  assert.match(els.main.innerHTML, new RegExp('<option value="' + amy.period + '" selected>Period'));

  context.setPeriodFilter(other);
  context.openStudent('gone@example.invalid');
  assert.match(els.main.innerHTML, /<p id="student-note"[^>]*>This student has no assignments yet/);
  assert.match(els.main.innerHTML, new RegExp('<option value="' + other + '" selected>Period'));
  assert.doesNotMatch(els.main.innerHTML, /id="student-panel"|gone@example/);
  data.activeTerm = '2627_MP2';
  context.openStudent('gone@example.invalid');
  assert.match(els.main.innerHTML, /<p id="student-note"[^>]*>This student has no work in the marking period shown\. To see their page, choose “Whole school year”/);
  context.render(data);
  assert.doesNotMatch(els.main.innerHTML, /student-note/, 'said once');
});

test('a name in the list opens that student\'s page: report and Student Context by week', () => {
  const { main, context, els } = renderedRoster(filterRoster3());
  assert.match(main, /<button type="button" class="name-link" data-student="amy@example.invalid"[^>]*>Amy<\/button>/);
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('AMY@example.invalid');
  assert.deepEqual(calls.keys, ['amy@example.invalid']);
  let page = els.main.innerHTML;
  assert.match(page, /<section id="student-panel"/);
  assert.match(page, /Loading this student's parent report and Student Context/);
  assert.doesNotMatch(page, /data-student="amy@example.invalid"/, 'no link to the page already open');

  calls.success(detail());
  const panel = () => els['student-panel'].innerHTML;
  assert.match(panel(), /This week's parent report/);
  assert.match(panel(), /🎓 8175: <strong>12<\/strong> of 113 competencies done/);
  assert.match(panel(), /data-pr-copy="text" data-pr-i="student"/);
  assert.match(panel(), /Dear family, Amy finished L06\./);
  assert.match(panel(), /<strong>Week of October 26, 2026<\/strong>/);
  assert.match(panel(), /\(1 of 2\)/);
  assert.match(panel(), /aria-label="Newer week"[^>]*>|disabled aria-label="Newer week"/);
  assert.match(panel(), /href="https:\/\/docs\.google\.com\/document\/d\/abc\/edit#bookmark=id\.abc123"[^>]*>Open this week ↗/);
  assert.match(panel(), /<p class="ctx-h">Warm-Up Reflections<\/p><p>Tickets\.<\/p>/);

  context.stepContextWeek(1);
  assert.match(panel(), /<strong>Week of October 19, 2026<\/strong>/);
  assert.match(panel(), /\(2 of 2\)/);
  assert.match(panel(), /href="https:\/\/docs\.google\.com\/document\/d\/abc\/edit"[^>]*>Open the doc ↗/, 'a week with no bookmark links the doc');
  context.stepContextWeek(1);
  assert.match(panel(), /\(2 of 2\)/, 'no week past the oldest');

  // A re-render (a refresh, a filter click) doesn't fetch again.
  context.render({ students: filterRoster3(), lessons: [{ id: 'L06', name: 'L06', current: true }],
    activeTerm: 'ALL', availableTerms: [] });
  assert.equal(calls.keys.length, 1);
});

test('the student page: past copied reports, one at a time, newest first', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('amy@example.invalid');
  const d = detail();
  d.pastReports = [
    { weekStart: 'October 19, 2026', weekEnd: 'October 25, 2026', copiedAt: 'Oct 23, 9:00 AM', subject: 'Amy, week of Oct 19', text: 'Amy finished L05.' },
    { weekStart: 'October 12, 2026', weekEnd: 'October 18, 2026', copiedAt: '', subject: 'Amy, week of Oct 12', text: 'Amy <started> L04.' },
  ];
  calls.success(d);
  const panel = () => els['student-panel'].innerHTML;
  assert.match(panel(), /<h4[^>]*>Past reports<\/h4>/);
  assert.match(panel(), /<strong>Week of October 19, 2026<\/strong>.*\(1 of 2\)/);
  assert.match(panel(), /Copied Oct 23, 9:00 AM\. Subject: Amy, week of Oct 19/);
  assert.match(panel(), />Amy finished L05\.<\/textarea>/);
  context.stepPastReport(1);
  assert.match(panel(), /Week of October 12, 2026.*\(2 of 2\)/);
  assert.match(panel(), />Amy &lt;started&gt; L04\.<\/textarea>/, 'the text is escaped');
  context.stepPastReport(1);
  assert.match(panel(), /\(2 of 2\)/, 'no report past the oldest');

  context.openStudent('bo@example.invalid');
  calls.success({ success: true, studentEmail: 'bo@example.invalid', report: null, context: null, pastReports: [] });
  assert.match(panel(), /Past reports: none yet\. A report is kept here once you copy it\./);
});

test('a student with no report or doc says so, and a failed load says why', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const calls = { keys: [] };
  context.google = { script: { run: runStub(calls) } };
  context.openStudent('bo@example.invalid');
  calls.success({ success: true, studentEmail: 'bo@example.invalid', report: null, context: null });
  assert.match(els['student-panel'].innerHTML, /No report for this student this week/);
  assert.match(els['student-panel'].innerHTML, /No Student Context doc yet/);
  context.openStudent('cy@example.invalid');
  calls.failure({ message: 'Exceeded maximum execution time' });
  assert.match(els['student-panel'].innerHTML, /Could not load: Exceeded maximum execution time/);
});

test('✉ Parent Reports and Student Context narrow by course and student', () => {
  const { context, els } = renderedRoster(filterRoster3());
  const reports = ['amy', 'bo', 'cy'].map((n) => ({ studentEmail: n + '@example.invalid', studentName: n.toUpperCase(),
    itemCount: 1, openCount: 0, progressCount: 0, subject: 's', preview: 'p', copiedAt: '' }));
  const body = { innerHTML: '' };
  const realGet = context.document.getElementById;
  context.document.getElementById = (id) => (id === 'parent-report-modal-body' ? body : realGet(id));
  context.renderParentReportModal({ success: true, weekStart: 'Oct 26', weekEnd: 'Oct 30', reports });
  assert.equal((body.innerHTML.match(/data-pr-copy="text"/g) || []).length, 3);
  assert.doesNotMatch(body.innerHTML, /no wording found/);
  context.renderParentReportModal({ success: true, weekStart: 'Oct 26', weekEnd: 'Oct 30',
    reports: reports.map((r, i) => Object.assign({}, r, { progressCount: 2, unnamed: i ? ['9999-1', '<b>'] : ['9999-1'] })) });
  assert.match(body.innerHTML, /2 competencies rated this marking period · <span[^>]*>no wording found for 9999-1, so the report counts it without a name/);
  assert.match(body.innerHTML, /no wording found for 9999-1, &lt;b&gt;, so the report counts them without a name/, 'and as text');
  context.setPrCourse('8177');
  assert.equal((body.innerHTML.match(/data-pr-copy="text"/g) || []).length, 1);
  assert.match(body.innerHTML, /data-pr-i="2"/, 'a card keeps its index for Copy');
  context.setPrCourse('8175');
  context.setPrStudent('bo@example.invalid');
  assert.match(body.innerHTML, /font-size:14px">BO</);
  assert.doesNotMatch(body.innerHTML, /font-size:14px">AMY</, 'only the chosen student\'s card');

  context.renderTeacherRoster({ generatedAt: 'now', roster: reports.map((r) => ({ name: r.studentName,
    email: r.studentEmail, docUrl: null, lastUpdatedAt: 'Oct 26', hasRecentActivity: true,
    competencies: [{ course: '8175', done: 0, total: 113 }] })) });
  const view = () => els['student-context-view'].innerHTML;
  assert.equal((view().match(/By week →/g) || []).length, 3);
  assert.equal((view().match(/8175: <strong>0<\/strong> of 113 competencies done/g) || []).length, 3);
  context.setScCourse('8177');
  assert.equal((view().match(/By week →/g) || []).length, 1);
  assert.match(view(), /data-student="cy@example.invalid"/);
});

// ── Teacher Dashboard polish (2026-10-22, UX audit order-of-work item 6) ───
test('rows that need the teacher come first in each lesson section', () => {
  const { main } = renderedRoster([
    rosterStudent({ name: 'A Early', googleId: 'a@example.invalid', period: '1' }),
    rosterStudent({ name: 'Z Flagged', googleId: 'z@example.invalid', period: '4', statusClass: 'flagged', status: 'ERROR_TIMEOUT' }),
    rosterStudent({ name: 'B Middle', googleId: 'b@example.invalid', period: '2' }),
    rosterStudent({ name: 'Y Flagged', googleId: 'y@example.invalid', period: '3', statusClass: 'flagged', status: 'ERROR_TIMEOUT' }),
  ]);
  const order = [...main.matchAll(/<div class="student-name">(?:<button[^>]*>)?([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(order, ['Y Flagged', 'Z Flagged', 'A Early', 'B Middle']);
});

function scrContext() {
  const html = renderDashboard().buildDashboardHtml_();
  // The panel (95b) is its own script block, and calls the page's helpers.
  const context = firstContextWith(html, ['esc', 'workTypeShort']);
  vm.runInContext(extractInlineScripts(html).find((code) => code.includes('function renderScrReviewModal(')), context);
  const body = { innerHTML: '' };
  context.document = { getElementById: () => body };
  return { context, body };
}

const scrItem = (o) => Object.assign({ studentEmail: 's@example.invalid', studentName: 'A Student',
  competencyId: 'C1', competencyText: 'A task', suggestedRating: 3, metCount: 2, notMetCount: 0, partialCount: 0 }, o);

test('the SCR queue shows rows with a suggestion by default, the rest behind a toggle, and zeros as 0', () => {
  const { context, body } = scrContext();
  context.renderScrReviewModal({ success: true, suggestions: [
    scrItem({}),
    scrItem({ competencyId: 'C2', suggestedRating: null, metCount: 0, notMetCount: 0, partialCount: 1 }),
    scrItem({ competencyId: 'C3', suggestedRating: null, metCount: 0, notMetCount: 0, partialCount: 0 }),
  ] });
  assert.match(body.innerHTML, /1 competency waiting on your review\. 2 more have too little evidence for a suggestion yet\./);
  assert.match(body.innerHTML, /Evidence so far: 2 met, 0 not met, 0 partially met\./);
  assert.equal((body.innerHTML.match(/id="scr-override-/g) || []).length, 1);
  assert.match(body.innerHTML, />Show them</);
  context.toggleScrShowAll();
  assert.equal((body.innerHTML.match(/id="scr-override-/g) || []).length, 3);
  assert.match(body.innerHTML, /id="scr-override-2"/, 'rows keep their queue index');
  assert.match(body.innerHTML, /Evidence so far: 0 met, 0 not met, 1 partially met\./);
  assert.match(body.innerHTML, />Hide them</);
});

test('the SCR queue with only too-little-evidence rows says nothing is waiting', () => {
  const { context, body } = scrContext();
  context.renderScrReviewModal({ success: true, suggestions: [scrItem({ suggestedRating: null })] });
  assert.match(body.innerHTML, /No competency ratings are waiting on your review right now\. 1 more has too little evidence/);
  assert.doesNotMatch(body.innerHTML, /id="scr-override-/);
});

// The operator, 2026-10-22: nothing is stored in the browser. Parent
// Reports used to remember each address in localStorage, keyed by the
// student's email.
test('✉ Parent Reports stores nothing in the browser, and neither dashboard uses browser storage', () => {
  const html = renderDashboard().buildDashboardHtml_();
  const context = firstContextWith(html, ['renderParentReportModal', 'copyParentReport']);
  const touched = [];
  const trap = { getItem(k) { touched.push(k); return null; }, setItem(k) { touched.push(k); }, removeItem(k) { touched.push(k); } };
  context.localStorage = trap;
  context.sessionStorage = trap;
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, style: {}, value: '', innerHTML: '', textContent: '', focus() {}, select() {} });
  context.document = { getElementById: el, execCommand: () => true };
  context.navigator = {};
  let recorded = null;
  let copiedText = null;
  let done = null;
  const chain = { withSuccessHandler: (f) => { done = f; return chain; }, withFailureHandler: () => chain,
    teacherCopiedParentReport(email, subject, text) { recorded = email; copiedText = [subject, text]; } };
  context.google = { script: { run: chain } };
  context.showToast = () => {};
  const data = { success: true, weekStart: 'Oct 19', weekEnd: 'Oct 25', excludedStudentCount: 0, reports: [
    { studentEmail: 's@example.invalid', studentName: 'A Student', subject: 'Weekly progress for A, week of October 19',
      itemCount: 0, openCount: 0, progressCount: 0, preview: 'text', copiedAt: '' },
  ] };
  context.renderParentReportModal(data);
  const body = els['parent-report-modal-body'].innerHTML;
  assert.match(body, /0 items this week · 0 competencies rated/, 'zeros print as 0');
  assert.match(body, /KOS does not send it/);
  assert.doesNotMatch(body, /type="email"|pr-addr-/, 'no address field: the teacher sends from their own account');
  el('pr-text-0').value = 'text';
  context.copyParentReport(0, 'subject');
  assert.equal(recorded, null, 'copying the subject does not record the report as copied');
  context.copyParentReport(0, 'text');
  assert.equal(recorded, 's@example.invalid');
  assert.deepEqual(copiedText, ['Weekly progress for A, week of October 19', 'text'], 'what was copied is sent to be kept');
  assert.match(els['pr-msg-0'].textContent, /Paste it into an email to A's family/);
  done({ success: true, copiedAt: 'Oct 23, 9:00 AM' });
  assert.match(els['pr-msg-0'].textContent, /Recorded as copied Oct 23, 9:00 AM/);
  assert.deepEqual(touched, []);
  const { exported } = loadGasFiles([path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00i_CasTheme.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'), path.join(SCRIPTS, '80_WarmUpPoints.js'), path.join(SCRIPTS, '13_StudentDashboard.js'), path.join(SCRIPTS, '91_TalkRequests.js'), path.join(SCRIPTS, '91b_TalkRequestStudent.js'), path.join(SCRIPTS, '13e_StudentDashboardWarmUpCue.js'), path.join(SCRIPTS, '71_TurnInCodes.js'), path.join(SCRIPTS, '71b_TurnInStudent.js')], ['buildStudentDashboardHtml_']);
  for (const page of [html, exported.buildStudentDashboardHtml_()]) {
    assert.doesNotMatch(page, /localStorage|sessionStorage|indexedDB/);
  }
});
