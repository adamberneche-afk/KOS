'use strict';
// Regression tests for _recheckExtraCredit_() in 25_WarmUpWriter.js.
//
// FIXES A REAL BUG: runWarmUpEvaluation()'s main loop only ever examines a
// WarmUpRegistry row on the one night lesson_date === yesterday. The async
// Studio Flow (studio-steps/FinalizeWarmUpScoreStep.gs) writes feedback
// into the doc and total_score into the row LATER — after that window has
// already closed. So evaluateWarmUpDoc_()'s FEEDBACK_END_MARKER scan could
// never actually find a student's extra-credit reply, and extra_credit
// could never become 1. This sweep re-scans already-finalized rows within
// a bounded window to actually catch it.
//
// Loaded together with 22_LessonContextHandler.js (_normalizeLessonDateCell_)
// and 23_StudentProfileManager.js (localYmd_ (00)) — both bound to the same
// cas-ccps:central-ledger GAS project 25_WarmUpWriter.js is (see
// tools/gas-lint/project-map.json), matching warmup-bridge.test.js's own
// loading rationale.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, makeDriveAdvancedMock } = require('../harness/gas-sandbox');

const SCRIPTS = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const PATHS = [
  path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'), path.join(SCRIPTS, '80_WarmUpPoints.js'),
  path.join(SCRIPTS, '22_LessonContextHandler.js'),
  path.join(SCRIPTS, '23_StudentProfileManager.js'),
  path.join(SCRIPTS, '04_Form2_TurnInGate.js'), // _lockDocAfterSubmission_
  path.join(SCRIPTS, '02_Form1_IntakeAndWorkspaceGenerator.js'), // shareWithoutEmail_, lowerFileRole_
  path.join(SCRIPTS, '25_WarmUpWriter.js'), path.join(SCRIPTS, '00s_SafetyWords.js'), path.join(SCRIPTS, '96_WritingAlerts.js'), path.join(SCRIPTS, '96b_WritingCheck.js'),
];
const EXPORTS = [
  'runWarmUpEvaluation', 'writeFeedbackToDoc_', 'evaluateWarmUpDoc_',
  'WQ', 'WQ', 'WQ', 'WQ', 'WQ_BASE_WIDTH',
  'WR_WARMUP_ID', 'WR_QUEUE_ID', 'WR_LESSON_ID', 'WR_LESSON_DATE', 'WR_STUDENT_EMAIL',
  'WR_STUDENT_NAME', 'WR_TEACHER_EMAIL', 'WR_DOC_ID', 'WR_DOC_URL', 'WR_GENERATED_AT',
  'WR_TOTAL_SCORE', 'WR_EXTRA_CREDIT', 'WR_TERM', 'WR_EXTRA_CREDIT_CHECKED', 'WR_COL_COUNT',
];

function load() {
  return loadGasFiles(PATHS, EXPORTS, { Drive: makeDriveAdvancedMock() });
}

function setUpFixture(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('M2_ENABLED', 'true');
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  props.setProperty('TEACHER_NAME', 'Ms. Smith');

  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));

  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow([
    'warmup_id', 'queue_id', 'lesson_id', 'lesson_date', 'student_email',
    'student_name', 'teacher_email', 'doc_id', 'doc_url', 'generated_at',
    'total_score', 'extra_credit', 'term', 'extra_credit_checked',
  ]);

  return { ss, wq, wr };
}

function daysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const pad = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function makeQueueRow(exported, { queueId, totalScore = 6, extraCredit = 0 }) {
  const row = new Array(exported.WQ_BASE_WIDTH).fill('');
  row[exported.WQ.QUEUE_ID] = queueId;
  row[exported.WQ.STATUS] = 'SCORED';
  row[exported.WQ.TOTAL_SCORE] = totalScore;
  row[exported.WQ.EXTRA_CREDIT] = extraCredit;
  return row;
}

function makeRegistryRow(exported, { queueId, docId, lessonDate, totalScore = 6, extraCreditChecked = '' }) {
  const row = new Array(exported.WR_COL_COUNT).fill('');
  row[exported.WR_QUEUE_ID] = queueId;
  row[exported.WR_LESSON_DATE] = lessonDate;
  row[exported.WR_TEACHER_EMAIL] = 'teacher@ccpsnet.net';
  row[exported.WR_DOC_ID] = docId;
  row[exported.WR_TOTAL_SCORE] = totalScore;
  row[exported.WR_EXTRA_CREDIT] = 0;
  row[exported.WR_EXTRA_CREDIT_CHECKED] = extraCreditChecked;
  return row;
}

