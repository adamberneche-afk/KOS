'use strict';
// Regression tests for 36_WeeklyParentReport.js.
//
// The first two tests are the reason this file exists. This is the only
// code path in cas-ccps that sends student data outside the school's
// Workspace domain, and the rule that makes that acceptable is narrow: only
// values a teacher actually decided may leave. The system already settled
// the narrower version of that question in the turn-in review (retired
// 2026-12), which showed the *student* no number at all because "nothing is
// final until the teacher confirms or overrides it." These tests pin the same rule for the
// parent-facing path the way student-context-aggregator.test.js pins its
// own FERPA redaction fix — permanently, and by behaviour rather than by
// comment.
//
// Loaded alongside 00_SharedConfig.js (for getConfig_, LEDGER, SCRDL) and
// 29_StudentContextAggregator.js (for getWeeklyAssignments_ and
// _studentIdPattern_), matching how those three sit in one GAS project
// scope — see tools/gas-lint/project-map.json.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const SCRIPTS = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const PATHS = [
  path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'),
  path.join(SCRIPTS, '00b_ScriptOwnerGuard.js'),
  path.join(SCRIPTS, '29_StudentContextAggregator.js'),
  path.join(SCRIPTS, '36_WeeklyParentReport.js'),
  // Who left a course, and what the teacher opened past its marking period.
  path.join(SCRIPTS, '52c_Unenrolled.js'), path.join(SCRIPTS, '52f_PracticeAccounts.js'), path.join(SCRIPTS, '71_TurnInCodes.js'),
  // Whether a stopped check is back in line.
  path.join(SCRIPTS, '68_LessonParts.js'),
  // Lesson titles and competency text (55b is in both of 36's projects).
  path.join(SCRIPTS, '55b_LessonAssignmentData.js'), path.join(SCRIPTS, '55c_Lessons.js'),
];

const EXPORTS = ['_parentReportsPastFor_', 
  'generateWeeklyParentReports_',
  'recordParentReportCopied',
  'weeklyParentReportSubject_',
  'buildWeeklyParentReport_',
  'renderWeeklyParentReportText_',
  'runWeeklyParentReportPrep',
  'installWeeklyParentReportTrigger',
  '_archiveExpiredParentReports_',
  '_countParentReportsPastRetentionUnarchived_',
  '_weekWindow_',
  'PARENT_REPORT_LOG_HEADERS',
];

function load() {
  return loadGasFiles(PATHS, EXPORTS);
}

// A Ledger row wide enough to include the turn-in review columns (20-23),
// which is the whole point here: suggestedScore and finalScore live there
// and the distinction between them is what these tests are about.
function ledgerRow(sandbox, opts) {
  const row = new Array(23).fill('');
  row[0] = opts.timestamp;                              // Timestamp
  row[1] = opts.googleId;                               // GoogleID
  row[2] = opts.configId || 'CFG-1';                    // ConfigID
  row[4] = opts.name || '';                             // StudentName
  row[8] = opts.teacherEmail || 'teacher@ccpsnet.net';  // TeacherEmail
  row[10] = opts.courseName || 'Marketing';             // CourseName
  row[12] = opts.status || 'SUBMITTED';                 // Status
  row[13] = opts.submissionTs === undefined ? opts.timestamp : opts.submissionTs;
  row[19] = opts.suggestedScore === undefined ? '' : opts.suggestedScore;
  row[20] = opts.finalScore === undefined ? '' : opts.finalScore;
  row[21] = opts.decidedBy || '';
  row[22] = opts.decidedAt || '';
  return row;
}

function scrRow(opts) {
  return [
    opts.decisionId || 'dec-1',
    opts.studentEmail,
    opts.competencyId,
    opts.suggestedRating === undefined ? '' : opts.suggestedRating,
    opts.finalRating === undefined ? '' : opts.finalRating,
    opts.decisionType || 'CONFIRMED',
    opts.decidedAt || null,
    opts.decidedBy || 'teacher@ccpsnet.net',
    opts.evidence || '',
    opts.archiveStatus || '',
  ];
}

// Builds a fixture inside the week the sandbox's own "now" falls in, so the
// week window under test always contains the rows.
function setUpFixture(sandbox, exported, opts) {
  const options = opts || {};
  const D = sandbox.Date;
  const now = new D(2026, 2, 4, 12, 0, 0);   // Wed 4 Mar 2026
  const inWeek = new D(2026, 2, 3, 9, 0, 0); // Tue 3 Mar 2026

  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  // Reports are scoped to the dashboard's own teacher (access policy).
  props.setProperty('TEACHER_EMAIL', (opts && opts.teacherEmail) || 'teacher@ccpsnet.net');

  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(23).fill('header'));
  (options.ledgerRows || []).forEach((r) => ledger.appendRow(r(sandbox, inWeek)));

  const scr = ss.insertSheet('SCRDecisionLog');
  scr.appendRow([
    'decision_id', 'student_email', 'competency_id', 'suggested_rating',
    'final_rating', 'decision_type', 'decided_at', 'decided_by',
    'evidence_snapshot', 'archive_status',
  ]);
  (options.scrRows || []).forEach((r) => scr.appendRow(r));

  return { ss, ledger, scr, now, inWeek };
}

// ── The disclosure rule ──────────────────────────────────────────────────

test('an item with only a suggested score prints no number and counts as pending', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, {
        timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        // The AI proposed 4. No teacher has acted on it.
        suggestedScore: 4,
      }),
    ],
  });

  const out = exported.generateWeeklyParentReports_(fx.now);
  assert.equal(out.reports.length, 1);
  const report = out.reports[0];

  assert.equal(report.thisWeek.length, 1);
  assert.equal(report.thisWeek[0].score, null,
    'a suggested-only item must carry no score for the renderer to print');
  assert.equal(report.confirmedCount, 0);
  assert.equal(report.pendingCount, 1);

  const body = exported.renderWeeklyParentReportText_(report);
  assert.ok(!/\b4\b/.test(body.split('Week of')[1] || body),
    'the suggested value 4 must not appear anywhere in the rendered body');
  assert.match(body, /Turned in; waiting for feedback/, 'the item says where the work stands instead');
});

test('an item with a confirmed score prints it as an SCR rating, 1 the highest', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      // FinalScore is stored on the old 5-highest scale: 4 there is SCR 2.
      (sb, ts) => ledgerRow(sb, {
        timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        suggestedScore: 3, finalScore: 4, decidedBy: 'teacher@ccpsnet.net',
      }),
    ],
  });

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  assert.equal(report.thisWeek[0].score, 2);
  assert.equal(report.confirmedCount, 1);
  assert.equal(report.pendingCount, 0);

  const body = exported.renderWeeklyParentReportText_(report);
  assert.match(body, /Teacher's rating: 2 \(without supervision\)/);
  assert.doesNotMatch(body, /out of 5/);
  // The teacher changed the suggestion (SCR 3). Only the decision may be shown.
  assert.ok(!/rating: 3/.test(body), 'the overridden suggestion must not appear');
});

