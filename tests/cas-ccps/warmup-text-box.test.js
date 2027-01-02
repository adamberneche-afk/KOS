'use strict';
// WARMUP_TEXT_BOX end to end on the Ledger side: Flow 3's harvest (41)
// writes the warm-up to the WarmUpTextBox tab and makes no doc; Job 1 (25)
// registers it without a doc; the nightly run (25) scores the answer the
// Student Dashboard saved, stamps an empty one INCOMPLETE, and credits a
// reply of at least 10 words. The dashboard's own saving is covered in
// student-dashboard-warmups.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '22_LessonContextHandler.js', '23_StudentProfileManager.js',
  '04_Form2_TurnInGate.js', '02_Form1_IntakeAndWorkspaceGenerator.js', '25_WarmUpWriter.js', '00s_SafetyWords.js', '96_WritingAlerts.js', '96b_WritingCheck.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '37c_QuoteCheck.js', '39e_ConsistencyProbe.js', '39g_HeldFeedback.js', '68_LessonParts.js', '03_QueueBridge.js', '41_WarmUpFlowBridge.js', '41c_WarmUpReadingLevel.js', '41g_WarmUpExpiry.js']
  .map((f) => path.join(CC, f));
const EXPOSE = ['wfbApplyFlow3_', 'wfbFindQueueRow_', '_registerDeliveredWarmUps_', 'runWarmUpEvaluation',
  'warmUpTextBoxFor_', 'WQ_BASE_WIDTH', 'WQ', 'WQ', 'WQ',
  'WQ', 'WQ', 'WQ', 'WR_COL_COUNT', 'WR_QUEUE_ID',
  'WR_DOC_ID', 'WR_LESSON_DATE', 'WR_COURSE', 'LEDGER', 'LEDGER_COL_COUNT', 'currentTerm_', 'evaluateWarmUpDoc_', 'WR_TOTAL_SCORE', 'WR_EXTRA_CREDIT', 'WTB', '_capFeedback_', 'MAX_FEEDBACK_CHARS', 'previewMissedWarmUpScoring', 'WQ', 'WQ'];

