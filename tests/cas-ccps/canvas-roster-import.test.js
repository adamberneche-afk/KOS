'use strict';
// Tests for cas-ccps/scripts/52_CanvasRosterImport.js.
//
// Pins: only the Student / SIS Login ID / Section columns of a Canvas
// gradebook export are read (grades are ignored); the Points Possible row
// and the Test Student are skipped; a bare 7-digit login becomes
// <id>@ccpsnet.net and anything that isn't a student account is refused;
// sections map to periods through the CanvasSectionMap tab, which is filled
// with every section seen and blocks enrollment until a period is set; a
// student already in the Ledger for this teacher and term is skipped; a
// preview enrolls no one; and each student is enrolled through
// intakeStudent_ (02).
//
// intakeStudent_ itself (template copy, sharing, Ledger row) is covered by
// student-data-access-intake.test.js;
// here it is replaced with a recorder.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, FakeDriveFolder } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00b_ScriptOwnerGuard.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '00g_HeaderMap.js', '29_StudentContextAggregator.js', '02_Form1_IntakeAndWorkspaceGenerator.js',
  '03_QueueBridge.js', '51_CourseYearBuilder.js', '52_CanvasRosterImport.js', '54_StudentAssignments.js', '55_LessonSchedule.js',
  '55b_LessonAssignmentData.js', '55c_Lessons.js', '52c_Unenrolled.js', '52f_PracticeAccounts.js', '52d_CanvasIdBridge.js', '68_LessonParts.js', '63_DocHeader.js'].map(S);
const EXPOSE = ['previewRosterEnrollment', 'applyRosterEnrollment', 'prepareRosterSections', '_criParseGradebook_',
  'repairRosterDuplicates_', 'enrollCanvasRoster_', 'enrollLateJoiner_', 'setStudentUnenrolled_', 'rosterLeftAccounts_',
  'unenrollStudentFromCourse', 'refreshCanvasIdBridge', 'canvasIdBridgeEntries_', 'canvasIdBridgeIndex_',
  'canvasIdBridgeMatch_'];
const TEACHER = 'owner.teacher@ccpsnet.net';

function csvFile(id, name, csv, minute) {
  return { id, name, getName: () => name, getLastUpdated: () => new Date(2026, 9, 4, 18, minute),
    getBlob: () => ({ getDataAsString: () => csv }) };
}

const GRADEBOOK = [
  'Student,ID,SIS User ID,SIS Login ID,Section,Unit 1 Quiz (101),Current Score',
  '    Points Possible,,,,,10,',
  '"Rivera, Ana",11,S1,1234567,8175 - Block 3,9,90',
  '"Chen, Ben",12,S2,2345678@ccpsnet.net,8175 - Block 3,8,80',
  '"Okafor, Chi",13,S3,3456789,8177 - Block 5,10,100',
  '"Doe, Dana",14,S4,jdoe,8177 - Block 5,7,70',
  '"Student, Test",15,,teststudent,8175 - Block 3,,',
  '"Lane, Eli",16,S6,4567890,8175 - Block 7,6,60',
].join('\n');

function setup(opts) {
  opts = opts || {};
  const { exported, sandbox } = loadGasFiles(FILES, EXPOSE);
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledgerSs = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledgerSs.getId(), ledgerSs);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledgerSs.getId());
  props.setProperty('CURRENT_TERM', '2026-27');
  props.setProperty('TEACHER_NAME', 'Mr. Owner');

  const folder = new FakeDriveFolder('Teacher', 'teacher-folder-1');
  sandbox.DriveApp._registerFolder(folder);
  props.setProperty('TEACHER_FOLDER_ID', folder.getId());
  (opts.exports || [GRADEBOOK]).forEach((csv, i) => folder.addFile({
    getName: () => (opts.names && opts.names[i]) || '2026-10-04T1830_Grades-Course' + i + '.csv',
    getLastUpdated: () => new Date(2026, 9, 4, 18, 30 + i),
    getBlob: () => ({ getDataAsString: () => csv }),
  }));
  folder.addFile({ getName: () => 'Notes.csv', getLastUpdated: () => new Date(), getBlob: () => ({ getDataAsString: () => 'x' }) });

  // A LIVE assignment, owned by TEACHER through MatrixRegistry.
  const matrix = sandbox.SpreadsheetApp.create('Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledgerSs.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Mr. Owner', TEACHER, matrix.getId(), new Date()]);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(13).fill('h'));
  const row = new Array(13).fill('');
  row[0] = 'CFG-1'; row[1] = 'S1-U1 Industry Overview'; row[11] = 'LIVE';
  row[14] = '8175 Sports Entertainment and Event Marketing';
  tm.appendRow(row);
  // The same unit for the other course.
  const row2 = row.slice();
  row2[0] = 'CFG-2'; row2[14] = '8177 Sports Entertainment and Event Management';
  tm.appendRow(row2);
  // An earlier 8175 lesson, LIVE, by its lesson Config ID (the late-joiner helper's).
  if (opts.lateLesson) {
    const row4 = row.slice();
    row4[0] = 'CAS-8175-L11';
    tm.appendRow(row4);
  }
  // A lesson in parts (8175-L15, two parts), LIVE part by part; opts.lateParts
  // is how many of its parts are in the Teacher Matrix.
  for (let n = 1; n <= (opts.lateParts || 0); n++) {
    const rowP = row.slice();
    rowP[0] = 'CAS-8175-L15-P' + n;
    tm.appendRow(rowP);
  }
  // A LIVE row with no CourseName.
  const row3 = row.slice();
  row3[0] = 'CFG-X'; row3[14] = '';
  tm.appendRow(row3);

  const ledger = ledgerSs.insertSheet('Ledger');
  ledger.appendRow(['Timestamp', 'GoogleID', 'ConfigID', 'FileID', 'StudentName', 'Block', 'ClassName', 'TeacherName',
    'TeacherEmail', 'Subject', 'CourseName', 'Period', 'Status', 'SubmissionTS', 'Notes', 'LastEval', 'AdminFileURL',
    'StudentFileURL', 'AcademicYear']);
  (opts.ledgerRows || []).forEach((r) => ledger.appendRow(r));

  const cs = ledgerSs.insertSheet('ClassSchedule');
  cs.appendRow(['teacher_email', 'period', 'day_type', 'course_name', 'active']);
  cs.appendRow([TEACHER, '3', 'ODD', '8175 Sports Entertainment and Event Marketing', 'TRUE']);
  cs.appendRow([TEACHER, '5', 'EVEN', '8177 Sports Entertainment and Event Management', 'TRUE']);

  if (opts.sectionMap) {
    const m = ledgerSs.insertSheet('CanvasSectionMap');
    m.appendRow(['canvas_section', 'period']);
    opts.sectionMap.forEach((r) => m.appendRow(r));
  }

  // StudentAssignments rows: [studentConfigId, account, assignmentConfigId].
  (opts.assignments || []).forEach((a) => sandbox.recordStudentAssignment_(ledgerSs, a[0], a[1], a[2]));

  // Stands in for intakeStudent_ (02): a Ledger row under the student's own
  // workspace ID, and its StudentAssignments row, as the real one writes.
  const calls = [];
  sandbox.intakeStudent_ = (cfg, s) => {
    calls.push(s);
    const sid = 'VDOE-T' + calls.length;
    ledger.appendRow([new Date(), s.googleId, sid, 'file-' + sid, s.studentName, s.block, s.className, s.teacherName,
      s.teacherEmail, s.subject, s.courseName, s.period, 'ACTIVE', '', '', '', '', '', '2026-27']);
    sandbox.recordStudentAssignment_(ledgerSs, sid, s.googleId, s.unitConfigId);
    return { ok: true, studentConfigId: sid, shareFailed: (opts.shareFails || []).includes(s.googleId) };
  };
  return { exported, sandbox, ledgerSs, calls };
}