test('a stored mark outside 1 to 5 is no rating: counted as pending, never printed', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, {
        timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', finalScore: 0,
      }),
    ],
  });

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  assert.equal(report.thisWeek[0].score, null);
  assert.equal(report.pendingCount, 1);
  assert.doesNotMatch(exported.renderWeeklyParentReportText_(report), /Teacher's rating/);
});

test('work assigned this week but never submitted still appears', () => {
  // getWeeklyAssignments_ falls back to Timestamp when SubmissionTS is
  // blank. Without that, unsubmitted work would be invisible — which is
  // precisely what a parent most needs to see.
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, {
        timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        status: 'PENDING', submissionTs: '',
      }),
    ],
  });

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  assert.equal(report.thisWeek.length, 1);
  assert.equal(report.thisWeek[0].status, 'PENDING');
  assert.equal(report.thisWeek[0].score, null);
  assert.equal(report.pendingCount, 1);
  const body = exported.renderWeeklyParentReportText_(report);
  assert.match(body, /Marketing \([^)]*\): Not turned in yet/);
  assert.match(body, /WHAT TO DO THIS WEEK\n  Ask Alice to finish:\n  • Marketing: Not turned in yet\n/);
});

// ── The competency section ───────────────────────────────────────────────

test('only SCRDecisionLog feeds the progress section, and archived rows are excluded', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
    scrRows: [
      scrRow({ decisionId: 'd1', studentEmail: '1234567@ccpsnet.net', competencyId: 'COMP-A',
        finalRating: 2, decidedAt: new D(2026, 1, 1) }),
      // Past retention — restricted pending disposition, so not for a parent.
      scrRow({ decisionId: 'd2', studentEmail: '1234567@ccpsnet.net', competencyId: 'COMP-B',
        finalRating: 5, decidedAt: new D(2026, 1, 1),
        archiveStatus: 'ARCHIVED — pending disposition review' }),
      // A decision row with no final_rating is not a decision.
      scrRow({ decisionId: 'd3', studentEmail: '1234567@ccpsnet.net', competencyId: 'COMP-C',
        suggestedRating: 3, finalRating: '', decidedAt: new D(2026, 1, 1) }),
    ],
  });
  const registry = fx.ss.insertSheet('CompetencyRegistry');
  [['competency_id', 'competency_text'], ['COMP-A', 'First'], ['COMP-B', 'Second'], ['COMP-C', 'Third']].forEach((r) => registry.appendRow(r));

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  const ids = report.progress.map((p) => p.competencyId);
  assert.deepEqual(ids, ['COMP-A']);

  const body = exported.renderWeeklyParentReportText_(report);
  assert.match(body, /First \[COMP-A\]: 2/);
  assert.ok(!/COMP-B|Second/.test(body), 'an archived decision must not reach a parent');
  assert.ok(!/COMP-C|Third|more compet/.test(body), 'a row with no final rating is not a decision');
});

test('the latest decision per competency wins', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
    scrRows: [
      scrRow({ decisionId: 'd1', studentEmail: '1234567@ccpsnet.net', competencyId: 'COMP-A',
        finalRating: 4, decidedAt: new D(2026, 0, 5) }),
      scrRow({ decisionId: 'd2', studentEmail: '1234567@ccpsnet.net', competencyId: 'COMP-A',
        finalRating: 2, decidedAt: new D(2026, 1, 20) }),
    ],
  });

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  assert.equal(report.progress.length, 1);
  assert.equal(report.progress[0].rating, 2);
});

test('the progress section is labelled cumulative, not weekly', () => {
  // SCRSuggestions/SCRDecisionLog have no week dimension — Script 30
  // deliberately never windows. A parent reading a term-long rating as this
  // week's result is the misreading this label exists to prevent.
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });
  const body = exported.renderWeeklyParentReportText_(
    exported.generateWeeklyParentReports_(fx.now).reports[0]);
  assert.match(body, /PROGRESS SO FAR THIS TERM/);
  assert.match(body, /not just this week/);
});

test('the report says AI suggested parts of it and the teacher reviewed it (5.18)', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });
  const body = exported.renderWeeklyParentReportText_(
    exported.generateWeeklyParentReports_(fx.now).reports[0]);
  assert.match(body, /Parts of this report were suggested by CAS, an AI system; your child's teacher reviewed and sent it\.\nQuestions about anything here\?/);
});

// ── Copied, not sent (D1, 2026-10-23) ─────────────────────────────────────

test('copying a report records when and by whom, never a recipient, and sends nothing', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice Smith', finalScore: 3 }),
    ],
  });

  const res = exported.recordParentReportCopied('1234567@ccpsnet.net', fx.now);
  assert.equal(res.success, true);
  assert.equal(sandbox.MailApp.getSentMessages().length, 0, 'KOS never emails a family');

  const rows = fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues();
  assert.deepEqual(rows[0].slice(5, 9), ['recipient_address', 'generated_at', 'copied_at', 'copied_by']);
  assert.equal(rows.length, 2, 'header + one row');
  assert.equal(rows[1][1], '1234567@ccpsnet.net');
  assert.equal(rows[1][5], '', 'the teacher chooses the recipients; they are not recorded');
  assert.ok(rows[1][7], 'copied_at is stamped');
  assert.deepEqual(rows[0].slice(12, 14), ['report_subject', 'report_text']);
  assert.match(rows[1][12], /Alice/, 'the subject as copied');
  assert.match(rows[1][13], /Alice/, 'the report text as copied');
});

test('copying again updates the same row, and a prepared row is reused', () => {
  const { exported, sandbox } = load();
  sandbox.PropertiesService.getScriptProperties().setProperty('PARENT_REPORT_PREP', 'all');
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' })],
  });
  exported.runWeeklyParentReportPrep(fx.now);
  exported.recordParentReportCopied('1234567@ccpsnet.net', fx.now);
  exported.recordParentReportCopied('1234567@ccpsnet.net', new sandbox.Date(fx.now.getTime() + 60000));
  const rows = fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues();
  assert.equal(rows.length, 2, 'one row per student per week');
  assert.ok(rows[1][7], 'copied_at is set on the prepared row');
});

