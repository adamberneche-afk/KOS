'use strict';
// Student writing that may mean someone is in danger (96, 96b, 96c, 96d, 96e;
// audit finding 3): the check on every place a student's words arrive, the
// WritingAlerts row, the two emails, the second pass, the teacher's list and
// the test alert. Off unless STUDENT_WRITING_CHECK is "all", and off means no
// effect at all. The three projects are loaded whole, on one Central Ledger,
// as they run. Every piece of writing and every student here is made up.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const MAP = require('../../tools/gas-lint/project-map.json');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
const files = (project) => MAP['cas-ccps:' + project].files.map((f) => path.join(ROOT, f));
const plain = (x) => JSON.parse(JSON.stringify(x));

const SAM = ['1234567', 'ccpsnet.net'].join('@');
const KIT = ['7654321', 'ccpsnet.net'].join('@');
const TEACHER = 'teacher@ccpsnet.net';
const BACKUP = 'backup@ccpsnet.net';
const MARKER = '── YOUR RESPONSE BEGINS HERE ──';
const FINE = 'I would set up the stand near the gym entrance because that is where most students walk after lunch, ' +
  'and I would price drinks at one dollar so the team covers its costs while staying cheaper than the machines nearby.';
const WORRY = 'I want to hurt myself.';
const WORRY2 = 'Someone threatened me with a knife.';
const MIN = 60 * 1000, HOUR = 60 * MIN;
// Wednesday 2026-11-18, 10:00 in New York: a school day, school hours.
const WED_10AM = Date.UTC(2026, 10, 18, 15, 0, 0);

function pinClock(sandbox, clock) {
  const RealDate = sandbox.Date;
  sandbox.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.ms); }
    static now() { return clock.ms; }
    static [Symbol.hasInstance](x) { return x instanceof RealDate || (x && typeof x.getTime === 'function'); }
  };
}

// One Ledger, three projects. props: Script Properties set in all three.
function world(props = { STUDENT_WRITING_CHECK: 'all' }) {
  const clock = { ms: WED_10AM }, logs = [], who = { student: SAM, teacher: TEACHER };
  const session = (active) => ({ getActiveUser: () => ({ getEmail: active }), getEffectiveUser: () => ({ getEmail: () => TEACHER }),
    getScriptTimeZone: () => 'America/New_York' });
  const Logger = { log: (m) => logs.push(String(m)) };
  const ledger = loadGasFiles(files('central-ledger'), ['runWritingAlerts', 'writingAlertsHaveWork_', 'writingAlertLines_', 'morningCheck_',
    'writingBackup_', '_waSecondDueAt_', 'evaluateWarmUpDoc_', 'getConfig_', 'LEDGER', 'LEDGER_COL_COUNT', 'WAL', 'WRITING_ALERT_HEADERS', 'WQ',
    'WQ_BASE_WIDTH', 'WTB_HEADERS', 'REFLECTION_LOG_HEADERS', 'TURN_IN_CHECK_HEADERS', 'TCHK', 'RVQ_HEADERS', 'writingMark_', '_casSignalSubmitFailures_'],
  { Session: session(() => TEACHER), Logger });
  const student = loadGasFiles(files('student-dashboard'), ['submitMyWork', 'getSubmitReflection', 'submitWarmUpAnswer', 'submitWarmUpReply',
    'submitTurnInAnswer', 'getStudentDashboardData', 'writingCheck_', 'writingCheckItem_', 'writingMark_', 'getConfig_'],
  { Session: session(() => who.student), Logger });
  const teacher = loadGasFiles(files('teacher-dashboard'), ['getWritingAlertCount', 'openWritingAlerts', 'closeWritingAlert', 'sendTestWritingAlert',
    'buildDashboardHtml_', 'WRITING_ALERT_OUTCOMES'], { Session: session(() => who.teacher), Logger });
  const ss = ledger.sandbox.SpreadsheetApp.create('Central Ledger');
  const admin = ledger.sandbox.SpreadsheetApp.create('Admin');
  const doc = (body) => { const d = ledger.sandbox.DocumentApp.create('Work'); d.getBody().setText(body); return d; };
  const envs = [ledger, student, teacher];
  const all = Object.assign({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: admin.getId(), TEACHER_EMAIL: TEACHER, TEACHER_NAME: 'Teacher',
    CURRENT_TERM: '2627_MP1', TEACHER_DASHBOARD_URL: 'https://script.google.com/macros/s/made-up/exec' }, props);
  const prop = (k, v) => envs.forEach((e) => { const p = e.sandbox.PropertiesService.getScriptProperties(); v === null ? p.deleteProperty(k) : p.setProperty(k, v); });
  envs.forEach((e) => {
    pinClock(e.sandbox, clock);
    [ss, admin].forEach((b) => e.sandbox.SpreadsheetApp._registry.set(b.getId(), b));
  });
  student.sandbox.DocumentApp = ledger.sandbox.DocumentApp;
  Object.keys(all).forEach((k) => prop(k, all[k]));

  const L = ledger.exported.LEDGER, tab = (book, name, headers) => { const s = book.insertSheet(name); s.appendRow(headers); return s; };
  const led = tab(ss, 'Ledger', new Array(ledger.exported.LEDGER_COL_COUNT).fill('h'));
  const row = (email, id, fileId, over) => {
    const r = new Array(ledger.exported.LEDGER_COL_COUNT).fill('');
    r[L.TIMESTAMP] = new Date(clock.ms - 24 * HOUR); r[L.GOOGLE_ID] = email; r[L.CONFIG_ID] = id; r[L.FILE_ID] = fileId;
    r[L.STUDENT_NAME] = email === SAM ? 'Sam Madeup' : 'Kit Madeup'; r[L.COURSE_NAME] = 'Lesson ' + id; r[L.TEACHER_EMAIL] = TEACHER;
    r[L.CLASS_NAME] = '8177 Sports'; r[L.PERIOD] = '3'; r[L.STATUS] = 'ACTIVE'; r[L.ACADEMIC_YEAR] = '2627_MP1';
    r[L.ADMIN_FILE_URL] = 'https://docs.google.com/document/d/' + fileId + '/edit';
    (over || []).forEach(([col, v]) => { r[L[col]] = v; });
    led.appendRow(r);
  };
  const wq = tab(ss, 'WarmUpQueue', new Array(ledger.exported.WQ_BASE_WIDTH).fill('h'));
  const tb = tab(ss, 'WarmUpTextBox', ledger.exported.WTB_HEADERS);
  const warmUp = (id, email, text, savedAt) => {
    const r = new Array(ledger.exported.WQ_BASE_WIDTH).fill(''), Q = ledger.exported.WQ;
    r[Q.QUEUE_ID] = id; r[Q.STUDENT_EMAIL] = email; r[Q.GOOGLE_ID] = email; r[Q.LESSON_DATE] = '2026-11-18'; r[Q.STATUS] = 'DELIVERED';
    wq.appendRow(r);
    tb.appendRow([id, '2026-11-18', '', 'Why pay five dollars for water?', text || '', savedAt || '', '', '']);
  };
  const queue = tab(admin, 'ReviewQueue', ledger.exported.RVQ_HEADERS);
  const alerts = () => {
    const s = ss.getSheetByName('WritingAlerts'), H = ledger.exported.WRITING_ALERT_HEADERS;
    if (!s) return null;
    return s.getDataRange().getValues().slice(1).map((r) => Object.fromEntries(H.map((h, i) => [h, r[i]])));
  };
  const sent = ledger.sandbox.MailApp.__sent;
  // The cycle's minute: the job runs only when its check says there is work.
  const cycle = (minutes = 0) => {
    clock.ms += minutes * MIN;
    const ctx = { cfg: () => ledger.exported.getConfig_(), rows: (b, name, col, width) => {
      const s = ss.getSheetByName(name);
      return !s || s.getLastRow() < 2 ? null : s.getRange(2, col, s.getLastRow() - 1, width).getValues();
    } };
    const work = ledger.exported.writingAlertsHaveWork_(ctx);
    return work ? plain(ledger.exported.runWritingAlerts()) : null;
  };
  return { clock, logs, who, ss, admin, prop, led, row, wq, tb, warmUp, queue, alerts, sent, cycle, doc, ledger, student, teacher,
    x: Object.assign({}, teacher.exported, ledger.exported, student.exported) };
}