function daysAgoStr(k) {
  const d = new Date();
  d.setDate(d.getDate() - k);
  const pad = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function setup(flag) {
  const { exported, sandbox } = loadGasFiles(FILES, EXPOSE);
  // These tests stand for a later night by dating a warm-up in the past, so
  // each delivery here is on its own lesson day: expiry (41g) is tested in
  // warmup-expiry.test.js.
  sandbox.wfbExpireIfPast_ = (ss, wq, row) => String(row[8] || '').trim() === 'EXPIRED';
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('M2_ENABLED', 'true');
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  props.setProperty('TEACHER_NAME', 'Teacher');
  if (flag) props.setProperty('WARMUP_TEXT_BOX', flag);
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow(['warmup_id', 'queue_id', 'lesson_id', 'lesson_date', 'student_email', 'student_name',
    'teacher_email', 'doc_id', 'doc_url', 'generated_at', 'total_score', 'extra_credit', 'term', 'extra_credit_checked']);
  return { exported, sandbox, ss, wq, wr };
}

function pendingRow(exported, queueId, lessonDate) {
  const row = new Array(exported.WQ_BASE_WIDTH).fill('');
  row[0] = queueId;
  row[1] = 'LES-1';
  row[2] = 'student@ccpsnet.net';
  row[3] = 'Sam Student';
  row[4] = 'student@ccpsnet.net';
  row[5] = lessonDate;
  row[6] = JSON.stringify({ admin_root_folder_id: 'root', course_name: 'Sports Entertainment and Event Marketing',
    teacher_name: 'Teacher', period: '1', learning_objective: 'Stadium pricing strategy for bottled water' });
  row[8] = 'PENDING';
  return row;
}

const RAW = 'Sam, why would a fan pay five dollars for stadium water? Think about pricing strategy.';

function deliver(fx, queueId, lessonDate) {
  fx.wq.appendRow(pendingRow(fx.exported, queueId, lessonDate));
  const found = fx.exported.wfbFindQueueRow_(fx.wq, queueId);
  return fx.exported.wfbApplyFlow3_(fx.wq, found, queueId, RAW);
}

test('the flag is per course, like the other shared switches', () => {
  const fx = setup('8175');
  assert.equal(fx.exported.warmUpTextBoxFor_('Sports Entertainment and Event Marketing'), true);
  assert.equal(fx.exported.warmUpTextBoxFor_('Sports Entertainment and Event Management'), false);
  assert.equal(setup().exported.warmUpTextBoxFor_('Sports Entertainment and Event Marketing'), false, 'off by default');
});

test('Flow 3 with the flag on: the warm-up goes to WarmUpTextBox, no doc, DELIVERED; a retry adds nothing', () => {
  const fx = setup('all');
  assert.deepEqual(deliver(fx, 'WQ-1', daysAgoStr(0)), { ok: true });
  const wqRow = fx.wq.getRange(2, 1, 1, fx.exported.WQ_BASE_WIDTH).getValues()[0];
  assert.equal(wqRow[fx.exported.WQ.STATUS], 'DELIVERED');
  assert.equal(wqRow[fx.exported.WQ.DOC_ID], '');
  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  assert.equal(tb.getLastRow(), 2);
  assert.equal(tb.getRange(2, fx.exported.WTB.WARMUP + 1).getValue(), RAW);
  assert.equal(tb.getRange(2, fx.exported.WTB.LESSON_DATE + 1).getValue(), daysAgoStr(0));

  fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).setValue('PENDING');
  fx.exported.wfbApplyFlow3_(fx.wq, fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-1'), 'WQ-1', RAW);
  assert.equal(tb.getLastRow(), 2, 'no second row');
});

test('registered without a doc, then the saved answer is scored the next night; an empty one is INCOMPLETE', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-A', daysAgoStr(1));
  deliver(fx, 'WQ-B', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  const wr = fx.wr.getRange(2, 1, 2, fx.exported.WR_COL_COUNT).getValues();
  assert.deepEqual(wr.map((r) => [r[fx.exported.WR_QUEUE_ID], r[fx.exported.WR_DOC_ID]]), [['WQ-A', ''], ['WQ-B', '']]);

  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  const answer = 'Fans pay more because the stadium is the only place to buy water and the experience is part of the price they accept.';
  tb.getRange(2, fx.exported.WTB.RESPONSE + 1).setValue(answer);

  fx.exported.runWarmUpEvaluation();
  const [a, b] = fx.wq.getRange(2, 1, 2, fx.exported.WQ_BASE_WIDTH).getValues();
  assert.equal(a[fx.exported.WQ.STATUS], 'PENDING_EVAL');
  assert.equal(a[fx.exported.WQ.RESPONSE_TEXT], answer);
  assert.equal(a[fx.exported.WQ.WORD_COUNT_SCORE], 3, '23 words');
  assert.equal(b[fx.exported.WQ.STATUS], 'INCOMPLETE');
});

test('a late answer: an INCOMPLETE warm-up answered afterwards is scored on a later night, with no extra credit', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-L', daysAgoStr(1));
  deliver(fx, 'WQ-OLD', daysAgoStr(3)); // stamped INCOMPLETE on an earlier night
  fx.exported._registerDeliveredWarmUps_();
  fx.wq.getRange(3, fx.exported.WQ.STATUS + 1).setValue('INCOMPLETE');
  fx.wr.getRange(3, fx.exported.WR_TOTAL_SCORE + 1).setValue(0);

  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).getValue(), 'INCOMPLETE', 'blank on its night');
  assert.equal(fx.wq.getRange(3, fx.exported.WQ.STATUS + 1).getValue(), 'INCOMPLETE', 'still blank: left alone');

  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  const answer = 'Fans pay more because the stadium is the only place to buy water and the experience is part of the price.';
  tb.getRange(2, fx.exported.WTB.RESPONSE + 1).setValue(answer);
  tb.getRange(3, fx.exported.WTB.RESPONSE + 1).setValue(answer);
  fx.exported.runWarmUpEvaluation();
  [2, 3].forEach((r) => {
    const row = fx.wq.getRange(r, 1, 1, fx.exported.WQ_BASE_WIDTH).getValues()[0];
    assert.equal(row[fx.exported.WQ.STATUS], 'PENDING_EVAL', 'parked for Flow 4 like an on-time answer');
    assert.equal(row[fx.exported.WQ.RESPONSE_TEXT], answer);
    assert.equal(row[fx.exported.WQ.EXTRA_CREDIT], 0);
  });

  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).getValue(), 'PENDING_EVAL', 'picked up once');
});

