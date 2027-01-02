'use strict';
// Regression tests for 29_StudentContextAggregator.js's student-ID
// validation and its per-teacher redaction boundary (Finding 2 / "this
// month" test coverage). The redaction boundary matters most: the file's
// own "FIXED (FERPA leak)" comment above getAllStudentDocsForTeacher_
// records that this function used to return every student in the district
// to any authorized teacher — these tests pin that fix down permanently.
//
// Loaded together with 00_SharedConfig.js because _studentEmailDomain_()
// calls getConfig_() — both files are bound to the same GAS project
// (cas-ccps:central-ledger, see tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const SHARED_CONFIG_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00_SharedConfig.js');
// 00's per-project shares (structure audit 4.6): load with 00, as 00 held them.
const SHARED_CONFIG_PATH_PARTS = [path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00r_RunRecord.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00c_CentralLedgerShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00d_TeacherDashboardShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00e_StudentDashboardShared.js')];
const GUARD_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00b_ScriptOwnerGuard.js');
const AGGREGATOR_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '29_StudentContextAggregator.js');
const PARTS_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '68_LessonParts.js'); // workOpenings_

function load() {
  return loadGasFiles(
    [SHARED_CONFIG_PATH, ...SHARED_CONFIG_PATH_PARTS, AGGREGATOR_PATH],
    ['buildValidatedStudentRoster_', 'getAllStudentDocsForTeacher_', 'getStudentDocForViewer_', '_studentIdPattern_'],
  );
}

// Ledger row layout this file actually reads (see its own [1]/[4]/[8]
// index comments): [1]=GoogleID, [4]=StudentName, [8]=TeacherEmail.
// Only those three columns are populated here; everything else this test
// doesn't touch is left blank, matching the file's own tolerance for
// sparse rows (String(row[n] || "")).
function ledgerRow({ googleId, name, teacherEmail }) {
  const row = new Array(9).fill('');
  row[1] = googleId;
  row[4] = name;
  row[8] = teacherEmail;
  return row;
}

function setUpFixture(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', 'fake-admin-ss');

  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(9).fill('header'));
  ledger.appendRow(ledgerRow({ googleId: '1234567@ccpsnet.net', name: 'Alice', teacherEmail: 'teacherA@ccpsnet.net' }));
  ledger.appendRow(ledgerRow({ googleId: '2345678@ccpsnet.net', name: 'Bob', teacherEmail: 'teacherB@ccpsnet.net' }));
  // Malformed GoogleID (5 digits, not the required 7) — must never reach
  // the roster or any teacher's doc list, no matter whose class it's in.
  ledger.appendRow(ledgerRow({ googleId: '12345@ccpsnet.net', name: 'Malformed', teacherEmail: 'teacherA@ccpsnet.net' }));

  const registry = ss.insertSheet('StudentDocRegistry');
  registry.appendRow(['student_email', 'student_name', 'doc_id', 'doc_url', 'created_at', 'last_updated_at', 'last_run_had_content']);
  registry.appendRow(['1234567@ccpsnet.net', 'Alice', 'doc-alice', 'https://docs.google.com/document/d/doc-alice/edit', new Date(), '', '']);
  registry.appendRow(['2345678@ccpsnet.net', 'Bob', 'doc-bob', 'https://docs.google.com/document/d/doc-bob/edit', new Date(), '', '']);

  return { ss, ledger, registry };
}

// ── ID validation ────────────────────────────────────────────────────────

test('_studentIdPattern_: accepts exactly 7 digits @ the configured district domain', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);
  const pattern = exported._studentIdPattern_();
  assert.equal(pattern.test('1234567@ccpsnet.net'), true);
  assert.equal(pattern.test('123456@ccpsnet.net'), false);   // 6 digits
  assert.equal(pattern.test('12345678@ccpsnet.net'), false); // 8 digits
  assert.equal(pattern.test('1234567@gmail.com'), false);    // wrong domain
  assert.equal(pattern.test('notanumber@ccpsnet.net'), false);
});

