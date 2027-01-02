'use strict';
// Text a student, a family or a model wrote stays plain text in the Ledger,
// however many times its row is read back, changed and written again (00's
// sheetSafeText_ and sheetSafeRow_). The harness's sheets store what they are
// given, so this file makes them store as Google Sheets does: a leading
// apostrophe marks text and isn't kept, and a string starting with "=" is a
// formula. A write that skips the guard then shows up as a formula.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, FakeSheet } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const load = (files, expose) => loadGasFiles(files.map((f) => path.join(CC, f)), expose);

const WARMUP_FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js',
  '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '22_LessonContextHandler.js', '23_StudentProfileManager.js',
  '04_Form2_TurnInGate.js', '02_Form1_IntakeAndWorkspaceGenerator.js', '24_WarmUpBridge.js', '25_WarmUpWriter.js',
  '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '00s_SafetyWords.js', '37d_ReadingCopy.js', '40b_NameFilter.js', '37c_QuoteCheck.js', '39e_ConsistencyProbe.js', '39g_HeldFeedback.js',
  '68_LessonParts.js', '03_QueueBridge.js', '41_WarmUpFlowBridge.js', '41c_WarmUpReadingLevel.js', '41g_WarmUpExpiry.js',
  '40_FlowPrompts.js', '55e_Courses.js', '00f_SystemTextScreen.js'];

// Each opening Sheets reads as a formula, and one it doesn't.
const TYPED = ['=1+1 is what I would charge', '+1 for the home team', '-Fans pay more at the gate', '@school we sell tickets',
  'Fans pay more at the gate'];

// Sheets' own storing, on every fake sheet from here on. formulas: "tab!RnCn".
const formulas = [];
(function storeLikeSheets() {
  const store = (sheet, row, col, v) => {
    if (typeof v !== 'string') return v;
    if (v[0] === "'") return v.slice(1);
    if (/^[=+\-@]/.test(v) && !/^[+-]?\d+(\.\d+)?$/.test(v)) {
      formulas.push(sheet.name + '!R' + row + 'C' + col);
      return '#FORMULA';
    }
    return v;
  };
  const Range = Object.getPrototypeOf(new FakeSheet('x').getRange(1, 1));
  const setValues = Range.setValues, setValue = Range.setValue, appendRow = FakeSheet.prototype.appendRow;
  Range.setValues = function (rows) {
    return setValues.call(this, rows.map((r, i) => r.map((v, j) => store(this.sheet, this.row + i, this.col + j, v))));
  };
  Range.setValue = function (v) { return setValue.call(this, store(this.sheet, this.row, this.col, v)); };
  FakeSheet.prototype.appendRow = function (row) {
    const at = this.getLastRow() + 1;
    return appendRow.call(this, row.map((v, j) => store(this, at, j + 1, v)));
  };
})();
test.beforeEach(() => { formulas.length = 0; });

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const pad = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// A Ledger with one delivered warm-up waiting for its answer.
function warmUpLedger() {
  const { exported: x, sandbox } = load(WARMUP_FILES, ['wfbApplyFlow3_', 'wfbFindQueueRow_', 'runWarmUpEvaluation',
    'writeFinalScores_', 'writeIncomplete_', 'getPriorWarmUpResponse_', 'wfbBuildFlow4Row_', 'readWarmUpTextBox_', 'sheetSafeText_', 'WQ', 'WQ_BASE_WIDTH', 'WTB']);
  sandbox.wfbExpireIfPast_ = () => false; // expiry (41g) has its own test
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  Object.entries({ ADMIN_SS_ID: 'x', CENTRAL_LEDGER_SS_ID: ss.getId(), M2_ENABLED: 'true', TEACHER_EMAIL: 'teacher@example.org',
    TEACHER_NAME: 'T', WARMUP_TEXT_BOX: '8175' }).forEach(([k, v]) => props.setProperty(k, v));
  ss.insertSheet('Ledger');
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(x.WQ_BASE_WIDTH).fill('header'));
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow(['warmup_id', 'queue_id', 'lesson_id', 'lesson_date', 'student_email', 'student_name',
    'teacher_email', 'doc_id', 'doc_url', 'generated_at', 'total_score', 'extra_credit', 'term', 'extra_credit_checked']);
  const row = new Array(x.WQ_BASE_WIDTH).fill('');
  row[x.WQ.QUEUE_ID] = 'WUQ-1';
  row[1] = 'LES-1';
  row[2] = row[4] = 'student@example.org';
  row[3] = 'S';
  row[x.WQ.LESSON_DATE] = yesterday();
  row[x.WQ.LESSON_CTX_SNAP] = JSON.stringify({ course_name: 'Sports Entertainment and Event Marketing', teacher_name: 'T',
    period: '1', learning_objective: 'Stadium pricing strategy' });
  row[x.WQ.STATUS] = 'PENDING';
  wq.appendRow(row);
  x.wfbApplyFlow3_(wq, x.wfbFindQueueRow_(wq, 'WUQ-1'), 'WUQ-1', 'Sam, why would a fan pay five dollars for water? Think about pricing.');
  wr.appendRow(['WU1', 'WUQ-1', 'LES-1', yesterday(), 'student@example.org', 'S', 'teacher@example.org', '', '', new Date(), '', '', '', '']);
  const queueRow = () => wq.getRange(2, 1, 1, x.WQ_BASE_WIDTH).getValues()[0];
  return { x, ss, wq, wr, queueRow };
}