const MAPPED = [['8175 - Block 3', '3'], ['8177 - Block 5', '5'], ['8175 - Block 7', '']];

test('_criParseGradebook_ reads names, logins and sections, and skips Points Possible and the Test Student', () => {
  const { exported } = setup();
  const rows = exported._criParseGradebook_(GRADEBOOK);
  assert.deepEqual(rows.map((r) => [r.name, r.account, r.section]), [
    ['Ana Rivera', '1234567@ccpsnet.net', '8175 - Block 3'],
    ['Ben Chen', '2345678@ccpsnet.net', '8175 - Block 3'],
    ['Chi Okafor', '3456789@ccpsnet.net', '8177 - Block 5'],
    ['Dana Doe', 'jdoe', '8177 - Block 5'],
    ['Eli Lane', '4567890@ccpsnet.net', '8175 - Block 7'],
  ]);
  rows.forEach((r) => assert.deepEqual(Object.keys(r).sort(), ['account', 'name', 'section', 'sisLogin'],
    'nothing from the grade columns is carried'));
});

test('the first preview fills CanvasSectionMap with every section and enrolls no one until periods are set', () => {
  const { exported, ledgerSs, calls } = setup();
  const r = exported.previewRosterEnrollment('CFG-1');
  assert.equal(r.planned.length, 0);
  assert.deepEqual(r.unmappedSections.sort(), ['8175 - Block 3', '8175 - Block 7', '8177 - Block 5']);
  const map = ledgerSs.getSheetByName('CanvasSectionMap');
  assert.deepEqual(map.getRange(2, 1, map.getLastRow() - 1, 1).getValues().map((x) => x[0]).sort(),
    ['8175 - Block 3', '8175 - Block 7', '8177 - Block 5']);
  assert.equal(calls.length, 0);
});

test('preview plans the mapped students, refuses a non-student login, and writes nothing', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  const r = exported.previewRosterEnrollment('CFG-1');
  assert.deepEqual(r.planned.map((p) => [p.account, p.period]), [
    ['1234567@ccpsnet.net', '3'], ['2345678@ccpsnet.net', '3']]);
  assert.ok(r.skipped.some((s) => s.reason === 'OTHER_COURSE' && s.account === '3456789@ccpsnet.net'),
    'an 8177 student is not enrolled in the 8175 assignment');
  assert.ok(r.skipped.some((s) => s.reason === 'INVALID_ACCOUNT' && s.sisLogin === 'jdoe'));
  assert.ok(r.skipped.some((s) => s.reason === 'SECTION_NOT_MAPPED' && s.section === '8175 - Block 7'));
  assert.match(r.message, /^DRY RUN: 2 student\(s\) would be enrolled in S1-U1 Industry Overview \(CFG-1\)/);
  assert.equal(calls.length, 0);
});

test('a PeriodOverride row gives the student its period, even in a section with none', () => {
  const { exported, ledgerSs } = setup({ sectionMap: MAPPED });
  const o = ledgerSs.insertSheet('PeriodOverride');
  o.appendRow(['student_account', 'period']);
  o.appendRow(['4567890@ccpsnet.net', '3']);
  const r = exported.previewRosterEnrollment('CFG-1');
  assert.deepEqual(r.planned.map((p) => [p.account, p.period]), [
    ['1234567@ccpsnet.net', '3'], ['2345678@ccpsnet.net', '3'], ['4567890@ccpsnet.net', '3']]);
  assert.deepEqual(r.unmappedSections, []);
});

test('apply enrolls each course\'s students in that course\'s assignment, with the period and course from ClassSchedule', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  assert.equal(exported.applyRosterEnrollment('CFG-1').enrolled, 2);
  assert.equal(exported.applyRosterEnrollment('CFG-2').enrolled, 1);
  assert.deepEqual(calls.map((c) => [c.googleId, c.studentName, c.period, c.courseName, c.unitConfigId, c.teacherEmail]), [
    ['1234567@ccpsnet.net', 'Ana Rivera', '3', '8175 Sports Entertainment and Event Marketing', 'CFG-1', TEACHER],
    ['2345678@ccpsnet.net', 'Ben Chen', '3', '8175 Sports Entertainment and Event Marketing', 'CFG-1', TEACHER],
    ['3456789@ccpsnet.net', 'Chi Okafor', '5', '8177 Sports Entertainment and Event Management', 'CFG-2', TEACHER],
  ]);
});

test('an assignment with no CourseName enrolls no one', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  const r = exported.applyRosterEnrollment('CFG-X');
  assert.match(r.message, /Can't tell which course CFG-X is for/);
  assert.equal(calls.length, 0);
});

// A Ledger row's ConfigID is the student's own workspace ID (VDOE-…); which
// assignment it belongs to is in StudentAssignments.
const ledgerRow = (acct, term, sid) => [new Date(), acct, sid, 'f', 'n', '3', 'c', 't', TEACHER, 's', 'c', '3',
  'ACTIVE', '', '', '', '', '', term];

test('a student already enrolled in this assignment is skipped; one who left Canvas is reported, not removed', () => {
  const { exported, calls, ledgerSs } = setup({ sectionMap: MAPPED,
    ledgerRows: [ledgerRow('1234567@ccpsnet.net', '2026-27', 'VDOE-A'), ledgerRow('7654321@ccpsnet.net', '2026-27', 'VDOE-B'),
      ledgerRow('2345678@ccpsnet.net', '2025-26', 'VDOE-C')],
    assignments: [['VDOE-A', '1234567@ccpsnet.net', 'CFG-1'], ['VDOE-B', '7654321@ccpsnet.net', 'CFG-1'],
      ['VDOE-C', '2345678@ccpsnet.net', 'CFG-1']] });
  const r = exported.applyRosterEnrollment('CFG-1');
  assert.ok(r.skipped.some((s) => s.account === '1234567@ccpsnet.net' && s.reason === 'ALREADY_ENROLLED'));
  assert.deepEqual(calls.map((c) => c.googleId), ['2345678@ccpsnet.net'],
    'last year\'s row does not count as enrolled');
  assert.deepEqual(r.notInCanvas, ['7654321@ccpsnet.net']);
  assert.equal(ledgerSs.getSheetByName('Ledger').getLastRow(), 5, 'no Ledger row removed; one added');
});

