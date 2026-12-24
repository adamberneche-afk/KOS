'use strict';
// Held feedback is said, on both dashboards (audit finding 20). While Flow 2's
// re-grades disagree (39g) a checked result waits for the teacher, and its
// ReviewQueue row stays STAGED. The student's card must say the teacher may be
// reviewing it, not "in line"; the teacher's page must count it, across every
// lesson and under every part, and never as the checker being slow.
// Made-up students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { extractInlineScripts } = require('../../tools/html-lint/check.js');

const MAP = require('../../tools/gas-lint/project-map.json');
const files = (project) => MAP[project].files.filter((f) => f.endsWith('.js')).map((f) => path.join(__dirname, '..', '..', f));
const TEACHER = 'teacher@example.com', AMY = 'amy@ccpsnet.net';
const MIN = 60 * 1000;
const plain = (v) => JSON.parse(JSON.stringify(v));

// rows: [{ id, status, result, evaluated, staging, queue, who, unit }]
function project(name, viewer, exportsWanted, rows) {
  const env = loadGasFiles(files(name), exportsWanted.concat('LEDGER'), { Session: {
    getActiveUser() { return { getEmail() { return viewer; } }; },
    getEffectiveUser() { return { getEmail() { return TEACHER; } }; },
    getScriptTimeZone() { return 'America/New_York'; } } });
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const L = env.exported.LEDGER, now = Date.now();
  const ledger = ss.insertSheet('Ledger'), staging = ss.insertSheet('STAGING_PIPELINE'), queue = ss.insertSheet('ReviewQueue');
  const sa = ss.insertSheet('StudentAssignments');
  ledger.appendRow(new Array(27).fill('h'));
  staging.appendRow(['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID', 'TeacherEmail', 'Status']);
  queue.appendRow(['Timestamp', 'GoogleID', 'FileID', 'ConfigID', 'Text', 'Status', 'x']);
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  rows.forEach((o) => {
    const r = new Array(27).fill('');
    r[L.TIMESTAMP] = new Date(now); r[L.GOOGLE_ID] = o.who || AMY; r[L.CONFIG_ID] = o.id; r[L.FILE_ID] = 'f-' + o.id;
    r[L.STUDENT_NAME] = 'Student ' + o.id; r[L.TEACHER_EMAIL] = TEACHER; r[L.STATUS] = o.status; r[L.PERIOD] = '3';
    r[L.COURSE_NAME] = o.unit || 'Lesson ' + o.id; r[L.LAST_RESULT] = o.result || '';
    r[L.LAST_EVAL] = o.evaluated ? new Date(now - 3 * 86400000) : '';
    r[L.SUBMISSION_TS] = new Date(now - 40 * MIN);
    ledger.appendRow(r);
    if (o.staging) staging.appendRow([new Date(now - 35 * MIN), '2', 'f-' + o.id, o.id, TEACHER, o.staging]);
    (o.queue || []).forEach((st) => queue.appendRow([new Date(now - 40 * MIN), o.who || AMY, 'f-' + o.id, o.id, '', st, '']));
    if (o.assignment) sa.appendRow([o.id, '', o.assignment, '']);
  });
  return Object.assign(env, { ss, props, ledger, staging, queue });
}
const HELD = { staging: 'HELD', queue: ['STAGED'] };

// ── The student ─────────────────────────────────────────────────────────────

function student(rows) {
  return project('cas-ccps:student-dashboard', AMY, ['getStudentDashboardData', 'getMyWaitingStatus', 'submitMyWork', 'dashPipelineOf_',
    'buildStudentDashboardHtml_'], rows);
}
const news = (env, id) => plain(env.exported.getMyWaitingStatus([{ fileId: 'f-' + id, configId: id }])).cards[0];