// 2026-10-28: getConfig_() reads every Script Property. The pattern was
// rebuilt per Ledger row and per student, so a 92-student preview spent its
// whole time budget there; it is read once per execution now.
test('_studentIdPattern_: the config is read once, however many rows are checked', () => {
  const { exported, sandbox } = load();
  const { ledger } = setUpFixture(sandbox);
  for (let i = 0; i < 300; i++) ledger.appendRow(ledgerRow({ googleId: String(1000000 + i) + '@ccpsnet.net', name: 'S' + i, teacherEmail: 'teacherA@ccpsnet.net' }));
  const real = sandbox.getConfig_;
  let reads = 0;
  sandbox.getConfig_ = function () { reads++; return real.apply(this, arguments); };
  const roster = exported.buildValidatedStudentRoster_(ledger);
  assert.ok(roster.size >= 300);
  assert.equal(exported._studentIdPattern_().test('7654321@ccpsnet.net'), true);
  assert.ok(reads <= 1, 'getConfig_ was read ' + reads + ' times');
});

test('buildValidatedStudentRoster_: excludes malformed GoogleIDs, keeps valid ones', () => {
  const { exported, sandbox } = load();
  const { ledger } = setUpFixture(sandbox);

  const roster = exported.buildValidatedStudentRoster_(ledger);
  assert.equal(roster.size, 2);
  assert.equal(roster.get('1234567@ccpsnet.net'), 'Alice');
  assert.equal(roster.get('2345678@ccpsnet.net'), 'Bob');
  assert.equal(roster.has('12345@ccpsnet.net'), false);
});

// ── The redaction boundary — FERPA fix regression ───────────────────────────

test('getAllStudentDocsForTeacher_: a teacher sees only their own students, never another teacher\'s', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);

  const teacherAResults = exported.getAllStudentDocsForTeacher_('teacherA@ccpsnet.net');
  assert.equal(teacherAResults.length, 1);
  assert.equal(teacherAResults[0].email, '1234567@ccpsnet.net');

  const teacherBResults = exported.getAllStudentDocsForTeacher_('teacherB@ccpsnet.net');
  assert.equal(teacherBResults.length, 1);
  assert.equal(teacherBResults[0].email, '2345678@ccpsnet.net');
});

test('getAllStudentDocsForTeacher_: an unrecognized teacher email sees nobody, not everybody', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);

  assert.deepEqual(exported.getAllStudentDocsForTeacher_('stranger@ccpsnet.net'), []);
});

test('getAllStudentDocsForTeacher_: no teacher identity at all -> empty, never the full roster', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);

  assert.deepEqual(exported.getAllStudentDocsForTeacher_(''), []);
  assert.deepEqual(exported.getAllStudentDocsForTeacher_(undefined), []);
});

test('getStudentDocForViewer_: a student sees only their own doc info', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);

  const own = exported.getStudentDocForViewer_('2345678@ccpsnet.net');
  assert.equal(own.docId, 'doc-bob');
});

test('getStudentDocForViewer_: a viewer with no registry row gets null, never someone else\'s doc', () => {
  const { exported, sandbox } = load();
  setUpFixture(sandbox);

  assert.equal(exported.getStudentDocForViewer_('9999999@ccpsnet.net'), null);
});

// ── Text-box warm-ups and baseline answers (2026-10-24) ─────────────────────
// Every warm-up since 2026-10-19 is answered in the Student Dashboard's text
// box, which this record never read; baseline answers (41, D6) go under
// their own heading.

function loadWithWarmUps() {
  const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
  return loadGasFiles(
    [SHARED_CONFIG_PATH, ...SHARED_CONFIG_PATH_PARTS, path.join(CC, '24_WarmUpBridge.js'), path.join(CC, '41_WarmUpFlowBridge.js'), AGGREGATOR_PATH],
    ['getWeeklyTextBoxWarmUps_', 'mergeWarmUpMaps_', 'appendWeeklySection_', 'getWeeklyReflections_'],
    { Session: { getScriptTimeZone: () => 'America/New_York', getActiveUser: () => ({ getEmail: () => 'teacher@ccpsnet.net' }) } },
  );
}