test('the text the dashboard copied is kept; past weeks come back newest first, this week and archived rows left out', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' })],
  });
  exported.recordParentReportCopied('1234567@ccpsnet.net', fx.now, { subject: 'S now', text: 'T now' });
  const sheet = fx.ss.getSheetByName('ParentReportLog');
  const D = (y, m, d) => new sandbox.Date(y, m, d);
  const add = (ws, text, archived, by) => sheet.appendRow(['id', '1234567@ccpsnet.net', 'Alice', ws, D(2026, 0, 1), '', ws, ws,
    by || 'teacher@ccpsnet.net', 0, 0, archived || '', 'S ' + text, text]);
  add(D(2026, 1, 9), 'feb 9');
  add(D(2026, 1, 12), 'another teacher', '', 'other.teacher@ccpsnet.net');
  add(D(2026, 1, 23), 'feb 23');
  add(D(2026, 1, 16), 'archived', 'ARCHIVED — pending disposition review');
  sheet.appendRow(['id', '1234567@ccpsnet.net', 'Alice', D(2026, 1, 2), '', '', D(2026, 1, 2), '', '', 0, 0, '', '', '']);
  const rows = sheet.getDataRange().getValues();
  assert.deepEqual(rows[1].slice(12, 14), ['S now', 'T now']);
  const cfg = { ledgerSsId: fx.ss.getId(), tabs: { parentReportLog: 'ParentReportLog' }, teacherEmail: 'Teacher@ccpsnet.net' };
  const past = exported._parentReportsPastFor_(cfg, '1234567@ccpsnet.net', rows[1][3]);
  assert.deepEqual(past.map((p) => p.text), ['feb 23', 'feb 9'],
    'not this week, not archived, not a row never copied, not another teacher\'s');
  assert.equal(past[0].subject, 'S feb 23');
});

test('a student with no report this week cannot be recorded as copied', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' })],
  });
  assert.equal(exported.recordParentReportCopied('7654321@ccpsnet.net', fx.now).success, false);
});

// ── Prepare-only paths never send ────────────────────────────────────────

test('generateWeeklyParentReports_ sends nothing', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });
  exported.generateWeeklyParentReports_(fx.now);
  assert.equal(sandbox.MailApp.getSentMessages().length, 0);
});

test('the weekly trigger prepares rows with no recipient and no sent_at', () => {
  const { exported, sandbox } = load();
  sandbox.PropertiesService.getScriptProperties().setProperty('PARENT_REPORT_PREP', 'all');
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });

  const res = exported.runWeeklyParentReportPrep(fx.now);
  assert.equal(res.prepared, 1);
  assert.equal(sandbox.MailApp.getSentMessages().length, 0,
    'nothing on a timer may ever email a parent');

  const rows = fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues();
  assert.equal(rows[1][5], '', 'recipient_address is never recorded');
  assert.equal(rows[1][7], '', 'copied_at is empty until the teacher copies it');
});

test('the weekly trigger is idempotent within a week', () => {
  const { exported, sandbox } = load();
  sandbox.PropertiesService.getScriptProperties().setProperty('PARENT_REPORT_PREP', 'all');
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });
  exported.runWeeklyParentReportPrep(fx.now);
  const second = exported.runWeeklyParentReportPrep(fx.now);
  assert.equal(second.prepared, 0);
  assert.equal(fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues().length, 2);
});

test('the weekly trigger prepares nothing while ⚙ Settings has it off, and only the courses it is on for', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', courseName: 'Sports and Entertainment Marketing' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '2345678@ccpsnet.net', name: 'Bob', courseName: 'Entrepreneurship 8177' }),
    ],
  });
  const res = exported.runWeeklyParentReportPrep(fx.now);
  assert.equal(res.prepared, 0);
  assert.equal(res.off, true);
  assert.equal(fx.ss.getSheetByName('ParentReportLog'), null, 'off writes nothing, not even the tab');

  sandbox.PropertiesService.getScriptProperties().setProperty('PARENT_REPORT_PREP', '8177');
  assert.equal(exported.runWeeklyParentReportPrep(fx.now).prepared, 1);
  const rows = fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues();
  assert.deepEqual(rows.slice(1).map((r) => r[1]), ['2345678@ccpsnet.net'], 'only the 8177 student');
});

// ── Excluded students ────────────────────────────────────────────────────

test('students failing the ID pattern are counted, not silently dropped', () => {
  // _studentIdPattern_ skips anything not matching ^\d{7}@ccpsnet\.net$.
  // In the aggregator that is a skipped row; here it is a family that never
  // hears from the school, so the count has to surface.
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '12345@ccpsnet.net', name: 'Malformed' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: 'transfer@elsewhere.org', name: 'Transfer' }),
    ],
  });

  const out = exported.generateWeeklyParentReports_(fx.now);
  assert.equal(out.reports.length, 1);
  assert.equal(out.excludedStudentCount, 2);
});

// ── Week window ──────────────────────────────────────────────────────────

test('the week window is a Monday-to-Sunday calendar week', () => {
  // A rolling "last 7 days" would give two teachers sending on different
  // days overlapping windows for the same child, and would make "week of
  // the 3rd" mean something different depending on when it was run.
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const wed = exported._weekWindow_(new D(2026, 2, 4, 12, 0, 0));  // Wed 4 Mar
  const fri = exported._weekWindow_(new D(2026, 2, 6, 18, 0, 0));  // Fri 6 Mar
  const sun = exported._weekWindow_(new D(2026, 2, 8, 23, 0, 0));  // Sun 8 Mar

  assert.equal(new Date(wed.start).getDate(), 2, 'week starts Monday 2 Mar');
  assert.equal(new Date(wed.start).getTime(), new Date(fri.start).getTime());
  assert.equal(new Date(sun.start).getTime(), new Date(wed.start).getTime(),
    'Sunday belongs to the week that began the preceding Monday');
  assert.equal(new Date(wed.end).getDate(), 8, 'week ends Sunday 8 Mar');
});

// ── Retention ────────────────────────────────────────────────────────────

test('the archiver marks expired rows and the counter agrees', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
    ],
  });

  const log = fx.ss.insertSheet('ParentReportLog');
  log.appendRow(exported.PARENT_REPORT_LOG_HEADERS);
  const old = new D(2015, 0, 1);
  const recent = new D(2026, 1, 1);
  log.appendRow(['r1', '1234567@ccpsnet.net', 'Alice', old, old, 'p@example.com', old, old, 't@ccpsnet.net', 1, 0, '']);
  log.appendRow(['r2', '2345678@ccpsnet.net', 'Bob', recent, recent, 'q@example.com', recent, recent, 't@ccpsnet.net', 1, 0, '']);

  assert.equal(exported._countParentReportsPastRetentionUnarchived_(), 1,
    'the expired row is visible before the archiver runs');

  const res = exported._archiveExpiredParentReports_();
  assert.equal(res.archived, 1);
  assert.equal(exported._countParentReportsPastRetentionUnarchived_(), 0,
    'a nonzero count after archiving would mean archival itself failed');

  const rows = log.getDataRange().getValues();
  assert.match(String(rows[1][11]), /pending disposition review/,
    'a disclosure record uses the legal-hold marker, not the reversible one');
  assert.equal(rows[2][11], '', 'the in-window row is untouched');
});