test('extra credit: a reply of 10+ words saved on the dashboard is credited', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-C', daysAgoStr(3));
  deliver(fx, 'WQ-D', daysAgoStr(3));
  fx.exported._registerDeliveredWarmUps_();
  [2, 3].forEach((r) => {
    fx.wq.getRange(r, fx.exported.WQ.STATUS + 1).setValue('SCORED');
    fx.wq.getRange(r, fx.exported.WQ.TOTAL_SCORE + 1).setValue(6);
    fx.wr.getRange(r, fx.exported.WR_TOTAL_SCORE + 1).setValue(6);
  });
  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  tb.getRange(2, fx.exported.WTB.REPLY + 1).setValue('I see now that the location lets them charge whatever fans will accept.');
  tb.getRange(3, fx.exported.WTB.REPLY + 1).setValue('Thanks!');

  fx.exported.runWarmUpEvaluation();
  const wr = fx.wr.getRange(2, 1, 2, fx.exported.WR_COL_COUNT).getValues();
  assert.deepEqual(wr.map((r) => [r[fx.exported.WR_TOTAL_SCORE], r[fx.exported.WR_EXTRA_CREDIT]]), [[7, 1], [6, '']]);
  const wq = fx.wq.getRange(2, 1, 1, fx.exported.WQ_BASE_WIDTH).getValues()[0];
  assert.deepEqual([wq[fx.exported.WQ.TOTAL_SCORE], wq[fx.exported.WQ.EXTRA_CREDIT]], [7, 1]);
});

test('Flow 3 with the flag on: a blank teacher_name still delivers (no folder is needed); a doc still needs it', () => {
  const fx = setup('8175');
  const row = pendingRow(fx.exported, 'WQ-T', daysAgoStr(0));
  const snap = JSON.parse(row[6]);
  snap.teacher_name = '';
  row[6] = JSON.stringify(snap);
  fx.wq.appendRow(row);
  assert.deepEqual(fx.exported.wfbApplyFlow3_(fx.wq, fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-T'), 'WQ-T', RAW), { ok: true });
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).getValue(), 'DELIVERED');

  snap.course_name = 'Sports Entertainment and Event Management'; // 8177: flag off, so a doc
  const docRow = pendingRow(fx.exported, 'WQ-U', daysAgoStr(0));
  docRow[6] = JSON.stringify(snap);
  fx.wq.appendRow(docRow);
  const res = fx.exported.wfbApplyFlow3_(fx.wq, fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-U'), 'WQ-U', RAW);
  assert.equal(res.error, 'FOLDER_PATH_FIELDS_MISSING');
});

test('a NOT_MEETING warm-up (24: its period does not meet that day) is never scored INCOMPLETE', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-N', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).setValue('NOT_MEETING');
  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).getValue(), 'NOT_MEETING');
  assert.equal(fx.wr.getRange(2, fx.exported.WR_TOTAL_SCORE + 1).getValue(), '');
});

// WarmUpQueue's timing columns (2026-10-23): delivered_at on DELIVERED (41),
// answered_at at the nightly scoring (25), after archive_status.
test('timing: delivered_at is set once on delivery, answered_at from the saved answer; an empty one has none', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-A', daysAgoStr(1));
  deliver(fx, 'WQ-B', daysAgoStr(1));
  assert.deepEqual(fx.wq.getRange(1, 22, 1, 3).getValues()[0], ['archive_status', 'delivered_at', 'answered_at']);
  const firstDelivered = fx.wq.getRange(2, 23).getValue();
  assert.equal(Object.prototype.toString.call(firstDelivered), '[object Date]');

  fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).setValue('PENDING');
  fx.exported.wfbApplyFlow3_(fx.wq, fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-A'), 'WQ-A', RAW);
  assert.equal(fx.wq.getRange(2, 23).getValue(), firstDelivered, 'a second delivery keeps the first time');

  fx.exported._registerDeliveredWarmUps_();
  const saved = new Date(Date.now() - 20 * 3600 * 1000);
  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  tb.getRange(2, fx.exported.WTB.RESPONSE + 1, 1, 2).setValues([[
    'Fans pay more because the stadium is the only place to buy water and the experience is part of the price.', saved]]);
  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.wq.getRange(2, 24).getValue().getTime(), saved.getTime());
  assert.equal(fx.wq.getRange(3, 24).getValue(), '', 'no answer, no answered_at');
});

test('timing: a doc warm-up\'s answered_at is the doc\'s last edit; a Drive error stops nothing', () => {
  const { exported, sandbox } = loadGasFiles(FILES, ['_stampWarmUpAnswered_']);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  wq.appendRow(new Array(21).fill(''));
  const edited = new Date('2026-10-22T14:05:00Z');
  sandbox.DriveApp._files.set('doc-1', { getLastUpdated() { return edited; } });
  exported._stampWarmUpAnswered_(wq, { docId: 'doc-1', queueRowNum: 2, queueId: 'WQ-1' }, null);
  assert.equal(wq.getRange(2, 24).getValue().getTime(), edited.getTime());
  assert.doesNotThrow(() => exported._stampWarmUpAnswered_(wq, { docId: 'gone', queueRowNum: 2, queueId: 'WQ-1' }, null));
});