function warmUpFixture(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('h'));
  const tb = ss.insertSheet('WarmUpTextBox');
  tb.appendRow(['queue_id', 'lesson_date', 'bridge_text', 'warmup_text', 'response_text', 'submitted_at', 'reply_text', 'replied_at']);
  const add = (id, email, date, archetype, question, answer, savedAt) => {
    const r = new Array(21).fill('');
    r[0] = id; r[4] = email; r[5] = date; r[8] = 'SCORED'; r[19] = archetype;
    wq.appendRow(r);
    tb.appendRow([id, date, '', question, answer, savedAt, '', '']);
  };
  const recent = new Date(Date.now() - 2 * 86400000);
  add('Q1', '1234567@CCPSNET.net', '2026-10-21', 'BASELINE 8175-14', 'How do you keep track of time?', 'I use a planner and my coach reminds me.', recent);
  add('Q2', '1234567@ccpsnet.net', '2026-10-22', 'PARADOX', 'Why pay $5 for water?', 'Because it is the only water there.', recent);
  add('Q3', '1234567@ccpsnet.net', '2026-10-01', 'BRIDGE', 'Old question', 'Old answer', new Date(Date.now() - 20 * 86400000));
  add('Q4', '2345678@ccpsnet.net', '2026-10-22', 'BASELINE 8175-3', 'Started alone?', '', recent); // blank: not shown
  return ss;
}

test('getWeeklyTextBoxWarmUps_: this week\'s answered text-box warm-ups, with the baseline skill named', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const ss = warmUpFixture(sandbox);
  const cfg = { tabs: { warmUpQueue: 'WarmUpQueue', warmUpTextBox: 'WarmUpTextBox' } };
  const map = exported.getWeeklyTextBoxWarmUps_(ss, cfg, new Date(Date.now() - 7 * 86400000));
  const mine = map.get('1234567@ccpsnet.net');
  assert.equal(mine.length, 2, 'the 20-day-old one is outside the week');
  assert.deepEqual(mine.map((w) => w.baseline), ['Manage time and resources', '']);
  assert.equal(mine[0].question, 'How do you keep track of time?');
  assert.equal(map.has('2345678@ccpsnet.net'), false, 'a blank answer is not shown');

  const merged = exported.mergeWarmUpMaps_(new Map([['1234567@ccpsnet.net', []]]), map);
  assert.equal(merged.get('1234567@ccpsnet.net').length, 2, 'matched to the roster\'s spelling');
});

test('appendWeeklySection_: baseline answers go under "How you work", lesson ones under "Your warm-ups"', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const doc = sandbox.DocumentApp.create('Student Context');
  const now = new Date();
  exported.appendWeeklySection_(doc.getId(), now, [], [
    { lessonUnitId: 'Warm-up for 2026-10-21', response: 'I use a planner.', timestamp: now, question: 'How do you keep track?', baseline: 'Manage time and resources' },
    { lessonUnitId: 'Warm-up for 2026-10-22', response: 'Only water there.', timestamp: now, question: 'Why pay $5?', baseline: '' },
  ]);
  const text = sandbox.DocumentApp.openById(doc.getId()).getBody().getText();
  const how = text.indexOf('How you work (baseline warm-ups)');
  const refl = text.indexOf('Your warm-ups');
  assert.ok(how !== -1 && refl > how);
  assert.ok(text.indexOf('Manage time and resources') > how && text.indexOf('Manage time and resources') < refl);
  assert.ok(text.indexOf('Asked: How do you keep track?') !== -1 && text.indexOf('I use a planner.') !== -1);
  assert.ok(text.indexOf('Only water there.') > refl);
});

// ── The process reflections (2026-11-01, dead-ends audit #4) ───────────────
// 13 writes each Submit's answers to ReflectionLog; the student work plan
// has the teacher reading them in Student Context, which never showed them.

test('getWeeklyReflections_: this week\'s answers by student, oldest first; blank, old and malformed rows left out', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const rl = ss.insertSheet('ReflectionLog');
  rl.appendRow(['SubmittedAt', 'GoogleID', 'ConfigID', 'StudentFileID', 'Kind', 'FrameID', 'CompetencyID', 'Question', 'Answer']);
  const day = (n) => new Date(Date.now() - n * 86400000);
  rl.appendRow([day(1), '1234567@CCPSNET.net', 'CFG1', 'f1', 'APPROACH', 'A1', '', 'What did you do first?', 'I read the case study first.']);
  rl.appendRow([day(2), '1234567@ccpsnet.net', 'CFG1', 'f1', 'EVIDENCE', 'E1', '8177-83', 'Where do you show this?', 'In my second paragraph.']);
  rl.appendRow([day(20), '1234567@ccpsnet.net', 'CFG0', 'f0', 'CHOICE', 'C1', '', 'Hardest choice?', 'Too old to show.']);
  rl.appendRow([day(1), '2345678@ccpsnet.net', 'CFG1', 'f2', 'APPROACH', 'A2', '', 'What did you cut?', '   ']);
  rl.appendRow([day(1), '12345@ccpsnet.net', 'CFG1', 'f3', 'APPROACH', 'A2', '', 'What did you cut?', 'Malformed ID.']);
  const map = exported.getWeeklyReflections_(ss, { tabs: { reflectionLog: 'ReflectionLog' } }, day(7));
  assert.deepEqual([...map.keys()], ['1234567@ccpsnet.net']);
  assert.deepEqual(map.get('1234567@ccpsnet.net').map((r) => r.response),
    ['In my second paragraph.', 'I read the case study first.']);
  assert.equal(exported.getWeeklyReflections_(sandbox.SpreadsheetApp.create('Empty'), { tabs: {} }, day(7)).size, 0,
    'no ReflectionLog tab yet: nothing, and no error');
});