test('sheetSafeRow_ guards each string cell and leaves numbers, dates and blanks as they are', () => {
  const { exported: x } = load(['00_SharedConfig.js'], ['sheetSafeRow_', 'sheetSafeText_']);
  const day = new Date(0);
  assert.deepEqual([...x.sheetSafeRow_(['=a', '+b', '-c', '@d', 'e', '', -3, day, true, null])],
    ["'=a", "'+b", "'-c", "'@d", 'e', '', -3, day, true, null]);
  assert.equal(x.sheetSafeText_('=a\n=b'), "'=a\n=b", 'only the start of the cell');
  assert.equal(x.sheetSafeText_(null), '');
});

for (const typed of TYPED) {
  test('a warm-up answer beginning ' + JSON.stringify(typed.slice(0, 4)) + ' is the same text at every step', () => {
    const { x, ss, wq, queueRow } = warmUpLedger();
    // Enough words to be scored; the dashboard's save (13) goes through sheetSafeText_.
    const answer = typed + ', because the price goes up when more people want the same seats on the same day';
    ss.getSheetByName('WarmUpTextBox').getRange(2, x.WTB.RESPONSE + 1).setValue(x.sheetSafeText_(answer));

    x.runWarmUpEvaluation(); // the nightly run copies it into WarmUpQueue
    assert.equal(queueRow()[x.WQ.RESPONSE_TEXT], answer);

    const f4 = ss.getSheetByName('Flow4Input') || ss.insertSheet('Flow4Input');
    assert.equal(x.wfbBuildFlow4Row_(f4, queueRow(), 'WUQ-1', x.readWarmUpTextBox_(ss)['WUQ-1']), true);
    const f4Row = f4.getRange(f4.getLastRow(), 1, 1, f4.getLastColumn()).getValues()[0];
    assert.ok(f4Row.includes(answer), 'Flow 4 is sent the words as typed');

    x.writeFinalScores_(wq, 2, 1, 3, typed + ' (feedback)', 10); // the scores rewrite the whole row
    assert.equal(queueRow()[x.WQ.RESPONSE_TEXT], answer);
    assert.equal(queueRow()[x.WQ.FLOW4_FEEDBACK], typed + ' (feedback)');

    const next = JSON.stringify(x.getPriorWarmUpResponse_(wq.getDataRange().getValues(), 'student@example.org', 'LES-2'));
    assert.ok(next.includes(answer), 'the next day reads the words as typed');
    assert.deepEqual(formulas, []);
  });
}

test('an unanswered warm-up\'s row, rewritten as INCOMPLETE, keeps its text', () => {
  const { x, wq, wr, queueRow } = warmUpLedger();
  wq.getRange(2, x.WQ.BRIDGE_OUTPUT + 1).setValue(x.sheetSafeText_('-Yesterday you wrote about seats.'));
  x.writeIncomplete_(wq, 2, wr, 2);
  assert.equal(queueRow()[x.WQ.STATUS], 'INCOMPLETE');
  assert.equal(queueRow()[x.WQ.BRIDGE_OUTPUT], '-Yesterday you wrote about seats.');
  assert.deepEqual(formulas, []);
});

