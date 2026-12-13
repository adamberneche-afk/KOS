'use strict';
// Access policy, intake half (cas-ccps/scripts/02_Form1_IntakeAndWorkspaceGenerator.js):
// a student's doc is visible only to that student and the teacher who
// assigned it. The doc used to be moved into a "Block - Class - Teacher"
// folder that every student in the class could view, so every classmate
// inherited access to it. The assigning teacher also came from the form's
// student-typed "Teacher Email"; it now comes from MatrixRegistry.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = [S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('29_StudentContextAggregator.js'), S('63_DocHeader.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js'), S('54_StudentAssignments.js'),
  S('55b_LessonAssignmentData.js'), S('68_LessonParts.js')];

function load() {
  return loadGasFiles(FILES, ['shareToStudentDrive_', 'fetchAssignment_', 'getConfig_', 'intakeStudent_', 'INTAKE_NOT_SHARED_NOTE']);
}

test('shareToStudentDrive_: the student can edit, the assigning teacher can comment, nobody else has access', () => {
  const { exported, sandbox } = load();
  const doc = sandbox.DocumentApp.create('Unit 1 — Alice');
  const file = sandbox.DriveApp.getFileById(doc.getId());
  const parentBefore = file._parent;

  exported.shareToStudentDrive_({}, file, '1234567@ccpsnet.net', 'teacher@ccpsnet.net');

  assert.equal(file._access('1234567@ccpsnet.net'), 'editor');
  assert.equal(file._access('teacher@ccpsnet.net'), 'commenter');
  assert.equal(file.getEditors().length + file.getViewers().length, 2, 'no one else');
  assert.equal(file._parent, parentBefore, 'the doc is not moved into a class-wide shared folder');
});

test('fetchAssignment_: the assigning teacher is the matrix owner from MatrixRegistry', () => {
  const { exported, sandbox } = load();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Ms. Owner', 'Owner.Teacher@ccpsnet.net', matrix.getId(), new Date()]);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(13).fill('h'));
  const row = new Array(13).fill('');
  row[0] = 'CFG-1'; row[1] = 'Unit 1'; row[11] = 'LIVE';
  tm.appendRow(row);

  const cfg = exported.getConfig_();
  const a = exported.fetchAssignment_(cfg, 'CFG-1');
  assert.equal(a.teacherEmail, 'owner.teacher@ccpsnet.net');
  assert.equal(a.teacherName, 'Ms. Owner');
});