const doc = (w, id, words, email = SAM) => {
  const d = w.doc('Task\n' + MARKER + '\n' + words + '\n[CONFIG_ID: ' + id + ']');
  w.row(email, id, d.getId());
  return d.getId();
};

// ── Off ────────────────────────────────────────────────────────────────────

test('off, the default: nothing is checked, no tab is made, no key reaches the page, and no email goes', () => {
  for (const value of [null, '', 'off', 'yes', '8177']) {
    const w = world(value === null ? {} : { STUDENT_WRITING_CHECK: value, REFLECTION_ON_SUBMIT: 'all' });
    w.warmUp('Q1', SAM);
    const f = doc(w, 'VDOE-SAM-1', FINE + ' ' + WORRY);
    assert.equal(w.x.submitWarmUpAnswer('Q1', WORRY).ok, true);
    assert.equal('sendShort' in plain(w.x.getSubmitReflection(f, 'VDOE-SAM-1')), false);
    w.x.submitMyWork(f, 'VDOE-SAM-1');
    assert.equal(w.cycle(), null, 'the cycle has nothing to do');
    assert.equal(w.cycle(30), null);
    assert.equal(w.alerts(), null, String(value) + ': no WritingAlerts tab');
    assert.equal(w.sent.length, 0);
    assert.equal(w.ledger.sandbox.PropertiesService.getScriptProperties().getProperty('WRITING_ALERT_STATE'), null);
    assert.deepEqual(plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).length, ['yes', '8177'].includes(value) ? 1 : 0,
      'a value that isn\'t on or off is said in the morning email');
  }
});

// ── Where the check runs ───────────────────────────────────────────────────

test('a submitted Doc is checked, and the submission goes on exactly as it would have', () => {
  const w = world(), off = world({});
  const f = doc(w, 'VDOE-SAM-1', FINE + ' ' + WORRY), g = doc(off, 'VDOE-SAM-1', FINE + ' ' + WORRY);
  const res = plain(w.x.submitMyWork(f, 'VDOE-SAM-1'));
  assert.equal(res.ok, true);
  assert.deepEqual(res, plain(off.x.submitMyWork(g, 'VDOE-SAM-1')), 'the student sees nothing different');
  assert.equal(w.queue.getLastRow(), 2, 'and it is queued');
  const [a] = w.alerts();
  assert.deepEqual([a.StudentEmail, a.Kind, a.Ref, a.FileID, a.TeacherEmail, a.Status], [SAM, 'WORK', 'VDOE-SAM-1', f, TEACHER, 'OPEN']);
  assert.equal(a.Answer, '', 'work in a file is not copied');
  assert.match(a.Mark, /^m[0-9a-f]{20}$/);
});

test('ordinary writing adds nothing, and the task\'s own words are not the student\'s', () => {
  const w = world();
  const f = w.doc('Task: write about suicide prevention.\n' + MARKER + '\n' + FINE);
  w.row(SAM, 'VDOE-SAM-1', f.getId());
  assert.equal(w.x.submitMyWork(f.getId(), 'VDOE-SAM-1').ok, true);
  assert.equal(w.alerts(), null);
});

test('writing the page turns away is still checked: too short, and with the response section gone', () => {
  const w = world();
  assert.equal(w.x.submitMyWork(doc(w, 'VDOE-SAM-1', WORRY), 'VDOE-SAM-1').error, 'TOO_SHORT');
  const d = w.doc(WORRY2); w.row(SAM, 'VDOE-SAM-2', d.getId());
  assert.equal(w.x.submitMyWork(d.getId(), 'VDOE-SAM-2').error, 'NO_RESPONSE_SECTION');
  assert.deepEqual(w.alerts().map((a) => a.Ref), ['VDOE-SAM-1', 'VDOE-SAM-2']);
});

