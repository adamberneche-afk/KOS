'use strict';
// cas-ccps/scripts/50_StudentDataAccess.js — brings existing sharing in line
// with the student-data access policy, and closes earlier school years. It
// never gives a student access: that is the rollout's job (58, 68).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, makeDriveAdvancedMock } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = [S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js'), S('29_StudentContextAggregator.js'), S('50_StudentDataAccess.js'),
  S('52c_Unenrolled.js'), S('68_LessonParts.js'), S('69c_DraftsPerStudent.js')];

const ALICE = '1111111@ccpsnet.net';
const BOB = '2222222@ccpsnet.net';
const TEACHER = 'teacher@ccpsnet.net';
const OTHER = 'other.teacher@ccpsnet.net';

function setup(globals) {
  const { exported, sandbox } = loadGasFiles(FILES, ['runStudentDataAccessRepair_'], Object.assign({ Drive: makeDriveAdvancedMock() }, globals));
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('CURRENT_TERM', '2026-27 S1');
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(23).fill('h'));

  // The old intake: every doc in a class folder every student could view.
  const shared = sandbox.DriveApp.getRootFolder().createFolder('_Student Shared Folders');
  sandbox.DriveApp._registerFolder(shared);
  const classFolder = shared.createFolder('A - Marketing - Ms. T');
  classFolder.addViewer(ALICE);
  classFolder.addViewer(BOB);

  function doc(name, perms) {
    const d = sandbox.DocumentApp.create(name);
    const f = sandbox.DriveApp.getFileById(d.getId());
    (perms.editors || []).forEach((e) => f.addEditor(e));
    (perms.viewers || []).forEach((e) => f.addViewer(e));
    return f;
  }
  function row(file, student, status, term, teacher, type) {
    const r = new Array(23).fill('');
    r[0] = new Date(2026, 8, 1); r[1] = student; r[2] = 'CFG-' + file.getId(); r[3] = file.getId();
    r[4] = 'Student'; r[8] = teacher === undefined ? TEACHER : teacher; r[10] = 'Marketing 8175'; r[12] = status; r[18] = term;
    r[16] = 'https://docs.google.com/' + (type || 'document') + '/d/' + file.getId() + '/edit';
    ledger.appendRow(r);
  }
  const run = (opts) => exported.runStudentDataAccessRepair_(opts);
  return { exported, sandbox, props, ss, classFolder, doc, row, run };
}

test('a dry run reports every change and makes none', () => {
  const fx = setup();
  const working = fx.doc('working', { editors: [ALICE, OTHER] });
  fx.row(working, ALICE, 'ACTIVE', '2026-27 S1');

  const r = fx.exported.runStudentDataAccessRepair_({ apply: false });

  assert.equal(r.apply, false);
  assert.ok(r.changes.some((c) => c.email === OTHER), 'another teacher\'s edit access is reported');
  assert.ok(r.changes.some((c) => c.target.startsWith('class folder')), 'the class folder is reported');
  assert.equal(working._access(OTHER), 'editor', 'nothing changed');
  assert.equal(fx.classFolder._access(BOB), 'viewer', 'nothing changed');
});

test('applying brings this year\'s docs in line and revokes last year\'s', () => {
  const fx = setup();
  const working = fx.doc('working', { editors: [ALICE, OTHER], viewers: [BOB] });
  fx.row(working, ALICE, 'ACTIVE', '2026-27 S1');
  const submitted = fx.doc('submitted', { editors: [BOB] });
  fx.row(submitted, BOB, 'COMPLIANT', '2026-27 S1');
  const lastYear = fx.doc('last year', { editors: [ALICE], viewers: [TEACHER] });
  fx.row(lastYear, ALICE, 'COMPLIANT', '2025-26 S2');
  const exportFile = fx.doc('SCR Export — 2026-09-01', {});
  exportFile.setSharing('DOMAIN', 'VIEW');

  const r = fx.exported.runStudentDataAccessRepair_({ apply: true });

  assert.equal(r.done, true);
  assert.deepEqual(r.failures, []);
  // Before submission: the student edits, the assigning teacher comments, nobody else.
  assert.equal(working._access(ALICE), 'editor');
  assert.equal(working._access(TEACHER), 'commenter');
  assert.equal(working._access(OTHER), null);
  assert.equal(working._access(BOB), null, 'a classmate loses access');
  // After submission: the student reads, can't edit.
  assert.equal(submitted._access(BOB), 'viewer');
  assert.equal(submitted._access(TEACHER), 'commenter');
  // An earlier school year: nobody but the owner.
  assert.equal(lastYear._access(ALICE), null);
  assert.equal(lastYear._access(TEACHER), null);
  // The class folder no longer shares everything in it with the class.
  assert.equal(fx.classFolder._access(ALICE), null);
  assert.equal(fx.classFolder._access(BOB), null);
  assert.equal(exportFile.getSharingAccess(), 'PRIVATE');
});