test('a re-run enrolls no one twice (it used to enroll everyone again: seen live)', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  exported.applyRosterEnrollment('CFG-1');
  assert.equal(calls.length, 2);
  const again = exported.applyRosterEnrollment('CFG-1');
  assert.equal(calls.length, 2, 'nobody enrolled a second time');
  assert.equal(again.skipped.filter((s) => s.reason === 'ALREADY_ENROLLED').length, 2);
});

test('a workspace with no recorded assignment blocks a second enrollment until repaired', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED,
    ledgerRows: [ledgerRow('1234567@ccpsnet.net', '2026-27', 'VDOE-OLD')] });
  const r = exported.applyRosterEnrollment('CFG-1');
  assert.ok(r.skipped.some((s) => s.account === '1234567@ccpsnet.net' && s.reason === 'UNRECORDED_WORKSPACE'));
  assert.deepEqual(calls.map((c) => c.googleId), ['2345678@ccpsnet.net']);
});

test('a row for an earlier unit doesn\'t block enrolling the same student in the next unit', () => {
  const row = ledgerRow('1234567@ccpsnet.net', '2026-27', 'VDOE-0');
  const { exported, calls } = setup({ sectionMap: MAPPED, ledgerRows: [row],
    assignments: [['VDOE-0', '1234567@ccpsnet.net', 'CFG-0']] });
  const r = exported.applyRosterEnrollment('CFG-1');
  assert.deepEqual(calls.map((c) => c.googleId), ['1234567@ccpsnet.net', '2345678@ccpsnet.net']);
  assert.deepEqual(r.notInCanvas, []);
});

// X1's defect 1 (the 7.7 audit): the roster was the union of every export,
// so a student who left stayed on it while an older export listed them.
const LEFT = GRADEBOOK.split('\n').filter((l) => !/Chen, Ben/.test(l)).join('\n');

test('only the newest export of a course is read: a student who left is not enrolled again, and is reported', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, exports: [GRADEBOOK, LEFT],
    names: ['2026-10-04T1830_Grades-Marketing.csv', '2026-12-10T1430_Grades-Marketing (1).csv'] });
  const r = exported.applyRosterEnrollment('CFG-1');
  assert.deepEqual(calls.map((c) => c.googleId), ['1234567@ccpsnet.net']);
  assert.equal(r.files, 1);
  const two = setup({ sectionMap: MAPPED, exports: [GRADEBOOK, LEFT],
    names: ['2026-10-04T1830_Grades-Marketing P3.csv', '2026-12-10T1430_Grades-Marketing P5.csv'] });
  assert.equal(two.exported.applyRosterEnrollment('CFG-1').files, 2, 'two Canvas courses: both read');
});

test('a student who left, still on a Ledger row, is listed as not in Canvas once only the newest export has them gone', () => {
  const { exported } = setup({ sectionMap: MAPPED, exports: [GRADEBOOK, LEFT],
    names: ['x_Grades-Marketing.csv', 'y_Grades-Marketing.csv'],
    ledgerRows: [ledgerRow('2345678@ccpsnet.net', '2026-27', 'VDOE-C')],
    assignments: [['VDOE-C', '2345678@ccpsnet.net', 'CFG-1']] });
  assert.deepEqual(exported.previewRosterEnrollment('CFG-1').notInCanvas, ['2345678@ccpsnet.net']);
});

test('a student in two exports is enrolled once', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, exports: [GRADEBOOK, GRADEBOOK] });
  exported.applyRosterEnrollment('CFG-1');
  assert.equal(calls.length, 2);
});