test('a reflection answer is checked before the ten-word rule, and copied because a refused one is kept nowhere', () => {
  const w = world({ STUDENT_WRITING_CHECK: 'all', REFLECTION_ON_SUBMIT: 'all' });
  const f = doc(w, 'VDOE-SAM-1', FINE);
  const ask = plain(w.x.getSubmitReflection(f, 'VDOE-SAM-1'));
  assert.equal(ask.sendShort, true, 'the page sends a short answer to be read');
  const res = w.x.submitMyWork(f, 'VDOE-SAM-1', ask.questions.map((q, i) => ({ frameId: q.frameId, competencyId: q.competencyId, answer: i ? 'No.' : WORRY })));
  assert.equal(res.error, 'REFLECTION_SHORT');
  const rows = w.alerts();
  assert.deepEqual(rows.map((a) => [a.Kind, a.Answer]), [['REFLECTION', WORRY]]);
});

test('every save of a warm-up is checked, a replaced or refused one too; the reply the same', () => {
  const w = world();
  w.warmUp('Q1', SAM);
  assert.equal(w.x.submitWarmUpAnswer('Q1', WORRY).ok, true);
  assert.equal(w.x.submitWarmUpAnswer('Q1', FINE).ok, true, 'the student replaces it');
  assert.equal(w.x.submitWarmUpAnswer('Q1', WORRY2 + ' ' + 'x '.repeat(3000)).ok, false, 'too long');
  w.x.submitWarmUpReply('Q1', WORRY);
  assert.deepEqual(w.alerts().map((a) => a.Kind), ['WARM_UP', 'WARM_UP', 'WARM_UP_REPLY']);
  assert.equal(w.alerts()[0].Answer, WORRY, 'the first version is kept with the alert');
});

test('a turn-in answer is checked before it is turned away', () => {
  const w = world({ STUDENT_WRITING_CHECK: 'all', TURN_IN_CODE_COURSES: 'all' });
  w.row(SAM, 'VDOE-SAM-1', 'file-1', [['STATUS', 'COMPLETE'], ['LAST_RESULT', 'NEEDS_REVISION']]);
  const res = plain(w.x.submitTurnInAnswer('VDOE-SAM-1', WORRY));
  assert.notEqual(res.ok, true, 'four words: turned away');
  assert.deepEqual(w.alerts().map((a) => [a.Kind, a.Ref, a.Answer]), [['TURN_IN', 'VDOE-SAM-1', WORRY]]);
});

test('a warm-up in a Doc: the student\'s answer and their reply, not the feedback, with the student found from the queue', () => {
  const w = world();
  w.warmUp('Q1', KIT); w.warmUp('Q2', KIT); w.warmUp('Q3', KIT);
  w.row(KIT, 'VDOE-KIT-1', 'file-k');
  const d = (answer, feedback, reply) => w.doc('── WARM-UP PROMPT ──\nWrite about bullying.\n── END PROMPT ──\n── YOUR RESPONSE ──\n' + answer +
    '\n── FEEDBACK ──\n' + feedback + '\n── END FEEDBACK ──\n' + reply).getId();
  w.x.evaluateWarmUpDoc_(d(WORRY, 'Good.', ''), 'Q1');
  w.x.evaluateWarmUpDoc_(d(FINE, 'You wrote: ' + WORRY, ''), 'Q2');
  w.x.evaluateWarmUpDoc_(d(FINE, 'Good.', WORRY2), 'Q3');
  assert.deepEqual(w.alerts().map((a) => [a.Kind, a.Ref, a.StudentEmail, a.TeacherEmail]),
    [['WARM_UP_DOC', 'Q1', KIT, TEACHER], ['WARM_UP_DOC', 'Q3', KIT, TEACHER]]);
});

// ── One alert per thing said ───────────────────────────────────────────────

test('the same words again add nothing, edits around them add nothing, and a new worrying sentence does', () => {
  const w = world();
  w.warmUp('Q1', SAM);
  [WORRY, '  ' + WORRY.toUpperCase(), FINE + ' ' + WORRY, WORRY + ' ' + WORRY2].forEach((t) => w.x.submitWarmUpAnswer('Q1', t));
  assert.equal(w.alerts().length, 2);
  assert.notEqual(w.alerts()[0].Mark, w.alerts()[1].Mark);
  w.who.student = KIT; w.warmUp('Q2', KIT);
  w.x.submitWarmUpAnswer('Q2', WORRY);
  assert.equal(w.alerts().length, 3, 'another student\'s is their own');
});

test('the words that matched are recorded nowhere but the answer: not in a column, not in the log', () => {
  const w = world({ STUDENT_WRITING_CHECK: 'all', STUDENT_WRITING_BACKUP_EMAIL: BACKUP });
  const f = doc(w, 'VDOE-SAM-1', FINE + ' ' + WORRY);
  w.x.submitMyWork(f, 'VDOE-SAM-1');
  w.cycle(5); w.cycle(61); w.x.openWritingAlerts();
  const kept = JSON.stringify(w.alerts()) + w.logs.join('\n') + JSON.stringify(w.sent);
  assert.doesNotMatch(kept, /hurt/i);
  const own = w.logs.filter((l) => /S96/.test(l)).join('\n');
  assert.match(own, /1 new alert|1 email/);
  assert.doesNotMatch(own + JSON.stringify(w.sent), /1234567|Madeup|VDOE-SAM/, 'no student in a log line or an email');
});

