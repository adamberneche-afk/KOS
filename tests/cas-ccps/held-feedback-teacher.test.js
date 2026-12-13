'use strict';
// Held feedback read and released from the Teacher Dashboard (39h, 39i, 39j;
// the 7.7 dashboard UX audit's defect 1): a HELD Flow 2 result gets its own
// row and a panel, not the turn-in score review, and Release marks it
// RELEASED for the Ledger's next harvest, for this teacher's work only.
// Made-up students and text only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00g_HeaderMap.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00i_CasTheme.js',
  '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '07_TeacherDashboard.js', '80b_WarmUpPointsPanel.js', '81_FragileConcepts.js',
  '82_DoneForYou.js', '36b_LastWeekParentReport.js', '83_FamilyContactLog.js', '85_HomeLanguage.js', '90_FeedbackHistory.js',
  '91_TalkRequests.js', '91d_TalkRequestTeacher.js', '84_ClassMap.js', '56_LessonPacing.js', '39h_HeldFeedbackRows.js',
  '39i_HeldFeedbackTeacher.js'].map(S);
const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const plain = (x) => JSON.parse(JSON.stringify(x));

function setUp() {
  const { sandbox, exported } = loadGasFiles(FILES, ['getHeldFeedback', 'releaseHeldFeedbackFor', 'resolveDisplay_', 'resolveClass_',
    'heldFeedbackPanelHtml_', 'LEDGER', 'LEDGER_COL_COUNT']);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const L = exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(exported.LEDGER_COL_COUNT).fill('h'));
  const row = (configId, fileId, teacher) => {
    const r = new Array(exported.LEDGER_COL_COUNT).fill('');
    r[L.GOOGLE_ID] = configId + '@example.invalid'; r[L.TEACHER_EMAIL] = teacher; r[L.CONFIG_ID] = configId; r[L.FILE_ID] = fileId;
    return r;
  };
  ledger.appendRow(row('cfgA', 'fileA', TEACHER));
  ledger.appendRow(row('cfgB', 'fileB', TEACHER));
  ledger.appendRow(row('cfgX', 'fileX', 'someone.else@example.com'));
  // FlowInput's columns in another order than 37's: 39i finds them by name.
  const fi = ss.insertSheet('FlowInput');
  fi.appendRow(['ConfigID', 'Timestamp', 'GeminiFullOutput', 'StudentFileID', 'ReadyStatus']);
  fi.appendRow(['asgA', '', 'Made-up feedback for A: <b>name your evidence</b>.', 'fileA', 'HELD']);   // row 2
  fi.appendRow(['asgB', '', 'B, the first result.', 'fileB', 'HELD']);                                   // row 3
  fi.appendRow(['asgX', '', 'Another teacher\'s student.', 'fileX', 'HELD']);                          // row 4
  fi.appendRow(['asgB', '', 'B, after a resubmission.', 'fileB', 'EVALUATED']);                        // row 5
  const status = () => fi.getDataRange().getValues().slice(1).map((r) => r[4]);
  return { exported, props, status };
}

test('a held row is its own kind on the dashboard, not the turn-in score review', () => {
  const { exported } = setUp();
  assert.equal(exported.resolveDisplay_('STAGED', 'HELD'), 'HELD FOR YOUR REVIEW');
  assert.equal(exported.resolveClass_('HELD FOR YOUR REVIEW'), 'held');
  assert.equal(exported.resolveClass_('PENDING REVIEW'), 'pending-review');
});