// Same marker strings 25_WarmUpWriter.js's own constants use.
function scoredDocWithReply(sandbox, replyWords) {
  const doc = sandbox.DocumentApp.create('Warm-Up Doc');
  doc.getBody().appendParagraph(
    '── WARM-UP PROMPT ──\nprompt text\n── END PROMPT ──\n\n' +
    '── YOUR RESPONSE ──\nA real warm-up response with enough words.\n\n' +
    '── FEEDBACK ──\nGreat job on this.\n\nWord count: 8 words\n── END FEEDBACK ──\n' +
    (replyWords || '')
  );
  return doc.getId();
}

test('a reply written after feedback is credited on a later night\'s run', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);

  const docId = scoredDocWithReply(sandbox, 'This is a genuine extra credit reply with plenty of words in it.');
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-1', totalScore: 6 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-1', docId, lessonDate: daysAgoStr(3), totalScore: 6 }));

  exported.runWarmUpEvaluation();

  const wrRow = fx.wr.getRange(2, 1, 1, exported.WR_COL_COUNT).getValues()[0];
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT], 1, 'extra_credit must be set once a real reply is found');
  assert.equal(wrRow[exported.WR_TOTAL_SCORE], 7, 'total_score must be incremented by 1');
  assert.ok(wrRow[exported.WR_EXTRA_CREDIT_CHECKED], 'extra_credit_checked must be stamped once credited');

  const wqRow = fx.wq.getRange(2, 1, 1, exported.WQ_BASE_WIDTH).getValues()[0];
  assert.equal(wqRow[exported.WQ.EXTRA_CREDIT], 1, 'WarmUpQueue mirror must also be updated');
  assert.equal(wqRow[exported.WQ.TOTAL_SCORE], 7);
});

test('this sweep runs even on a quiet night with nothing new to evaluate', () => {
  // Regression guard for a bug introduced and caught while building this
  // very fix: runWarmUpEvaluation() returns early when toEvaluate is
  // empty (no lessons from exactly "yesterday") — the recheck sweep must
  // not be gated behind that early return, or it would never run on any
  // night without a fresh lesson.
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);

  const docId = scoredDocWithReply(sandbox, 'This reply has more than ten words in it, easily.');
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-2', totalScore: 5 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-2', docId, lessonDate: daysAgoStr(2), totalScore: 5 }));
  // No row for "yesterday" exists at all — toEvaluate will be empty.

  exported.runWarmUpEvaluation();

  const wrRow = fx.wr.getRange(2, 1, 1, exported.WR_COL_COUNT).getValues()[0];
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT], 1, 'the sweep must still run and credit this row');
});

test('a row still within the recheck window with no reply yet is left unstamped', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);

  const docId = scoredDocWithReply(sandbox, ''); // no reply after feedback yet
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-3', totalScore: 4 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-3', docId, lessonDate: daysAgoStr(2), totalScore: 4 }));

  exported.runWarmUpEvaluation();

  const wrRow = fx.wr.getRange(2, 1, 1, exported.WR_COL_COUNT).getValues()[0];
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT], 0);
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT_CHECKED], '', 'unstamped so a later run checks again');
  assert.equal(wrRow[exported.WR_TOTAL_SCORE], 4, 'score must not change without a real reply');
});

test('a row past the recheck window with no reply is stamped done, not credited (termination)', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);

  const docId = scoredDocWithReply(sandbox, ''); // still no reply
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-4', totalScore: 3 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-4', docId, lessonDate: daysAgoStr(10), totalScore: 3 }));

  exported.runWarmUpEvaluation();

  const wrRow = fx.wr.getRange(2, 1, 1, exported.WR_COL_COUNT).getValues()[0];
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT], 0);
  assert.ok(wrRow[exported.WR_EXTRA_CREDIT_CHECKED], 'must be stamped so the sweep stops re-scanning this row');
  assert.equal(wrRow[exported.WR_TOTAL_SCORE], 3);
});