test('Flow 4 feedback is kept up to 2,000 characters; a longer one ends with "…" (finding 14)', () => {
  const { exported } = setup();
  const long600 = 'word '.repeat(120);
  assert.equal(exported._capFeedback_(long600), long600, '600 characters are kept whole (the old cap was 500)');
  const cut = exported._capFeedback_('x'.repeat(2500));
  assert.equal(cut.length, exported.MAX_FEEDBACK_CHARS);
  assert.ok(cut.endsWith('…'));
  assert.equal(exported._capFeedback_(null), '');
});

test('a missed night: warm-ups its own run never scored are scored on a later night, up to 6 days back', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-Y', daysAgoStr(1));   // yesterday: the usual case
  deliver(fx, 'WQ-M', daysAgoStr(3));   // its night's run never happened
  deliver(fx, 'WQ-OLD', daysAgoStr(8)); // past the catch-up window
  deliver(fx, 'WQ-T', daysAgoStr(0));   // today's: never scored early
  fx.exported._registerDeliveredWarmUps_();
  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  const answer = 'Fans pay more because the stadium is the only place to buy water and the experience is part of the price.';
  [2, 3, 4, 5].forEach((r) => tb.getRange(r, fx.exported.WTB.RESPONSE + 1).setValue(answer));

  const preview = fx.exported.previewMissedWarmUpScoring();
  assert.deepEqual([preview.total, preview.byReason.yesterday, preview.byReason.missed_night], [2, 1, 1]);
  assert.equal(fx.wq.getRange(3, fx.exported.WQ.STATUS + 1).getValue(), 'DELIVERED', 'the preview changes nothing');

  fx.exported.runWarmUpEvaluation();
  const status = (r) => fx.wq.getRange(r, fx.exported.WQ.STATUS + 1).getValue();
  assert.deepEqual([status(2), status(3), status(4), status(5)], ['PENDING_EVAL', 'PENDING_EVAL', 'EVAL_ERROR', 'DELIVERED'],
    'the one past the window has an answer: it is the teacher\'s to score');

  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.exported.previewMissedWarmUpScoring().byReason.missed_night, undefined,
    'a missed-night warm-up, once parked, is not picked up again');
});

test('a missed night: a blank warm-up from it is stamped INCOMPLETE, like yesterday\'s', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-B', daysAgoStr(2));
  fx.exported._registerDeliveredWarmUps_();
  fx.exported.runWarmUpEvaluation();
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.STATUS + 1).getValue(), 'INCOMPLETE');
});

// ── What no other run finishes, and a score of 0 (2026-12-27) ────────────────

const ANSWER = 'Fans pay more because the stadium is the only place to buy water and the experience is part of the price.';
// The rows for a queue ID: { queue: { NAME: value }, registry total }.
function rowsOf(fx, id) {
  const { WQ, WR_QUEUE_ID, WR_TOTAL_SCORE } = fx.exported;
  const q = fx.wq.getDataRange().getValues().find((r) => r[0] === id), r = fx.wr.getDataRange().getValues().find((x) => x[WR_QUEUE_ID] === id);
  return { status: q[WQ.STATUS], words: q[WQ.WORD_COUNT], grammar: q[WQ.GRAMMAR_SCORE], engagement: q[WQ.ENGAGEMENT_SCORE], total: q[WQ.TOTAL_SCORE],
    answer: q[WQ.RESPONSE_TEXT], registry: r[WR_TOTAL_SCORE] };
}
const setQueue = (fx, id, values) => Object.entries(values).forEach(([k, v]) =>
  fx.wq.getRange(fx.wq.getDataRange().getValues().findIndex((r) => r[0] === id) + 1, fx.exported.WQ[k] + 1).setValue(v));
const setRegistry = (fx, id, col, v) => fx.wr.getRange(fx.wr.getDataRange().getValues().findIndex((r) => r[1] === id) + 1, fx.exported[col] + 1).setValue(v);
const answer = (fx, id, text) => { const tb = fx.ss.getSheetByName('WarmUpTextBox');
  tb.getRange(tb.getDataRange().getValues().findIndex((r) => r[0] === id) + 1, fx.exported.WTB.RESPONSE + 1).setValue(text); };
// A Google Doc warm-up: the text box row goes, and both tabs name the Doc.
function asDoc(fx, id, body) {
  const doc = fx.sandbox.DocumentApp.create(id);
  doc.getBody().appendParagraph(body);
  const tb = fx.ss.getSheetByName('WarmUpTextBox');
  tb.deleteRow(tb.getDataRange().getValues().findIndex((r) => r[0] === id) + 1);
  setQueue(fx, id, { DOC_ID: doc.getId() });
  setRegistry(fx, id, 'WR_DOC_ID', doc.getId());
  return doc;
}
const DOC = (response) => '── WARM-UP PROMPT ──\nWhy five dollars?\n── END PROMPT ──\n\n' + response;