test('the teacher reads a held result, releases it, and only that row turns RELEASED', () => {
  const { exported, status } = setUp();
  const got = plain(exported.getHeldFeedback('cfgA'));
  assert.equal(got.success, true);
  assert.deepEqual(got.items, [{ row: 2, text: 'Made-up feedback for A: <b>name your evidence</b>.', superseded: false }]);
  const out = plain(exported.releaseHeldFeedbackFor('cfgA'));
  assert.deepEqual([out.success, out.released, out.superseded], [true, 1, 0]);
  assert.match(out.note, /next harvest/);
  assert.deepEqual(status(), ['RELEASED', 'HELD', 'HELD', 'EVALUATED']);
  const after = plain(exported.getHeldFeedback('cfgA'));
  assert.deepEqual([after.items, after.released], [[], true]);
  assert.match(plain(exported.releaseHeldFeedbackFor('cfgA')).note, /Nothing is held/);
});

test('a held result the student has resubmitted since is cleared as SUPERSEDED, never posted', () => {
  const { exported, status } = setUp();
  assert.equal(plain(exported.getHeldFeedback('cfgB')).items[0].superseded, true);
  const out = plain(exported.releaseHeldFeedbackFor('cfgB'));
  assert.deepEqual([out.released, out.superseded], [0, 1]);
  assert.match(out.note, /submitted again/);
  assert.deepEqual(status(), ['HELD', 'SUPERSEDED', 'HELD', 'EVALUATED']);
});

test('another teacher\'s work, an unknown ConfigID, or someone not the teacher: refused, nothing changed', () => {
  const { exported, props, status } = setUp();
  for (const id of ['cfgX', 'nope', '']) {
    assert.match(plain(exported.getHeldFeedback(id)).error, /not in your classes/);
    assert.match(plain(exported.releaseHeldFeedbackFor(id)).error, /not in your classes/);
  }
  props.setProperty('TEACHER_EMAIL', 'someone.else@example.com');
  assert.deepEqual(plain(exported.releaseHeldFeedbackFor('cfgA')), { success: false, error: 'Not authorized.' });
  assert.deepEqual(status(), ['HELD', 'HELD', 'HELD', 'EVALUATED']);
});

// The panel's client script, run with the page's helpers stubbed.
function panel() {
  const html = fs.readFileSync(S('39j_HeldFeedbackPanel.html'), 'utf8');
  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const ctx = { document: { addEventListener() {} }, esc, escNum: (n) => String(Number(n) || 0), jsAttr: (s) => esc(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")) };
  vm.createContext(ctx);
  vm.runInContext(script + '\nthis.heldRowStep = heldRowStep; this.heldFeedbackBodyHtml = heldFeedbackBodyHtml;', ctx);
  return ctx;
}

test('the panel shows the result escaped, names the row to edit, and says when a resubmission replaces it', () => {
  const p = panel();
  const body = p.heldFeedbackBodyHtml({ items: [{ row: 2, text: 'Made-up <b>feedback</b>', superseded: false }] });
  assert.match(body, /Made-up &lt;b&gt;feedback&lt;\/b&gt;/);
  assert.match(body, /GeminiFullOutput cell in the Central Ledger's FlowInput tab, row 2/);
  assert.match(p.heldFeedbackBodyHtml({ items: [{ row: 3, text: 'x', superseded: true }] }), /submitted again since/);
  assert.match(p.heldFeedbackBodyHtml({ items: [], released: true }), /was released/);
  const step = p.heldRowStep({ configId: "cfg'A", name: 'Made Up' });
  assert.match(step, /openHeldFeedback\(/);
  assert.match(step, /Read and release/);
  assert.doesNotMatch(step, /openScoreReview/);
});

test('the dashboard places the panel, and its buttons call the two server functions', () => {
  const { exported } = setUp();
  assert.match(exported.heldFeedbackPanelHtml_(), /id="hf-backdrop"/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /heldFeedbackPanelHtml_\(\)/);
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /s\.statusClass === "held"\) reviewNextStep = heldRowStep\(s\)/);
  const html = fs.readFileSync(S('39j_HeldFeedbackPanel.html'), 'utf8');
  assert.match(html, /\.getHeldFeedback\(configId\)/);
  assert.match(html, /\.releaseHeldFeedbackFor\(_hf\.configId\)/);
});