test('appendWeeklySection_: reflections go under "What you said when you submitted", one block per Submit, named by course', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const doc = sandbox.DocumentApp.create('Student Context');
  const t1 = new Date(Date.now() - 86400000);
  const t2 = new Date();
  exported.appendWeeklySection_(doc.getId(), t2,
    [{ courseName: 'Marketing', configId: 'CFG1', status: 'Submitted', timestamp: t1 }], [],
    [
      { timestamp: t1, configId: 'CFG1', kind: 'EVIDENCE', competencyId: '8177-83', question: 'Where do you show this?', response: 'In my second paragraph.' },
      { timestamp: t1, configId: 'CFG1', kind: 'APPROACH', competencyId: '', question: 'What did you do first?', response: 'I read the case first.' },
      { timestamp: t2, configId: 'CFG9', kind: 'FEEDBACK', competencyId: '', question: 'What are you changing?', response: 'My conclusion.' },
    ]);
  const paras = sandbox.DocumentApp.openById(doc.getId()).getBody().getText().split('\n');
  const at = paras.indexOf('What you said when you submitted');
  assert.ok(at !== -1);
  const after = paras.slice(at + 1).filter(Boolean);
  assert.equal(after.filter((p) => p.startsWith('Marketing  ·  ')).length, 1, 'one header for the two answers of one Submit');
  assert.equal(after.filter((p) => p.startsWith('Assignment  ·  ')).length, 1, 'a part with no Ledger row this week is still shown');
  assert.ok(after.includes('Asked: Where do you show this?') && after.includes('In my second paragraph.'));
  assert.ok(after.includes('Asked (about the feedback): What are you changing?'));
});

test('a run writes a week for a student whose only news is a reflection', () => {
  const { exported, sandbox } = loadRun();
  const ss = runFixture(sandbox);
  exported.setupStudentContextDocs();
  const rl = ss.insertSheet('ReflectionLog');
  rl.appendRow(['SubmittedAt', 'GoogleID', 'ConfigID', 'StudentFileID', 'Kind', 'FrameID', 'CompetencyID', 'Question', 'Answer']);
  rl.appendRow([new sandbox.Date(Date.now() - 3600000), '2345678@ccpsnet.net', 'CFG1', 'f2', 'APPROACH', 'A1', '', 'What did you do first?', 'I made an outline.']);
  const run = exported.buildStudentContextDocsNow();
  assert.equal(run.created, 1);
  assert.equal(run.noContent, 1);
  const reg = ss.getSheetByName('StudentDocRegistry').getDataRange().getValues();
  const text = sandbox.DocumentApp.openById(reg[1][2]).getBody().getText();
  assert.ok(text.includes('What you said when you submitted') && text.includes('I made an outline.'));
  assert.equal(exported.buildStudentContextDocsNow().updated, 0, 'not written twice');
});

// 2026-10-28: each week's heading gets a bookmark, the dashboards' link
// straight to that week; addContextWeekBookmarks() adds one to older weeks.
test('appendWeeklySection_: the week heading is bookmarked', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const doc = sandbox.DocumentApp.create('Student Context');
  exported.appendWeeklySection_(doc.getId(), new Date(2026, 9, 26), [], []);
  const marks = doc.getBookmarks();
  assert.equal(marks.length, 1);
  assert.equal(marks[0].getPosition().element.getText(), 'Week of Oct 20 – 26, 2026', 'the seven days up to the run');
});