test('a late answer has no score until it gets one: its 0 goes from the points and the card when it is sent to be checked', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-LATE', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual(rowsOf(fx, 'WQ-LATE'), { status: 'INCOMPLETE', words: 0, grammar: 0, engagement: 0, total: 0, answer: '', registry: 0 });
  answer(fx, 'WQ-LATE', ANSWER);
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual(rowsOf(fx, 'WQ-LATE'), { status: 'PENDING_EVAL', words: 21, grammar: '', engagement: '', total: '', answer: ANSWER, registry: '' });
});

test('one the AI couldn\'t check that still has the 0 of the blank it was: the 0 goes; a real 0 stays', () => {
  const fx = setup('all');
  const all = ['WQ-OLD0', 'WQ-WAITING0', 'WQ-NOANSWER', 'WQ-TEACHER0', 'WQ-TEACHER0B'];
  all.forEach((id) => deliver(fx, id, daysAgoStr(12)));
  fx.exported._registerDeliveredWarmUps_();
  const zeros = { WORD_COUNT: 20, GRAMMAR_SCORE: 0, ENGAGEMENT_SCORE: 0, TOTAL_SCORE: 0 };
  setQueue(fx, 'WQ-OLD0', { ...zeros, STATUS: 'EVAL_ERROR', RESPONSE_TEXT: ANSWER });
  setQueue(fx, 'WQ-NOANSWER', { ...zeros, STATUS: 'INCOMPLETE', WORD_COUNT: 0 });
  setQueue(fx, 'WQ-TEACHER0', { ...zeros, STATUS: 'SCORED', RESPONSE_TEXT: ANSWER });
  setQueue(fx, 'WQ-WAITING0', { ...zeros, STATUS: 'PENDING_EVAL', RESPONSE_TEXT: ANSWER });
  // Never a blank (no 0 for grammar or engagement): a 0 the teacher gave, its status not saved.
  setQueue(fx, 'WQ-TEACHER0B', { STATUS: 'EVAL_ERROR', WORD_COUNT: 20, TOTAL_SCORE: 0, RESPONSE_TEXT: ANSWER });
  all.forEach((id) => setRegistry(fx, id, 'WR_TOTAL_SCORE', 0));
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual(all.map((id) => [rowsOf(fx, id).registry, rowsOf(fx, id).total, rowsOf(fx, id).status]),
    [['', '', 'EVAL_ERROR'], ['', '', 'PENDING_EVAL'], [0, 0, 'INCOMPLETE'], [0, 0, 'SCORED'], [0, 0, 'EVAL_ERROR']]);
});

test('clearing an old 0 that fails doesn\'t stop the night: yesterday\'s are still scored', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-OLD0', daysAgoStr(12));
  deliver(fx, 'WQ-Y', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  setQueue(fx, 'WQ-OLD0', { STATUS: 'EVAL_ERROR', WORD_COUNT: 20, GRAMMAR_SCORE: 0, ENGAGEMENT_SCORE: 0, TOTAL_SCORE: 0, RESPONSE_TEXT: ANSWER });
  setRegistry(fx, 'WQ-OLD0', 'WR_TOTAL_SCORE', 0);
  answer(fx, 'WQ-Y', ANSWER);
  const get = fx.wr.getRange.bind(fx.wr);
  fx.wr.getRange = (r, c, ...rest) => { const g = get(r, c, ...rest); if (r === 2 && c === 11) g.setValue = () => { throw new Error('Service Spreadsheets timed out'); }; return g; };
  fx.exported.runWarmUpEvaluation();
  assert.equal(rowsOf(fx, 'WQ-Y').status, 'PENDING_EVAL');
});

test('a response line only partly deleted is not the answer', () => {
  const read = (left) => { const fx = setup('all'), d = fx.sandbox.DocumentApp.create('d');
    d.getBody().appendParagraph(DOC(left));
    const r = fx.exported.evaluateWarmUpDoc_(d.getId(), 'WQ'); return [r.wordCount, r.responseText]; };
  assert.deepEqual(read('── YOUR RESPONSE ─\n'), [0, '']);
  assert.deepEqual(read('─ YOUR RESPONSE\n'), [0, '']);
  assert.deepEqual(read('── YOUR RESPONSE ─\nThey sell tickets.'), [3, 'They sell tickets.']);
  assert.deepEqual(read('── YOUR RESPONSE They sell tickets. ──\n'), [3, 'They sell tickets.']);
  assert.deepEqual(read('── YOUR RESPONSE ──\n── my answer ──\n'), [4, '── my answer ──'], 'with the line whole, the answer is left as it is');
});