test('a second apply finds nothing left to change', () => {
  const fx = setup();
  const working = fx.doc('working', { editors: [ALICE, OTHER] });
  fx.row(working, ALICE, 'ACTIVE', '2026-27 S1');
  fx.exported.runStudentDataAccessRepair_({ apply: true });

  const again = fx.exported.runStudentDataAccessRepair_({ apply: false });
  assert.deepEqual(again.changes, []);
});

test('a run past its time budget stops, and the next run resumes where it stopped', () => {
  const fx = setup();
  const a = fx.doc('a', { editors: [ALICE, OTHER] });
  fx.row(a, ALICE, 'ACTIVE', '2026-27 S1');
  const b = fx.doc('b', { editors: [BOB, OTHER] });
  fx.row(b, BOB, 'ACTIVE', '2026-27 S1');

  const first = fx.exported.runStudentDataAccessRepair_({ apply: true, budgetMs: -1 });
  assert.equal(first.done, false);
  assert.equal(first.files, 1);
  assert.ok(fx.props.getProperty('STUDENT_DATA_ACCESS_REPAIR_CURSOR'));

  const second = fx.exported.runStudentDataAccessRepair_({ apply: true });
  assert.equal(second.done, true);
  assert.equal(b._access(OTHER), null);
  assert.equal(fx.props.getProperty('STUDENT_DATA_ACCESS_REPAIR_CURSOR'), null);
});

test('warm-up docs: open ones stay editable, closed ones are read-only, last year\'s are revoked', () => {
  const fx = setup();
  const ss = fx.sandbox.SpreadsheetApp.openById(fx.props.getProperty('CENTRAL_LEDGER_SS_ID'));
  const wr = ss.insertSheet('WarmUpRegistry');
  wr.appendRow(['warmup_id', 'queue_id', 'lesson_id', 'lesson_date', 'student_email', 'student_name',
    'teacher_email', 'doc_id', 'doc_url', 'generated_at', 'total_score', 'extra_credit', 'term',
    'extra_credit_checked']);
  const open = fx.doc('warm-up open', { editors: [ALICE] });
  const closed = fx.doc('warm-up closed', { editors: [ALICE] });
  const old = fx.doc('warm-up old', { editors: [ALICE] });
  const add = (f, term, checked) => wr.appendRow(['W', 'Q-' + f.getId(), 'L', '', ALICE, 'Alice', TEACHER,
    f.getId(), '', new Date(2026, 8, 2), 5, 0, term, checked]);
  add(open, '2026-27 S1', '');
  add(closed, '2026-27 S1', new Date());
  add(old, '2025-26 S2', new Date());

  fx.exported.runStudentDataAccessRepair_({ apply: true });

  assert.equal(open._access(ALICE), 'editor');
  assert.equal(closed._access(ALICE), 'viewer');
  assert.equal(old._access(ALICE), null);
});

// Process hardening 2b: the two Drive walks after the files stop at a cap
// or a time limit, and say so (a failure line and stoppedEarly), never a
// silent cut.
test('the class folder walk stops at its cap and reports it', () => {
  const fx = setup();
  const shared = fx.sandbox.DriveApp.getFoldersByName('_Student Shared Folders').next();
  shared.createFolder('B - Marketing - Ms. T').addViewer(ALICE);
  shared.createFolder('C - Marketing - Ms. T').addViewer(BOB);

  const r = fx.exported.runStudentDataAccessRepair_({ apply: false, maxClassFolders: 2 });

  assert.equal(r.stoppedEarly, true);
  const folders = new Set(r.changes.filter((c) => c.target.startsWith('class folder')).map((c) => c.target));
  assert.equal(folders.size, 2, 'the first two are still checked');
  const stop = r.failures.find((f) => f.target === 'class folders');
  assert.match(stop.error, /STOPPED EARLY: more than 2 class folders/);
});