test('addContextWeekBookmarks: bookmarks each older week once; a re-run adds nothing', () => {
  const { exported, sandbox } = loadGasFiles([SHARED_CONFIG_PATH, ...SHARED_CONFIG_PATH_PARTS, GUARD_PATH, AGGREGATOR_PATH], ['addContextWeekBookmarks']);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const doc = sandbox.DocumentApp.create('Context');
  const body = doc.getBody();
  body.appendParagraph('STUDENT CONTEXT RECORD').setHeading('HEADING1');
  const w1 = body.appendParagraph('Week of October 19, 2026').setHeading('HEADING2');
  body.appendParagraph('Completed Assignments').setHeading('HEADING3');
  const w2 = body.appendParagraph('Week of October 26, 2026').setHeading('HEADING2');
  doc.addBookmark(doc.newPosition(w2, 0));
  const reg = ss.insertSheet('StudentDocRegistry');
  reg.appendRow(['student_email', 'student_name', 'doc_id', 'doc_url', 'created_at', 'last_updated_at', 'last_run_had_content']);
  reg.appendRow(['1234567@ccpsnet.net', 'A', doc.getId(), 'u', new Date(), '', '']);
  reg.appendRow(['2345678@ccpsnet.net', 'B', 'missing-doc', 'u', new Date(), '', '']);
  const out = exported.addContextWeekBookmarks();
  assert.deepEqual({ docs: out.docs, added: out.added, failed: out.failed }, { docs: 1, added: 1, failed: 1 });
  assert.deepEqual(doc.getBookmarks().map((b) => b.getPosition().element), [w2, w1]);
  assert.equal(exported.addContextWeekBookmarks().added, 0);
});

// ── The Run-menu entry points (2026-10-27) ──────────────────────────────────
// The installer and tab creator end in "_", hidden from the editor's Run
// dropdown, so the weekly trigger was never installed and no doc existed.

function loadRun() {
  return loadGasFiles(
    [SHARED_CONFIG_PATH, ...SHARED_CONFIG_PATH_PARTS, GUARD_PATH, AGGREGATOR_PATH, PARTS_PATH],
    ['setupStudentContextDocs', 'previewStudentContextDocs', 'buildStudentContextDocsNow', 'runWeeklyStudentAggregation_'],
    { Session: { getScriptTimeZone: () => 'America/New_York', getActiveUser: () => ({ getEmail: () => 'teacher@ccpsnet.net' }) } },
  );
}

function runFixture(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(9).fill('header'));
  ledger.appendRow(ledgerRow({ googleId: '1234567@ccpsnet.net', name: 'Alice', teacherEmail: 'teacher@ccpsnet.net' }));
  ledger.appendRow(ledgerRow({ googleId: '2345678@ccpsnet.net', name: 'Bob', teacherEmail: 'teacher@ccpsnet.net' }));
  return ss;
}

test('setupStudentContextDocs: makes both tabs and the weekly trigger, once', () => {
  const { exported, sandbox } = loadRun();
  const ss = runFixture(sandbox);
  assert.equal(exported.setupStudentContextDocs().triggerInstalled, true);
  exported.setupStudentContextDocs();
  assert.ok(ss.getSheetByName('StudentDocRegistry') && ss.getSheetByName('WarmUpResponses'));
  const handlers = sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction());
  assert.deepEqual(handlers, ['runWeeklyStudentAggregation_']);
});

test('preview changes nothing; a run makes a doc only for a student with something this week; a re-run adds nothing', () => {
  const { exported, sandbox } = loadRun();
  const ss = runFixture(sandbox);
  assert.match(exported.previewStudentContextDocs().error, /setupStudentContextDocs/);
  exported.setupStudentContextDocs();
  const wur = ss.getSheetByName('WarmUpResponses');
  wur.appendRow([new sandbox.Date(Date.now() - 86400000), '1234567', 'L07', 'I would ask my manager first.']);

  const preview = exported.previewStudentContextDocs();
  assert.equal(preview.dryRun, true);
  assert.equal(preview.created, 1);
  assert.equal(preview.noContent, 1);
  assert.equal(ss.getSheetByName('StudentDocRegistry').getLastRow(), 1, 'preview made no doc');

  const run = exported.buildStudentContextDocsNow();
  assert.equal(run.created, 1);
  const reg = ss.getSheetByName('StudentDocRegistry').getDataRange().getValues();
  assert.equal(reg.length, 2);
  assert.equal(reg[1][0], '1234567@ccpsnet.net');

  const again = exported.buildStudentContextDocsNow();
  assert.equal(again.created + again.updated, 0, 'nothing new since the last section, so no second week');

  wur.appendRow([new sandbox.Date(Date.now() + 1000), '1234567', 'L08', 'A newer answer.']);
  assert.equal(exported.buildStudentContextDocsNow().updated, 1, 'only what is new');
});