test('a warm-up scored 0 still earns the extra point; the 0 of one with no answer doesn\'t, and its Doc isn\'t opened', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox), reply = 'This is a genuine extra credit reply with plenty of words in it.';
  const zero = scoredDocWithReply(sandbox, reply), blank = scoredDocWithReply(sandbox, reply);
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-0', totalScore: 0 }));
  const incomplete = makeQueueRow(exported, { queueId: 'WUQ-B', totalScore: 0 });
  incomplete[exported.WQ.STATUS] = 'INCOMPLETE';
  fx.wq.appendRow(incomplete);
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-0', docId: zero, lessonDate: daysAgoStr(3), totalScore: 0 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-B', docId: blank, lessonDate: daysAgoStr(3), totalScore: 0 }));
  const opened = [], open = sandbox.DocumentApp.openById;
  sandbox.DocumentApp.openById = (id) => { opened.push(id); return open(id); };

  exported.runWarmUpEvaluation();

  const rows = fx.wr.getDataRange().getValues().slice(1);
  assert.deepEqual(rows.map((r) => [r[exported.WR_TOTAL_SCORE], r[exported.WR_EXTRA_CREDIT]]), [[1, 1], [0, 0]]);
  assert.equal(opened.includes(blank), false);
});

test('a row already stamped extra_credit_checked is never re-scanned', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);

  // If this ever got re-scanned, the reply present in the doc would credit
  // it — the stamp must prevent that from happening at all.
  const docId = scoredDocWithReply(sandbox, 'A late reply that must never be picked up again.');
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-5', totalScore: 5 }));
  fx.wr.appendRow(makeRegistryRow(exported, {
    queueId: 'WUQ-5', docId, lessonDate: daysAgoStr(4), totalScore: 5, extraCreditChecked: new sandbox.Date(),
  }));

  exported.runWarmUpEvaluation();

  const wrRow = fx.wr.getRange(2, 1, 1, exported.WR_COL_COUNT).getValues()[0];
  assert.equal(wrRow[exported.WR_EXTRA_CREDIT], 0, 'an already-checked row must not be re-credited');
  assert.equal(wrRow[exported.WR_TOTAL_SCORE], 5);
});

test('self-healing: extra_credit_checked column is added to a pre-existing WarmUpRegistry sheet', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('M2_ENABLED', 'true');
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');

  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));

  // Old 13-column header — no extra_credit_checked, matching a deployment
  // that predates this fix.
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow([
    'warmup_id', 'queue_id', 'lesson_id', 'lesson_date', 'student_email',
    'student_name', 'teacher_email', 'doc_id', 'doc_url', 'generated_at',
    'total_score', 'extra_credit', 'term',
  ]);

  exported.runWarmUpEvaluation();

  assert.equal(wr.getRange(1, 14).getValue(), 'extra_credit_checked');
});

// Student-data access policy, rule 2: only the student edits, and only
// before submission. A warm-up's submission is final once its extra-credit
// window closes, so the doc locks then, and not before.
function shareWithStudent(sandbox, docId) {
  const file = sandbox.DriveApp.getFileById(docId);
  file.addEditor('1234567@ccpsnet.net');
  return file;
}

test('the warm-up doc locks when extra credit is credited: the student can read, not edit', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);
  const docId = scoredDocWithReply(sandbox, 'This is a genuine extra credit reply with plenty of words in it.');
  const file = shareWithStudent(sandbox, docId);
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-L1', totalScore: 6 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-L1', docId, lessonDate: daysAgoStr(3), totalScore: 6 }));

  exported.runWarmUpEvaluation();

  assert.equal(file._access('1234567@ccpsnet.net'), 'viewer');
  assert.equal(file._access('teacher@ccpsnet.net'), 'commenter');
});

test('the warm-up doc locks when the window closes with no reply', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);
  const docId = scoredDocWithReply(sandbox, '');
  const file = shareWithStudent(sandbox, docId);
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-L2', totalScore: 3 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-L2', docId, lessonDate: daysAgoStr(10), totalScore: 3 }));

  exported.runWarmUpEvaluation();

  assert.equal(file._access('1234567@ccpsnet.net'), 'viewer');
});

// Drive refuses the first `times` role changes (a sharing limit, say).
function refusing(times) {
  let left = times;
  return loadGasFiles(PATHS, EXPORTS, { Drive: makeDriveAdvancedMock({ failUpdate: () => left-- > 0 }) });
}

