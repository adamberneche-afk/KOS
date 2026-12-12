'use strict';
// The feedback history on a student's page (90_FeedbackHistory.js, sprint 6.2,
// 3A): the AI feedback comments a student was given, read live from their
// files through the Drive API (v3), never copied. Only this teacher's students
// this year; only feedback this account posted; a deck's comments and a
// form's feedback page are read too. Made-up students and text only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js',
  '80_WarmUpPoints.js', '07_TeacherDashboard.js', '29_StudentContextAggregator.js', '22_LessonContextHandler.js', '63_DocHeader.js', '90_FeedbackHistory.js'].map(S);
const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const AMY = ['1234567', 'example.invalid'].join('@');
const BEN = ['7654321', 'example.invalid'].join('@');
const FEEDBACK = (when, result) => 'CAS feedback (AI), ' + when + '\nResult: ' + result + '\n\nMade-up feedback.';

// A Drive v3 stand-in: comments by file ID; a file in `broken` throws.
function fakeDrive(byFile, broken) {
  const asked = [];
  return {
    asked,
    Comments: {
      list(fileId, opts) {
        asked.push(fileId);
        assert.equal(opts.includeDeleted, true, 'deleted comments asked for too');
        if ((broken || []).includes(fileId)) throw new Error('File not found');
        return { comments: JSON.parse(JSON.stringify(byFile[fileId] || [])) };
      },
    },
  };
}

function setUp(byFile, broken) {
  const drive = fakeDrive(byFile, broken);
  const env = loadGasFiles(FILES, ['getFeedbackHistory', 'feedbackCommentView_', 'FH_FEEDBACK_RE', 'LEDGER', 'LEDGER_COL_COUNT',
    'FORM_SNAPSHOTS_HEADERS', 'FS'], { Drive: drive });
  const { sandbox, exported } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  props.setProperty('FEEDBACK_AS_COMMENT', 'all');
  const L = exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(exported.LEDGER_COL_COUNT).fill('h'));
  const row = (email, teacher, fileId, url, configId) => {
    const r = new Array(exported.LEDGER_COL_COUNT).fill('');
    r[L.TIMESTAMP] = new sandbox.Date(); r[L.GOOGLE_ID] = email; r[L.TEACHER_EMAIL] = teacher;
    r[L.FILE_ID] = fileId; r[L.ADMIN_FILE_URL] = url; r[L.CONFIG_ID] = configId;
    r[L.COURSE_NAME] = 'Sports & Entertainment Marketing'; r[L.STUDENT_NAME] = 'Made Up';
    return r;
  };
  ledger.appendRow(row(AMY, TEACHER, 'doc1', 'https://docs.google.com/document/d/doc1/edit', 'cfg-doc'));
  ledger.appendRow(row(AMY, TEACHER, 'deck1', 'https://docs.google.com/presentation/d/deck1/edit', 'cfg-deck'));
  ledger.appendRow(row(AMY, TEACHER, 'form1', 'https://docs.google.com/forms/d/form1/edit', 'cfg-form'));
  ledger.appendRow(row(AMY, 'someone.else@example.com', 'docX', 'https://docs.google.com/document/d/docX/edit', 'cfg-x'));
  ledger.appendRow(row(BEN, 'someone.else@example.com', 'docB', 'https://docs.google.com/document/d/docB/edit', 'cfg-b'));
  const snaps = ss.insertSheet('FormSnapshots');
  snaps.appendRow(exported.FORM_SNAPSHOTS_HEADERS);
  const snap = (work, doc) => { const r = new Array(exported.FORM_SNAPSHOTS_HEADERS.length).fill(''); r[exported.FS.FORM_FILE_ID] = work; r[exported.FS.SNAPSHOT_DOC_ID] = doc; return r; };
  snaps.appendRow(snap('deck1', 'deckPage1'));
  snaps.appendRow(snap('form1', 'formPage1'));
  return Object.assign(env, { drive });
}

const plain = (x) => JSON.parse(JSON.stringify(x));