test('an unknown or not-LIVE Config ID enrolls no one', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  const r = exported.applyRosterEnrollment('NOPE');
  assert.match(r.message, /No LIVE assignment has Config ID NOPE/);
  assert.equal(calls.length, 0);
  assert.match(exported.previewRosterEnrollment('').message, /Set ROSTER_CONFIG_ID \(a Script Property, or a row of the Ledger's _CONFIG tab\)/);
});

test('run from the editor with no argument, the Config ID comes from ROSTER_CONFIG_ID', () => {
  const { exported, sandbox, calls } = setup({ sectionMap: MAPPED });
  const props = sandbox.PropertiesService.getScriptProperties();
  assert.match(exported.previewRosterEnrollment().message, /Set ROSTER_CONFIG_ID \(a Script Property, or a row of the Ledger's _CONFIG tab\)/);

  props.setProperty('ROSTER_CONFIG_ID', ' CFG-1 ');
  assert.match(exported.previewRosterEnrollment().message, /^DRY RUN: 2 student\(s\) would be enrolled in .*\(CFG-1\)/);
  assert.match(exported.previewRosterEnrollment({ triggerUid: 'x' }).message, /\(CFG-1\)/, 'an event object is not an ID');
  assert.match(exported.applyRosterEnrollment('NOPE').message, /Config ID NOPE/, 'a passed ID wins');
  assert.equal(exported.applyRosterEnrollment().enrolled, 2);
  assert.equal(calls.length, 2);
});

test('a missing master template stops the run at the first student', () => {
  const { exported, sandbox, calls } = setup({ sectionMap: MAPPED });
  sandbox.intakeStudent_ = (cfg, s) => { calls.push(s); return { ok: false, code: 'NO_MASTER_TEMPLATE' }; };
  const r = exported.applyRosterEnrollment('CFG-1');
  assert.equal(calls.length, 1);
  assert.equal(r.failed[0].reason, 'NO_MASTER_TEMPLATE');
  assert.equal(r.enrolled, 0);
});

// The setup wizard writes TEACHER_FOLDER_ID and TEACHER_NAME into the Unified
// Manual project, so Central Ledger, where this runs, usually has neither.
test('without TEACHER_FOLDER_ID, the exports are found in Drive and the teacher name comes from the registry', () => {
  const { exported, sandbox, calls } = setup({ sectionMap: MAPPED, exports: [] });
  const props = sandbox.PropertiesService.getScriptProperties();
  props.deleteProperty('TEACHER_FOLDER_ID');
  props.deleteProperty('TEACHER_NAME');
  sandbox.DriveApp._registerFile(csvFile('g1', '2026-10-04T1830_Grades-8175.csv', GRADEBOOK, 30));
  sandbox.DriveApp._registerFile(csvFile('g2', 'Grades notes.txt', 'x', 31));
  const asked = [];
  const search = sandbox.DriveApp.searchFiles;
  sandbox.DriveApp.searchFiles = (q) => { asked.push(q); return search(q); };

  const r = exported.applyRosterEnrollment('CFG-1');

  assert.ok(asked.length && asked.every((q) => q.includes("'me' in owners")), 'never a file someone else shared');
  assert.equal(r.files, 1);
  assert.equal(r.enrolled, 2);
  assert.ok(calls.every((c) => c.teacherName === 'Mr. Owner'), 'from the MatrixRegistry row');
  assert.match(exported.previewRosterEnrollment('CFG-1').message, /DRY RUN/);
});

test('with no export anywhere, the message says where it looked', () => {
  const { exported, sandbox } = setup({ sectionMap: MAPPED, exports: [] });
  sandbox.PropertiesService.getScriptProperties().deleteProperty('TEACHER_FOLDER_ID');
  assert.match(exported.previewRosterEnrollment('CFG-1').message, /found in your Drive\.$/);
});

test('prepareRosterSections fills CanvasSectionMap and counts each section, with no Config ID and no enrollment', () => {
  const { exported, ledgerSs, calls } = setup();
  const first = exported.prepareRosterSections();
  assert.equal(first.files, 1);
  assert.deepEqual(first.unmapped, ['8175 - Block 3', '8175 - Block 7', '8177 - Block 5']);
  const map = ledgerSs.getSheetByName('CanvasSectionMap');
  assert.equal(map.getLastRow(), 4, 'one row per section');
  assert.match(first.message, /Nothing enrolled\.$/);

  // The teacher maps two sections; the next run shows each period's course.
  map.getRange(2, 1, 3, 2).getValues().forEach((r, i) => {
    const period = { '8175 - Block 3': '3', '8177 - Block 5': '5' }[r[0]] || '';
    map.getRange(i + 2, 2).setValue(period);
  });
  const second = exported.prepareRosterSections();
  const by = Object.fromEntries(second.sections.map((s) => [s.section, s]));
  assert.deepEqual([by['8175 - Block 3'].students, by['8175 - Block 3'].period, by['8175 - Block 3'].course], [2, '3', '8175']);
  assert.deepEqual([by['8177 - Block 5'].period, by['8177 - Block 5'].course], ['5', '8177']);
  assert.ok(by['8177 - Block 5'].notStudentAccounts >= 1, 'jdoe is not a student account');
  assert.deepEqual(second.unmapped, ['8175 - Block 7']);
  assert.equal(map.getLastRow(), 4, 'a second run adds no duplicate rows');
  assert.equal(calls.length, 0, 'never enrolls');
});

test('with no Config ID, preview points to prepareRosterSections', () => {
  const { exported } = setup();
  assert.match(exported.previewRosterEnrollment().message, /run prepareRosterSections\(\)/);
});

// ── both courses in one period (sections named by course, "-P01" codes) ──

const SHARED_GRADEBOOK = [
  'Student,ID,SIS User ID,SIS Login ID,Section',
  '    Points Possible,,,,',
  '"Rivera, Ana",11,S1,1234567,"SPORTS, ENTERTAINMENT, & EVENTS MARKETING-Owner [74-C8175O-P01]"',
  '"Chen, Ben",12,S2,2345678,"HON SPORTS, ENTERTAINMENT, & EVENTS MANAGEMENT-Owner [74-C8177H-P01]"',
].join('\n');

function sharedSetup() {
  const t = setup({ exports: [SHARED_GRADEBOOK] });
  const cs = t.ledgerSs.getSheetByName('ClassSchedule');
  cs.appendRow([TEACHER, '1', 'DAILY', 'Sports Entertainment and Event Management', 'TRUE']);
  cs.appendRow([TEACHER, '1', 'DAILY', 'Sports Entertainment and Event Marketing', 'TRUE']);
  return t;
}

test('in a period both courses share, the section name decides the course, and the period comes from "-P01"', () => {
  const { exported, ledgerSs, calls } = sharedSetup();
  const map = exported.prepareRosterSections();
  assert.deepEqual(map.sections.map((s) => [s.period, s.course]), [['1', '8177'], ['1', '8175']]);
  const tab = ledgerSs.getSheetByName('CanvasSectionMap');
  assert.deepEqual(tab.getRange(2, 2, tab.getLastRow() - 1, 1).getValues().map((x) => String(x[0])), ['1', '1'],
    'the guessed period is written to the tab, where it can be corrected');

  const r = exported.applyRosterEnrollment('CFG-1');
  assert.deepEqual(r.planned.map((p) => p.account), ['1234567@ccpsnet.net'],
    'used to follow the period\'s first ClassSchedule course, so one course\'s sections were refused');
  assert.equal(calls[0].courseName, 'Sports Entertainment and Event Marketing');
  assert.ok(r.skipped.some((s) => s.reason === 'OTHER_COURSE' && s.account === '2345678@ccpsnet.net'));
});

test('a period typed into CanvasSectionMap wins over the section code', () => {
  const { exported, ledgerSs } = sharedSetup();
  const m = ledgerSs.insertSheet('CanvasSectionMap');
  m.appendRow(['canvas_section', 'period']);
  m.appendRow(['SPORTS, ENTERTAINMENT, & EVENTS MARKETING-Owner [74-C8175O-P01]', '3']);
  const r = exported.prepareRosterSections();
  const s = r.sections.find((x) => /MARKETING/.test(x.section));
  assert.equal(s.period, '3');
});

// ── repair: duplicate workspaces from re-runs before StudentAssignments ──

test('repairRosterDuplicates_ keeps each student\'s earliest workspace, archives the rest, and records the assignment', () => {
  const t = setup({ sectionMap: MAPPED });
  const { exported, sandbox, ledgerSs } = t;
  const doc = (name) => sandbox.DocumentApp.create(name).getId();
  const mk = (acct, sid, day, fileId, course) => [new Date(2026, 9, 7, 23, day), acct, sid, fileId, 'n', '3', 'c',
    't', TEACHER, 's', course, '3', 'ACTIVE', '', '', '', '', '', ''];
  const M = '8175 Sports Entertainment and Event Marketing';
  const first = doc('S1-U1 Industry Overview — A');
  const dup = doc('S1-U1 Industry Overview — A');
  const ledger = ledgerSs.getSheetByName('Ledger');
  [mk('1234567@ccpsnet.net', 'VDOE-1', 1, first, M), mk('1234567@ccpsnet.net', 'VDOE-2', 9, dup, M),
    mk('2345678@ccpsnet.net', 'VDOE-3', 2, doc('S1-U1 Industry Overview — B'), M),
    mk('4567890@ccpsnet.net', 'VDOE-4', 3, doc('Some old assignment — C'), M)].forEach((r) => ledger.appendRow(r));

  const preview = exported.repairRosterDuplicates_({ apply: false });
  assert.deepEqual([preview.kept, preview.duplicates, preview.unresolved], [2, 1, 1]);
  assert.equal(ledger.getRange(3, 13).getValue(), 'ACTIVE', 'a dry run changes nothing');

  const r = exported.repairRosterDuplicates_({ apply: true });
  assert.deepEqual([r.recorded, r.archived, r.trashed], [2, 1, 1]);
  assert.equal(ledger.getRange(2, 13).getValue(), 'ACTIVE', 'the earliest stays');
  assert.equal(ledger.getRange(3, 13).getValue(), 'ARCHIVED');
  assert.match(ledger.getRange(3, 15).getValue(), /Duplicate workspace/);
  assert.equal(sandbox.DriveApp.getFileById(dup).isTrashed(), true);
  assert.equal(sandbox.DriveApp.getFileById(first).isTrashed(), false);

  const again = exported.applyRosterEnrollment('CFG-1');
  assert.deepEqual(again.skipped.filter((s) => s.reason === 'ALREADY_ENROLLED').map((s) => s.account).sort(),
    ['1234567@ccpsnet.net', '2345678@ccpsnet.net']);
});

// Docket III item 18 (closed 2026-10-31): duplicates are opened first.
test('repairRosterDuplicates_ opens each duplicate: the one with the student\'s work is kept, and no doc with work is trashed', () => {
  const t = setup({ sectionMap: MAPPED });
  const { exported, sandbox, ledgerSs } = t;
  const MARK = '── YOUR RESPONSE BEGINS HERE ──';
  const doc = (name, written) => {
    const d = sandbox.DocumentApp.create(name);
    d.getBody().appendParagraph('Task text\n' + MARK + '\n' + (written || ''));
    return d.getId();
  };
  const mk = (acct, sid, day, fileId, extra) => Object.assign([new Date(2026, 9, 7, 23, day), acct, sid, fileId, 'n', '3', 'c',
    't', TEACHER, 's', '8175 Sports Entertainment and Event Marketing', '3', 'ACTIVE', '', '', '', '', '', ''], extra || {});
  const N = 'S1-U1 Industry Overview — A';
  const emptyEarly = doc(N, '');
  const workedLate = doc(N, 'My market research plan starts with the fans.');
  const emptyLate = doc(N, '   ');
  // A second student: both workspaces were worked in, one through a submit the Ledger shows.
  const bWorked = doc('S1-U1 Industry Overview — B', 'Answer one.');
  const bSubmitted = doc('S1-U1 Industry Overview — B', '');
  const ledger = ledgerSs.getSheetByName('Ledger');
  [mk('1234567@ccpsnet.net', 'VDOE-1', 1, emptyEarly), mk('1234567@ccpsnet.net', 'VDOE-2', 5, workedLate),
    mk('1234567@ccpsnet.net', 'VDOE-3', 9, emptyLate),
    mk('2345678@ccpsnet.net', 'VDOE-4', 1, bWorked), mk('2345678@ccpsnet.net', 'VDOE-5', 6, bSubmitted, { 13: new Date(2026, 9, 9) }),
  ].forEach((r) => ledger.appendRow(r));

  const preview = exported.repairRosterDuplicates_({ apply: false });
  assert.deepEqual([preview.kept, preview.duplicates, preview.leftWithWork], [2, 2, 1]);
  const r = exported.repairRosterDuplicates_({ apply: true });
  assert.deepEqual([r.archived, r.trashed, r.leftWithWork], [2, 2, 1]);
  const status = (row) => ledger.getRange(row, 13).getValue();
  assert.equal(status(3), 'ACTIVE', 'the later workspace with the student\'s writing is the one kept');
  assert.deepEqual([status(2), status(4)], ['ARCHIVED', 'ARCHIVED'], 'only the empty ones go');
  assert.equal(sandbox.DriveApp.getFileById(workedLate).isTrashed(), false);
  assert.equal(sandbox.DriveApp.getFileById(emptyEarly).isTrashed(), true);
  // Student B: both have work; one is kept, the other is left with a Notes line, nothing trashed.
  assert.deepEqual([status(5), status(6)], ['ACTIVE', 'ACTIVE']);
  assert.equal(sandbox.DriveApp.getFileById(bWorked).isTrashed(), false);
  assert.equal(sandbox.DriveApp.getFileById(bSubmitted).isTrashed(), false);
  const notes = [5, 6].map((row) => String(ledger.getRange(row, 15).getValue()));
  assert.equal(notes.filter((n) => /Possible duplicate workspace/.test(n)).length, 1);
  assert.doesNotMatch(r.message, /1234567|2345678/, 'counts only');
});

test('repairRosterDuplicates_: a duplicate doc that can\'t be opened is never trashed', () => {
  const t = setup({ sectionMap: MAPPED });
  const { exported, sandbox, ledgerSs } = t;
  const first = sandbox.DocumentApp.create('S1-U1 Industry Overview — A').getId();
  const ledger = ledgerSs.getSheetByName('Ledger');
  const row = (sid, day, fileId) => [new Date(2026, 9, 7, 23, day), '1234567@ccpsnet.net', sid, fileId, 'n', '3', 'c',
    't', TEACHER, 's', '8175 Sports Entertainment and Event Marketing', '3', 'ACTIVE', '', '', '', '', '', ''];
  ledger.appendRow(row('VDOE-1', 1, first));
  // Drive knows the file (so its assignment is found by name), but it can't be opened as a Doc.
  let trashed = false;
  sandbox.DriveApp._files.set('DOC-LOCKED', { getName: () => 'S1-U1 Industry Overview — A', setTrashed: (v) => { trashed = v; } });
  ledger.appendRow(row('VDOE-2', 9, 'DOC-LOCKED'));
  const r = exported.repairRosterDuplicates_({ apply: true });
  assert.equal(r.unresolved, 0, 'both rows resolve to the same assignment');
  assert.deepEqual([r.kept, r.archived, r.trashed, r.leftWithWork], [1, 1, 1, 0]);
  assert.equal(trashed, false, 'the unreadable doc is the one kept: it may hold the student\'s work');
  assert.equal(ledger.getRange(3, 13).getValue(), 'ACTIVE');
  assert.equal(ledger.getRange(2, 13).getValue(), 'ARCHIVED', 'the empty one goes');
});

// The nightly rollout (58) calls the import directly.
test('enrollCanvasRoster_: deferShare reaches intake, a past deadline stops before the first doc, quiet logs no accounts', () => {
  const { exported, calls, sandbox } = setup({ sectionMap: MAPPED });
  const logs = [];
  sandbox.Logger.log = (m) => logs.push(String(m));
  const stopped = exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', deadline: Date.now() - 1 });
  assert.equal(stopped.enrolled, 0);
  assert.equal(stopped.timedOut, true);
  assert.equal(stopped.left, 2, 'the students not reached are counted, for the rollout\'s CONTINUES row');
  assert.equal(calls.length, 0);
  const r = exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', deferShare: true, quiet: true });
  assert.equal(r.timedOut, false);
  assert.equal(r.enrolled, 2);
  assert.ok(calls.every((c) => c.deferShare === true));
  assert.ok(!logs.some((l) => /@ccpsnet\.net|SIS Login ID/.test(l)), logs.join('\n'));
});

// U4 (SPRINTS_2027-01 5.16): one late joiner into one earlier lesson.
test('onlyAccounts enrolls just the named student; everyone else without a workspace is left alone', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  const r = exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', onlyAccounts: ['2345678@ccpsnet.net'], quiet: true });
  assert.equal(r.enrolled, 1);
  assert.deepEqual(calls.map((c) => c.googleId), ['2345678@ccpsnet.net']);
  assert.deepEqual(r.notInCanvas, [], 'not a whole-course run, so no "left the course" list');
});

test('the late-joiner helper: a lesson key and an account, preview then apply; a second run has nothing to do', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateLesson: true });
  const preview = exported.enrollLateJoiner_('8175-L11', ' 2345678@CCPSNET.NET ', false);
  assert.equal(preview.ok, true);
  assert.match(preview.message, /2345678@ccpsnet\.net would be enrolled in 8175-L11 \(CAS-8175-L11\), period 3/);
  assert.equal(calls.length, 0, 'a preview enrolls no one');
  const done = exported.enrollLateJoiner_('8175-L11', '2345678@ccpsnet.net', true);
  assert.equal(done.ok, true);
  assert.deepEqual(calls.map((c) => [c.googleId, c.unitConfigId]), [['2345678@ccpsnet.net', 'CAS-8175-L11']]);
  const again = exported.enrollLateJoiner_('8175-L11', '2345678@ccpsnet.net', false);
  assert.equal(again.ok, false);
  assert.match(again.message, /already has a workspace for this lesson; nothing to do/);
});