// Work made ahead of its lesson, and a lesson's locked parts, have a Ledger
// row the student can't open yet. The week listed them as "Ask your teacher",
// linked to a doc not shared with the student.
test('a week lists what the student can open or turned in, never work made ahead, a locked part or a doc that is gone', () => {
  const { exported, sandbox } = loadRun();
  const ss = runFixture(sandbox);
  exported.setupStudentContextDocs();
  const ledger = ss.getSheetByName('Ledger');
  const ago = (days) => new sandbox.Date(Date.now() - days * 86400000);
  const add = (googleId, course, status, submitted, result) => {
    const row = new Array(28).fill('');
    Object.assign(row, { 0: ago(2), 1: googleId, 2: 'W-' + course, 4: 'S', 8: 'teacher@ccpsnet.net', 10: course, 12: status,
      13: submitted || '', 17: 'https://docs.google.com/document/d/x/edit', 24: result || '' });
    ledger.appendRow(row);
    return ledger.getLastRow();
  };
  const ALICE = '1234567@ccpsnet.net', BOB = '2345678@ccpsnet.net';
  add(ALICE, 'Open Lesson', 'ACTIVE');
  const ahead = add(ALICE, 'Later Lesson', 'SCHEDULED');
  add(ALICE, 'Big Lesson — Part 1: Start', 'COMPLETE', ago(1), 'PASSED');
  add(ALICE, 'Big Lesson — Part 2: Finish', 'SCHEDULED');
  add(ALICE, 'Duplicate Lesson', 'ARCHIVED');
  add(ALICE, 'Archived Later', 'ARCHIVED', ago(1), 'PASSED');
  add(BOB, 'Later Lesson', 'SCHEDULED'); // nothing else this week

  const preview = exported.previewStudentContextDocs();
  assert.deepEqual([preview.created, preview.noContent], [1, 1]);
  const run = exported.buildStudentContextDocsNow();
  assert.deepEqual([run.created, run.noContent, run.failed], [1, 1, 0], 'no doc and no week for work Bob can\'t open');

  const reg = ss.getSheetByName('StudentDocRegistry').getDataRange().getValues();
  assert.deepEqual(reg.slice(1).map((r) => r[0]), [ALICE]);
  const said = () => sandbox.DocumentApp.openById(reg[1][2]).getBody().paragraphs.map((p) => p.text).join('\n');
  assert.match(said(), /^Open Lesson — Not started$/m);
  assert.match(said(), /^Part 1: Start — Passed ✓/m);
  assert.match(said(), /^Archived Later — /m, 'work turned in stays in the record');
  assert.doesNotMatch(said(), /Later Lesson|Part 2|Duplicate Lesson/);

  // Opened since, and turned in: the next week has it.
  ledger.getRange(ahead, 13).setValue('COMPLETE');
  ledger.getRange(ahead, 14).setValue(new sandbox.Date(Date.now() + 1000));
  ledger.getRange(ahead, 25).setValue('NEEDS_REVISION');
  assert.equal(exported.buildStudentContextDocsNow().updated, 1);
  assert.match(said(), /^Later Lesson — Revise/m);
});