// ── Trigger installation ─────────────────────────────────────────────────

test('the trigger is installed on a fixed weekday, not a rolling interval', () => {
  const { exported, sandbox } = load();
  const res = exported.installWeeklyParentReportTrigger();
  assert.equal(res.installed, true);

  const triggers = sandbox.ScriptApp.getProjectTriggers();
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].getHandlerFunction(), 'runWeeklyParentReportPrep');

  const methods = triggers[0].__calls.map((c) => c.method);
  assert.ok(methods.includes('onWeekDay'),
    'a parent report must land on a predictable day');
  assert.ok(!methods.includes('everyDays'),
    'everyDays(7) drifts relative to the calendar week — see the two existing weekly triggers');
});

test('installing twice does not create a second trigger', () => {
  const { exported, sandbox } = load();
  exported.installWeeklyParentReportTrigger();
  const second = exported.installWeeklyParentReportTrigger();
  assert.equal(second.installed, false);
  assert.equal(sandbox.ScriptApp.getProjectTriggers().length, 1);
});

// ── Access policy: the teacher's own students, this school year ─────────────

test('a teacher\'s reports cover only their own students, courses and decisions', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '7654321@ccpsnet.net', name: 'Bob',
        teacherEmail: 'other.teacher@ccpsnet.net' }),
      // Alice in another teacher's course: not this teacher's to report.
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        configId: 'CFG-OTHER', courseName: 'Chemistry', teacherEmail: 'other.teacher@ccpsnet.net' }),
    ],
    scrRows: [
      scrRow({ studentEmail: '1234567@ccpsnet.net', competencyId: 'MKT-1', finalRating: 2 }),
      scrRow({ decisionId: 'dec-2', studentEmail: '1234567@ccpsnet.net', competencyId: 'CHEM-1',
        finalRating: 1, decidedBy: 'other.teacher@ccpsnet.net' }),
    ],
  });

  const out = exported.generateWeeklyParentReports_(fx.now);

  assert.deepEqual(out.reports.map((r) => r.studentEmail), ['1234567@ccpsnet.net']);
  const text = exported.renderWeeklyParentReportText_(out.reports[0]);
  assert.doesNotMatch(text, /Chemistry|CHEM-1/);
});

test('with no TEACHER_EMAIL configured there is nobody to scope to, so no reports', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' })],
  });
  sandbox.PropertiesService.getScriptProperties().deleteProperty('TEACHER_EMAIL');
  assert.equal(exported.generateWeeklyParentReports_(fx.now).reports.length, 0);
});

// ── What the report says (the UX audit's preconditions, 2026-10-23) ─────────

test('every rostered student gets a report, with nothing due this week said plainly', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice' }),
      // Bob's only work is from the week before.
      (sb) => ledgerRow(sb, { timestamp: new sb.Date(2026, 1, 24, 9), googleId: '2345678@ccpsnet.net', name: 'Bob Jones' }),
    ],
  });
  const out = exported.generateWeeklyParentReports_(fx.now);
  assert.deepEqual(out.reports.map((r) => r.studentName), ['Alice', 'Bob Jones']);
  const bob = exported.renderWeeklyParentReportText_(out.reports[1]);
  assert.match(bob, /Weekly progress for Bob\n/);
  assert.match(bob, /Nothing was due or turned in this week\./);
  assert.match(bob, /Nothing assigned so far this marking period is left to finish\. Ask Bob/, 'his work is turned in');
});

test('items carry the lesson title and their real status; competencies their text', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => { const r = ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        configId: 'VDOE-AAA-1' }); r[23] = 2; r[24] = 'NEEDS_REVISION'; return r.concat(['', '']); },
      (sb, ts) => { const r = ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice',
        configId: 'VDOE-AAA-2' }); r[23] = 1; r[24] = 'PASSED'; r[25] = ts; return r.concat(['']); },
    ],
    scrRows: [scrRow({ studentEmail: '1234567@ccpsnet.net', competencyId: '8175-39', finalRating: 2, decidedAt: new D(2026, 2, 2) })],
  });
  const sa = fx.ss.insertSheet('StudentAssignments');
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  sa.appendRow(['VDOE-AAA-1', '1234567@ccpsnet.net', 'CAS-8175-L01', new D()]);
  sa.appendRow(['VDOE-AAA-2', '1234567@ccpsnet.net', 'CAS-8175-L02', new D()]);

  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  const body = exported.renderWeeklyParentReportText_(report);
  assert.match(body, /The Seven Eras of Marketing \(Timeline Analysis\) \([^)]*\): Revising: feedback given, not passing yet/);
  assert.match(body, /: Passed: met the standard/);
  assert.match(body, /Ask Alice to finish:\n  • The Seven Eras of Marketing/);
  assert.match(body, /Explain marketing as it relates to the sports, entertainment, and event industries \[8175-39\]: 2 \(without supervision\)/);
  assert.match(body, /1 to 5 competency scale, where 1 is the highest/);
});

// The registry as imported: every competency of the three courses.
const REGISTRY = require('fs').readFileSync(path.join(__dirname, '..', '..', 'cas-ccps', 'data', 'CompetencyRegistry.csv'), 'utf8')
  .trim().split(/\r?\n/).slice(1).map((line) => /^([^,]+),(?:"((?:[^"]|"")*)"|([^,]*)),/.exec(line)).map((m) => [m[1], (m[2] || m[3]).replace(/""/g, '"')]);
const ratedReport = (registry, ids) => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', configId: 'VDOE-AAA-1' })],
    scrRows: ids.map((id) => scrRow({ studentEmail: '1234567@ccpsnet.net', competencyId: id, finalRating: 2, decidedAt: new sandbox.Date(2026, 2, 2) })),
  });
  if (registry) {
    const sheet = fx.ss.insertSheet('CompetencyRegistry');
    [['competency_id', 'competency_text']].concat(registry).forEach((r) => sheet.appendRow(r));
  }
  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  return { report, body: exported.renderWeeklyParentReportText_(report) };
};

test('every competency of the three courses reads as words, not a code', () => {
  assert.equal(REGISTRY.length, 322);
  const { report, body } = ratedReport(REGISTRY, REGISTRY.map((r) => r[0]));
  assert.equal(report.progress.length, 322);
  const lines = body.split('\n').filter((l) => /\[\d{4}-\d+\]/.test(l));
  assert.equal(lines.length, 322);
  lines.forEach((l) => assert.match(l, /^  • [A-Z].{8,}[^.\s] \[\d{4}-\d+\]: 2 \(without supervision\)$/));
  assert.doesNotMatch(body, /• \d{4}-\d+|more competenc/);
  // No lesson quotes 8175-23. A run of spaces in the registry is one.
  assert.ok(body.includes("  • Examine aspects of planning within an industry/organization [8175-23]: 2"));
  assert.match(body, /critical thinking and problem solving \[8175-2\]/);
});