test('a held result with its queue row still open: the card and the news check both say the teacher may be reviewing it', () => {
  const env = student([Object.assign({ id: 'H', status: 'ACTIVE' }, HELD),
    Object.assign({ id: 'R', status: 'COMPLETE', result: 'PASSED', evaluated: true }, HELD), // a resubmission held
    { id: 'Q', status: 'ACTIVE', staging: 'PENDING_INFERENCE', queue: ['STAGED'] }]);
  const by = Object.fromEntries(plain(env.exported.getStudentDashboardData()).assignments.map((a) => [a.configId, a]));
  for (const id of ['H', 'R']) {
    for (const [where, c] of [['page', by[id]], ['news', news(env, id)]]) {
      assert.equal(c.statusPill, 'Waiting for feedback', id + ' ' + where);
      assert.equal(c.statusNote, 'Your teacher may be reviewing this feedback', id + ' ' + where);
      assert.equal(c.stages.current, 'HELD', id + ' ' + where);
      assert.equal(c.stages.since, 0, 'nothing to call slow');
      assert.ok(c.stages.checking, 'when it was checked');
      assert.equal(c.waiting, true, 'the page keeps checking, so a release shows by itself');
      assert.equal(c.canSubmit, false, 'the queue row is open: Submit would be refused');
    }
  }
  assert.equal(by.Q.stages.current, 'IN_LINE');
  assert.equal(by.Q.statusNote, '');
});

test('which comes first: checking, then held, then in line; a newer Submit beats an older held result', () => {
  const p = student([]).exported.dashPipelineOf_;
  assert.equal(p('IN_PROCESS', 'STAGED'), 'IN_PROCESS');
  assert.equal(p('HELD', 'STAGED'), 'HELD');
  assert.equal(p('HELD', undefined), 'HELD');
  assert.equal(p('HELD', 'PENDING'), 'QUEUED');
  assert.equal(p('COMPLETE', 'STAGED'), 'QUEUED');
  assert.equal(p('COMPLETE', undefined), 'COMPLETE');
  // Two open rows for one file, in either order: the PENDING one counts.
  for (const queue of [['STAGED', 'PENDING'], ['PENDING', 'STAGED']]) {
    const env = student([{ id: 'H', status: 'ACTIVE', staging: 'HELD', queue }]);
    assert.equal(plain(env.exported.getStudentDashboardData()).assignments[0].stages.current, 'IN_LINE', queue.join());
  }
});

test('a late result held after its check timed out: no Try again, and Submit still works as the server allows', () => {
  const env = student([{ id: 'T', status: 'ERROR_TIMEOUT', staging: 'HELD', queue: ['ERROR_TIMEOUT'] }]);
  const card = plain(env.exported.getStudentDashboardData()).assignments[0];
  for (const c of [card, news(env, 'T')]) {
    assert.deepEqual([c.statusNote, c.canRetry, c.canSubmit], ['Your teacher may be reviewing this feedback', false, true]);
  }
});

test('once released and posted, the news check says it is ready', () => {
  const env = student([Object.assign({ id: 'H', status: 'ACTIVE' }, HELD)]);
  assert.equal(news(env, 'H').waiting, true);
  env.staging.getRange(2, 6).setValue('COMPLETE');
  env.queue.getRange(2, 6).setValue('COMPLETE');
  env.ledger.getRange(2, env.exported.LEDGER.STATUS + 1).setValue('COMPLETE');
  env.ledger.getRange(2, env.exported.LEDGER.LAST_RESULT + 1).setValue('PASSED');
  env.sandbox.CacheService.getScriptCache().remove('dashWaitSnapshot');
  const c = news(env, 'H');
  assert.deepEqual([c.waiting, c.statusPill, c.stages], [false, 'Passed ✓', null]);
});

// A page's inline scripts in one context, as the browser shares them.
function page(html, expose) {
  const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
    setAttribute() {}, getAttribute: () => null, appendChild() {}, querySelectorAll: () => [], querySelector: () => null, focus() {},
    options: [], value: '', textContent: '', innerHTML: '' });
  const els = {};
  const runner = new Proxy({}, { get: (t, k) => (k === 'withSuccessHandler' || k === 'withFailureHandler' ? () => runner : () => {}) });
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    Date, URL, navigator: {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', href: '', search: '' },
    google: { script: { run: runner, url: { getLocation() {} }, history: { push() {}, replace() {}, setChangeHandler() {} } } },
    document: Object.assign(el(), { getElementById: (id) => els[id] || (els[id] = el()), createElement: el, body: el(), documentElement: el(),
      activeElement: null, title: '', visibilityState: 'hidden' }) });
  ctx.window = ctx; ctx.addEventListener = () => {}; ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
  extractInlineScripts(html).forEach((s) => vm.runInContext(s.code || s.content || s, ctx));
  vm.runInContext('this.__x = { ' + expose.join(', ') + ' };', ctx);
  return { x: ctx.__x, ctx, els };
}