// 2026-10-29: a rollout run made about 20 docs before its time budget,
// because intake looked up the assignment, the prompt doc, the folders and
// the Ledger again for every student. They're kept for the run now.
test('intakeStudent_: a run of one lesson looks up the matrix, the prompt doc and shared folders once', () => {
  const { exported, sandbox } = load();
  const { FakeDriveFolder } = require('../harness/gas-sandbox');
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Ms. Owner', 'owner@ccpsnet.net', matrix.getId(), new Date()]);
  const prompt = sandbox.DocumentApp.create('Prompt');
  prompt.getBody().appendParagraph('Assignment: Write a plan.');
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(15).fill('h'));
  const row = new Array(15).fill('');
  row[0] = 'CFG-1'; row[1] = 'Unit 1'; row[11] = 'LIVE'; row[12] = prompt.getId();
  tm.appendRow(row);
  ledger.insertSheet('Ledger').appendRow(new Array(19).fill('h'));
  const root = new FakeDriveFolder('Admin', 'admin-root');
  sandbox.DriveApp._registerFolder(root);
  props.setProperty('ADMIN_ROOT_FOLDER_ID', root.getId());
  const template = sandbox.DocumentApp.create('Master');
  props.setProperty('MASTER_STUDENT_TEMPLATE_ID', template.getId());

  // makeCopy: a new doc, as Drive would make.
  const realFile = sandbox.DriveApp.getFileById.bind(sandbox.DriveApp);
  sandbox.DriveApp.getFileById = (id) => {
    const f = realFile(id);
    if (id === template.getId()) f.makeCopy = (name) => realFile(sandbox.DocumentApp.create(name).getId());
    return f;
  };
  const opened = {};
  const realOpen = sandbox.SpreadsheetApp.openById.bind(sandbox.SpreadsheetApp);
  sandbox.SpreadsheetApp.openById = (id) => { opened[id] = (opened[id] || 0) + 1; return realOpen(id); };
  const realDoc = sandbox.DocumentApp.openById.bind(sandbox.DocumentApp);
  let promptOpens = 0;
  sandbox.DocumentApp.openById = (id) => { if (id === prompt.getId()) promptOpens++; return realDoc(id); };
  const realFind = FakeDriveFolder.prototype.getFoldersByName;
  const looked = [];
  FakeDriveFolder.prototype.getFoldersByName = function (name) { looked.push(name); return realFind.call(this, name); };
  try {
    const cfg = exported.getConfig_();
    ['1111111', '2222222', '3333333'].forEach((id, i) => {
      const res = exported.intakeStudent_(cfg, { googleId: id + '@ccpsnet.net', studentName: 'S' + i, block: '3',
        className: '8175 Marketing', subject: '8175', courseName: '8175 Marketing', period: '3',
        teacherName: 'Ms. Owner', teacherEmail: 'owner@ccpsnet.net', unitConfigId: 'CFG-1' });
      assert.equal(res.ok, true, JSON.stringify(res));
    });
  } finally {
    FakeDriveFolder.prototype.getFoldersByName = realFind;
  }
  assert.equal(opened[matrix.getId()], 1, 'the matrix is read once');
  assert.ok(opened[ledger.getId()] <= 3, 'the Ledger opens don\'t grow with the students: ' + opened[ledger.getId()]);
  assert.equal(promptOpens, 1, 'the prompt doc is read once');
  assert.deepEqual(looked.filter((n) => n === '8175').length, 1, 'a shared folder level is looked up once');
  assert.equal(looked.filter((n) => /^S\d$/.test(n)).length, 3, 'each student\'s own folder is still found or made');
  assert.equal(ledger.getSheetByName('Ledger').getLastRow(), 4, 'three Ledger rows');
});

// X1 audit defect 4: a student share that fails is no longer only logged.
// The doc and its row are still made (so no run repeats it), the row's Notes
// says it isn't shared, and the result says so for the roster's count.
test('intakeStudent_: a failed student share is noted on the Ledger row and returned as shareFailed', () => {
  const { exported, sandbox } = load();
  const { FakeDriveFolder } = require('../harness/gas-sandbox');
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Ms. Owner', 'owner@ccpsnet.net', matrix.getId(), new Date()]);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(15).fill('h'));
  const row = new Array(15).fill('');
  row[0] = 'CFG-1'; row[1] = 'Unit 1'; row[11] = 'LIVE';
  tm.appendRow(row);
  ledger.insertSheet('Ledger').appendRow(new Array(19).fill('h'));
  const root = new FakeDriveFolder('Admin', 'admin-root');
  sandbox.DriveApp._registerFolder(root);
  props.setProperty('ADMIN_ROOT_FOLDER_ID', root.getId());
  const template = sandbox.DocumentApp.create('Master');
  props.setProperty('MASTER_STUDENT_TEMPLATE_ID', template.getId());
  // The copy's student share fails for one account, as Drive's does for an
  // account Google doesn't know yet.
  const realFile = sandbox.DriveApp.getFileById.bind(sandbox.DriveApp);
  sandbox.DriveApp.getFileById = (id) => {
    const f = realFile(id);
    if (id === template.getId()) {
      f.makeCopy = (name) => {
        const copy = realFile(sandbox.DocumentApp.create(name).getId());
        const add = copy.addEditor.bind(copy);
        copy.addEditor = (who) => { if (who === '2222222@ccpsnet.net') throw new Error('Invalid email'); return add(who); };
        return copy;
      };
    }
    return f;
  };
  const cfg = exported.getConfig_();
  const intake = (id) => exported.intakeStudent_(cfg, { googleId: id + '@ccpsnet.net', studentName: 'S' + id, block: '3',
    className: '8175 Marketing', subject: '8175', courseName: '8175 Marketing', period: '3',
    teacherName: 'Ms. Owner', teacherEmail: 'owner@ccpsnet.net', unitConfigId: 'CFG-1' });
  const ok = intake('1111111');
  const failed = intake('2222222');
  assert.equal(ok.ok, true);
  assert.equal(ok.shareFailed, false);
  assert.equal(failed.ok, true, 'the doc is made: a rerun would only skip the student as already enrolled');
  assert.equal(failed.shareFailed, true);
  const rows = ledger.getSheetByName('Ledger').getDataRange().getValues();
  assert.deepEqual(rows.slice(1).map((r) => [r[12], r[14]]), [
    ['ACTIVE', ''],
    ['ACTIVE', exported.INTAKE_NOT_SHARED_NOTE],
  ]);
});