test('the registry\'s words win over a lesson\'s, and a lesson\'s fill in for one it lacks', () => {
  const { body } = ratedReport([['8175-39', 'The registry\'s words.']], ['8175-39', '8175-41']);
  assert.match(body, /• The registry's words \[8175-39\]: 2/);
  assert.match(ratedReport(null, ['8175-39']).body, /• Explain marketing as it relates to .* \[8175-39\]: 2/, 'no registry tab: the lessons\' words');
});

test('a competency with no words anywhere is counted, never shown as a code', () => {
  const two = ratedReport(REGISTRY, ['8175-39', '9999-1', '9999-2']);
  assert.match(two.body, /\[8175-39\]: 2 \(without supervision\)\n  • 2 more competencies were rated\. Reply to this email to ask about them\./);
  assert.doesNotMatch(two.body, /9999/);
  const one = ratedReport(REGISTRY, ['9999-1']);
  assert.match(one.body, /\n  • 1 competency was rated\. Reply to this email to ask about it\./);
  assert.doesNotMatch(one.body, /No competency ratings confirmed yet|9999/, 'and it isn\'t called no ratings');
});

test('8177 items and the parts of a lesson carry their assignment title too, not the unit name', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', configId: 'VDOE-AAA-1' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', configId: 'VDOE-AAA-2' }),
    ],
    scrRows: [],
  });
  const sa = fx.ss.insertSheet('StudentAssignments');
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  sa.appendRow(['VDOE-AAA-1', '1234567@ccpsnet.net', 'CAS-8177-THE-FRONT-LINES', new D()]);
  sa.appendRow(['VDOE-AAA-2', '1234567@ccpsnet.net', 'CAS-8177-THE-TICKET-OFFICE-P2', new D()]);
  const body = exported.renderWeeklyParentReportText_(exported.generateWeeklyParentReports_(fx.now).reports[0]);
  assert.doesNotMatch(body, /The Front Lines \(Customer Service & Sales\)/, 'not the lesson\'s unit name');
  assert.match(body, /The Sales Management Playbook — Part 2 of 4: The Sales Contest/);
  assert.doesNotMatch(body, /Assignment: /, 'the label word is dropped');
});

test('progress is the current marking period only, named in words', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [(sb) => ledgerRow(sb, { timestamp: new sb.Date(2026, 9, 20, 9), googleId: '1234567@ccpsnet.net', name: 'Alice' })],
    scrRows: [
      scrRow({ decisionId: 'a', studentEmail: '1234567@ccpsnet.net', competencyId: 'NOW-1', finalRating: 3, decidedAt: new D(2026, 9, 5) }),
      scrRow({ decisionId: 'b', studentEmail: '1234567@ccpsnet.net', competencyId: 'LASTYEAR-1', finalRating: 1, decidedAt: new D(2026, 4, 5) }),
    ],
  });
  // Wed 21 Oct 2026: marking period 1 of 2026-27 (00's default table, from August).
  const report = exported.generateWeeklyParentReports_(new D(2026, 9, 21, 12)).reports[0];
  assert.deepEqual(report.progress.map((p) => p.competencyId), ['NOW-1']);
  assert.match(exported.renderWeeklyParentReportText_(report), /PROGRESS SO FAR, MARKING PERIOD 1, 2026–27/);
});

test('the subject and greeting use the first name, never the account; the teacher signs it', () => {
  const { exported, sandbox } = load();
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice Smith' }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '2345678@ccpsnet.net', name: '' }),
    ],
  });
  sandbox.PropertiesService.getScriptProperties().setProperty('TEACHER_NAME', 'Ms. Rivera');
  const [noName, alice] = exported.generateWeeklyParentReports_(fx.now).reports
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
  assert.match(exported.weeklyParentReportSubject_(alice), /^Weekly progress for Alice, week of March 2$/);
  assert.doesNotMatch(exported.weeklyParentReportSubject_(noName), /@|\d{7}/);
  const body = exported.renderWeeklyParentReportText_(noName);
  assert.match(body, /Weekly progress for your student/);
  assert.doesNotMatch(body, /2345678/);
  assert.match(exported.renderWeeklyParentReportText_(alice), /Ms\. Rivera, teacher@ccpsnet\.net$/);
});

// 2026-11-15: the roster import writes the Canvas course name to the Ledger's
// CourseName column, and 29 hands that column to 36 as courseName. 36 names
// an item by its lesson already (StudentAssignments → the lesson data's
// title, _prLessonTitles_), and falls back to the column only for a row
// StudentAssignments doesn't have. These pin both, so the family never reads
// the course name where the lesson belongs.
test('an item is named by its lesson, not the Ledger\'s course name; a legacy row keeps the column', () => {
  const { exported, sandbox } = load();
  const D = sandbox.Date;
  const COURSE = 'Sports Entertainment and Event Management';
  const fx = setUpFixture(sandbox, exported, {
    ledgerRows: [
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', configId: 'VDOE-ROLL-1', courseName: COURSE }),
      (sb, ts) => ledgerRow(sb, { timestamp: ts, googleId: '1234567@ccpsnet.net', name: 'Alice', configId: 'VDOE-OLD-1', courseName: 'Unit 3 Pricing Project' }),
    ],
    scrRows: [],
  });
  const sa = fx.ss.insertSheet('StudentAssignments');
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  sa.appendRow(['VDOE-ROLL-1', '1234567@ccpsnet.net', 'CAS-8177-THE-TICKET-OFFICE-P2', new D()]);
  const report = exported.generateWeeklyParentReports_(fx.now).reports[0];
  const body = exported.renderWeeklyParentReportText_(report);
  assert.match(body, /The Sales Management Playbook — Part 2 of 4: The Sales Contest/, 'the rollout row: its lesson');
  assert.doesNotMatch(body, new RegExp('• ' + COURSE), 'never the course name as an item');
  assert.match(body, /• Unit 3 Pricing Project/, 'a row StudentAssignments lacks: the column, as before');

  // The same rule in the pure builder: a title for the workspace's assignment
  // wins; with none, the column; with neither, "Coursework".
  const built = exported.buildWeeklyParentReport_('s@ccpsnet.net', 'S', { week: [
    { configId: 'W1', courseName: COURSE },
    { configId: 'W2', courseName: 'Legacy unit' },
    { configId: 'W3', courseName: '' },
  ] }, [], { start: new D(), end: new D() }, { titles: { 'CAS-8175-L05': 'Sponsorship Revenue' }, assignmentOf: { W1: 'CAS-8175-L05' } });
  assert.deepEqual(built.thisWeek.map((i) => i.label), ['Sponsorship Revenue', 'Legacy unit', 'Coursework']);
});