test('one the AI couldn\'t check yesterday isn\'t sent again by a run by hand, where nothing would pick it up', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-F', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  answer(fx, 'WQ-F', ANSWER);
  setQueue(fx, 'WQ-F', { STATUS: 'EVAL_ERROR', WORD_COUNT: 21, RESPONSE_TEXT: ANSWER });
  fx.exported.runWarmUpEvaluation();
  assert.equal(rowsOf(fx, 'WQ-F').status, 'EVAL_ERROR');
});

test('a score of 0 is a score: a run by hand the same day never sends the teacher\'s 0 to the AI', () => {
  const fx = setup('all');
  deliver(fx, 'WQ-ZERO', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  answer(fx, 'WQ-ZERO', ANSWER);
  setQueue(fx, 'WQ-ZERO', { STATUS: 'SCORED', WORD_COUNT: 20, TOTAL_SCORE: 0 });
  setRegistry(fx, 'WQ-ZERO', 'WR_TOTAL_SCORE', 0);
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual([rowsOf(fx, 'WQ-ZERO').status, rowsOf(fx, 'WQ-ZERO').registry], ['SCORED', 0]);
});

test('a Doc that can\'t be read is the teacher\'s to score at once, and is tried again the next night', () => {
  const fx = setup('all');
  ['WQ-GONE', 'WQ-TYPEDOVER'].forEach((id) => deliver(fx, id, daysAgoStr(1)));
  fx.exported._registerDeliveredWarmUps_();
  const gone = asDoc(fx, 'WQ-GONE', 'everything was deleted but this');
  asDoc(fx, 'WQ-TYPEDOVER', DOC(ANSWER));
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual([rowsOf(fx, 'WQ-GONE').status, rowsOf(fx, 'WQ-GONE').words, rowsOf(fx, 'WQ-GONE').registry], ['EVAL_ERROR', '', '']);
  assert.deepEqual([rowsOf(fx, 'WQ-TYPEDOVER').status, rowsOf(fx, 'WQ-TYPEDOVER').answer], ['PENDING_EVAL', ANSWER], 'the response line typed over: what follows the question');
  // Put right the next day (its own night is past).
  setRegistry(fx, 'WQ-GONE', 'WR_LESSON_DATE', daysAgoStr(2));
  assert.equal(fx.exported.previewMissedWarmUpScoring().byReason.unread_doc, 1);
  gone.getBody().appendParagraph(DOC('── YOUR RESPONSE ──\n' + ANSWER));
  fx.exported.runWarmUpEvaluation();
  assert.equal(rowsOf(fx, 'WQ-GONE').status, 'PENDING_EVAL');
  assert.equal(fx.exported.previewMissedWarmUpScoring().byReason.unread_doc, undefined, 'once read, not again');
});

test('a blank Doc read again by hand the same day: an answer since then is scored; one that can\'t be opened now keeps its 0', () => {
  const fx = setup('all');
  ['WQ-SINCE', 'WQ-CLOSED'].forEach((id) => deliver(fx, id, daysAgoStr(1)));
  fx.exported._registerDeliveredWarmUps_();
  const since = asDoc(fx, 'WQ-SINCE', DOC('── YOUR RESPONSE ──\n')), closed = asDoc(fx, 'WQ-CLOSED', DOC('── YOUR RESPONSE ──\n'));
  fx.exported.runWarmUpEvaluation();
  since.getBody().appendParagraph(ANSWER);
  closed.getBody().clear();
  fx.exported.runWarmUpEvaluation();
  const see = (id) => { const r = rowsOf(fx, id); return [r.status, r.total, r.registry]; };
  assert.deepEqual([see('WQ-SINCE'), see('WQ-CLOSED')], [['PENDING_EVAL', '', ''], ['INCOMPLETE', 0, 0]]);
});

test('one no night will score any more goes to the teacher when it has an answer; a blank one gets no 0', () => {
  const fx = setup('all'), ids = ['WQ-ANS', 'WQ-BLANK', 'WQ-DOC', 'WQ-DOCBLANK', 'WQ-DOCGONE'];
  ids.forEach((id) => deliver(fx, id, daysAgoStr(9)));
  deliver(fx, 'WQ-RECENT', daysAgoStr(0));
  fx.exported._registerDeliveredWarmUps_();
  answer(fx, 'WQ-ANS', ANSWER);
  asDoc(fx, 'WQ-DOC', DOC('── YOUR RESPONSE ──\n' + ANSWER));
  asDoc(fx, 'WQ-DOCBLANK', DOC('── YOUR RESPONSE ──\n'));
  asDoc(fx, 'WQ-DOCGONE', 'x');
  fx.exported.runWarmUpEvaluation();
  const now = ids.concat('WQ-RECENT').map((id) => { const r = rowsOf(fx, id); return [id, r.status, r.words, r.registry]; });
  assert.deepEqual(now, [['WQ-ANS', 'EVAL_ERROR', 21, ''], ['WQ-BLANK', 'DELIVERED', '', ''], ['WQ-DOC', 'EVAL_ERROR', 21, ''],
    ['WQ-DOCBLANK', 'DELIVERED', 0, ''], ['WQ-DOCGONE', 'EVAL_ERROR', '', ''], ['WQ-RECENT', 'DELIVERED', '', '']]);
  assert.deepEqual([rowsOf(fx, 'WQ-ANS').answer, rowsOf(fx, 'WQ-DOC').answer], [ANSWER, ANSWER], 'the teacher sees what they are scoring');
  // The blank Doc isn't opened a second time.
  const opened = [], open = fx.sandbox.DocumentApp.openById;
  fx.sandbox.DocumentApp.openById = (id) => { opened.push(id); return open(id); };
  fx.exported.runWarmUpEvaluation();
  assert.deepEqual(opened, []);
});

test('the course of a student with one on the Ledger is that one, whatever the class schedule called the period', () => {
  const fx = setup('all'), { LEDGER, LEDGER_COL_COUNT, currentTerm_ } = fx.exported, MGMT = 'Sports, Entertainment, and Event Management';
  const ledger = fx.ss.insertSheet('Ledger');
  ledger.appendRow(new Array(LEDGER_COL_COUNT).fill('h'));
  const inClass = (cls) => { const r = new Array(LEDGER_COL_COUNT).fill('');
    Object.assign(r, { [LEDGER.GOOGLE_ID]: 'student@ccpsnet.net', [LEDGER.CLASS_NAME]: cls, [LEDGER.PERIOD]: '1', [LEDGER.ACADEMIC_YEAR]: currentTerm_(new Date()) }); ledger.appendRow(r); };
  const course = (id) => fx.wr.getDataRange().getValues().find((r) => r[1] === id)[14];
  inClass('8177 Sports Management');
  deliver(fx, 'WQ-1', daysAgoStr(2)); // its lesson says 8175
  fx.exported._registerDeliveredWarmUps_();
  assert.equal(course('WQ-1'), MGMT);
  setRegistry(fx, 'WQ-1', 'WR_COURSE', '');
  fx.exported._registerDeliveredWarmUps_();
  assert.equal(course('WQ-1'), MGMT, 'filled in later, the same');
  inClass('8175 Sports Marketing'); // in both: the lesson's
  deliver(fx, 'WQ-2', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  assert.deepEqual([course('WQ-1'), course('WQ-2')], [MGMT, 'Sports Entertainment and Event Marketing']);
});

test('each warm-up is registered with its course, and one registered before that gets it from its queue row', () => {
  const fx = setup('all'), C = 'Sports Entertainment and Event Marketing', course = () => fx.wr.getDataRange().getValues().map((r) => r[14]);
  deliver(fx, 'WQ-1', daysAgoStr(1));
  fx.exported._registerDeliveredWarmUps_();
  assert.deepEqual(course(), ['course', C], 'and the column\'s name');
  fx.wr.getRange(1, 15, 2, 1).clearContent();
  fx.wr.appendRow(['W', 'WQ-NOQUEUE', 'LES-0', daysAgoStr(5), 'a@ccpsnet.net', 'A', 'teacher@ccpsnet.net', '', '', '', 7, 0, '', '']);
  fx.exported._registerDeliveredWarmUps_();
  assert.deepEqual(course().map((v) => v || ''), ['course', C, ''], 'one with no queue row stays blank');
  // Nothing to fill: nothing is written.
  let writes = 0;
  const get = fx.wr.getRange.bind(fx.wr);
  fx.wr.getRange = (...a) => { const r = get(...a), set = r.setValues.bind(r); r.setValues = (v) => { writes++; return set(v); }; return r; };
  fx.exported._registerDeliveredWarmUps_();
  assert.equal(writes, 0);
});

// ── D6 (2026-10-24): a baseline warm-up's checks and fallback ────────────────

function deliverBaseline(fx, queueId, raw) {
  const row = pendingRow(fx.exported, queueId, daysAgoStr(0));
  row[fx.exported.WQ.ARCHETYPE] = 'BASELINE 8175-14';
  row[fx.exported.WQ.BRIDGE_OUTPUT] = 'A bridge about last lesson.';
  fx.wq.appendRow(row);
  return fx.exported.wfbApplyFlow3_(fx.wq, fx.exported.wfbFindQueueRow_(fx.wq, queueId), queueId, raw);
}

test('D6: a baseline warm-up that passes goes out as written, with no bridge paragraph', () => {
  const fx = setup('all');
  const good = 'Think about a week when practice, homework and work all landed at once. How did you manage your time, and what helps you keep track?';
  assert.deepEqual(deliverBaseline(fx, 'WQ-B1', good), { ok: true });
  const tb = fx.ss.getSheetByName('WarmUpTextBox').getRange(2, 1, 1, 8).getValues()[0];
  assert.equal(tb[fx.exported.WTB.WARMUP], good);
  assert.equal(tb[fx.exported.WTB.BRIDGE], '', 'a baseline warm-up is about the student, not the last lesson');
});

test('D6: a baseline warm-up that fails a check gets the question code writes for its skill, never a lesson anchor', () => {
  const fx = setup('all');
  const out = deliverBaseline(fx, 'WQ-B2', 'You are writing a baseline warm-up for a high school CTE student. YOUR ROLE: ...');
  assert.match(String(out.fallback), /own prompt/);
  const tb = fx.ss.getSheetByName('WarmUpTextBox').getRange(2, 1, 1, 8).getValues()[0];
  assert.equal(tb[fx.exported.WTB.WARMUP],
    'Think of a real time, at school, on a team, at a job or at home, that involved managing your time. What did you do, and what helped you do it?');
  assert.ok(!/stadium/i.test(tb[fx.exported.WTB.WARMUP]), 'not the lesson\'s anchor');
});

// Flow 5 merged into Flow 3 (2026-11-01): Flow 3 answers "LEAD-IN: …" then
// "WARM-UP: …" when the student has a last answer; the harvest splits them.
function deliverWithPrior(fx, queueId, raw) {
  const row = pendingRow(fx.exported, queueId, daysAgoStr(0));
  const ctx = JSON.parse(row[6]);
  ctx.flow5_prior_response = 'Concession prices at the ballpark go up because fans have nowhere else to buy.';
  row[6] = JSON.stringify(ctx);
  fx.wq.appendRow(row);
  const found = fx.exported.wfbFindQueueRow_(fx.wq, queueId);
  return fx.exported.wfbApplyFlow3_(fx.wq, found, queueId, raw);
}
const textBoxRow = (fx) => fx.ss.getSheetByName('WarmUpTextBox').getRange(2, 1, 1, 8).getValues()[0];

test('the lead-in: split from the warm-up, shown above it, kept on the queue row', () => {
  const fx = setup('all');
  const lead = 'Last time you said concession prices rise because fans at the ballpark have nowhere else to buy.';
  assert.deepEqual(deliverWithPrior(fx, 'WQ-L1', 'LEAD-IN: ' + lead + '\nWARM-UP: ' + RAW), { ok: true });
  assert.equal(textBoxRow(fx)[fx.exported.WTB.BRIDGE], lead);
  assert.equal(textBoxRow(fx)[fx.exported.WTB.WARMUP], RAW, 'the label is not shown');
  assert.equal(fx.wq.getRange(2, fx.exported.WQ.BRIDGE_OUTPUT + 1).getValue(), lead);
});

test('a lead-in that has nothing to do with the last answer is dropped; the warm-up still goes out', () => {
  const fx = setup('all');
  const out = deliverWithPrior(fx, 'WQ-L2', 'LEAD-IN: Photosynthesis turns sunlight into chemical energy in leaves.\nWARM-UP: ' + RAW);
  assert.deepEqual(out, { ok: true });
  assert.equal(textBoxRow(fx)[fx.exported.WTB.BRIDGE], '');
  assert.equal(textBoxRow(fx)[fx.exported.WTB.WARMUP], RAW);
});

test('an answer with only WARM-UP:, or no labels at all, is the warm-up, with no lead-in', () => {
  const fx = setup('all');
  deliverWithPrior(fx, 'WQ-L3', 'WARM-UP: ' + RAW);
  assert.equal(textBoxRow(fx)[fx.exported.WTB.WARMUP], RAW);
  assert.equal(textBoxRow(fx)[fx.exported.WTB.BRIDGE], '');
  const fx2 = setup('all');
  deliverWithPrior(fx2, 'WQ-L4', RAW);
  assert.equal(textBoxRow(fx2)[fx2.exported.WTB.WARMUP], RAW, 'as before the merge');
});