test('the student\'s stage line: Checked, With your teacher, Feedback ready; no "Check again", no "Not checked yet"', () => {
  const env = student([Object.assign({ id: 'H', status: 'ACTIVE' }, HELD), { id: 'Q', status: 'ACTIVE', staging: 'PENDING_INFERENCE', queue: ['STAGED'] }]);
  const by = Object.fromEntries(plain(env.exported.getStudentDashboardData()).assignments.map((a) => [a.configId, a]));
  const html = String(env.exported.buildStudentDashboardHtml_ ? env.exported.buildStudentDashboardHtml_() : '');
  const { x } = page(html, ['stageLineHtml', 'evalLine', 'marksHtml']);
  const held = x.stageLineHtml(by.H).replace(/<span class="st-time">.*?<\/span>/g, '').replace(/<li[^>]*aria-current[^>]*>/g, '[now] ').replace(/<[^>]+>/g, '|');
  assert.match(held, /✓ Submitted.*✓ In line.*✓ Checked.*\[now\] With your teacher.*Feedback ready/);
  assert.doesNotMatch(held, /Check again|Taking a while/);
  assert.equal(x.evalLine(by.H), '');
  const marks = (a) => x.marksHtml(Object.assign({}, a, { milestones: [{ markKey: 'UNCHECKED', mark: 'Not checked yet', text: 'I can' }] }));
  assert.doesNotMatch(marks(by.H), /Not checked yet/);
  assert.match(marks(by.Q), /Not checked yet/);
  assert.doesNotMatch(x.stageLineHtml(by.Q), /With your teacher/, 'only when it is');
});

// ── The teacher ─────────────────────────────────────────────────────────────

const LESSON = 'CAS-8177-MARKET-RESEARCH-SURVEY-DESIGN';
function teacher(rows) {
  const env = project('cas-ccps:teacher-dashboard', TEACHER, ['getDashboardData', 'getWaitingStrip', 'buildDashboardHtml_'], rows);
  const ls = env.ss.insertSheet('LessonSchedule');
  ls.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes']);
  ls.appendRow(['8177', '8177-market-research-survey-design', 'Venue Market Research', '2026-11-02', LESSON, '']);
  return env;
}
const part = (n, extra) => Object.assign({ id: 'P' + n, status: 'ACTIVE', assignment: LESSON + '-P' + n, unit: 'Venue Market Research — Part ' + n + ': x' }, extra);

test('a lesson in parts: an earlier part\'s held feedback shows on the student\'s one row', () => {
  const env = teacher([part(1, HELD), part(2), part(3, { status: 'SCHEDULED' })]);
  const rows = plain(env.exported.getDashboardData('ALL')).students;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].part.n, 2, 'still on the furthest open part');
  assert.deepEqual(rows[0].heldParts, [{ n: 1, configId: 'P1' }]);
  assert.equal(plain(teacher([part(1), part(2)]).exported.getDashboardData('ALL')).students[0].heldParts, null);
});

test('the waiting strip says held feedback waits for the teacher, not for the checker', () => {
  const env = teacher([Object.assign({ id: 'H', status: 'ACTIVE' }, HELD), { id: 'Q', status: 'ACTIVE', staging: 'IN_PROCESS', queue: ['STAGED'] },
    { id: 'T', status: 'ERROR_TIMEOUT', staging: 'HELD', queue: ['ERROR_TIMEOUT'] }]);
  const d = plain(env.exported.getWaitingStrip());
  const by = Object.fromEntries(d.over.map((w) => [w.configId, w]));
  assert.deepEqual([by.H.held, by.Q.held, by.T.held, by.T.stopped], [true, false, true, false]);
  const { x } = page(String(env.exported.buildDashboardHtml_()), ['waitStripHtml']);
  const list = x.waitStripHtml(d);
  assert.equal(list.split('(feedback held for you)').length - 1, 2);
  assert.equal(list.split('(feedback)').length - 1, 1);
});