// ── Last week's report (36b, Sprint 2.4) ─────────────────────────────────

test("last week's report: built for the week before this one, and its copy is logged under that week at the copy's time", () => {
  const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user, so the dashboard gate passes
  const { exported, sandbox } = loadGasFiles(PATHS.concat([path.join(SCRIPTS, '07_TeacherDashboard.js'), path.join(SCRIPTS, '36b_LastWeekParentReport.js')]),
    ['getLastWeekParentReport', 'teacherCopiedLastWeekParentReport', 'lastWeekRef_', '_weekWindow_']);
  const D = sandbox.Date;
  const lastWeekTs = new D(Date.now() - 7 * 86400000);
  const thisWeekTs = new D(Date.now());
  const fx = setUpFixture(sandbox, exported, {
    teacherEmail: TEACHER,
    ledgerRows: [
      (sb) => ledgerRow(sb, { timestamp: lastWeekTs, googleId: '1234567@ccpsnet.net', name: 'Alice Smith', teacherEmail: TEACHER, configId: 'CFG-LAST', submissionTs: '' }),
      (sb) => ledgerRow(sb, { timestamp: thisWeekTs, googleId: '1234567@ccpsnet.net', name: 'Alice Smith', teacherEmail: TEACHER, configId: 'CFG-NOW' }),
    ],
  });
  const lastWeek = exported._weekWindow_(exported.lastWeekRef_(new D()));
  const thisWeek = exported._weekWindow_(new D());
  assert.equal(thisWeek.start.getTime() - lastWeek.start.getTime() > 6 * 86400000, true, 'the week before this one');

  // Last week's window, but what is open and past due as of today.
  let asked = null;
  const generate = sandbox.generateWeeklyParentReports_;
  sandbox.generateWeeklyParentReports_ = (...args) => { asked = args; return generate(...args); };
  const res = exported.getLastWeekParentReport('1234567@ccpsnet.net');
  sandbox.generateWeeklyParentReports_ = generate;
  assert.equal(res.success, true);
  assert.equal(Math.round((asked[2] - asked[0]) / 86400000), 7);
  assert.ok(Math.abs(Date.now() - asked[2]) < 60000);
  assert.equal(res.report.openCount, 1, 'the review card counts the open work');
  assert.equal(res.report.itemCount, 1, "only last week's assignment");
  assert.match(res.report.subject, /Alice/);
  assert.equal(res.report.copiedAt, '', 'not copied yet');

  const before = Date.now();
  const copied = exported.teacherCopiedLastWeekParentReport('1234567@ccpsnet.net', 'S last', 'T last');
  assert.equal(copied.success, true);
  const rows = fx.ss.getSheetByName('ParentReportLog').getDataRange().getValues();
  assert.equal(rows.length, 2);
  assert.equal(rows[1][3].getTime(), lastWeek.start.getTime(), "logged under last week");
  assert.ok(rows[1][7].getTime() >= before, 'copied_at is the copy time, not a day last week');
  assert.deepEqual([rows[1][12], rows[1][13]], ['S last', 'T last']);
  assert.notEqual(exported.getLastWeekParentReport('1234567@ccpsnet.net').report.copiedAt, '', 'and now shows as copied');
});

test("last week's report: another signed-in user gets nothing", () => {
  const session = { getActiveUser() { return { getEmail() { return 'someone@ccpsnet.net'; } }; },
    getEffectiveUser() { return { getEmail() { return 'teacher@example.com'; } }; }, getScriptTimeZone() { return 'America/New_York'; } };
  const { exported, sandbox } = loadGasFiles(PATHS.concat([path.join(SCRIPTS, '07_TeacherDashboard.js'), path.join(SCRIPTS, '36b_LastWeekParentReport.js')]),
    ['getLastWeekParentReport', 'teacherCopiedLastWeekParentReport'], { Session: session });
  setUpFixture(sandbox, {}, { teacherEmail: 'teacher@example.com' });
  assert.equal(exported.getLastWeekParentReport('1234567@ccpsnet.net').success, false);
  assert.equal(exported.teacherCopiedLastWeekParentReport('1234567@ccpsnet.net', 's', 't').success, false);
});

// ── What is still to finish, from any week (audit finding 30) ─────────────
// The report counted only the week's own rows, so a student with work open
// from earlier weeks was told "Nothing is outstanding". Made-up students;
// the lessons are 8175's first four, on dates of their own.

const ALICE = '1234567@ccpsnet.net';
const LESSONS = [['8175-L01', '2026-11-09'], ['8175-L02', '2026-11-16'], ['8175-L03', '2026-12-03'], ['8175-L04', '2026-12-11'], ['8175-L05', '2026-12-17']];
const TITLE = { L01: 'The Seven Eras of Marketing (Timeline Analysis)' };

// rows: [lesson ("L01", "L02-P1"), assigned, { status, submitted, checked, result, term, passed }].
// staging and queue: [row's place, status, began] in the two tabs a check goes through, oldest first.
function setUpOpen(rows, opts) {
  const o = opts || {};
  const env = loadGasFiles(PATHS, EXPORTS), D = env.sandbox.Date;
  const at = (ymd, h) => (ymd ? new D(ymd + 'T' + (h || '09') + ':00:00') : '');
  const fx = setUpFixture(env.sandbox, env.exported, {});
  const ledger = fx.ss.getSheetByName('Ledger'), sa = fx.ss.insertSheet('StudentAssignments');
  sa.appendRow(['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']);
  rows.forEach(([lesson, assigned, r], i) => {
    const id = 'W' + i, row = ledgerRow(env.sandbox, { timestamp: at(assigned), googleId: ALICE, name: 'Alice Smith', configId: id,
      courseName: '8175 Sports Marketing', status: r.status || (r.checked ? 'COMPLETE' : 'ACTIVE'), submissionTs: at(r.submitted) }).concat(['', '', '', '', '']);
    row[15] = at(r.checked, '10');
    row[3] = 'file-' + i;
    row[18] = r.term === undefined ? '2627_MP2' : r.term;
    row[24] = r.result || '';
    row[25] = at(r.passed);
    ledger.appendRow(row);
    sa.appendRow([id, ALICE, 'CAS-8175-' + lesson, at(assigned)]);
  });
  const sched = fx.ss.insertSheet('LessonSchedule');
  sched.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'days', 'note', 'release']);
  (o.schedule || LESSONS).forEach(([k, d]) => sched.appendRow(['8175', k, k, d, '', '', '']));
  const extra = (name, list, book) => { const s = (book || fx.ss).insertSheet(name); list.forEach((r) => s.appendRow(r)); };
  if (o.staging) extra('STAGING_PIPELINE', [['Timestamp', 'ConfigID', 'StudentFileID', 'Status']].concat(o.staging.map(([i, st, began]) => [began ? new D(began) : '', 'W' + i, 'file-' + i, st])));
  const admin = env.sandbox.SpreadsheetApp.create('Admin');
  if (!o.noAdmin) env.sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', admin.getId());
  if (o.queue) extra('ReviewQueue', [['Timestamp', 'GoogleID', 'StudentFileID', 'ConfigID', 'StudentText', 'Status', 'x']].concat(o.queue.map(([i, st]) => ['', '', 'file-' + i, 'W' + i, '', st, ''])), admin);
  if (o.unenrolled) extra('Unenrolled', [['StudentAccount', 'Course', 'UnenrolledAt', 'By'], [ALICE, '8175', '', '']]);
  if (o.opened) extra('TurnInOverrides', [['AssignmentKey', 'OpenedBy', 'OpenedAt', 'Reason', 'Until', 'ClosedAt', 'ClosedReason'], ['CAS-8175-' + o.opened, 't', '', '', '', '', '']]);
  const report = env.exported.generateWeeklyParentReports_(at(o.now || '2026-12-09', '12'), '', o.today ? at(o.today, '12') : undefined).reports[0];
  const text = env.exported.renderWeeklyParentReportText_(report);
  const part = (from, to) => text.split(from + '\n')[1].split('\n\n' + to)[0];
  return { env, report, text, week: part('THIS WEEK', 'WHAT TO DO'), todo: part('WHAT TO DO THIS WEEK', 'PROGRESS') };
}