test('the SCR export walk stops at its cap and reports it', () => {
  const fx = setup();
  ['2026-09-01', '2026-09-08', '2026-09-15'].forEach((d) => fx.doc('SCR Export — ' + d, {}).setSharing('DOMAIN', 'VIEW'));

  const r = fx.exported.runStudentDataAccessRepair_({ apply: true, maxExports: 2 });

  assert.equal(r.stoppedEarly, true);
  assert.equal(r.changes.filter((c) => c.target.startsWith('export')).length, 2);
  assert.match(r.failures.find((f) => f.target === 'SCR exports').error, /STOPPED EARLY: more than 2/);
});

test('past the hard stop, the Drive walks check nothing more and report it', () => {
  const fx = setup();
  fx.doc('SCR Export — 2026-09-01', {}).setSharing('DOMAIN', 'VIEW');

  const r = fx.exported.runStudentDataAccessRepair_({ apply: true, hardStopMs: -1 });

  assert.equal(r.stoppedEarly, true);
  assert.equal(fx.classFolder._access(ALICE), 'viewer', 'the class folder was not reached');
  assert.match(r.failures.find((f) => f.target === 'class folders').error, /time limit/);
  assert.match(r.failures.find((f) => f.target === 'SCR exports').error, /time limit/);
});

test('under the caps nothing stops early', () => {
  const fx = setup();
  const r = fx.exported.runStudentDataAccessRepair_({ apply: false });
  assert.equal(r.stoppedEarly, false);
  assert.deepEqual(r.failures, []);
});