test('the late-joiner helper says why it can\'t: another course, not in an export, no such LIVE lesson, nothing typed', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateLesson: true });
  assert.match(exported.enrollLateJoiner_('8175-L11', '3456789@ccpsnet.net', false).message, /is in another course's section/);
  assert.match(exported.enrollLateJoiner_('8175-L11', '9999999@ccpsnet.net', false).message, /not in any Canvas gradebook export/);
  assert.match(exported.enrollLateJoiner_('8175-L99', '2345678@ccpsnet.net', false).message, /No LIVE assignment has Config ID CAS-8175-L99/);
  assert.match(exported.enrollLateJoiner_('', '', false).message, /Give the lesson/);
  assert.equal(calls.length, 0);
});

// X1 audit defect 5: a bare student ID is read the way the export's login is.
test('the late-joiner helper takes a bare student ID as the student\'s account', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateLesson: true });
  const preview = exported.enrollLateJoiner_('8175-L11', ' 2345678 ', false);
  assert.equal(preview.ok, true, preview.message);
  assert.match(preview.message, /2345678@ccpsnet\.net would be enrolled in 8175-L11/);
  exported.enrollLateJoiner_('8175-L11', '2345678', true);
  assert.deepEqual(calls.map((c) => c.googleId), ['2345678@ccpsnet.net']);
});