test('work still open from earlier weeks is listed, the earliest due first, with its due date', () => {
  const r = setUpOpen([
    ['L03', '2026-12-01', {}],                                                                                  // due this Thursday
    ['L02', '2026-11-05', {}],                                                                                  // never turned in; made first, due second
    ['L01', '2026-11-07', { submitted: '2026-11-12', checked: '2026-11-12', result: 'NEEDS_REVISION' }],        // to revise
  ]);
  const lines = r.todo.split('\n');
  assert.equal(lines[0], '  Ask Alice to finish:');
  assert.equal(lines[1], '  • ' + TITLE.L01 + ' (was due November 13, 2026): Revising: feedback given, not passing yet');
  assert.match(lines[2], /^  • .+ \(was due December 2, 2026\): Not turned in yet$/);
  assert.match(lines[3], /^  • .+ \(due December 10, 2026\): Not turned in yet$/);
  assert.match(lines[4], /^  Feedback is a comment/);
  assert.equal(lines.length, 5);
  assert.doesNotMatch(r.text, /left to finish|outstanding/);
  // The one due this week is under THIS WEEK too, though it was assigned last week.
  assert.match(r.week, /^  • .+ \(due December 10, 2026\): Not turned in yet$/);
  // What the teacher's review card counts.
  assert.deepEqual([r.report.open.length, r.report.thisWeek.length], [3, 1]);
});

test('nothing left to finish is said only when every assignment is passed, done or waiting on a check', () => {
  const r = setUpOpen([
    ['L01', '2026-11-07', { submitted: '2026-11-12', checked: '2026-11-12', result: 'PASSED', passed: '2026-11-12' }],
    ['L02', '2026-11-14', { submitted: '2026-11-20' }],                                                             // waiting for its check
    ['L03', '2026-12-01', { submitted: '2026-12-08', checked: '2026-12-04', result: 'NEEDS_REVISION' }],            // turned in again since
    ['L04', '2026-12-08', { status: 'COMPLIANT' }],                                                                 // the teacher marked it done
  ]);
  assert.equal(r.todo, '  Nothing assigned so far this marking period is left to finish. Ask Alice what they worked on this week.');
  assert.match(r.week, /: Turned in again; waiting for feedback/);
  assert.match(r.week, /: Done: confirmed by the teacher/);
  // Passed before, revising to improve: not something to finish.
  const better = setUpOpen([['L01', '2026-11-07', { submitted: '2026-12-08', checked: '2026-12-08', result: 'NEEDS_REVISION', passed: '2026-11-12' }]]);
  assert.match(better.todo, /^  Nothing assigned/);
  assert.match(better.week, /Passed before; now improving it/);
});

// ── A check that stopped (the 12-27 review) ───────────────────────────────
// The report said "waiting for feedback", and "nothing left to finish", when
// a check had stopped and only submitting again would bring feedback.
const STOPPED = "Turned in, but it couldn't be checked (a problem on our side); it needs to be submitted again";
const sent = (over) => ['L03', '2026-12-01', Object.assign({ status: 'ERROR_TIMEOUT', submitted: '2026-12-08' }, over)];

test('a check that stopped is something to finish, and said not to be the student\'s fault', () => {
  ['ERROR_TIMEOUT', 'ERROR_EVALUATION'].forEach((status) => {
    const r = setUpOpen([sent({ status })], { staging: [[0, 'COMPLETE'], [0, status]], queue: [[0, status]] });
    assert.equal(r.todo.split('\n').slice(0, 2).join('\n'), '  Ask Alice to finish:\n  • Defining Your Personal Brand (The CEO of YOU) (due December 10, 2026): ' + STOPPED, status);
    assert.ok(r.week.endsWith(': ' + STOPPED), r.week);
    assert.doesNotMatch(r.text, /waiting for feedback|Nothing assigned/);
  });
  // Turned in again after "not passing yet", and that check stopped.
  const again = setUpOpen([sent({ checked: '2026-12-04', result: 'NEEDS_REVISION' })], { staging: [[0, 'ERROR_TIMEOUT']] });
  assert.ok(again.todo.includes(STOPPED));
});

test('a stopped check that is back in line is waiting for feedback, though the Ledger still says it stopped', () => {
  [{ staging: [[0, 'ERROR_TIMEOUT'], [0, 'PENDING_INFERENCE']] }, { staging: [[0, 'ERROR_TIMEOUT'], [0, 'IN_PROCESS']] }, // submitted again
    { staging: [[0, 'PENDING_INFERENCE']] },                                                                             // Try again
    { staging: [[0, 'HELD']] },                                                                                          // held for the teacher
    { staging: [[0, 'ERROR_TIMEOUT', '2026-12-09T11:20:00']] },                                                          // began 40 minutes ago: it restarts by itself
    { staging: [[0, 'ERROR_EVALUATION']], queue: [[0, 'ERROR_EVALUATION'], [0, 'PENDING']] },                             // submitted a moment ago
  ].forEach((o) => {
    const r = setUpOpen([sent()], o);
    assert.match(r.week, /: Turned in; waiting for feedback$/, JSON.stringify(o));
    assert.match(r.todo, /^  Nothing assigned/);
  });
  // It has stopped restarting after an hour, and an answer that couldn't be used is never tried again.
  assert.ok(setUpOpen([sent()], { staging: [[0, 'ERROR_TIMEOUT', '2026-12-09T10:55:00']] }).todo.includes(STOPPED));
  assert.ok(setUpOpen([sent({ status: 'ERROR_EVALUATION' })], { staging: [[0, 'ERROR_EVALUATION', '2026-12-09T11:50:00']] }).todo.includes(STOPPED));
  // An older row still in line doesn't count, nor another student's file.
  assert.ok(setUpOpen([sent()], { staging: [[0, 'IN_PROCESS'], [0, 'ERROR_TIMEOUT'], [7, 'IN_PROCESS']] }).todo.includes(STOPPED));
});