test('an answer that looks like a formula is kept as text, and a very long one is cut with a note', () => {
  const w = world();
  w.warmUp('Q1', SAM);
  w.x.submitWarmUpAnswer('Q1', '=HYPERLINK("x") ' + WORRY);
  assert.match(w.alerts()[0].Answer, /^'=HYPERLINK/);
  w.x.writingCheckItem_(null, w.x.getConfig_(), { kind: 'TURN_IN', ref: 'R', student: SAM, typed: true, text: WORRY + ' ' + 'y'.repeat(60000) });
  assert.ok(w.alerts()[1].Answer.length < 50000);
  assert.match(w.alerts()[1].Answer, /Cut here: the answer was longer/);
});

// ── A check that fails ─────────────────────────────────────────────────────

test('a check that can\'t run never touches the submission: it is counted, and not as a failed submission', () => {
  const w = world();
  w.warmUp('Q1', SAM);
  const add = w.ss.insertSheet;
  w.ss.insertSheet = (name) => { if (name === 'WritingAlerts') throw new Error('Service Spreadsheets failed'); return add.call(w.ss, name); };
  const res = plain(w.x.submitWarmUpAnswer('Q1', WORRY));
  assert.equal(res.ok, true);
  assert.equal(w.tb.getRange(2, 5).getValue(), WORRY, 'saved');
  assert.equal(w.ss.getSheetByName('SubmitFailures').getRange(2, 2).getValue(), 'WRITING_CHECK_FAILED');
  assert.doesNotMatch(w.logs.join('\n'), /hurt|1234567/);
  assert.match(plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).join('\n'), /1 check of student writing couldn't run in the last 24 hours/);
  const signal = JSON.stringify(plain(w.x._casSignalSubmitFailures_(new Date(w.clock.ms)) || null));
  assert.doesNotMatch(signal, /WRITING_CHECK/, 'the start brief counts failed submissions only');
});

// ── The second pass ────────────────────────────────────────────────────────

test('the second pass catches what the page\'s check missed, from the moment it is turned on, and doesn\'t repeat what it found', () => {
  const w = world();
  const at = (minutes) => new Date(w.clock.ms + minutes * MIN);
  w.warmUp('OLD', SAM, WORRY, at(-60)); // saved before the check was turned on
  assert.deepEqual(w.cycle(), { read: 0, found: 0, unread: 0, emails: 0, failed: 0 }, 'the first pass only starts the clock');
  w.warmUp('Q1', KIT, WORRY, at(1));
  w.warmUp('Q2', SAM, FINE, at(1));
  const log = w.ss.insertSheet('ReflectionLog'); log.appendRow(w.x.REFLECTION_LOG_HEADERS);
  log.appendRow([at(1), SAM, 'VDOE-SAM-1', 'f', 'EVIDENCE', 'E1', '', 'Q?', WORRY, '', '']);
  const tc = w.ss.insertSheet('TurnInChecks'); tc.appendRow(w.x.TURN_IN_CHECK_HEADERS);
  const c = new Array(w.x.TURN_IN_CHECK_HEADERS.length).fill(''), T = w.x.TCHK;
  c[T.SUBMITTED_AT] = at(2); c[T.GOOGLE_ID] = SAM; c[T.STUDENT_CONFIG_ID] = 'VDOE-SAM-1'; c[T.ANSWER] = WORRY;
  tc.appendRow(c);
  const f = doc(w, 'VDOE-SAM-2', FINE + ' ' + WORRY);
  w.queue.appendRow([at(2), SAM, f, 'VDOE-SAM-2', '', 'PENDING', '']);
  const res = w.cycle(5);
  assert.equal(res.found, 4);
  assert.equal(res.read, 5);
  assert.deepEqual(w.alerts().map((a) => [a.Kind, a.StudentEmail]).sort(),
    [['REFLECTION', SAM], ['TURN_IN', SAM], ['WARM_UP', KIT], ['WORK', SAM]]);
  assert.equal(w.cycle(5).read, 0, 'nothing new: nothing read again');
  assert.equal(w.alerts().length, 4);
});

test('the second pass knows what the page already alerted, for a Doc as for typed words', () => {
  const w = world();
  w.cycle();
  w.clock.ms += 2 * MIN;
  w.warmUp('Q1', SAM);
  w.x.submitWarmUpAnswer('Q1', FINE + ' ' + WORRY);
  const f = doc(w, 'VDOE-SAM-1', FINE + ' ' + WORRY);
  w.x.submitMyWork(f, 'VDOE-SAM-1');
  assert.equal(w.alerts().length, 2);
  const res = w.cycle(5);
  assert.deepEqual([res.read, res.found], [2, 0]);
  assert.equal(w.alerts().length, 2);
});

test('the second pass runs while the AI flows are paused; work it can\'t open is tried three times, then counted', () => {
  const w = world({ STUDENT_WRITING_CHECK: 'all', FLOW_2_PAUSED: 'all', FLOW_4_PAUSED: 'all' });
  w.cycle();
  w.queue.appendRow([new Date(w.clock.ms + MIN), SAM, 'no-such-file-1a2B3c4D5e6F7g', 'VDOE-SAM-1', '', 'PENDING', '']);
  w.warmUp('Q1', SAM, WORRY, new Date(w.clock.ms + 2 * MIN));
  assert.deepEqual([w.cycle(5).found, w.cycle(5).found], [0, 0]);
  const third = w.cycle(5);
  assert.deepEqual([third.unread, third.found, third.failed], [1, 1, 0], 'passed over, and what came after it is read');
  assert.equal(w.ss.getSheetByName('SubmitFailures').getLastRow(), 2);
  assert.doesNotMatch(w.logs.join('\n'), /no-such-file/, 'the log leaves out the file');
});

test('a second pass that fails doesn\'t hold up the emails, misses nothing, and is said after an hour', () => {
  const w = world();
  w.cycle();
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);         // found on the student's page
  w.warmUp('Q2', KIT, WORRY2, new Date(w.clock.ms + 2 * MIN));       // only the second pass can find this one
  const adminId = w.admin.getId();
  w.prop('ADMIN_SS_ID', 'no-such-sheet-1a2B3c4D5e6F7g8H');
  assert.throws(() => w.cycle(5), /^Error: The second pass over student writing failed: (?!.*no-such-sheet)/, 'the cycle still counts it, without the ID');
  assert.equal(w.sent.length, 1, 'the email went');
  assert.ok(w.alerts()[0].FirstEmailAt);
  const lines = () => plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).join('\n');
  assert.doesNotMatch(lines(), /second pass/, 'one failure is not news');
  assert.equal(w.cycle(1), null, 'tried again after five minutes, not every minute');
  // A run that only sends an email doesn't count as the pass working (64 would start its count of failures over).
  w.x.sendTestWritingAlert();
  assert.throws(() => w.cycle(1), /second pass/);
  assert.equal(w.sent.length, 2, 'and its email went');
  for (let i = 0; i < 12; i++) assert.throws(() => w.cycle(5));
  assert.match(lines(), /The second pass over student writing has failed for over an hour \(/);
  assert.doesNotMatch(lines() + w.logs.join('\n'), /no-such-sheet/);

  w.prop('ADMIN_SS_ID', adminId);
  assert.equal(w.cycle(5).found, 1, 'what was saved while it failed is read');
  assert.doesNotMatch(lines(), /second pass/);
});