// The intake form (skipIfEnrolled) makes nothing for a lesson the student
// already has (audit X1 defect 6); a caller that checks first doesn't pass it.
test('intakeStudent_: with skipIfEnrolled, a second submission for the same lesson makes nothing', () => {
  const { exported, sandbox } = load();
  const { FakeDriveFolder } = require('../harness/gas-sandbox');
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Ms. Owner', 'owner@ccpsnet.net', matrix.getId(), new Date()]);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(15).fill('h'));
  ['CFG-1', 'CFG-2'].forEach((id) => { const row = new Array(15).fill(''); row[0] = id; row[1] = 'Unit'; row[11] = 'LIVE'; tm.appendRow(row); });
  ledger.insertSheet('Ledger').appendRow(new Array(19).fill('h'));
  const root = new FakeDriveFolder('Admin', 'admin-root');
  sandbox.DriveApp._registerFolder(root);
  props.setProperty('ADMIN_ROOT_FOLDER_ID', root.getId());
  const template = sandbox.DocumentApp.create('Master');
  props.setProperty('MASTER_STUDENT_TEMPLATE_ID', template.getId());
  const realFile = sandbox.DriveApp.getFileById.bind(sandbox.DriveApp);
  sandbox.DriveApp.getFileById = (id) => {
    const f = realFile(id);
    if (id === template.getId()) f.makeCopy = (name) => realFile(sandbox.DocumentApp.create(name).getId());
    return f;
  };
  const cfg = exported.getConfig_();
  const intake = (unit, skip) => exported.intakeStudent_(cfg, { googleId: '1111111@ccpsnet.net', studentName: 'S', block: '3',
    className: '8175 Marketing', subject: '8175', courseName: '8175 Marketing', period: '3',
    teacherName: 'Ms. Owner', teacherEmail: 'owner@ccpsnet.net', unitConfigId: unit, skipIfEnrolled: skip });
  assert.equal(intake('CFG-1', true).ok, true);
  assert.deepEqual(intake('CFG-1', true), { ok: false, code: 'ALREADY_ENROLLED' });
  assert.equal(intake('CFG-2', true).ok, true, 'another lesson is still made');
  assert.equal(ledger.getSheetByName('Ledger').getLastRow() - 1, 2);
  assert.equal(intake('CFG-1', false).ok, true, 'without the flag nothing is checked');
});

test('shareToStudentDrive_ returns false only when the student\'s share fails', () => {
  const { exported } = load();
  const quiet = { addEditor() {}, addCommenter() {} };
  assert.equal(exported.shareToStudentDrive_({}, quiet, '1234567@ccpsnet.net', ''), true);
  assert.equal(exported.shareToStudentDrive_({}, quiet, '', 'teacher@ccpsnet.net'), true, 'a deferred share is not a failure');
  const broken = { addEditor() { throw new Error('Invalid email'); }, addCommenter() {} };
  assert.equal(exported.shareToStudentDrive_({}, broken, '1234567@ccpsnet.net', ''), false);
});