// X1 audit defect 4: a doc made but not shared is counted and said.
test('a failed student share is counted in the result and its message, and the late-joiner helper says it', () => {
  const { exported } = setup({ sectionMap: MAPPED, lateLesson: true, shareFails: ['2345678@ccpsnet.net'] });
  const r = exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', quiet: true });
  assert.equal(r.enrolled, 2);
  assert.equal(r.shareFailed, 1);
  assert.match(r.message, /1 NOT SHARED with the student/);
  const late = exported.enrollLateJoiner_('8175-L11', '2345678@ccpsnet.net', true);
  assert.equal(late.ok, true);
  assert.match(late.message, /but sharing it with them failed: the nightly rollout tries again/);
});

// X1 audit defect 2: unenrolling keeps a student's records and takes them
// out of enrollment for that course; re-enrolling undoes it.
const MKT = '8175 Sports Entertainment and Event Marketing';
const courseRow = (account, sid, course, status) => [new Date(), account, sid, 'file-' + sid, 'S', '3', course, 'Mr. Owner',
  TEACHER, course, course, '3', status, '', '', '', '', '', '2026-27'];

test('unenroll: preview, then the Unenrolled tab; the rows stay, enrollment skips them; re-enroll undoes it', () => {
  const { exported, ledgerSs, calls } = setup({ sectionMap: MAPPED, lateLesson: true, ledgerRows: [
    courseRow('2345678@ccpsnet.net', 'VDOE-1', MKT, 'ACTIVE'), courseRow('2345678@ccpsnet.net', 'VDOE-2', MKT, 'SCHEDULED')],
    assignments: [['VDOE-1', '2345678@ccpsnet.net', 'CAS-8175-L01'], ['VDOE-2', '2345678@ccpsnet.net', 'CAS-8175-L02']] });
  const preview = exported.setStudentUnenrolled_('2345678', '8175', true, false);
  assert.equal(preview.ok, true, preview.message);
  assert.match(preview.message, /^Unenroll 2345678@ccpsnet\.net from 8175: 2 Ledger row\(s\) and their docs stay as they are;.*1 doc\(s\) made ahead stay unshared/);
  assert.equal(ledgerSs.getSheetByName('Unenrolled'), null, 'a preview writes nothing');
  assert.equal(exported.setStudentUnenrolled_('2345678', '8175', true, true).ok, true);
  const tab = ledgerSs.getSheetByName('Unenrolled').getDataRange().getValues();
  assert.deepEqual(tab[0], ['StudentAccount', 'Course', 'UnenrolledAt', 'By']);
  assert.deepEqual(tab[1].slice(0, 2), ['2345678@ccpsnet.net', '8175']);
  assert.deepEqual(ledgerSs.getSheetByName('Ledger').getDataRange().getValues().slice(1).map((r) => r[12]), ['ACTIVE', 'SCHEDULED'],
    'the Ledger rows are not touched');
  assert.match(exported.setStudentUnenrolled_('2345678@ccpsnet.net', '8175', true, false).message, /already unenrolled/);

  const r = exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', quiet: true });
  assert.deepEqual(calls.map((c) => c.googleId), ['1234567@ccpsnet.net'], 'the unenrolled student gets no new doc');
  assert.deepEqual(r.skipped.filter((s) => s.reason === 'UNENROLLED').map((s) => s.account), ['2345678@ccpsnet.net']);
  assert.match(exported.enrollLateJoiner_('8175-L11', '2345678', false).message, /is unenrolled from this course/);

  assert.equal(exported.setStudentUnenrolled_('2345678', '8175', false, true).ok, true);
  assert.equal(ledgerSs.getSheetByName('Unenrolled').getLastRow(), 1, 'the row is gone');
  exported.enrollCanvasRoster_({ apply: true, assignmentConfigId: 'CFG-1', quiet: true });
  assert.ok(calls.some((c) => c.googleId === '2345678@ccpsnet.net'), 'enrolled again');
});