test('work that passed, or whose latest version was checked, is never called stopped', () => {
  const staging = [[0, 'ERROR_TIMEOUT']];
  assert.match(setUpOpen([sent({ checked: '2026-12-04', result: 'PASSED', passed: '2026-12-04' })], { staging }).week, /: Passed: met the standard$/);
  const better = setUpOpen([sent({ checked: '2026-12-04', result: 'NEEDS_REVISION', passed: '2026-12-02' })], { staging });
  assert.match(better.week, /: Passed before; now improving it$/);
  assert.match(better.todo, /^  Nothing assigned/);
  assert.match(setUpOpen([sent({ checked: '2026-12-08', result: 'NEEDS_REVISION' })], { staging }).todo, /: Revising: feedback given, not passing yet/);
});

test('a stopped check isn\'t asked for again where the student can\'t turn it in: a course they left, a marking period that ended', () => {
  const only = /: Turned in, but it couldn't be checked \(a problem on our side\)$/;
  const left = setUpOpen([sent()], { unenrolled: true });
  assert.match(left.week, only);
  assert.match(left.todo, /^  Nothing assigned/);
  // Last week's report, made after the marking period ended.
  const rows = [['L01', '2026-10-20', { status: 'ERROR_TIMEOUT', submitted: '2026-10-27', term: '2627_MP1' }]];
  const ended = setUpOpen(rows, { now: '2026-10-26', today: '2026-11-02' });
  assert.match(ended.week, only);
  assert.match(ended.todo, /has ended with this work not finished/);
  // The teacher opened it past its end: it can be turned in.
  assert.ok(setUpOpen(rows, { now: '2026-10-26', today: '2026-11-02', opened: 'L01' }).week.endsWith(STOPPED));
});

test('the queue is read only when a check stopped; when it can\'t be, the report is still made', () => {
  const r = setUpOpen([sent()], { noAdmin: true, staging: [[0, 'ERROR_TIMEOUT']] });
  assert.ok(r.todo.includes(STOPPED));
  let reads = 0;
  const env = setUpOpen([sent({ status: 'COMPLETE' })], { staging: [[0, 'COMPLETE']] }).env;
  const open = env.sandbox.SpreadsheetApp.openById;
  env.sandbox.SpreadsheetApp.openById = (id) => { const b = open(id); if (b.getName && b.getName() === 'Admin') reads++; return b; };
  env.exported.generateWeeklyParentReports_(new env.sandbox.Date('2026-12-09T12:00:00'));
  assert.equal(reads, 0);
});

test('a family is never told to finish work the student can\'t open: a later lesson, a locked part, an archived doc, a course they left', () => {
  const rows = [
    ['L04', '2026-12-09', { status: 'SCHEDULED' }],
    ['L02-P2', '2026-12-08', { status: 'SCHEDULED' }],
    ['L03', '2026-12-08', { status: 'ARCHIVED' }],
  ];
  const r = setUpOpen(rows);
  assert.equal(r.week, '  Nothing was due or turned in this week.');
  assert.match(r.todo, /^  Nothing assigned/);
  assert.equal(r.report.pendingCount, 0);
  const left = setUpOpen([['L03', '2026-12-08', {}], ['L02', '2026-11-14', { submitted: '2026-12-08' }]], { unenrolled: true });
  assert.match(left.todo, /^  Nothing assigned/);
  assert.match(left.week, /^  • [^\n]+: Turned in; waiting for feedback$/, 'what they turned in this week still shows');
});

test('a part is due with its lesson; a lesson with no due day has none printed', () => {
  const r = setUpOpen([['L02-P1', '2026-11-14', {}], ['L05', '2026-12-08', {}]]);
  assert.match(r.todo, /^  • .+ \(was due December 2, 2026\): Not turned in yet$/m);
  assert.match(r.todo, /^  • Sources of Support \(Developing Grit\): Not turned in yet$/m);
});

test('another marking period\'s work: closed work isn\'t asked for, work the teacher opened is', () => {
  const old = ['L01', '2026-10-20', { term: '2627_MP1' }], now = ['L03', '2026-12-01', { submitted: '2026-12-08' }];
  assert.match(setUpOpen([old, now]).todo, /^  Nothing assigned so far this marking period/);
  assert.match(setUpOpen([old, now], { opened: 'L01' }).todo, /^  Ask Alice to finish:\n  • The Seven Eras/);
  // A row with no marking period stays, as on the student's page.
  assert.match(setUpOpen([['L01', '2026-10-20', { term: '' }], now]).todo, /The Seven Eras/);
  // So does one with no assigned date.
  assert.match(setUpOpen([['L01', '', {}], now]).todo, /The Seven Eras/);
});

test('the week a marking period ends: work left unfinished is named, not called done or still possible', () => {
  const rows = [['L01', '2026-10-24', { term: '2627_MP1' }]];
  const ended = '  Marking period 1, 2026–27 has ended with this work not finished: ' + TITLE.L01 + '. Reply to this email to ask about it.';
  // Friday, its last day: it can still be turned in.
  assert.match(setUpOpen(rows, { now: '2026-10-30' }).todo, /^  Ask Alice to finish:/);
  // The Sunday after, and last week's report built on the Monday.
  assert.equal(setUpOpen(rows, { now: '2026-11-01' }).todo, ended);
  assert.equal(setUpOpen(rows, { now: '2026-10-26', today: '2026-11-02' }).todo, ended);
  // A week later the report is about the new marking period.
  assert.match(setUpOpen(rows, { now: '2026-11-04' }).todo, /^  Nothing assigned/);
});

test('last week\'s report: open as of today, without what was assigned since', () => {
  const rows = [['L02', '2026-11-14', {}], ['L03', '2026-12-08', {}]];
  const r = setUpOpen(rows, { now: '2026-12-02', today: '2026-12-09' });
  assert.equal(r.report.open.length, 1);
  assert.match(r.todo, /\(was due December 2, 2026\)/, 'past due today, though not on the day the week is named by');
  assert.match(r.week, /\(due December 2, 2026\): Not turned in yet/);
});