// ── Phase 4a: a part marked workType "form" gets a copy of its template form ──
// Made, owned and shared as a doc is (DriveApp.makeCopy into the student's
// admin folder, the student an editor unless the share is deferred), recorded
// in the Ledger's FileID with the form's own URL in AdminFileURL, SCHEDULED
// until its part unlocks (68), and never a FormApp call.
const FORM_PART = 'CAS-8177-MARKET-RESEARCH-SURVEY-DESIGN-P2';
const FORM_KEY = 'WORK_TEMPLATE_8177_MARKET_RESEARCH_SURVEY_DESIGN_P2';
// Phase 4c: a Slides part, the same way (opts.slides): the flyer lesson's
// Part 1, marked in the sandbox only (nothing is marked in PARTS.json).
const SLIDES_PART = 'CAS-8177-PROMOTIONAL-FLYER-DESIGN-P1';
const SLIDES_KEY = 'WORK_TEMPLATE_8177_PROMOTIONAL_FLYER_DESIGN_P1';
// Phase 4d: a Sheets part (opts.sheet): the budget lesson's Part 3.
const SHEET_PART = 'CAS-8177-THE-BOTTOM-LINE-P3';
const SHEET_KEY = 'WORK_TEMPLATE_8177_THE_BOTTOM_LINE_P3';
function formSetup(opts) {
  opts = opts || {};
  const part = opts.slides ? SLIDES_PART : opts.sheet ? SHEET_PART : FORM_PART;
  const key = opts.slides ? SLIDES_KEY : opts.sheet ? SHEET_KEY : FORM_KEY;
  const { FakeDriveFolder, FakeDriveFile } = require('../harness/gas-sandbox');
  const env = loadGasFiles(FILES,
    ['intakeStudent_', 'getConfig_', 'unlockNextPart_', 'workFileTypeOfUrl_', 'formSnapshotFor_', 'FORM_SNAPSHOT_NOT_SUBMITTED',
      'SLIDES_SNAPSHOT_NOT_SUBMITTED', 'refreshFormSnapshots']);
  const { exported, sandbox } = env;
  // The survey part, marked as PARTS.json would after the operator's edit.
  require('vm').runInContext("LESSON_PARTS['8177-market-research-survey-design'][1].workFileNow = 'form';" +
    "LESSON_PARTS['8177-market-research-survey-design'][1].workTemplateKey = '" + FORM_KEY + "';", sandbox);
  if (opts.slides) {
    require('vm').runInContext("LESSON_PARTS['8177-promotional-flyer-design'][0].workFileNow = 'slides';" +
      "LESSON_PARTS['8177-promotional-flyer-design'][0].workTemplateKey = '" + SLIDES_KEY + "';", sandbox);
  }
  if (opts.sheet) {
    require('vm').runInContext("LESSON_PARTS['8177-the-bottom-line'][2].workFileNow = 'sheet';" +
      "LESSON_PARTS['8177-the-bottom-line'][2].workTemplateKey = '" + SHEET_KEY + "';" +
      "LESSON_PARTS['8177-the-bottom-line'][2].sheetChecks = { formulasRequired: 3 };", sandbox);
  }
  const formAppCalls = [];
  sandbox.FormApp = new Proxy({}, { get: (_, k) => { formAppCalls.push(String(k)); return () => { throw new Error('no FormApp in 4a'); }; } });
  sandbox.SlidesApp = new Proxy({}, { get: (_, k) => { formAppCalls.push('SlidesApp.' + String(k)); return () => { throw new Error('no SlidesApp at intake'); }; } });
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Ms. Owner', 'owner@ccpsnet.net', matrix.getId(), new Date()]);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(15).fill('h'));
  const row = new Array(15).fill('');
  row[0] = part; row[1] = opts.slides ? 'Venue Promotion & Flyer Design — Part 1: Design It'
    : opts.sheet ? 'The Bottom Line — Part 3: The Bottom Line'
    : 'Venue Market Research & Survey Design — Part 2: Build the Survey'; row[11] = 'LIVE';
  tm.appendRow(row);
  ledger.insertSheet('Ledger').appendRow(new Array(19).fill('h'));
  const root = new FakeDriveFolder('Admin', 'admin-root');
  sandbox.DriveApp._registerFolder(root);
  props.setProperty('ADMIN_ROOT_FOLDER_ID', root.getId());
  props.setProperty('MASTER_STUDENT_TEMPLATE_ID', 'master-doc');
  const template = opts.sheet ? new FakeDriveFile('sheet-template', 'Blank sheet', 'application/vnd.google-apps.spreadsheet')
    : opts.slides ? new FakeDriveFile('deck-template', 'Blank deck', 'application/vnd.google-apps.presentation')
    : new FakeDriveFile('form-template', 'Your survey', 'application/vnd.google-apps.form');
  const copies = [];
  template.makeCopy = (name, folder) => {
    const f = new FakeDriveFile('form-copy-' + (copies.length + 1), name, template.getMimeType());
    f.folder = folder;
    sandbox.DriveApp._registerFile(f);
    copies.push(f);
    return f;
  };
  sandbox.DriveApp._registerFile(template);
  if (opts.template !== false) props.setProperty(key, template.getId());
  return { exported, sandbox, ledger, copies, formAppCalls };
}
const formStudent = (deferShare, unitConfigId) => ({ googleId: '1234567@ccpsnet.net', studentName: 'Ana', block: '3O',
  className: '8177', subject: '8177', courseName: '8177', period: '3', teacherName: 'Ms. Owner',
  teacherEmail: 'owner@ccpsnet.net', unitConfigId: unitConfigId || FORM_PART, deferShare });