test('unenroll refuses: no account or course, no rows in that course, re-enrolling someone not unenrolled', () => {
  const { exported } = setup({ sectionMap: MAPPED, ledgerRows: [courseRow('2345678@ccpsnet.net', 'VDOE-1', MKT, 'ACTIVE')] });
  assert.match(exported.setStudentUnenrolled_('', '8175', true, false).message, /Give the student's account/);
  assert.match(exported.setStudentUnenrolled_('2345678', '9999', true, false).message, /Give the student's account/);
  assert.match(exported.setStudentUnenrolled_('2345678', '8177', true, false).message, /has no Ledger rows in 8177/);
  assert.match(exported.setStudentUnenrolled_('2345678', '8175', false, false).message, /is not unenrolled from 8175/);
});

test('"no longer in Canvas" counts this course\'s students only, and not those already unenrolled', () => {
  const MGT = '8177 Sports Entertainment and Event Management';
  const { exported } = setup({ sectionMap: MAPPED, ledgerRows: [
    courseRow('7654321@ccpsnet.net', 'VDOE-L', MKT, 'ACTIVE'), courseRow('1000001@ccpsnet.net', 'VDOE-M', MGT, 'ACTIVE'),
    courseRow('1000002@ccpsnet.net', 'VDOE-U', MKT, 'ACTIVE')] });
  exported.setStudentUnenrolled_('1000002', '8175', true, true);
  const r = exported.enrollCanvasRoster_({ apply: false, assignmentConfigId: 'CFG-1', quiet: true });
  assert.deepEqual(r.notInCanvas, ['7654321@ccpsnet.net']);
});

test('an export whose IDs lost their leading zeros is skipped, said so, and makes no one "left" (the operator, 12-13)', () => {
  const STRIPPED = ['Student,ID,SIS User ID,SIS Login ID,Section,Unit 1 Quiz (101),Current Score',
    '"Zed, Zoe",17,S7,12345,8175 - Block 3,9,90'].join('\n'); // "0012345", saved by a spreadsheet app
  const { exported } = setup({ sectionMap: MAPPED, exports: [GRADEBOOK, STRIPPED],
    ledgerRows: [courseRow('7654321@ccpsnet.net', 'VDOE-L', MKT, 'ACTIVE')] });
  const r = exported.enrollCanvasRoster_({ apply: false, assignmentConfigId: 'CFG-1', quiet: true });
  assert.deepEqual([...r.skippedExports], ['2026-10-04T1830_Grades-Course1.csv']);
  assert.ok(!r.planned.some((p) => /12345@|^12345$/.test(p.googleId || p.account || '')), 'no account made from the stripped ID');
  assert.ok(r.planned.length > 0, 'the good export still enrolls');
  assert.deepEqual([...r.notInCanvas], [], 'no one counted as left while an export is skipped');
  assert.match(r.message, /1 Canvas export\(s\) skipped: their student IDs lost their leading zeros .*Grades-Course1\.csv$/);
  const left = exported.rosterLeftAccounts_('8175');
  assert.equal(left.skipped, 1);
  assert.deepEqual([...left.accounts], []);
});

// The preview's log only counts who has left (it is pasted into sessions);
// the Unenroll dialog names them, so the accounts stay in Google.
test('who has left, by course, is named in the Unenroll dialog: the course is asked first', () => {
  const MGT = '8177 Sports Entertainment and Event Management';
  const { exported, sandbox } = setup({ sectionMap: MAPPED, ledgerRows: [
    courseRow('7654321@ccpsnet.net', 'VDOE-L', MKT, 'ACTIVE'), courseRow('1000001@ccpsnet.net', 'VDOE-M', MGT, 'ACTIVE'),
    courseRow('1000002@ccpsnet.net', 'VDOE-U', MKT, 'ACTIVE'), courseRow('1000003@ccpsnet.net', 'VDOE-A', MKT, 'ARCHIVED'),
    courseRow('1234567@ccpsnet.net', 'VDOE-R', MKT, 'ACTIVE')] });
  exported.setStudentUnenrolled_('1000002', '8175', true, true);
  assert.deepEqual(exported.rosterLeftAccounts_('8175'), { course: '8175', exports: 1, skipped: 0, accounts: ['7654321@ccpsnet.net'] },
    'still in an export, archived or already unenrolled: not listed');
  assert.deepEqual(exported.rosterLeftAccounts_('8177').accounts, ['1000001@ccpsnet.net']);
  assert.equal(exported.rosterLeftAccounts_('').course, '');

  const ui = sandbox.SpreadsheetApp.getUi();
  const asked = [];
  const answers = ['8175', '7654321'];
  ui.prompt = (title, q) => { asked.push(q); return { getSelectedButton: () => ui.Button.OK, getResponseText: () => answers.shift() }; };
  const alert = ui.alert.bind(ui);
  ui.alert = (t, m, b) => { alert(t, m, b); return b === ui.ButtonSet.YES_NO ? ui.Button.YES : ui.Button.OK; };
  exported.unenrollStudentFromCourse();
  assert.match(asked[0], /^The course/);
  assert.match(asked[1], /^In no Canvas export for 8175 \(1\): 7654321@ccpsnet\.net\n\nThe student's school Google account/);
  assert.match(ui._calls[ui._calls.length - 1].message, /^Unenrolled 7654321@ccpsnet\.net from 8175/);
});

// X1 audit defect 3: a lesson in parts is typed by its own key; Part 1 is
// shared, the later parts made locked, as the nightly rollout makes them.
test('the late-joiner helper, a lesson in parts: Part 1 shared, the later parts locked; a second run has nothing to do', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateParts: 2 });
  const preview = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', false);
  assert.equal(preview.ok, true, preview.message);
  assert.match(preview.message, /would be enrolled in 8175-L15 Part 1 \(CAS-8175-L15-P1\), period 3/);
  assert.match(preview.message, /Part 2 \(CAS-8175-L15-P2\), locked, period 3/);
  assert.equal(calls.length, 0, 'a preview enrolls no one');
  const done = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', true);
  assert.equal(done.ok, true, done.message);
  assert.deepEqual(calls.map((c) => [c.unitConfigId, c.deferShare === true]),
    [['CAS-8175-L15-P1', false], ['CAS-8175-L15-P2', true]]);
  assert.match(done.message, /opens once the part before it is MET/);
  const again = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', false);
  assert.equal(again.ok, false);
  assert.equal((again.message.match(/nothing to do/g) || []).length, 2, again.message);
});

test('the late-joiner helper, a lesson in parts: a later part not yet in the Teacher Matrix points to the catch-up', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateParts: 1 });
  const done = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', true);
  assert.equal(done.ok, true, done.message);
  assert.deepEqual(calls.map((c) => c.unitConfigId), ['CAS-8175-L15-P1']);
  assert.match(done.message, /No LIVE assignment has Config ID CAS-8175-L15-P2.*applyLessonPartsCatchUp\("8175-L15"\)/);
});

test('the late-joiner helper, a lesson in parts with no part LIVE: stops at Part 1, enrolls no one', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED });
  const r = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', true);
  assert.equal(r.ok, false);
  assert.match(r.message, /No LIVE assignment has Config ID CAS-8175-L15-P1/);
  assert.doesNotMatch(r.message, /P2/);
  assert.equal(calls.length, 0);
});

test('the late-joiner helper: a lesson in parts that students already have whole stays whole', () => {
  const { exported, calls } = setup({ sectionMap: MAPPED, lateParts: 2, assignments: [['VDOE-W1', '1234567@ccpsnet.net', 'CAS-8175-L15']] });
  const r = exported.enrollLateJoiner_('8175-L15', '2345678@ccpsnet.net', true);
  assert.match(r.message, /No LIVE assignment has Config ID CAS-8175-L15\./, 'the whole lesson\'s ID, not a part\'s');
  assert.equal(calls.length, 0);
});

// B.6 (Resilience P1): 52 reads its three hand-edited tabs by header name
// (00g's hdrMap_), so a reordered or widened tab reads the same, and a
// renamed header stops with its name instead of reading the wrong column.
function headerFx() {
  const { exported, sandbox } = loadGasFiles(FILES, ['hdrMap_', 'hdrRow_', '_criCourseByPeriod_', '_criSectionMap_',
    '_criPeriodOverrides_', 'getConfig_']);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  return { x: exported, ss, cfg: { tabs: { classSchedule: 'ClassSchedule' } } };
}