test('the student\'s feedback comments, newest first, from their doc, deck, and form and deck feedback pages', () => {
  const me = { me: true }, student = { me: false };
  const { exported, drive } = setUp({
    doc1: [
      { id: 'a', content: FEEDBACK('Dec 1, 9:00 AM', '✏️ Revise, then submit again.'), createdTime: '2026-12-01T14:00:00Z', author: me,
        resolved: true, replies: [
          { content: 'I fixed the intro.', createdTime: '2026-12-02T14:00:00Z', author: student },
          { action: 'resolve', content: '', createdTime: '2026-12-02T15:00:00Z', author: student }] },
      { id: 'b', content: FEEDBACK('Dec 3, 9:00 AM', '✅ Passed.'), createdTime: '2026-12-03T14:00:00Z', author: me, replies: [] },
      { id: 'r', content: 'Your reflection (Dec 1). This is for you to look back at.', createdTime: '2026-12-01T13:00:00Z', author: me },
      { id: 's', content: 'CAS feedback (AI), not really: a student typed this', createdTime: '2026-12-04T13:00:00Z', author: student },
      { id: 'd', deleted: true, content: '', createdTime: '2026-11-20T13:00:00Z', author: me },
    ],
    deck1: [{ id: 'k', content: FEEDBACK('Dec 5, 9:00 AM', '✅ Passed.'), createdTime: '2026-12-05T14:00:00Z', author: me }],
    deckPage1: [{ id: 'old', content: 'Feedback, Nov 10\nResult: Revise\n\nEarlier wording.', createdTime: '2026-11-10T14:00:00Z', author: me }],
    formPage1: [],
  });
  const res = plain(exported.getFeedbackHistory(AMY.toUpperCase()));
  assert.equal(res.success, true);
  assert.deepEqual(drive.asked.sort(), ['deck1', 'deckPage1', 'doc1', 'formPage1'], 'never the form itself, never another teacher\'s row');
  assert.equal(res.total, 5);
  assert.equal(res.assignments.length, 2, 'the form part with no feedback yet is left out');
  const [deck, doc] = res.assignments;
  assert.deepEqual(deck.comments.map((c) => [c.result, c.onDeck, c.url]), [
    ['Passed', true, 'https://docs.google.com/presentation/d/deck1/edit?disco=k'],
    ['Revise', false, 'https://docs.google.com/document/d/deckPage1/edit?disco=old']]);
  assert.deepEqual(doc.comments.map((c) => [c.result, c.resolved, c.deleted, c.replies.length]), [
    ['Passed', false, false, 0], ['Revise', true, false, 1], ['', false, true, 0]],
  'not the reflection, not a student\'s look-alike; the deleted one shown as deleted, with no text');
  assert.equal(doc.comments[1].replies[0].text, 'I fixed the intro.');
  assert.equal(doc.comments[1].replies[0].byYou, false);
  assert.ok(doc.comments[1].resolvedAt, 'when it was resolved');
  assert.equal(doc.comments[2].text, '');
});

test('only this teacher\'s students this year, and a file that won\'t open is counted, not fatal', () => {
  const { exported } = setUp({}, ['doc1']);
  assert.equal(exported.getFeedbackHistory(BEN).success, false);
  const res = plain(exported.getFeedbackHistory(AMY));
  assert.equal(res.success, true);
  assert.equal(res.unreadable, 1);
});

test('the feedback test is the same as 37\'s repost uses', () => {
  const src = fs.readFileSync(S('37_FlowInputBuilder.js'), 'utf8');
  const m = /function _fiFeedbackCommentsIn_[\s\S]*?(\/\^\(CAS feedback[^\n]*?\/)\.test/.exec(src);
  assert.ok(m, '37 still tests the prefix with a regex');
  assert.equal(m[1], String(setUp({}).exported.FH_FEEDBACK_RE));
});

test('the panel is placed on the student page and calls the server function', () => {
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  const panel = fs.readFileSync(S('90b_FeedbackHistoryPanel.html'), 'utf8');
  assert.match(page, /feedbackHistoryHtml\(data\)/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /feedbackHistoryPanelHtml_\(\)/);
  assert.match(panel, /\.getFeedbackHistory\(key\)/);
  assert.match(panel, /safeDocUrl\(c\.url\)/, 'links checked before they are used');
});