test('intakeStudent_: a form part is a copy of its template form, recorded and SCHEDULED until it unlocks', () => {
  const { exported, sandbox, ledger, copies, formAppCalls } = formSetup();
  const opened = [];
  const realDoc = sandbox.DocumentApp.openById.bind(sandbox.DocumentApp);
  sandbox.DocumentApp.openById = (id) => { opened.push(id); return realDoc(id); };
  const res = exported.intakeStudent_(exported.getConfig_(), formStudent(true));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.workType, 'form');
  assert.equal(copies.length, 1, 'one copy of the template, not the master doc');
  const copy = copies[0];
  assert.equal(copy.getMimeType(), 'application/vnd.google-apps.form');
  assert.equal(copy.folder.getName(), 'Ana', 'in the student\'s admin folder, as a doc is');
  assert.equal(copy._access('1234567@ccpsnet.net'), null, 'not shared with the student yet');
  assert.equal(copy._access('owner@ccpsnet.net'), 'editor', 'the assigning teacher (forms have no comment role)');
  assert.deepEqual(opened, [], 'nothing stamped: no document opened');
  const r = ledger.getSheetByName('Ledger').getDataRange().getValues()[1];
  assert.equal(r[3], copy.getId(), 'FileID holds the form, as it holds a doc');
  assert.equal(r[12], 'SCHEDULED');
  assert.equal(r[16], 'https://docs.google.com/forms/d/' + copy.getId() + '/edit');
  assert.equal(exported.workFileTypeOfUrl_(r[16]), 'form');
  assert.equal(r.length, 19, 'the Ledger row keeps its width');

  // The teacher's unlock (the same share as the primary-met one) opens it.
  const sid = r[2];
  const out = exported.unlockNextPart_(exported.getConfig_(), sid, 'owner@ccpsnet.net');
  assert.equal(out.success, true, JSON.stringify(out));
  assert.equal(copy._access('1234567@ccpsnet.net'), 'editor', 'shared with the student on unlock');
  assert.equal(ledger.getSheetByName('Ledger').getDataRange().getValues()[1][12], 'ACTIVE');
  assert.deepEqual(formAppCalls, [], 'no FormApp call at intake');
});