test('hdrMap_: by name, without case or spaces; a missing header named; an optional one -1', () => {
  const { x } = headerFx();
  assert.deepEqual(Object.assign({}, x.hdrMap_([' Period ', 'TEACHER_EMAIL'], { t: 'teacher_email', p: 'period' }, 'T')), { t: 1, p: 0 });
  assert.throws(() => x.hdrMap_(['teacher', 'period'], { t: 'teacher_email' }, 'ClassSchedule'), /^Error: ClassSchedule is missing "teacher_email"$/);
  assert.equal(x.hdrMap_(['a'], { a: 'a' }, 'T', { b: 'b' }).b, -1);
  assert.deepEqual(x.hdrRow_({ a: 2, b: 0, c: -1 }, 3, { a: 'A', b: 'B', c: 'C' }), ['B', '', 'A']);
});

test('ClassSchedule with its columns reordered and one added reads the same; an inactive row is still left out', () => {
  const { x, ss, cfg } = headerFx();
  const cs = ss.insertSheet('ClassSchedule');
  cs.appendRow(['notes', 'course_name', 'active', 'period', 'day_type', 'teacher_email']);
  cs.appendRow(['x', '8175 Sports Entertainment and Event Marketing', 'TRUE', '3', 'ODD', TEACHER]);
  cs.appendRow(['x', '8177 Sports Entertainment and Event Management', false, '5', 'EVEN', TEACHER]);
  cs.appendRow(['x', '8110 Marketing Exploration', 'TRUE', '1', 'ODD', 'someone.else@ccpsnet.net']);
  assert.deepEqual(JSON.parse(JSON.stringify(x._criCourseByPeriod_(ss, cfg, TEACHER))),
    { 3: ['8175 Sports Entertainment and Event Marketing'] });
  cs.getRange(1, 6).setValue('teacher');
  assert.throws(() => x._criCourseByPeriod_(ss, cfg, TEACHER), /ClassSchedule is missing "teacher_email"/);
});

test('CanvasSectionMap and PeriodOverride with their columns swapped: read, filled and added in the right columns', () => {
  const { x, ss } = headerFx();
  const m = ss.insertSheet('CanvasSectionMap');
  m.appendRow(['period', 'canvas_section']);
  m.appendRow(['', '8175 Block 3 [2026-P03]']);
  const map = x._criSectionMap_(ss, ['8175 Block 3 [2026-P03]', '8177 Block 5 [2026-P05]']);
  assert.deepEqual(Object.assign({}, map), { '8175 Block 3 [2026-P03]': '3', '8177 Block 5 [2026-P05]': '5' });
  assert.deepEqual(m.getDataRange().getValues().slice(1).map((r) => r.map(String)),
    [['3', '8175 Block 3 [2026-P03]'], ['5', '8177 Block 5 [2026-P05]']], 'the period filled and the new row added in "period"');
  const o = ss.insertSheet('PeriodOverride');
  o.appendRow(['period', 'student_account']);
  o.appendRow(['3-Odd', '1234567@ccpsnet.net']);
  assert.deepEqual(Object.assign({}, x._criPeriodOverrides_(ss)), { '1234567@ccpsnet.net': '3-Odd' });
});

// ── The Canvas ID bridge (52d) ─────────────────────────────────────────────

test('the Canvas ID bridge: each student\'s SIS User ID and Canvas ID against their account, from the newest exports', () => {
  const later = GRADEBOOK.replace('"Rivera, Ana",11,S1,', '"Rivera, Ana",11,S1-NEW,');
  const { exported, sandbox, ledgerSs } = setup({ exports: [GRADEBOOK] });
  // Points Possible and the Test Student have no student account; a login
  // that isn't a student ID is kept as Canvas gives it.
  assert.deepEqual(JSON.parse(JSON.stringify(exported.canvasIdBridgeEntries_(GRADEBOOK))).map((e) => e.account), [
    '1234567@ccpsnet.net', '2345678@ccpsnet.net', '3456789@ccpsnet.net', 'jdoe', 'teststudent', '4567890@ccpsnet.net']);
  const r = exported.refreshCanvasIdBridge();
  assert.deepEqual([r.files, r.added, r.changed], [1, 6, 0]);
  const tab = () => ledgerSs.getSheetByName('CanvasIdBridge').getDataRange().getValues();
  assert.deepEqual(tab()[0], ['Account', 'SisUserId', 'CanvasId', 'UpdatedAt']);
  assert.deepEqual(tab()[1].slice(0, 3), ['1234567@ccpsnet.net', 'S1', '11']);
  assert.ok(!tab().some((row) => /Rivera|Chen/.test(row.join())), 'no names');
  // A second run changes nothing; a new SIS User ID updates the row in place.
  assert.deepEqual([exported.refreshCanvasIdBridge().added, exported.refreshCanvasIdBridge().changed], [0, 0]);
  const folder = sandbox.DriveApp.getFolderById('teacher-folder-1');
  folder.addFile({ getName: () => '2026-10-05T1830_Grades-Course0.csv', getLastUpdated: () => new Date(2026, 9, 5, 18, 30),
    getBlob: () => ({ getDataAsString: () => later }) });
  const r2 = exported.refreshCanvasIdBridge();
  assert.deepEqual([r2.added, r2.changed, r2.rows], [0, 1, 6]);
  assert.equal(tab().length, 7);
  assert.deepEqual(tab()[1].slice(0, 3), ['1234567@ccpsnet.net', 'S1-NEW', '11']);

  const index = exported.canvasIdBridgeIndex_(ledgerSs);
  const m = (id) => JSON.parse(JSON.stringify(exported.canvasIdBridgeMatch_(index, id)));
  assert.deepEqual(m('s1-new'), { ok: true, rows: [], account: '1234567@ccpsnet.net', via: 'SIS User ID' });
  assert.deepEqual(m('13'), { ok: true, rows: [], account: '3456789@ccpsnet.net', via: 'Canvas ID' });
  assert.deepEqual(m('4567890'), { ok: true, rows: [], account: '4567890@ccpsnet.net', via: 'student ID' });
  assert.deepEqual(m('S1'), { ok: false, why: 'NOT_IN_BRIDGE' }, 'an old SIS User ID is replaced, not kept');
  assert.deepEqual(m(''), { ok: false, why: 'NO_ID' });
});

test('the Canvas ID bridge never guesses: an ID two accounts share is no match, and an empty cell keeps the ID', () => {
  const clash = GRADEBOOK + '\n"Ng, Ola",17,S2,5678901,8175 - Block 3,5,50\n"Chen, Ben",,,2345678,8175 - Block 3,8,80';
  const { exported, ledgerSs } = setup({ exports: [clash] });
  exported.refreshCanvasIdBridge();
  const index = exported.canvasIdBridgeIndex_(ledgerSs);
  assert.deepEqual(JSON.parse(JSON.stringify(exported.canvasIdBridgeMatch_(index, 'S2'))), { ok: false, why: 'INCONSISTENT' });
  // The second Chen row has no IDs: the first row's stay.
  assert.deepEqual(JSON.parse(JSON.stringify(exported.canvasIdBridgeMatch_(index, '12'))).account, '2345678@ccpsnet.net');
  const none = setup({ exports: [] });
  const r = none.exported.refreshCanvasIdBridge();
  assert.deepEqual([r.files, r.added, r.rows], [0, 0, 0]);
});