// The silent-defaults audit (2026-11-23): a Drive listing that fails used to
// return as if there were nothing to fix, so the check looked clean.
test('a Drive listing that fails is reported as stopped early, never as clean', () => {
  const fx = setup();
  fx.sandbox.DriveApp.getFoldersByName = () => { throw new Error('Service Drive failed'); };
  fx.sandbox.DriveApp.searchFiles = () => { throw new Error('Service Drive failed'); };
  const r = fx.exported.runStudentDataAccessRepair_({ apply: false });
  assert.equal(r.stoppedEarly, true);
  assert.match(r.failures.find((f) => f.target === 'class folders').error, /STOPPED EARLY: Drive couldn't list them \(Service Drive failed\); none were checked/);
  assert.match(r.failures.find((f) => f.target === 'SCR exports').error, /none were checked/);
});

// Found 2026-12-27: a run during the year would have opened every lesson made
// ahead of its release, given archived and unenrolled students' files back,
// and lowered a form's teacher from editor.
test('it never gives a student access, whatever the row says; a released file they can\'t open is reported by row', () => {
  const fx = setup();
  const un = fx.ss.insertSheet('Unenrolled');
  un.appendRow(['StudentAccount', 'Course', 'UnenrolledAt', 'By']);
  un.appendRow([BOB, '8175', new Date(), 'teacher']);
  const made = [['SCHEDULED', ALICE], ['ARCHIVED', ALICE], ['ACTIVE', BOB], ['COMPLIANT', ALICE], ['ACTIVE', ALICE]].map(([status, who]) => {
    const f = fx.doc(status, { });
    fx.row(f, who, status, '2627_MP2');
    return { f, who };
  });
  const viewing = fx.doc('lowered by the teacher', { viewers: [ALICE] });
  fx.row(viewing, ALICE, 'ACTIVE', '2627_MP2');

  const r = fx.run({ apply: true });
  made.forEach(({ f, who }) => assert.equal(f._access(who), null));
  assert.equal(viewing._access(ALICE), 'viewer', 'view stays view');
  assert.ok(made.every(({ f }) => f._access(TEACHER) === 'commenter'));
  assert.equal(r.cantOpen.length, 2, 'the released, enrolled two');
  assert.ok(r.cantOpen.every((l) => /\(Ledger row [56]\)$/.test(l)), JSON.stringify(r.cantOpen));
});

test('a form: its teacher edits, the people who answer the survey stay, another editor goes', () => {
  const fx = setup();
  const form = fx.doc('survey', { editors: [ALICE, TEACHER, OTHER], viewers: [BOB] });
  form.setSharing('ANYONE_WITH_LINK', 'VIEW');
  fx.row(form, ALICE, 'ACTIVE', '2627_MP2', TEACHER, 'forms');
  fx.run({ apply: true });
  assert.deepEqual([ALICE, TEACHER, BOB, OTHER].map((e) => form._access(e)), ['editor', 'editor', 'viewer', null]);
  assert.equal(form.getSharingAccess(), 'ANYONE_WITH_LINK');

  const old = fx.doc('last year\'s survey', { editors: [ALICE, TEACHER], viewers: [BOB] });
  old.setSharing('ANYONE_WITH_LINK', 'VIEW');
  fx.row(old, ALICE, 'ACTIVE', '2526_MP4', TEACHER, 'forms');
  fx.run({ apply: true });
  assert.deepEqual([ALICE, TEACHER, BOB].map((e) => old._access(e)), [null, null, null]);
  assert.equal(old.getSharingAccess(), 'PRIVATE');
});

test('link sharing goes off on a doc, this year\'s and an earlier year\'s', () => {
  const fx = setup();
  const files = ['2627_MP1', '2526_MP4'].map((term) => {
    const f = fx.doc(term, { editors: [ALICE] });
    f.setSharing('ANYONE_WITH_LINK', 'VIEW');
    fx.row(f, ALICE, 'ACTIVE', term);
    return f;
  });
  assert.equal(fx.run({ apply: false }).changes.filter((c) => c.email === 'link sharing').length, 2);
  fx.run({ apply: true });
  assert.deepEqual(files.map((f) => f.getSharingAccess()), ['PRIVATE', 'PRIVATE']);
});

test('feedback pages go with their work: closed for an earlier year, kept this year', () => {
  const fx = setup();
  const snaps = fx.ss.insertSheet('FormSnapshots');
  snaps.appendRow(['MadeAt', 'StudentConfigID', 'FormFileID', 'SnapshotDocID', 'PartConfigID', 'FormChecks', 'LastWrittenAt']);
  const page = (work, madeAt) => {
    const f = fx.doc('page', {});
    [ALICE, TEACHER].forEach((e) => f.addCommenter(e));
    f.addViewer(BOB);
    snaps.appendRow([madeAt, 'SID', work, f.getId(), 'P', '{}', '']);
    return f;
  };
  const slides = (term) => {
    const f = fx.doc(term, { editors: [ALICE] });
    fx.row(f, ALICE, 'ACTIVE', term, TEACHER, 'presentation');
    return f.getId();
  };
  const now = page(slides('2627_MP1'), new Date(2026, 9, 1));
  const old = page(slides('2526_MP4'), new Date(2026, 4, 1));
  const orphanOld = page('gone', new Date(2026, 4, 1));
  const orphanNow = page('gone too', new Date(2026, 9, 1));
  const r = fx.run({ apply: true, now: new Date(2027, 0, 11) });
  assert.deepEqual([ALICE, TEACHER, BOB].map((e) => now._access(e)), ['commenter', 'commenter', null]);
  [old, orphanOld].forEach((f) => assert.deepEqual([ALICE, TEACHER, BOB].map((e) => f._access(e)), [null, null, null]));
  assert.equal(orphanNow._access(ALICE), 'commenter', 'whose it is can\'t be told, so it is left alone');
  assert.equal(r.leftAlone.length, 1);
});

test('a row with no year, from a later year, or naming no student or teacher is left alone and counted', () => {
  const fx = setup();
  const files = [['2728_MP1', ALICE, TEACHER], ['2627_MP1', '', TEACHER], ['2627_MP1', ALICE, '']].map(([term, who, teacher]) => {
    const f = fx.doc(term, { editors: [ALICE, OTHER] });
    fx.row(f, who, 'ACTIVE', term, teacher);
    return f;
  });
  const undated = fx.doc('undated', { editors: [ALICE, OTHER] });
  fx.row(undated, ALICE, 'ACTIVE', '');
  const ledger = fx.ss.getSheetByName('Ledger');
  ledger.getRange(ledger.getLastRow(), 1).setValue('');
  const logged = [];
  fx.sandbox.Logger.log = (m) => logged.push(String(m));
  const r = fx.run({ apply: true });
  files.concat(undated).forEach((f) => assert.deepEqual([f._access(ALICE), f._access(OTHER)], ['editor', 'editor']));
  assert.equal(r.leftAlone.length, 4);
  assert.ok(logged.some((l) => /Left alone: 2 file\(s\) whose row doesn't name both a student and a teacher, the first being/.test(l)), logged.join('\n'));
  assert.doesNotMatch(logged.join('\n'), /1111111|2222222/, 'no student in the log');
});

test('a term set to next year while this one is in session closes nothing', () => {
  const fx = setup();
  const f = fx.doc('in use', { editors: [ALICE] });
  fx.row(f, ALICE, 'ACTIVE', '2627_MP4');
  fx.props.setProperty('CURRENT_TERM', '2728_MP1');
  const on = (y, m, d) => fx.run({ apply: true, now: new Date(y, m - 1, d) });
  assert.match(on(2027, 4, 12).refused, /2026-27 runs through 2027-06-04, so the files students are using now would be closed/);
  assert.match(on(2027, 6, 4).refused, /runs through/, 'the last day is still in session');
  assert.equal(f._access(ALICE), 'editor');
  assert.equal(fx.classFolder._access(ALICE), 'viewer', 'nor any folder');
  // Next year's dates typed over this year's: it can't tell until August.
  fx.props.setProperty('MARKING_PERIOD_ENDS', '2728_MP1=2027-10-29');
  assert.match(on(2027, 7, 15).refused, /can't tell whether that year is over\. Run it on or after August 1\./);
  assert.equal(on(2027, 8, 1).refused, '');
  assert.equal(f._access(ALICE), null);
});

test('the day after the last day it closes the year, and says so when the term was never moved', () => {
  const fx = setup();
  const f = fx.doc('done', { editors: [ALICE], viewers: [TEACHER] });
  fx.row(f, ALICE, 'ARCHIVED', '2627_MP4');
  const logged = [];
  fx.sandbox.Logger.log = (m) => logged.push(String(m));
  const june = { apply: true, now: new Date(2027, 5, 5) };
  assert.equal(fx.run(june).toClose, 0);
  assert.ok(logged.some((l) => /2026-27 is over, but CURRENT_TERM is still in it, so its files stay open/.test(l)));
  assert.equal(f._access(ALICE), 'editor');
  fx.props.setProperty('CURRENT_TERM', '2728_MP1');
  const r = fx.run(june);
  assert.deepEqual([r.refused, r.toClose, r.done], ['', 1, true]);
  assert.deepEqual([f._access(ALICE), f._access(TEACHER)], [null, null]);
});

test('a run picks up after the last file it did, by file; not from another year, nor after a week', () => {
  const fx = setup();
  const add = (name, term) => { const f = fx.doc(name, { editors: [ALICE, OTHER] }); fx.row(f, ALICE, 'ACTIVE', term || '2627_MP1'); return f; };
  add('a'); add('b');
  const c = add('c');
  const jan = (d, budgetMs) => fx.run({ apply: true, budgetMs, now: new Date(2027, 0, d) });
  jan(4, -1); jan(4, -1);
  // The first row goes between runs: by position, c would be skipped.
  fx.ss.getSheetByName('Ledger').deleteRow(2);
  const r = jan(5);
  assert.deepEqual([r.files, r.done], [1, true]);
  assert.equal(c._access(OTHER), null);

  jan(6, -1);
  assert.equal(jan(20).files, 2, 'after a week it starts over');
  jan(21, -1);
  fx.props.setProperty('CURRENT_TERM', '2728_MP1');
  const year = fx.run({ apply: true, now: new Date(2027, 5, 7) });
  assert.deepEqual([year.files, year.toClose, year.done], [2, 2, true], 'a new year starts over');
  assert.equal(c._access(ALICE), null);
});

test('a dry run stops at the time limit too, and says how much it did not look at', () => {
  const fx = setup();
  [1, 2, 3].forEach((n) => fx.row(fx.doc('d' + n, { editors: [ALICE] }), ALICE, 'ACTIVE', '2627_MP1'));
  const logged = [];
  fx.sandbox.Logger.log = (m) => logged.push(String(m));
  const r = fx.run({ apply: false, budgetMs: -1 });
  assert.deepEqual([r.files, r.total, r.done], [1, 3, false]);
  assert.match(logged[0], /files up to 1 of 3 checked .* the other 2 weren't looked at/);
  assert.ok(r.changes.some((c) => c.target.startsWith('class folder')), 'the folders are still shown');
  assert.equal(fx.props.getProperty('STUDENT_DATA_ACCESS_REPAIR_CURSOR'), null);
});

test('a file still open after closing it is a failure, not done quietly', () => {
  const fx = setup();
  const f = fx.doc('in a shared folder', { editors: [ALICE] });
  fx.row(f, ALICE, 'ACTIVE', '2526_MP4');
  f.removeEditor = () => f; // Drive takes it without an error; the folder still gives access
  const r = fx.run({ apply: true });
  assert.match(r.failures[0].error, /still open to 1 account\(s\) after closing it, likely through the folder it is in/);
});

test('one file Drive won\'t describe is a failure line, and the run goes on', () => {
  const fx = setup();
  const bad = fx.doc('bad', { editors: [ALICE] });
  fx.row(bad, ALICE, 'ACTIVE', '2526_MP4');
  bad.getEditors = () => { throw new Error('Access denied'); };
  const good = fx.doc('good', { editors: [ALICE] });
  fx.row(good, ALICE, 'ACTIVE', '2526_MP4');
  const r = fx.run({ apply: true });
  assert.equal(r.done, true);
  assert.match(r.failures[0].error, /could not open: Access denied/);
  assert.equal(good._access(ALICE), null);
});

test('new shares are made without Drive\'s email', () => {
  const Drive = makeDriveAdvancedMock();
  const fx = setup({ Drive });
  const f = fx.doc('passed', { editors: [ALICE, TEACHER] });
  fx.row(f, ALICE, 'COMPLIANT', '2627_MP1');
  fx.run({ apply: true });
  assert.deepEqual([f._access(ALICE), f._access(TEACHER)], ['viewer', 'commenter']);
  const g = fx.doc('no teacher on it', { editors: [ALICE] });
  fx.row(g, ALICE, 'ACTIVE', '2627_MP1');
  fx.run({ apply: true });
  assert.ok(Drive.__calls.length >= 1 && Drive.__calls.every((c) => c.optionalArgs.sendNotificationEmail === false));
});

test('a student whose access Drive won\'t lower keeps it, and the next run lowers it', () => {
  let refuse = true;
  const Drive = makeDriveAdvancedMock({ failUpdate: () => refuse && 'Rate limit exceeded: sharing' });
  const fx = setup({ Drive });
  const f = fx.doc('approved work', { editors: [ALICE, TEACHER] });
  fx.row(f, ALICE, 'COMPLIANT', '2627_MP1');
  const logged = [];
  fx.sandbox.Logger.log = (m) => logged.push(String(m));
  const r = fx.run({ apply: true });
  assert.deepEqual([f._access(ALICE), f._access(TEACHER)], ['editor', 'editor'], 'never without access');
  assert.deepEqual([...r.failures.map((x) => x.error)], ['lower to reader: a student account: Rate limit exceeded: sharing',
    'lower to commenter: ' + TEACHER + ': Rate limit exceeded: sharing'], 'Drive\'s reason, not a guess');
  assert.ok(logged.some((l) => /What failed was left as it was\. Run it again/.test(l)));
  refuse = false;
  assert.deepEqual([...fx.run({ apply: true }).failures], []);
  assert.deepEqual([f._access(ALICE), f._access(TEACHER)], ['viewer', 'commenter']);
});