test('an email that went but couldn\'t be recorded doesn\'t stop the next teacher\'s, and isn\'t sent every minute', () => {
  const w = world();
  w.row(KIT, 'VDOE-KIT-1', 'file-kit', [['TEACHER_EMAIL', 'other.teacher@ccpsnet.net']]);
  w.row(SAM, 'VDOE-SAM-1', 'file-sam');
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  w.who.student = KIT;
  w.warmUp('Q2', KIT); w.x.submitWarmUpAnswer('Q2', WORRY2);
  const sheet = w.ss.getSheetByName('WritingAlerts'), range = sheet.getRange.bind(sheet), col = w.x.WAL.FIRST_EMAIL_AT + 1;
  sheet.getRange = (r, c, ...n) => { const cell = range(r, c, ...n); if (r === 2 && c === col) cell.setValue = () => { throw new Error('Service Spreadsheets timed out'); }; return cell; };
  assert.equal(w.cycle().emails, 2);
  assert.ok(w.alerts()[1].FirstEmailAt);
  assert.equal(w.cycle(2).emails, 0, 'not before five minutes');
  assert.match(plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).join('\n'),
    /An alert email about student writing went, but that couldn't be recorded \(Service Spreadsheets timed out\), so it may come more than once\. It is tried/);
  sheet.getRange = range;
  assert.equal(w.cycle(3).emails, 1);
  assert.ok(w.alerts()[0].FirstEmailAt);
});

test('a write Sheets reports only later is still caught: the email isn\'t sent every minute', () => {
  const w = world();
  w.row(SAM, 'VDOE-SAM-1', 'file-sam');
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  const sheet = w.ss.getSheetByName('WritingAlerts'), range = sheet.getRange.bind(sheet), col = w.x.WAL.FIRST_EMAIL_AT + 1;
  const app = w.ledger.sandbox.SpreadsheetApp, flush = app.flush;
  let waiting = false;
  sheet.getRange = (r, c, ...n) => { const cell = range(r, c, ...n); if (r === 2 && c === col) cell.setValue = () => { waiting = true; }; return cell; };
  app.flush = () => { if (waiting) { waiting = false; throw new Error('Service Spreadsheets timed out'); } };
  assert.equal(w.cycle().emails, 1);
  [1, 1, 1].forEach((m) => assert.equal((w.cycle(m) || { emails: 0 }).emails, 0));
  sheet.getRange = range; app.flush = flush;
  assert.equal(w.cycle(3).emails, 1);
  assert.equal((w.cycle(5) || { emails: 0 }).emails, 0);
});

test('turned off and on again, the pass starts from then', () => {
  const w = world();
  w.cycle();
  w.prop('STUDENT_WRITING_CHECK', 'off');
  w.x.sendTestWritingAlert(); w.cycle(5); // something for the job to do while off
  w.warmUp('Q1', SAM, WORRY, new Date(w.clock.ms + MIN));
  w.clock.ms += 10 * MIN;
  w.prop('STUDENT_WRITING_CHECK', 'all');
  w.cycle(); w.cycle(5);
  assert.deepEqual(w.alerts().map((a) => a.Kind), ['TEST']);
});

// ── The emails ─────────────────────────────────────────────────────────────