test('a typed name and note and an emailed line are written as text', () => {
  const { x: { registerLedger_, _amAppend_ }, ss } = (() => {
    const { exported, sandbox } = load(['00_SharedConfig.js', '02_Form1_IntakeAndWorkspaceGenerator.js', '60c_AgendaMail.js'],
      ['registerLedger_', '_amAppend_']);
    const book = sandbox.SpreadsheetApp.create('Central Ledger');
    sandbox.SpreadsheetApp._registry.set(book.getId(), book);
    sandbox._intakeLedgerSs_ = () => book;
    return { x: exported, ss: book };
  })();
  ss.insertSheet('Ledger').appendRow(['header']);
  registerLedger_({ tabs: { ledger: 'Ledger' } }, 'student@example.org', '=Typed Name', 'C1', 'F1', 'A', 'Class', 'T',
    'teacher@example.org', 'S', 'Course', '1', 'url', '', '-late add');
  const row = ss.getSheetByName('Ledger').getRange(2, 1, 1, 15).getValues()[0];
  assert.equal(row[4], '=Typed Name');
  assert.equal(row[14], '-late add');
  _amAppend_(ss, 'AgendaAnnouncements', ['date', 'text'], [new Date(0), '- Bring a laptop']); // an emailed line
  assert.equal(ss.getSheetByName('AgendaAnnouncements').getRange(2, 2).getValue(), '- Bring a laptop');
  assert.deepEqual(formulas, []);
});

// A new write of a whole row in a file that holds typed text goes through
// sheetSafeRow_, or is named here with why it needn't.
const NO_TYPED_TEXT = {
  '02_Form1_IntakeAndWorkspaceGenerator.js: setValues(checks)': 'the check\'s own result, kept as JSON',
  '25_WarmUpWriter.js: appendRow(rrRow)': 'the report registry: IDs, a date and a link',
  '37b_Flow2Evidence.js: setValues(next)': 'competency IDs, in a plain-text column',
  '41_WarmUpFlowBridge.js: appendRow(row)': 'its two text cells are guarded as they are filled',
  '41_WarmUpFlowBridge.js: appendRow(wqRow)': 'the canary\'s own row',
  '60_FamilyMailSentinel.js: setValues(rows)': 'the setup tab\'s fixed text',
  '60d_SafetyAlert.js: appendRow(row)': 'the test alert\'s own row',
};

test('the files that hold typed text write whole rows through sheetSafeRow_', () => {
  const bare = new Set();
  for (const file of ['02_Form1_IntakeAndWorkspaceGenerator.js', '22_LessonContextHandler.js', '23_StudentProfileManager.js',
    '24_WarmUpBridge.js', '25_WarmUpWriter.js', '29_StudentContextAggregator.js', '36_WeeklyParentReport.js', '37b_Flow2Evidence.js',
    '41_WarmUpFlowBridge.js', '60_FamilyMailSentinel.js', '60c_AgendaMail.js', '60d_SafetyAlert.js']) {
    const src = fs.readFileSync(path.join(CC, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    for (const m of src.matchAll(/\.(appendRow\((\w+)\)|setValues\(\[?(\w+)(?:\[\w+\])?\]?\))/g)) {
      const name = m[2] || m[3];
      if (!/HEADERS$|^headers$/.test(name)) bare.add(file + ': ' + m[1]);
    }
  }
  assert.deepEqual([...bare].sort(), Object.keys(NO_TYPED_TEXT).sort());
});

test('checkTextCells finds a cell that holds a formula, by tab and row, and never its text', () => {
  const { exported: x } = load(['00_SharedConfig.js', '92_DataAxioms.js'], ['textCellsReport_']);
  const tab = (name, grid) => ({ getName: () => name, getLastRow: () => grid.length,
    getDataRange: () => ({ getFormulas: () => grid }) });
  const out = x.textCellsReport_({ getSheets: () => [tab('Clean', [['', ''], ['', '']]), tab('Empty', []),
    tab('WarmUpQueue', [['', ''], ['', '=1+1'], ['', ''], ['=A1', '=B1']])] });
  assert.equal(JSON.stringify(out), JSON.stringify([{ tab: 'WarmUpQueue', cells: 3, rows: [2, 4] }]));
});