function teacherPage() {
  const env = teacher([]);
  return page(String(env.exported.buildDashboardHtml_()), ['heldOf', 'needsTeacher', 'heldBannerHtml', 'heldRowStep', 'heldBadgeWords', 'render',
    'showHeldRows', 'setCourseFilter', '_state: () => ({ _lessonView, _evalFilter, _courseFilter, _periodFilter, _studentFilter })',
    '_released: (id, at) => { _hfReleased[id] = at; }', '_data: (d) => { _lastDashData = d; }']);
}
const S = (configId, statusClass, extra) => Object.assign({ configId, statusClass, name: 'Student ' + configId, googleId: configId + '@x', period: '3', courseCode: '8177',
  className: 'c', assignmentId: 'old', assignmentName: 'An older lesson', evalState: 'NOT_CHECKED', status: 'x', checkCount: 0, isCurrentLesson: false }, extra);

test('the count is across every lesson, whatever the list shows, and "Show them" lists exactly those rows', () => {
  const { x, els } = teacherPage();
  const students = [S('cur', 'evaluated', { assignmentId: 'now', assignmentName: 'This lesson', isCurrentLesson: true }),
    S('curFlag', 'flagged', { assignmentId: 'now', assignmentName: 'This lesson', isCurrentLesson: true, flagReason: 'why' }),
    S('old1', 'held', { courseCode: '8175', period: '2' }),
    S('p2', 'evaluated', { part: { n: 2, count: 3, title: 't' }, parts: [], heldParts: [{ n: 1, configId: 'p1' }] })];
  const data = { students, lessons: [{ id: 'now', name: 'This lesson', current: true }, { id: 'old', name: 'An older lesson' }], generatedAt: 'x', availableTerms: [], unitMap: {} };
  x._data(data);
  x.render(data);
  const shown = () => els.main.innerHTML;
  assert.match(shown(), /<b>2 pieces of feedback held for you<\/b>, across all lessons/, 'on the current lesson, where none is held');
  assert.doesNotMatch(shown(), /Read and release/);
  x.setCourseFilter('8177');
  assert.match(shown(), /2 pieces of feedback held/, 'and with a course chosen');
  x.showHeldRows();
  assert.deepEqual(plain(x._state()), { _lessonView: 'ALL', _evalFilter: 'HELD', _courseFilter: '', _periodFilter: '', _studentFilter: '' });
  assert.match(shown(), /Showing 2: with feedback held for you/);
  assert.deepEqual([...shown().matchAll(/openHeldFeedback\(&?[^,]*?(old1|p1|p2|cur)/g)].map((m) => m[1]).sort(), ['old1', 'p1'], 'each button opens the held part itself');
  assert.match(shown(), /Read and release Part 1 →/);
  assert.match(shown(), /2 held for you<\/b>/, 'the lesson\'s heading counts them');
  assert.match(shown(), /<div class="count">3<\/div><div class="label">Needs attention/, 'held and couldn\'t-be-checked together');
});

test('nothing held: no banner, and the row says nothing', () => {
  const { x } = teacherPage();
  assert.equal(x.heldBannerHtml([S('a', 'evaluated'), S('b', 'flagged')]), '');
  assert.equal(x.heldBannerHtml(undefined), '');
  assert.equal(x.heldRowStep(S('a', 'evaluated')), '');
  assert.match(x.heldBannerHtml([S('a', 'held')]), /<b>1 piece of feedback held for you<\/b>.*The student gets it after.*>Show it</);
});

test('a result released from this page stops counting at once, and counts again if it is still held 15 minutes later', () => {
  const { x } = teacherPage();
  const s = S('a', 'held');
  assert.equal(x.needsTeacher(s), true);
  x._released('a', Date.now() - MIN);
  assert.equal(x.needsTeacher(s), false);
  assert.equal(x.heldBannerHtml([s]), '');
  assert.equal(x.heldBadgeWords(s), 'Feedback released');
  assert.match(x.heldRowStep(s), /Released\. It reaches the student within a few minutes/);
  x._released('a', Date.now() - 16 * MIN);
  assert.equal(x.needsTeacher(s), true);
  assert.equal(x.heldBadgeWords(s), '');
});