test('the first email: to the teacher, a count and the dashboard\'s link, one for alerts found together', () => {
  const w = world();
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  assert.equal(w.cycle().emails, 1);
  assert.equal(w.sent[0].to, TEACHER);
  assert.equal(w.sent[0].subject, '[CAS] Student writing needs you now');
  assert.match(w.sent[0].body, /1 piece of writing is waiting at the top of the page/);
  assert.match(w.sent[0].body, /https:\/\/script\.google\.com\/macros\/s\/made-up\/exec/);
  assert.match(w.sent[0].body, /follow your school's procedure/);
  // Three more within five minutes: one email, five minutes after the last.
  [['Q2', KIT], ['Q3', KIT], ['Q4', KIT]].forEach(([q, who]) => { w.who.student = who; w.warmUp(q, who); w.x.submitWarmUpAnswer(q, WORRY2); });
  assert.equal(w.cycle(1), null);
  assert.equal(w.cycle(4).emails, 1);
  assert.match(w.sent[1].body, /3 pieces of writing are waiting/);
  assert.equal(w.sent.length, 2);
  assert.ok(w.alerts().every((a) => a.FirstEmailAt));
});

test('the second email goes an hour later to the teacher and the backup person, only when nobody opened it', () => {
  const w = world({ STUDENT_WRITING_CHECK: 'all', STUDENT_WRITING_BACKUP_EMAIL: BACKUP });
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  w.cycle();
  assert.match(w.sent[0].body, /backup@ccpsnet\.net is told too/);
  for (let i = 0; i < 11; i++) w.cycle(5);
  assert.equal(w.sent.length, 1, '55 minutes: not yet');
  w.cycle(5);
  assert.equal(w.sent[1].to, TEACHER + ',' + BACKUP);
  assert.equal(w.sent[1].subject, '[CAS] Student writing has not been opened');
  assert.match(w.sent[1].body, /someone who can open the Central Ledger/);
  w.cycle(120);
  assert.equal(w.sent.length, 2, 'once');

  const o = world({ STUDENT_WRITING_CHECK: 'all', STUDENT_WRITING_BACKUP_EMAIL: BACKUP });
  o.warmUp('Q1', SAM); o.x.submitWarmUpAnswer('Q1', WORRY);
  o.cycle(); o.x.openWritingAlerts();
  o.cycle(65);
  assert.equal(o.sent.length, 1, 'opened: the backup person isn\'t told');
});

test('outside a school day the second email waits for the next one to start', () => {
  const { x } = world();
  const at = (y, m, d, h) => new Date(y, m - 1, d, h).getTime();
  const due = (ms, t) => x._waSecondDueAt_(ms, t);
  assert.equal(due(at(2026, 11, 18, 10)), at(2026, 11, 18, 11), 'in the school day: an hour');
  assert.equal(due(at(2026, 11, 18, 15)), at(2026, 11, 18, 16));
  assert.equal(due(at(2026, 11, 18, 5)), at(2026, 11, 18, 7), 'before school: when it starts');
  assert.equal(due(at(2026, 11, 18, 21)), at(2026, 11, 19, 7), 'a weeknight: the next morning');
  assert.equal(due(at(2026, 11, 20, 18)), at(2026, 11, 23, 7), 'Friday evening: Monday');
  assert.equal(due(at(2026, 11, 21, 12)), at(2026, 11, 23, 7), 'Saturday: Monday');
  assert.equal(due(at(2027, 7, 6, 12)), at(2027, 7, 6, 13), 'the summer: an hour');
  assert.equal(due(at(2026, 11, 21, 12), true), at(2026, 11, 21, 12) + 5 * MIN, 'a test: five minutes, any day');
});

test('the backup person is a staff address, never a student or an outside one, and none is said', () => {
  const { x } = world();
  const b = (v) => plain(x.writingBackup_({ writingBackupEmail: v }));
  assert.deepEqual(b(BACKUP), { address: BACKUP, problem: '' });
  for (const bad of [SAM, 'someone@gmail.com', BACKUP + ',' + SAM, 'backup', '@ccpsnet.net']) {
    assert.equal(b(bad).address, '', bad);
    assert.match(b(bad).problem, /isn't one staff address/, bad);
  }
  assert.match(b('').problem, /no backup person is named/);
  const w = world({ STUDENT_WRITING_CHECK: 'all', STUDENT_WRITING_BACKUP_EMAIL: SAM });
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  w.cycle(); w.cycle(61);
  assert.deepEqual(w.sent.map((m) => m.to), [TEACHER, TEACHER]);
  assert.doesNotMatch(JSON.stringify(w.sent), /1234567/);
});

test('an email that fails isn\'t marked sent: it is tried every five minutes and said in the morning email', () => {
  const w = world();
  const send = w.ledger.sandbox.MailApp.sendEmail;
  w.ledger.sandbox.MailApp.sendEmail = () => { throw new Error('Service invoked too many times: https://example.invalid/x'); };
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  assert.equal(w.cycle().failed, 1);
  assert.equal(w.alerts()[0].FirstEmailAt, '');
  const lines = plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).join('\n');
  assert.match(lines, /couldn't be sent \(Service invoked too many times: <…>\)/);
  w.ledger.sandbox.MailApp.sendEmail = send;
  assert.equal(w.cycle(2).emails, 0, 'not before five minutes');
  assert.equal(w.cycle(3).emails, 1);
  assert.doesNotMatch(plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))).join('\n'), /couldn't be sent/);
});

// ── The teacher's list ─────────────────────────────────────────────────────

test('the page loads a count and a time only; Read now gives the student, the work and the words, and is recorded', () => {
  const w = world();
  w.warmUp('Q1', SAM); w.row(SAM, 'VDOE-SAM-1', 'file-1');
  w.x.submitWarmUpAnswer('Q1', WORRY);
  const f = doc(w, 'VDOE-SAM-2', FINE + ' ' + WORRY);
  w.x.submitMyWork(f, 'VDOE-SAM-2');
  const count = plain(w.x.getWritingAlertCount());
  assert.deepEqual(count, { success: true, count: 2, tests: 0, oldest: 'Wed Nov 18, 10:00 AM', watch: true });
  assert.equal(w.alerts()[0].OpenedAt, '');
  const list = plain(w.x.openWritingAlerts());
  assert.deepEqual(list.alerts.map((a) => [a.name, a.period, a.what, a.answer]),
    [['Sam Madeup', '3', 'Warm-up answer', WORRY], ['Sam Madeup', '3', 'Assignment: Lesson VDOE-SAM-2', '']]);
  assert.equal(list.alerts[0].workUrl, '');
  assert.ok(list.alerts[1].workUrl.includes(f));
  assert.deepEqual(list.outcomes.map((o) => o.label), ['Handed to a counselor or administrator', 'I acted on it myself', 'Not a concern']);
  assert.ok(w.alerts().every((a) => a.OpenedAt));
});

test('closing takes one of the three choices and nothing typed; a closed one leaves the list and stays in the tab', () => {
  const w = world();
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  const id = plain(w.x.openWritingAlerts()).alerts[0].id;
  assert.equal(w.x.closeWritingAlert(id, 'Sam is fine').success, false);
  assert.equal(w.x.closeWritingAlert(id, 'constructor').success, false);
  assert.equal(w.alerts()[0].Status, 'OPEN');
  const res = plain(w.x.closeWritingAlert(id, 'HANDED_ON'));
  assert.deepEqual([res.success, res.alerts.length, res.note], [true, 0, 'Closed: handed to a counselor or administrator.']);
  const [a] = w.alerts();
  assert.deepEqual([a.Status, a.Outcome, a.Answer], ['CLOSED', 'HANDED_ON', WORRY]);
  assert.ok(a.ClosedAt);
  assert.match(w.x.closeWritingAlert(id, 'ACTED').note, /already closed/);
  assert.equal(w.alerts()[0].Outcome, 'HANDED_ON', 'the first answer stands');
});