test('a lock Drive refuses is tried again the next night, and the extra-credit point is added once', () => {
  const { exported, sandbox } = refusing(2);
  const fx = setUpFixture(sandbox);
  const docs = { 'WUQ-R1': scoredDocWithReply(sandbox, 'This is a genuine extra credit reply with plenty of words in it.'), 'WUQ-R2': scoredDocWithReply(sandbox, '') };
  const files = Object.keys(docs).map((q) => shareWithStudent(sandbox, docs[q]));
  Object.keys(docs).forEach((q, i) => {
    fx.wq.appendRow(makeQueueRow(exported, { queueId: q, totalScore: 5 }));
    fx.wr.appendRow(makeRegistryRow(exported, { queueId: q, docId: docs[q], lessonDate: daysAgoStr(i ? 10 : 3), totalScore: 5 }));
  });
  const at = (r, c) => fx.wr.getRange(r, c + 1).getValue();

  exported.runWarmUpEvaluation();
  files.forEach((f) => assert.equal(f._access('1234567@ccpsnet.net'), 'editor', 'refused: left as it was'));
  assert.deepEqual([at(2, exported.WR_TOTAL_SCORE), at(2, exported.WR_EXTRA_CREDIT_CHECKED), at(3, exported.WR_EXTRA_CREDIT_CHECKED)], [6, '', '']);

  exported.runWarmUpEvaluation();
  exported.runWarmUpEvaluation();
  files.forEach((f) => assert.equal(f._access('1234567@ccpsnet.net'), 'viewer'));
  assert.deepEqual([at(2, exported.WR_TOTAL_SCORE), at(3, exported.WR_TOTAL_SCORE)], [6, 5], 'one point, once');
  assert.ok(at(2, exported.WR_EXTRA_CREDIT_CHECKED) && at(3, exported.WR_EXTRA_CREDIT_CHECKED));
});

test('a lock Drive never allows stops being tried two weeks after the window', () => {
  const { exported, sandbox } = refusing(99);
  const fx = setUpFixture(sandbox);
  const docId = scoredDocWithReply(sandbox, '');
  shareWithStudent(sandbox, docId);
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-R3', totalScore: 5 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-R3', docId, lessonDate: daysAgoStr(23), totalScore: 5 }));
  exported.runWarmUpEvaluation();
  assert.ok(fx.wr.getRange(2, exported.WR_EXTRA_CREDIT_CHECKED + 1).getValue());
});

test('the warm-up doc stays editable while the extra-credit window is open', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox);
  const docId = scoredDocWithReply(sandbox, '');
  const file = shareWithStudent(sandbox, docId);
  fx.wq.appendRow(makeQueueRow(exported, { queueId: 'WUQ-L3', totalScore: 4 }));
  fx.wr.appendRow(makeRegistryRow(exported, { queueId: 'WUQ-L3', docId, lessonDate: daysAgoStr(2), totalScore: 4 }));

  exported.runWarmUpEvaluation();

  assert.equal(file._access('1234567@ccpsnet.net'), 'editor', 'the student may still reply for extra credit');
});

test('feedback in a warm-up doc opens with the AI label, and the answer and an extra-credit reply still read right', () => {
  const { exported, sandbox } = load();
  const label = require('../../cas-ccps/data/Vocabulary.json').labels.find((l) => /^Feedback on a Doc/.test(l.surface)).wording;
  const doc = sandbox.DocumentApp.create('Warm-Up Doc');
  const answer = 'A real warm-up response with enough words.';
  doc.getBody().appendParagraph('── WARM-UP PROMPT ──\nprompt text\n── END PROMPT ──\n\n── YOUR RESPONSE ──\n' + answer);
  exported.writeFeedbackToDoc_(doc.getId(), 'Name a price next time.', 1, 1, 2, 4);
  assert.ok(doc.getBody().getText().includes('── FEEDBACK ──\n' + label + '\nName a price next time.\n\n── END FEEDBACK ──'));
  let r = exported.evaluateWarmUpDoc_(doc.getId());
  assert.deepEqual([r.error, r.responseText, r.wordCount, r.extraCredit], [null, answer, 7, 0], 'the label is no part of the answer or a reply');
  doc.getBody().appendParagraph('I would charge five dollars because water is scarce at the park.');
  r = exported.evaluateWarmUpDoc_(doc.getId());
  assert.deepEqual([r.responseText, r.extraCredit], [answer, 1]);
});