// Phase 4b: intake also makes the form's snapshot doc, its feedback page,
// beside the form, laid out like a doc's lower half, shared as a commenter
// (the student once the part opens, the teacher now), and records it in
// FormSnapshots with the part's exact checks (marked 2026-11-09).
test('intakeStudent_: a form part gets its snapshot doc beside it, recorded in FormSnapshots, shared with the form', () => {
  const { exported, sandbox, ledger, copies } = formSetup();
  const res = exported.intakeStudent_(exported.getConfig_(), formStudent(true));
  assert.equal(res.ok, true, JSON.stringify(res));
  const snap = exported.formSnapshotFor_(ledger, copies[0].getId());
  assert.ok(snap, 'a FormSnapshots row');
  assert.equal(snap.partConfigId, FORM_PART);
  assert.deepEqual(snap.formChecks, { minQuestions: 3, collectsEmail: false, questionTypes: ['checkboxes', 'scale', 'short_answer'] },
    'the survey part\'s formChecks (PARTS.json, marked 2026-11-09)');
  const fsRow = ledger.getSheetByName('FormSnapshots').getDataRange().getValues();
  assert.deepEqual(fsRow[0], ['MadeAt', 'StudentConfigID', 'FormFileID', 'SnapshotDocID', 'PartConfigID', 'FormChecks', 'LastWrittenAt']);
  assert.equal(fsRow[1][1], ledger.getSheetByName('Ledger').getDataRange().getValues()[1][2], 'the student\'s workspace ConfigID');
  assert.ok(!JSON.stringify(fsRow[1]).includes('Ana') && !JSON.stringify(fsRow[1]).includes('@'), 'IDs only: no name or email');
  const file = sandbox.DriveApp.getFileById(snap.snapshotDocId);
  assert.equal(file._parent.getName(), 'Ana', 'in the student\'s admin folder, beside the form');
  assert.match(file.getName(), /Build the Survey — Ana — your form, as checked$/);
  assert.equal(file._access('1234567@ccpsnet.net'), null, 'not shared with the student until the part opens');
  assert.equal(file._access('owner@ccpsnet.net'), 'commenter');
  const text = sandbox.DocumentApp.openById(snap.snapshotDocId).getBody().getText();
  const at = (t) => text.indexOf(t);
  assert.ok(at('── FEEDBACK ──') !== -1 && at('── FEEDBACK ──') < at('── YOUR RESPONSE BEGINS HERE ──'), 'the feedback zone above the response');
  assert.ok(at('── YOUR RESPONSE BEGINS HERE ──') < at(exported.FORM_SNAPSHOT_NOT_SUBMITTED));
  assert.ok(at(exported.FORM_SNAPSHOT_NOT_SUBMITTED) < at('[CONFIG_ID: ' + fsRow[1][1] + ']'));
  assert.ok(sandbox.DocumentApp.openById(snap.snapshotDocId).getHeader().getText().includes('Feedback: not submitted yet'));

  // The unlock shares the feedback page with the form.
  exported.unlockNextPart_(exported.getConfig_(), fsRow[1][1], 'owner@ccpsnet.net');
  assert.equal(file._access('1234567@ccpsnet.net'), 'commenter', 'the student reads it and can\'t change what was judged');

  // Shared now: the student is a commenter at once.
  const now = formSetup();
  now.exported.intakeStudent_(now.exported.getConfig_(), formStudent(false));
  const s2 = now.exported.formSnapshotFor_(now.ledger, now.copies[0].getId());
  assert.equal(now.sandbox.DriveApp.getFileById(s2.snapshotDocId)._access('1234567@ccpsnet.net'), 'commenter');
});

test('intakeStudent_: a form part shared now is the student\'s to edit; with no template set it refuses, writing nothing', () => {
  const now = formSetup();
  const res = now.exported.intakeStudent_(now.exported.getConfig_(), formStudent(false));
  assert.equal(res.ok, true);
  assert.equal(now.copies[0]._access('1234567@ccpsnet.net'), 'editor');
  assert.equal(now.ledger.getSheetByName('Ledger').getDataRange().getValues()[1][12], 'ACTIVE');

  const none = formSetup({ template: false });
  const r2 = none.exported.intakeStudent_(none.exported.getConfig_(), formStudent(true));
  assert.deepEqual(r2, { ok: false, code: 'NO_WORK_TEMPLATE', workType: 'form' });
  assert.equal(none.copies.length, 0);
  assert.equal(none.ledger.getSheetByName('Ledger').getLastRow(), 1, 'no Ledger row');
});