test('work that opens after a week was written is in the next one, started or not, and only once', () => {
  const { exported, sandbox } = loadRun();
  const ss = runFixture(sandbox), ledger = ss.getSheetByName('Ledger');
  exported.setupStudentContextDocs();
  const ago = (days) => new sandbox.Date(Date.now() - days * 86400000);
  const sa = ss.insertSheet('StudentAssignments');
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  const add = (id, course, made) => {
    const row = new Array(28).fill('');
    Object.assign(row, { 0: ago(made), 1: '1234567@ccpsnet.net', 2: id, 4: 'S', 8: 'teacher@ccpsnet.net', 10: course, 12: 'ACTIVE' });
    ledger.appendRow(row);
    sa.appendRow([id, '1234567@ccpsnet.net', 'CAS-' + id, ago(made)]);
  };
  // The last week was written three days ago. Made before that:
  add('LISTED', 'Listed Lesson', 5);     // open then
  add('LESSON', 'Released Lesson', 4);   // released two days ago
  add('PART', 'Big Lesson — Part 2: Finish', 30); // unlocked yesterday, made a month ago
  add('OLD', 'Older Lesson', 20);        // released two weeks ago
  const log = ss.insertSheet('RolloutLog');
  log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
  log.appendRow([ago(2), 'APPLY', '8175', 'CAS-LESSON', 'RELEASE', 30, 'shared and opened']);
  log.appendRow([ago(14), 'APPLY', '8175', 'CAS-OLD', 'RELEASE', 30, 'shared and opened']);
  const unlocks = ss.insertSheet('PartUnlocks');
  unlocks.appendRow(['UnlockedAt', 'StudentConfigID', 'PartConfigID', 'By']);
  unlocks.appendRow([ago(1), 'PART', 'CAS-PART', 'TEACHER']);
  const doc = sandbox.DocumentApp.create('Student Context');
  ss.getSheetByName('StudentDocRegistry').appendRow(['1234567@ccpsnet.net', 'S', doc.getId(), 'u', ago(10), ago(3), 'TRUE']);

  assert.equal(exported.buildStudentContextDocsNow().updated, 1);
  const said = doc.getBody().paragraphs.map((p) => p.text).join('\n');
  assert.match(said, /^Released Lesson — Not started$/m);
  assert.match(said, /^Part 2: Finish — Not started$/m);
  assert.doesNotMatch(said, /Listed Lesson|Older Lesson/);
  assert.equal(exported.buildStudentContextDocsNow().updated, 0, 'once');
});

// 2026-11-19, the operator: My Context was hard to read. A week now says what
// the card says (Passed ✓, Revise, Turned in), a day without a time, a
// lesson's parts nested under it, and the days it covers.
test('appendWeeklySection_: student words, days without times, parts nested under their lesson, the week\'s days', () => {
  const { exported, sandbox } = loadWithWarmUps();
  const doc = sandbox.DocumentApp.create('Student Context');
  const t = (d, h) => new Date(2026, 10, d, h || 12, 10);
  exported.appendWeeklySection_(doc.getId(), t(19), [
    { courseName: 'L01 EVOLUTION OF MARKETING (FROM TRADE TO TIKTOK)', configId: 'A', status: 'COMPLETE', lastResult: 'PASSED',
      lastEval: t(11), studentFileURL: 'https://docs.google.com/document/d/a/edit' },
    { courseName: 'The Venue Buyer\u2019s Product Pitch — Part 2: The Why', configId: 'B2', status: 'COMPLETE',
      lastResult: 'NEEDS_REVISION', lastEval: t(17), studentFileURL: 'https://docs.google.com/document/d/b2/edit' },
    { courseName: 'Some Essay', configId: 'C', status: 'COMPLIANT', lastResult: 'PASSED', lastEval: t(13) },
    { courseName: 'The Venue Buyer\u2019s Product Pitch — Part 1: The Product', configId: 'B1', status: 'COMPLETE',
      lastResult: 'PASSED', lastEval: t(12) },
    { courseName: 'New Lesson', configId: 'D', status: 'ACTIVE', lastResult: '', lastEval: null },
  ], [], [], t(12, 0));
  const kids = sandbox.DocumentApp.openById(doc.getId()).getBody().paragraphs.filter((p) => p.text);
  const texts = kids.map((p) => p.text);
  assert.equal(texts[0], 'Week of Nov 12 – 19, 2026');
  assert.equal(texts[1], 'Your assignments');
  assert.deepEqual(texts.slice(2, 8), [
    'L01 Evolution of Marketing (From Trade to TikTok) — Passed ✓ · checked Nov 11',
    'The Venue Buyer\u2019s Product Pitch',
    'Part 1: The Product — Passed ✓ · checked Nov 12',
    'Part 2: The Why — Revise · checked Nov 17',
    'Some Essay — Done ✓ · checked Nov 13',
    'New Lesson — Not started',
  ]);
  const at = (text) => kids.find((p) => p.text === text);
  assert.equal(at('The Venue Buyer\u2019s Product Pitch').getType(), 'LIST_ITEM');
  assert.equal(at('Part 2: The Why — Revise · checked Nov 17').getNestingLevel(), 1, 'a part sits under its lesson');
  assert.equal(at('Some Essay — Done ✓ · checked Nov 13').getNestingLevel(), 0);
  assert.doesNotMatch(texts.join('\n'), /COMPLETE|COMPLIANT|ACTIVE|\d:\d\d|PM|AM/, 'no system words, no times');
});