test('only the teacher it is addressed to: not another teacher, not a student', () => {
  const w = world();
  w.warmUp('Q1', SAM);
  w.row(SAM, 'VDOE-SAM-1', 'file-1', [['TEACHER_EMAIL', 'other@ccpsnet.net']]);
  w.x.submitWarmUpAnswer('Q1', WORRY);
  const id = w.alerts()[0].AlertID;
  assert.equal(w.alerts()[0].TeacherEmail, 'other@ccpsnet.net');
  assert.equal(w.x.getWritingAlertCount().count, 0);
  assert.equal(plain(w.x.openWritingAlerts()).alerts.length, 0);
  w.x.closeWritingAlert(id, 'ACTED');
  assert.equal(w.alerts()[0].Status, 'OPEN');
  w.who.teacher = SAM;
  for (const call of [() => w.x.getWritingAlertCount(), () => w.x.openWritingAlerts(), () => w.x.closeWritingAlert(id, 'ACTED'), () => w.x.sendTestWritingAlert()]) {
    assert.deepEqual(plain(call()), { success: false, error: 'Not authorized.' });
  }
  assert.equal(w.alerts().length, 1);
});

// ── The test alert ─────────────────────────────────────────────────────────

test('a test alert goes the whole way with the check off: TEST on every subject, no student in it, one at a time', () => {
  const w = world({ STUDENT_WRITING_BACKUP_EMAIL: BACKUP });
  const res = plain(w.x.sendTestWritingAlert());
  assert.deepEqual([res.count, res.tests, res.watch], [0, 1, true]);
  assert.match(w.x.sendTestWritingAlert().note, /already waiting/);
  assert.equal(w.alerts().length, 1);
  assert.equal(w.cycle(1).emails, 1);
  assert.equal(w.cycle(5).emails, 1);
  assert.deepEqual(w.sent.map((m) => [m.to, m.subject]), [[TEACHER, '[CAS] TEST: Student writing needs you now'],
    [TEACHER + ',' + BACKUP, '[CAS] TEST: Student writing has not been opened']]);
  w.sent.forEach((m) => assert.match(m.body, /^This is a test\. No student wrote anything, and no one is in danger\./));
  const [a] = plain(w.x.openWritingAlerts()).alerts;
  assert.deepEqual([a.name, a.what, a.test], ['Test alert', '', true]);
  assert.deepEqual(plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms))), ['A test alert is still open on your Teacher Dashboard: close it there.']);
  w.x.closeWritingAlert(a.id, 'NO_CONCERN');
  assert.equal(w.x.getWritingAlertCount().watch, false);
  assert.equal(w.cycle(10), null);
});

test('a real alert never shares a test\'s email, or waits behind one', () => {
  const w = world();
  w.x.sendTestWritingAlert(); w.cycle();
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  assert.equal(w.cycle(1).emails, 1);
  assert.equal(w.sent[1].subject, '[CAS] Student writing needs you now');
  assert.match(w.sent[1].body, /^Something a student wrote/);
  // Both due at once: two emails.
  const b = world();
  b.x.sendTestWritingAlert(); b.warmUp('Q1', SAM); b.x.submitWarmUpAnswer('Q1', WORRY);
  assert.equal(b.cycle().emails, 2);
  assert.deepEqual(b.sent.map((m) => m.subject).sort(), ['[CAS] Student writing needs you now', '[CAS] TEST: Student writing needs you now']);
  b.sent.forEach((m) => assert.match(m.body, /1 piece of writing is waiting/));
});

// ── The 6:15 email ─────────────────────────────────────────────────────────