// refreshFormSnapshots(), by hand from the editor: a part's formChecks
// changed after its copies were made reach FormSnapshots, and a form copy
// with no snapshot doc gets one (the student shares only once it is open).
test('refreshFormSnapshots: new checks rewritten from the parts data; a missing snapshot doc made', () => {
  const env = formSetup();
  const { exported, sandbox, ledger, copies } = env;
  exported.intakeStudent_(exported.getConfig_(), formStudent(false));
  copies[0]._parent = copies[0].folder;
  require('vm').runInContext("LESSON_PARTS['8177-market-research-survey-design'][1].formChecks = { minQuestions: 3, collectsEmail: false };", sandbox);
  // A second form copy on the Ledger with no FormSnapshots row.
  const L = ledger.getSheetByName('Ledger');
  const r = L.getDataRange().getValues()[1].slice();
  r[2] = 'VDOE-OTHER'; r[3] = copies[0].getId() + '-b'; r[16] = 'https://docs.google.com/forms/d/' + r[3] + '/edit';
  const { FakeDriveFile } = require('../harness/gas-sandbox');
  const other = new FakeDriveFile(r[3], 'copy b', 'application/vnd.google-apps.form');
  other._parent = copies[0].folder;
  sandbox.DriveApp._registerFile(other);
  L.appendRow(r);
  const out = exported.refreshFormSnapshots();
  assert.deepEqual(out, { made: 1, updated: 1, failed: 0 });
  assert.deepEqual(exported.formSnapshotFor_(ledger, copies[0].getId()).formChecks, { minQuestions: 3, collectsEmail: false });
  const made = exported.formSnapshotFor_(ledger, r[3]);
  assert.ok(made, 'a snapshot doc for the copy that had none');
  assert.equal(sandbox.DriveApp.getFileById(made.snapshotDocId)._access('1234567@ccpsnet.net'), 'commenter', 'open: shared');
  assert.deepEqual(exported.refreshFormSnapshots(), { made: 0, updated: 0, failed: 0 }, 'a second run changes nothing');
});

// Phase 4c: a Slides part is a copy of its template deck, made with Drive
// (no SlidesApp call), the teacher a commenter as on a doc, the Ledger URL a
// /presentation/d/ link, a snapshot doc beside it with the default checks,
// both shared with the student when the part unlocks.
test('intakeStudent_: a Slides part is a copy of its template deck, the teacher a commenter, its snapshot doc beside it', () => {
  const { exported, sandbox, ledger, copies, formAppCalls } = formSetup({ slides: true });
  const res = exported.intakeStudent_(exported.getConfig_(), formStudent(true, SLIDES_PART));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.workType, 'slides');
  assert.equal(copies.length, 1);
  const copy = copies[0];
  assert.equal(copy.getMimeType(), 'application/vnd.google-apps.presentation');
  assert.equal(copy._access('1234567@ccpsnet.net'), null, 'not shared with the student yet');
  assert.equal(copy._access('owner@ccpsnet.net'), 'commenter', 'the teacher comments on a deck, as on a doc');
  const r = ledger.getSheetByName('Ledger').getDataRange().getValues()[1];
  assert.equal(r[16], 'https://docs.google.com/presentation/d/' + copy.getId() + '/edit');
  assert.equal(exported.workFileTypeOfUrl_(r[16]), 'slides');
  assert.equal(r[12], 'SCHEDULED');
  const snap = exported.formSnapshotFor_(ledger, copy.getId());
  assert.ok(snap, 'a FormSnapshots row for the deck');
  assert.equal(snap.partConfigId, SLIDES_PART);
  assert.deepEqual(JSON.parse(String(snap.checksRaw)), { minSlides: 1 }, 'an unmarked part: the defaults');
  const file = sandbox.DriveApp.getFileById(snap.snapshotDocId);
  assert.match(file.getName(), /Design It — Ana — your slides, as checked$/);
  assert.equal(file._access('owner@ccpsnet.net'), 'commenter');
  const text = sandbox.DocumentApp.openById(snap.snapshotDocId).getBody().getText();
  assert.ok(text.includes(exported.SLIDES_SNAPSHOT_NOT_SUBMITTED));
  assert.match(text, /copies the words on your slides, your speaker notes/);
  assert.match(text, /The copy of your slides ends above/);
  exported.unlockNextPart_(exported.getConfig_(), r[2], 'owner@ccpsnet.net');
  assert.equal(copy._access('1234567@ccpsnet.net'), 'editor', 'the deck is shared on unlock');
  assert.equal(file._access('1234567@ccpsnet.net'), 'commenter', 'and its feedback page with it');
  assert.deepEqual(formAppCalls, [], 'no FormApp or SlidesApp call at intake');

  const none = formSetup({ slides: true, template: false });
  assert.deepEqual(none.exported.intakeStudent_(none.exported.getConfig_(), formStudent(true, SLIDES_PART)),
    { ok: false, code: 'NO_WORK_TEMPLATE', workType: 'slides' });
  assert.equal(none.copies.length, 0);
});

// Phase 4d: a Sheets part, the same way; its sheetChecks recorded.
test('intakeStudent_: a Sheets part is a copy of its template sheet, the teacher a commenter, its checks recorded', () => {
  const { exported, sandbox, ledger, copies } = formSetup({ sheet: true });
  const opened = [];
  const realSs = sandbox.SpreadsheetApp.openById.bind(sandbox.SpreadsheetApp);
  sandbox.SpreadsheetApp.openById = (id) => { opened.push(id); return realSs(id); };
  const res = exported.intakeStudent_(exported.getConfig_(), formStudent(false, SHEET_PART));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.workType, 'sheet');
  const copy = copies[0];
  assert.equal(copy.getMimeType(), 'application/vnd.google-apps.spreadsheet');
  assert.equal(copy._access('1234567@ccpsnet.net'), 'editor');
  assert.equal(copy._access('owner@ccpsnet.net'), 'commenter');
  assert.ok(!opened.includes(copy.getId()), 'intake never opens the student\'s sheet');
  const r = ledger.getSheetByName('Ledger').getDataRange().getValues()[1];
  assert.equal(r[16], 'https://docs.google.com/spreadsheets/d/' + copy.getId() + '/edit');
  assert.equal(exported.workFileTypeOfUrl_(r[16]), 'sheet');
  const snap = exported.formSnapshotFor_(ledger, copy.getId());
  assert.deepEqual(JSON.parse(String(snap.checksRaw)), { formulasRequired: 3, minFilledCells: 1 });
  const text = sandbox.DocumentApp.openById(snap.snapshotDocId).getBody().getText();
  assert.match(text, /Not submitted yet\. Build your sheet/);
  assert.equal(sandbox.DriveApp.getFileById(snap.snapshotDocId)._access('1234567@ccpsnet.net'), 'commenter');
});

// 2026-11-15: a snapshot doc made by refreshFormSnapshots() is named by the
// lesson, as at intake, not by the Ledger's CourseName column (the roster
// import writes the Canvas course name there). A row StudentAssignments
// doesn't have keeps the column.
test('refreshFormSnapshots: a new snapshot doc takes the lesson name, not the Ledger\'s course name', () => {
  const COURSE = 'Sports Entertainment and Event Management';
  for (const recorded of [true, false]) {
    const { exported, sandbox, ledger, copies } = formSetup();
    exported.intakeStudent_(exported.getConfig_(), formStudent(false));
    copies[0]._parent = copies[0].folder;
    const L = ledger.getSheetByName('Ledger');
    const r = L.getDataRange().getValues()[1].slice();
    r[2] = 'VDOE-ROLL'; r[3] = copies[0].getId() + '-r'; r[16] = 'https://docs.google.com/forms/d/' + r[3] + '/edit';
    r[10] = COURSE; // LEDGER.COURSE_NAME
    const { FakeDriveFile } = require('../harness/gas-sandbox');
    const copy = new FakeDriveFile(r[3], 'copy r', 'application/vnd.google-apps.form');
    copy._parent = copies[0].folder;
    sandbox.DriveApp._registerFile(copy);
    L.appendRow(r);
    if (recorded) {
      const sa = ledger.getSheetByName('StudentAssignments') || ledger.insertSheet('StudentAssignments');
      if (sa.getLastRow() < 1) sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
      sa.appendRow(['VDOE-ROLL', '1234567@ccpsnet.net', FORM_PART, new Date()]);
    }
    exported.refreshFormSnapshots();
    const made = exported.formSnapshotFor_(ledger, r[3]);
    const name = sandbox.DriveApp.getFileById(made.snapshotDocId).getName();
    if (recorded) assert.match(name, /^Venue Market Research & Survey Design — Part 2: Build the Survey — /, 'the lesson name');
    else assert.ok(name.startsWith(COURSE + ' — '), 'not recorded: the column, as before');
  }
});