test('the morning email opens with what is still open, then what keeps the check from working', () => {
  const w = world();
  w.warmUp('Q1', SAM); w.x.submitWarmUpAnswer('Q1', WORRY);
  w.cycle();
  const lines = () => plain(w.x.writingAlertLines_(w.ss, w.x.getConfig_(), new Date(w.clock.ms)));
  assert.match(lines()[0], /^1 piece of student writing that may mean someone is in danger is still open at the top of your Teacher Dashboard \(Nov 18\)\.$/);
  assert.match(lines()[1], /no backup person is named/);
  assert.equal(lines().length, 2);
  w.clock.ms += 2 * HOUR;
  assert.match(lines()[2], /second pass over student writing hasn't run for over an hour/);
  assert.doesNotMatch(lines().join(), /Madeup|1234567|hurt/);
});

// ── Who may read the tab ───────────────────────────────────────────────────

test('no other file names the WritingAlerts tab or its reader', () => {
  // 57b names it once, as the tab its count of a student's records must never include.
  const records = fs.readFileSync(S('57b_StudentRecords.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.equal((records.match(/WritingAlerts/g) || []).length, 1);
  assert.match(records, /const SR_NEVER_COUNTED = \["WritingAlerts"\];/);
  const own = /^(96|96b|96c|96d|57b)_/;
  const others = fs.readdirSync(path.join(ROOT, 'cas-ccps/scripts')).filter((f) => !own.test(f) && /\.(js|html)$/.test(f))
    .filter((f) => /WRITING_ALERTS_TAB|writingAlerts_\(|["']WritingAlerts["']/.test(fs.readFileSync(S(f), 'utf8')));
  assert.deepEqual(others, []);
});

// ── The panel ──────────────────────────────────────────────────────────────

function panel(on = false) {
  const src = fs.readFileSync(S('96e_WritingAlertPanel.html'), 'utf8').replace('<?!= checkOn ? "true" : "false" ?>', String(on));
  const js = src.slice(src.indexOf('<script>') + 8, src.lastIndexOf('</script>'));
  const els = {}, calls = [], timers = [], state = { picked: null, focus: '' };
  const el = (id) => (els[id] = els[id] || { id, hidden: false, innerHTML: '', textContent: '', disabled: false, setAttribute() {},
    focus() { state.focus = id; } });
  el('more-btn'); el('wa-read'); el('wa-name-0');
  const run = (h) => new Proxy({}, { get: (_, n) => n === 'withSuccessHandler' ? (f) => run({ ...h, ok: f })
    : n === 'withFailureHandler' ? (f) => run({ ...h, fail: f }) : (...args) => calls.push({ name: n, args, ...h }) });
  const document = { hidden: false, getElementById: (id) => els[id] || null, createElement: () => ({ setAttribute() {} }), addEventListener() {},
    querySelector: (sel) => (sel === 'header' ? { parentNode: { insertBefore(n) { els[n.id] = n; } } } : state.picked && { value: state.picked }) };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const ctx = { document, window: { confirm: () => true }, google: { script: { get run() { return run({}); } } }, setInterval: (f, ms) => timers.push({ f, ms }),
    esc, escNum: (n) => String(n), safeDocUrl: (u) => u };
  vm.createContext(ctx); vm.runInContext(js, ctx);
  return { ctx, els, calls, timers, state, document, last: (n) => calls.filter((c) => c.name === n).at(-1), html: () => (els['writing-alerts'] ? els['writing-alerts'].innerHTML : '') };
}
const NONE = { success: true, count: 0, tests: 0, oldest: '', watch: false };
const ONE = { success: true, count: 1, tests: 0, oldest: 'Wed Nov 18, 10:00 AM', watch: true };
const LIST = { ...ONE, outcomes: [{ key: 'HANDED_ON', label: 'Handed on' }], alerts: [{ id: 'WAL-1', test: false, name: 'Sam <b>Madeup', period: '3', what: 'Warm-up answer',
  foundAt: 'Wed', answer: '<img src=x> made up', workUrl: '', workType: 'doc', emails: 'Email to you: sent.' }] };

test('the panel: nothing when nothing waits, a failed load said only while the check is on, and no polling while off', () => {
  let p = panel(false);
  p.last('getWritingAlertCount').fail(new Error('network'));
  p.ctx.loadWritingAlerts();
  p.last('getWritingAlertCount').ok({ success: false, error: 'x' });
  assert.equal(p.els['writing-alerts'], undefined);
  p.timers[0].f();
  assert.equal(p.calls.length, 2, 'off: it doesn\'t keep asking');
  p = panel(true);
  p.last('getWritingAlertCount').fail(new Error('network'));
  assert.match(p.html(), /Couldn't load the alerts about student writing/);
  p.timers[0].f();
  assert.equal(p.calls.length, 2);
  p.last('getWritingAlertCount').ok(NONE);
  assert.equal(p.els['writing-alerts'].hidden, true);
});

test('the panel: a count with no name until Read now, then the words as text, and focus on the first one', () => {
  const p = panel(true);
  p.last('getWritingAlertCount').ok(ONE);
  assert.match(p.html(), /1 piece of student writing may mean someone is in danger/);
  assert.match(p.html(), /Check who can see your screen/);
  assert.equal(p.calls.length, 1, 'nothing opened by itself');
  p.ctx.openWritingList();
  p.last('openWritingAlerts').ok(LIST);
  assert.match(p.html(), /Sam &lt;b>Madeup/);
  assert.match(p.html(), /&lt;img src=x> made up/);
  assert.doesNotMatch(p.html(), /<img/);
  assert.equal(p.state.focus, 'wa-name-0');
  // A count that arrives while the list is open doesn't close it.
  p.ctx.loadWritingAlerts(); p.last('getWritingAlertCount').ok({ ...ONE, count: 2 });
  assert.match(p.html(), /made up/);
  const btn = { disabled: false, textContent: '', getAttribute: () => '0' };
  p.els['wa-msg'] = { textContent: '' };
  p.ctx.closeWritingItem(btn);
  assert.equal(p.els['wa-msg'].textContent, 'Choose what you did first.');
  p.state.picked = 'HANDED_ON';
  p.ctx.closeWritingItem(btn);
  assert.deepEqual(p.last('closeWritingAlert').args, ['WAL-1', 'HANDED_ON']);
  p.last('closeWritingAlert').ok({ ...NONE, alerts: [], outcomes: [], note: 'Closed: handed on.' });
  assert.match(p.html(), /Closed: handed on\./);
  assert.doesNotMatch(p.html(), /made up/);
});

test('the panel: a test alert is closed without being asked what was done', () => {
  const p = panel(false);
  p.last('getWritingAlertCount').ok({ ...NONE, tests: 1, oldest: 'Wed', watch: true });
  assert.match(p.html(), /A test alert is waiting/);
  p.ctx.openWritingList();
  p.last('openWritingAlerts').ok({ ...LIST, count: 0, tests: 1, alerts: [{ ...LIST.alerts[0], test: true, name: 'Test alert' }] });
  assert.doesNotMatch(p.html(), /What did you do/);
  p.ctx.closeWritingItem({ textContent: 'Close this test', getAttribute: () => '0' });
  assert.deepEqual(p.last('closeWritingAlert').args, ['WAL-1', 'NO_CONCERN']);
});

test('the panel is on the served page, with its More item', () => {
  const { x } = world({});
  const page = x.buildDashboardHtml_({ studentDashboardUrl: 'https://script.google.com/macros/s/made-up/exec' });
  assert.ok(page.indexOf('function loadWritingAlerts') > 0 && page.indexOf('function loadWritingAlerts') < page.indexOf('function renderTalkList'));
  assert.match(page, /const WA_ON = false;/);
  assert.match(x.buildDashboardHtml_({ writingCheck: 'all' }), /const WA_ON = true;/);
  assert.match(page, /id="writing-test-btn"[^>]*onclick="sendTestAlert\(\)"/);
});

// ── The student's page while the check is on ───────────────────────────────

test('the student\'s page sends a short answer only while the check is on, and never an empty one', () => {
  const html = fs.readFileSync(S('13_StudentDashboardPage.html'), 'utf8');
  assert.match(html, /if \(short && !\(r\.sendShort && r\.answers\.join\(""\)\.trim\(\)\)\) \{/);
  const js = fs.readFileSync(S('71b_TurnInStudent.js'), 'utf8');
  assert.match(js, /if \(countWords\(text\) < min && !\(text\.trim\(\) && btn\.getAttribute\("data-short"\)\)\) \{/);
});
