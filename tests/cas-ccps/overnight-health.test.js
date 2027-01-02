'use strict';
// The overnight check (34c_OvernightHealth.js): the 3 a.m. stage stamps,
// today's and tomorrow's warm-ups, Studio jobs with no return, failed
// returns, the all-clear line, and the once-a-day email. Counts only.
//
// All files below are bound to cas-ccps:central-ledger
// (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
// 34c's setup checks reach 38, 40, 41 and 57, and those reach the rest
// (the retention schedule names every record's tab and columns).
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00k_FlowPause.js', '00c_CentralLedgerShared.js', '87b_SettingProblems.js', '55e_Courses.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '22_LessonContextHandler.js', '50_StudentDataAccess.js', '34c_OvernightHealth.js', '35d_AfterUpdate.js', '98_KosLibrary.js', '60e_SafetyAlertRecord.js', '58_LessonRollout.js', '00g_HeaderMap.js', '66_LessonDoc.js', '67_AgendaDeck.js', '87_ConfigTabReport.js', '88_ConfigChangeLog.js', '39e_ConsistencyProbe.js', '39g_HeldFeedback.js', '39h_HeldFeedbackRows.js', '88b_ConfigAuditKeysData.js', '88c_ConfigFingerprints.js', '43_DeployVersionMarker_CentralLedger.js', '64_LedgerCycle.js',
  '03_QueueBridge.js', '10_AdminRecoveryPanel.js', '15b_StudioFlowPrompts_Flow2_Revised.js', '23_StudentProfileManager.js',
  '25_WarmUpWriter.js', '29_StudentContextAggregator.js', '30_SCRSuggestionEngine.js', '34_QueueWatchdog.js',
  '36_WeeklyParentReport.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '00s_SafetyWords.js', '37d_ReadingCopy.js', '40b_NameFilter.js', '37c_QuoteCheck.js', '39b_Flow2Provenance.js', '55b_LessonAssignmentData.js', '55c_Lessons.js', '52c_Unenrolled.js', '52f_PracticeAccounts.js', '68_LessonParts.js', '38_LedgerSchemaGuard.js', '40_FlowPrompts.js',
  '41_WarmUpFlowBridge.js', '41g_WarmUpExpiry.js', '54_StudentAssignments.js', '57_RetentionSchedule.js', '91_TalkRequests.js', '71_TurnInCodes.js', '71b_TurnInStudent.js', '72_TurnInCheckFlow.js',
  '69_EvaluationHealth.js', '69b_FlowMeasures.js', '69c_DraftsPerStudent.js', '91f_TalkMeasures.js'].map(S); // the email's two measures lines

// Monday 2026-10-19, 6:00 a.m. in the harness's America/New_York.
const NOW = new Date('2026-10-19T10:00:00Z');
const HOURS = (h) => new Date(NOW.getTime() - h * 3600 * 1000);
const STAGES = ['M2_STAGE1_LAST_RUN', 'M2_STAGE1B_LAST_RUN', 'M2_STAGE2_LAST_RUN', 'M2_STAGE3_LAST_RUN'];
const WQ_HEADER = ['queue_id', 'lesson_id', 'student_email', 'student_name', 'google_id', 'lesson_date',
  'lesson_context_snapshot', 'student_profile_snapshot', 'status'];

function load(opts) {
  const env = loadGasFiles(FILES, ['overnightHealth_', 'withSafetyAlert_', 'overnightMaybeMail_', 'overnightArchiveDaily_', 'syncFlowPromptsToSheet',
    'LEDGER_HEADERS', 'FLOW_FULL_LIST_NOTE']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('M2_ENABLED', 'true');
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  props.setProperty('ADMIN_NOTIFY_EMAIL', 'admin@ccpsnet.net');
  STAGES.forEach((k) => props.setProperty(k, HOURS(3).toISOString()));
  const wq = opts && opts.noQueue ? null : ss.insertSheet('WarmUpQueue');
  if (wq) wq.appendRow(WQ_HEADER);
  // A healthy install for the setup checks: the Ledger's canonical header
  // row and the FlowPrompts tab in sync with the code.
  ss.insertSheet('Ledger').appendRow(env.exported.LEDGER_HEADERS.slice());
  env.exported.syncFlowPromptsToSheet();
  if (!(opts && opts.noContextTrigger)) {
    env.sandbox.ScriptApp.newTrigger('runWeeklyStudentAggregation_').timeBased().everyDays(7).create();
    env.sandbox.ScriptApp.newTrigger('runWeeklySCRSuggestionUpdate_').timeBased().everyDays(7).create();
  }
  return Object.assign(env, { ss, props, wq });
}

function warmUp(env, id, date, status) {
  env.wq.appendRow([id, 'LES-1', 's@ccpsnet.net', 'Sam', 's@ccpsnet.net', date, '{}', '{}', status]);
}

test('all clear: every stage ran and today\'s warm-ups are delivered, so one good-news line', () => {
  const env = load();
  warmUp(env, 'Q1', '2026-10-19', 'DELIVERED');
  warmUp(env, 'Q2', '2026-10-19', 'DELIVERED');
  warmUp(env, 'Q3', '2026-10-20', 'PENDING');
  const h = env.exported.overnightHealth_(NOW);
  assert.deepEqual(h.problems, []);
  assert.match(h.allClear, /all four 3 a\.m\. stages ran/);
  assert.match(h.allClear, /Today's warm-ups: 2 of 2 delivered/);
  assert.match(h.allClear, /Tomorrow's: 1 built, 0 delivered so far/);
  assert.doesNotMatch(h.allClear, /Lesson rollout/, 'no RolloutLog: nothing said');

  // A day the rollout's runs all finished says so in the all-clear (plan L3).
  const log = env.ss.insertSheet('RolloutLog');
  log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
  log.appendRow([HOURS(13), 'APPLY', '8175', 'CAS-8175-L10', 'CONTINUES', 9, 'enrollment stopped at the time budget: 9 student doc(s) left to make; the next run continues']);
  log.appendRow([HOURS(12.8), 'APPLY', '8175', 'CAS-8175-L10', 'ENROLL', 9, 'enrolled (shared now)']);
  const h2 = env.exported.overnightHealth_(NOW);
  assert.deepEqual(h2.problems, []);
  assert.match(h2.allClear, /Lesson rollout: finished \(2 runs\)\.$/);
});

test('each problem gets its own line, and there is no all-clear', () => {
  const env = load();
  env.props.setProperty('M2_STAGE1B_LAST_RUN', HOURS(30).toISOString());
  env.props.deleteProperty('M2_STAGE3_LAST_RUN');
  env.props.setProperty('M2_STAGE2_STATUS', 'ERRORS_2');
  warmUp(env, 'Q1', '2026-10-19', 'DELIVERED');
  warmUp(env, 'Q2', '2026-10-19', 'ERROR');
  warmUp(env, 'Q3', '2026-10-19', 'PENDING');
  warmUp(env, 'Q4', '2026-10-16', 'PENDING_EVAL');
  const f3 = env.ss.insertSheet('Flow3Input');
  f3.appendRow(['Timestamp', 'QueueID', 'Status']);
  f3.appendRow([HOURS(2), 'Q3', 'READY']);            // no return after 2 h: stalled
  f3.appendRow([HOURS(2), 'Q2', 'READY']);            // returned (and failed): not stalled
  f3.appendRow([new Date(NOW.getTime() - 60000), 'Q5', 'READY']); // a minute old: not yet
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error']);
  ret.appendRow([HOURS(2), 3, 'Q2', 'text', 'FAILED', 3, 'FOLDER_PATH_FIELDS_MISSING']);
  ret.appendRow([HOURS(48), 3, 'Q9', 'text', 'FAILED', 3, 'old']);
  const fi = env.ss.insertSheet('FlowInput');
  fi.appendRow(['Timestamp', 'StagingRowRef', 'ReadyStatus']);
  fi.appendRow([HOURS(1), 'r1', 'READY']);
  fi.appendRow([HOURS(1), 'r2', 'EVALUATED']);

  const p = env.exported.overnightHealth_(NOW).problems.join('\n');
  assert.match(p, /3:05 artifact sync \(33\): didn't run last night/);
  assert.match(p, /3:30 warm-up queue build \(24\): no run recorded/);
  assert.match(p, /3:15 warm-up scoring \(25\): ran with status ERRORS_2/);
  assert.match(p, /Today's warm-ups that failed to deliver \(ERROR\): 1 of 3/);
  assert.match(p, /Today's warm-ups not delivered yet: 1 of 3/);
  assert.match(p, /still waiting on scoring \(Flow 4\): 1/);
  assert.match(p, /Studio Flow 3: 1 job\(s\) with no return/);
  assert.match(p, /Studio Flow 2: 1 job\(s\) with no return after 15 minutes \(check the Flow's run history in Studio\)/);
  assert.doesNotMatch(p, /bug 4/, 'bug 4 is resolved: Flow 2 starts itself');
  assert.match(p, /Flow 3 returns that failed or need attention in the last 24 hours: 1/);
  assert.equal(env.exported.overnightHealth_(NOW).allClear, '');
  assert.doesNotMatch(p, /Q\d|s@ccpsnet|Sam/, 'counts only');
});

// Audit finding 15: a warm-up the AI couldn't check left the email after a day.
test('warm-ups the AI couldn\'t check are counted every morning until they have a score; last year\'s and test ones aren\'t', () => {
  const env = load();
  warmUp(env, 'Q1', '2026-09-22', 'EVAL_ERROR');
  warmUp(env, 'Q2', '2026-10-16', 'EVAL_ERROR');
  warmUp(env, 'Q3', '2025-10-16', 'EVAL_ERROR');
  warmUp(env, 'WUQ-CANARY-1', '2026-10-16', 'EVAL_ERROR');
  const line = () => env.exported.overnightHealth_(NOW).problems.filter((p) => /couldn't check/.test(p));
  assert.equal(line().length, 1);
  assert.match(line()[0], /^Warm-ups the AI couldn't check: 2, left out of the students' points until they have a score\. Teacher Dashboard → More → Warm-up points/);
  assert.doesNotMatch(line()[0], /Q\d|s@ccpsnet|Sam/, 'counts only');
  [2, 3].forEach((r) => env.wq.getRange(r, 9).setValue('SCORED'));
  assert.deepEqual(line(), []);
});

// Studio writes WarmUpFlowReturn's Timestamp as text (found 2026-10-21):
// new Date() can't read it, so every fallback since the tab began counted as
// "the last 24 hours" (25 in the email, 11 from the night before).
test('a Studio return row\'s text timestamp ages out of the 24 hours', () => {
  const env = load();
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error']);
  // NOW is 2026-10-19 06:00 EDT.
  ret.appendRow(['October 19, 2026 at 3:29 AM EDT', 3, 'Q1', 'text', 'HARVESTED', 1, 'ANCHOR_FALLBACK: is a list']);
  ret.appendRow(['October 19, 2026 at 4 AM EDT', 3, 'Q2', 'text', 'HARVESTED', 1, 'ANCHOR_FALLBACK: is a list']);
  ret.appendRow(['October 18, 2026 at 3:29 AM EDT', 3, 'Q3', 'text', 'HARVESTED', 1, 'ANCHOR_FALLBACK: is a list']);
  ret.appendRow(['October 17, 2026 at 3:29 AM EDT', 3, 'Q4', 'text', 'FAILED', 3, 'old']);
  const p = env.exported.overnightHealth_(NOW).problems.join('\n');
  assert.match(p, /teacher's own question in the last 24 hours: 2 /);
  assert.doesNotMatch(p, /returns that failed/);
});

// In December Studio began to put characters around the values it writes. The
// queue IDs were read through them (00c's flowKey_), the times weren't, so the
// failed returns of one day in December counted as new every day after it.
const RETURN_HEADERS = ['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error'];
const failedLine = (env) => (env.exported.overnightHealth_(NOW).problems
  .find((p) => /Flow 3 returns that failed or need attention in the last 24 hours/.test(p)) || '').replace(/^.*24 hours: (\d+).*$/s, '$1');

test('a return time with quotes or invisible characters around it is read, so an old failed return isn\'t new every day', () => {
  const env = load();
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(RETURN_HEADERS);
  ['"October 4, 2026 at 3:29 AM EDT"', '\u201COctober 4, 2026 at 3:29 AM EDT\u201D', '\u200BOctober 4, 2026 at 3:29\u202FAM EDT\u200B']
    .forEach((when) => ret.appendRow([when, 3, 'Q1', 'text', 'FAILED', 3, 'No WarmUpQueue row for Queue_ID']));
  assert.equal(failedLine(env), '');
  ret.appendRow(['"October 19, 2026 at 3:29 AM EDT"', 3, 'Q2', 'text', 'FAILED', 3, 'x']);
  assert.equal(failedLine(env), '1', 'last night\'s still counts');
});

test('a return whose time can\'t be read is as old as the next row below it that can; with none below, it counts', () => {
  const env = load();
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(RETURN_HEADERS);
  const failed = (when) => ret.appendRow([when, 3, 'Q1', 'text', 'FAILED', 3, 'x']);
  const fallback = (when) => ret.appendRow([when, 3, 'Q3', 'text', 'HARVESTED', 1, 'ANCHOR_FALLBACK: is a list']);
  failed('no time'); failed(''); fallback('no time');
  assert.equal(failedLine(env), '2', 'nothing below says they are old');
  ret.appendRow([HOURS(48), 3, 'Q2', 'text', 'HARVESTED', 1, '']);
  assert.equal(failedLine(env), '', 'a row of two days ago is below them');
  assert.doesNotMatch(env.exported.overnightHealth_(NOW).problems.join('\n'), /teacher's own question/);
  failed('no time');
  assert.equal(failedLine(env), '1', 'a new one is still counted');
  failed(HOURS(2));
  assert.equal(failedLine(env), '2');
});

test('Full-list returns with an unreadable time are dated the same way, on both return tabs', () => {
  const env = load();
  const note = env.exported.FLOW_FULL_LIST_NOTE + ': one answer for 2 warm-ups';
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(RETURN_HEADERS);
  const turnIn = env.ss.insertSheet('TurnInCheckReturn');
  turnIn.appendRow(['Returned_At', 'CheckID', 'RawOutput', 'HarvestStatus', 'Note']);
  const line = () => env.exported.overnightHealth_(NOW).problems.find((p) => /several rows at once/.test(p)) || '';
  ret.appendRow(['no time', 3, 'Q1', 'text', 'FAILED', 3, note]);
  turnIn.appendRow(['no time', 'T1', 'text', 'FAILED', note]);
  assert.match(line(), /last 24 hours: Flow 3 1, Flow 6 1\./);
  ret.appendRow([HOURS(48), 3, 'Q2', 'text', 'HARVESTED', 1, '']);
  turnIn.appendRow([HOURS(48), 'T2', 'text', 'HARVESTED', '']);
  assert.equal(line(), '');
});

test('sheetTimestampMs_ reads a Date, an ISO string and Studio\'s text; anything else is NaN', () => {
  const ts = loadGasFiles([S('00_SharedConfig.js'), S('00r_RunRecord.js'), S('00k_FlowPause.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('80_WarmUpPoints.js')], ['sheetTimestampMs_']).exported.sheetTimestampMs_;
  assert.equal(ts(new Date('2026-10-20T07:29:00Z')), Date.parse('2026-10-20T07:29:00Z'));
  assert.equal(ts('2026-10-20T07:29:00Z'), Date.parse('2026-10-20T07:29:00Z'));
  assert.equal(ts('October 20, 2026 at 3:29 AM EDT'), Date.parse('2026-10-20T07:29:00Z'));
  assert.equal(ts('October 20, 2026 at 4 AM EDT'), Date.parse('2026-10-20T08:00:00Z'));
  assert.equal(ts('November 2, 2026 at 12:05 PM EST'), Date.parse('2026-11-02T17:05:00Z'));
  assert.equal(ts('December 31, 2026 at 12:30 AM EST'), Date.parse('2026-12-31T05:30:00Z'));
  ['"', '\u201C', '`', "'", '[', '\u200B', '\u00A0', ' "'].forEach((c) => {
    assert.equal(ts(c + 'December 4, 2026 at 3:29 AM EST' + c), Date.parse('2026-12-04T08:29:00Z'), JSON.stringify(c));
  });
  assert.equal(ts('December 4, 2026 at 3:29\u202FAM EST'), Date.parse('2026-12-04T08:29:00Z'));
  assert.ok(Number.isNaN(ts('"sometime"')));
  assert.ok(Number.isNaN(ts('')));
  assert.ok(Number.isNaN(ts('October 20, 2026 at 3:29 AM XYZ')));
  assert.ok(Number.isNaN(ts('Smarch 20, 2026 at 3:29 AM EDT')));
});

test('a quiet weekend morning is still all clear; Module 2 off says so', () => {
  const env = load();
  assert.match(env.exported.overnightHealth_(NOW).allClear, /No warm-ups today\. None built for tomorrow\./);
  env.props.setProperty('M2_ENABLED', 'false');
  assert.match(env.exported.overnightHealth_(NOW).problems[0], /Module 2 is off/);
});

test('an unreadable WarmUpQueue is never all clear', () => {
  const env = load({ noQueue: true });
  const h = env.exported.overnightHealth_(NOW);
  assert.match(h.problems.join('\n'), /Warm-up counts: unavailable/);
  assert.equal(h.allClear, '');
});

test('the email goes once a day, not before 5 a.m., with the deployment and the same lines', () => {
  const env = load();
  const sent = () => env.sandbox.MailApp.getSentMessages();
  const h = env.exported.withSafetyAlert_({ problems: ['Today\'s warm-ups not delivered yet: 3 of 81'], allClear: '' }, NOW);
  assert.equal(env.exported.overnightMaybeMail_(h, new Date('2026-10-19T08:30:00Z')), false, '4:30 a.m.: too early');
  assert.equal(env.exported.overnightMaybeMail_(h, NOW), true);
  assert.equal(env.exported.overnightMaybeMail_(h, new Date(NOW.getTime() + 600000)), false, 'once a day');
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].to, 'admin@ccpsnet.net');
  assert.equal(sent()[0].subject, '[CAS] CAS overnight 2026-10-19: 1 problem (teacher@ccpsnet.net)');
  assert.match(sent()[0].body, /version marker [0-9a-f]{7}, teacher teacher@ccpsnet\.net/);
  assert.match(sent()[0].body, /- Today's warm-ups not delivered yet: 3 of 81/);
  assert.match(sent()[0].body, /\nFlow 2 and warm-ups, week of 2026-10-19: nothing yet this week\.\n/, '69\'s line');
  assert.match(sent()[0].body, new RegExp('week\\.\\nOther flows this week: no other flow over 1 in 20 failed or left a job ' +
    'unreturned\\. Studio runs \\(CAS flows\\), last 14 days: none; limit not set — set STUDIO_DAILY_RUN_LIMIT from ' +
    'Workspace Studio\'s quota\\.\\nSafety alert: nothing recorded yet'), '69b\'s line: the second of the measures, then the safety alert\'s');
  env.exported.overnightMaybeMail_({ problems: [], allClear: 'All clear: ok.' }, new Date('2026-10-20T10:00:00Z'));
  assert.match(sent()[1].subject, /2026-10-20: all clear/);
  assert.match(sent()[1].body, /All clear: ok\./);
});

test('on the 1st of a month the email links the new month\'s run results Doc, made if no run made it', () => {
  const env = load();
  const sent = () => env.sandbox.MailApp.getSentMessages();
  env.exported.overnightMaybeMail_({ problems: [], allClear: 'All clear: ok.' }, new Date('2026-11-01T11:00:00Z'));
  assert.match(sent()[0].body, /\nThis month's run results \(what each check, report and preview logged\): https:\/\/docs\.google\.com\/document\/d\/\S+\n/);
  const folders = env.sandbox.DriveApp.getFoldersByName('KOS run results');
  assert.ok(folders.hasNext(), 'the folder is made');
  assert.ok(folders.next().getFilesByName('KOS run results — 2026-11').hasNext(), 'the month\'s Doc is in it');
  env.exported.overnightMaybeMail_({ problems: [], allClear: 'All clear: ok.' }, new Date('2026-11-02T11:00:00Z'));
  assert.doesNotMatch(sent()[1].body, /run results/, 'only on the 1st');
});

// Q7: the safety alert's last send (60e). The Family Mail Sentinel writes
// one row to the Ledger's SafetyAlertRecord tab; the email says it.
function safetyRow(env, row) {
  const sh = env.ss.insertSheet('SafetyAlertRecord');
  sh.appendRow(['LastAlertAt', 'Test', 'Email', 'ReportedAt', 'MailReadAt']);
  sh.appendRow(row.length === 5 ? row : row.concat([row[3]])); // read when it reported, unless said
}

// A night's result with the safety alert added, as overnightHealth_ returns it, then its email.
function mailNight(env, problems) {
  return env.exported.overnightMaybeMail_(env.exported.withSafetyAlert_({ problems: problems || [], allClear: problems ? '' : 'All clear: ok.' }, NOW), NOW);
}

test('the email says the safety alert\'s last send: sent, none lately, or none yet', () => {
  const D = env => env.sandbox.Date;
  let env = load();
  safetyRow(env, [new (D(env))(HOURS(5).getTime()), true, 'sent', new (D(env))(HOURS(0.5).getTime())]);
  mailNight(env);
  let mail = env.sandbox.MailApp.getSentMessages()[0];
  assert.match(mail.body, /\nSafety alert 10-19 01:00 \(a test\): email sent; new mail last read 10-19 05:30\.\n/);
  assert.match(mail.subject, /all clear/);

  env = load();
  safetyRow(env, [new (D(env))(HOURS(50).getTime()), false, 'sent', new (D(env))(HOURS(0.5).getTime())]);
  mailNight(env);
  mail = env.sandbox.MailApp.getSentMessages()[0];
  assert.match(mail.body, /Safety alert: none in the last 24 hours \(the last, 10-17 04:00: email sent\); new mail last read 10-19 05:30\./);

  env = load();
  safetyRow(env, ['', '', '', new (D(env))(HOURS(0.5).getTime())]);
  mailNight(env);
  assert.match(env.sandbox.MailApp.getSentMessages()[0].body, /Safety alert: none sent yet; new mail last read 10-19 05:30\./);
});

test('a failed safety alert, or a quiet Family Mail Sentinel, is a problem line that counts', () => {
  const D = env => env.sandbox.Date;
  let env = load();
  safetyRow(env, [new (D(env))(HOURS(2).getTime()), false, 'failed: Gmail send failed', new (D(env))(HOURS(0.2).getTime())]);
  mailNight(env);
  let mail = env.sandbox.MailApp.getSentMessages()[0];
  assert.match(mail.subject, /: 1 problem /);
  assert.match(mail.body, /\n- Safety alert 10-19 04:00: email failed: Gmail send failed\. It is tried again every run/);
  assert.doesNotMatch(mail.body, /All clear/);

  env = load();
  safetyRow(env, [new (D(env))(HOURS(30).getTime()), false, 'sent', new (D(env))(HOURS(4).getTime())]);
  mailNight(env, ['Another problem']);
  mail = env.sandbox.MailApp.getSentMessages()[0];
  assert.match(mail.subject, /: 2 problems /);
  assert.match(mail.body, /- Family Mail Sentinel: no report for 4 hours \(last 10-19 02:00\), so a safety alert may not go out/);
});

test('a Family Mail Sentinel that reports but is not reading the mail is a problem line, with a failed alert beside it', () => {
  const body = (row) => {
    const env = load();
    const D = env.sandbox.Date;
    safetyRow(env, row.map((v) => (typeof v === 'number' ? new D(HOURS(v).getTime()) : v)));
    mailNight(env);
    const mail = env.sandbox.MailApp.getSentMessages()[0];
    assert.match(mail.subject, /: 1 problem /);
    return mail.body;
  };
  assert.match(body([30, false, 'sent', 0.2, 5]), /\n- Family Mail Sentinel: it runs, but has not read all your new mail since 10-19 01:00, so a safety message may be waiting\./);
  assert.match(body(['', '', '', 0.2, '']), /\n- Family Mail Sentinel: it runs, but has no record of reading all your new mail,/);
  const both = body([2, false, 'failed: Gmail send failed', 0.2, 5]);
  assert.match(both, /has not read all your new mail since/);
  assert.match(both, /Safety alert 10-19 04:00: email failed: Gmail send failed/);

  // A Sentinel that still runs older code writes four columns: it can't say.
  const env = load();
  const sh = env.ss.insertSheet('SafetyAlertRecord');
  sh.appendRow(['LastAlertAt', 'Test', 'Email', 'ReportedAt']);
  sh.appendRow(['', '', '', new env.sandbox.Date(HOURS(0.2).getTime())]);
  mailNight(env);
  assert.match(env.sandbox.MailApp.getSentMessages()[0].body, /\n- Family Mail Sentinel: its project runs older code, .* Push it/);
});

test('the night\'s own result carries the safety alert, so nothing that reads it can say all clear without it', () => {
  const D = (env, h) => new env.sandbox.Date(HOURS(h).getTime());
  let env = load();
  safetyRow(env, [D(env, 5), false, 'sent', D(env, 0.5)]);
  let h = env.exported.overnightHealth_(NOW);
  assert.match(h.allClear, /^All clear: /);
  assert.equal(h.safetyLine, 'Safety alert 10-19 01:00: email sent; new mail last read 10-19 05:30.');

  env = load();
  safetyRow(env, [D(env, 30), false, 'sent', D(env, 4)]);
  h = env.exported.overnightHealth_(NOW);
  assert.equal(h.problems.length, 1);
  assert.match(h.problems[0], /^Family Mail Sentinel: no report for 4 hours/);
  assert.equal(h.allClear, '');
  assert.equal(h.safetyLine, '');

  // With Module 2 off, and with a record that can't be read.
  env.props.setProperty('M2_ENABLED', 'false');
  assert.match(env.exported.overnightHealth_(NOW).problems.pop(), /^Family Mail Sentinel: no report for 4 hours/);
  env.sandbox.safetyAlertLine_ = () => { throw new Error('tab missing'); };
  assert.match(env.exported.overnightHealth_(NOW).problems.pop(), /^Safety alert: its record could not be read \(tab missing\)/);
});

test('an install whose library check has failed for a week says so, as a problem that counts; the operator\'s Ledger never does', () => {
  const env = load();
  const mail = (at) => { env.exported.overnightMaybeMail_({ problems: [], allClear: 'All clear: ok.' }, at); return env.sandbox.MailApp.getSentMessages().pop(); };
  env.props.setProperty('KOS_LIBRARY_STATE', JSON.stringify({ since: HOURS(24 * 9).toISOString(), good: HOURS(24 * 8).toISOString(), why: 'no access' }));
  assert.doesNotMatch(mail(NOW).body, /KOS updates/);
  env.sandbox.INSTALL_VALUES = { KOS_LIBRARY_ID: 'LIBRARY' };
  const next = mail(new Date(NOW.getTime() + 86400000));
  assert.match(next.subject, /: 1 problem /);
  assert.match(next.body, /- KOS updates: the central library hasn't been read for 9 days \(no access\)/);
});

// UX audit fix-first 5 (2026-10-22): a Ledger cycle job still failing is a problem line.
test('a Ledger cycle job still failing is named, and there is no all-clear', () => {
  const env = load();
  warmUp(env, 'Q1', '2026-10-19', 'DELIVERED');
  env.props.setProperty('LEDGER_CYCLE_ERRORS', JSON.stringify({
    bridgeQueue: { streak: 12, since: NOW.getTime() - 12 * 60000, day: '2026-10-19', dayCount: 12 },
    harvestFlowInputResults: { streak: 0, since: 0, day: '2026-10-19', dayCount: 2 },
  }));
  const h = env.exported.overnightHealth_(NOW);
  assert.deepEqual(h.problems.filter((p) => /Ledger job/.test(p)),
    ["Ledger job bridgeQueue: failing, 12 runs in a row (Executions in the Central Ledger's Apps Script project shows the errors)"]);
  assert.equal(h.allClear, '');
});

// The setup checks once run by hand (2026-10-23, from the 10-22 friction map
// review): the Ledger's column order, FlowPrompts against the code, the last
// day's Studio returns in the right columns, and retention date columns.

function loadSetup(opts) {
  const env = loadGasFiles(FILES, ['overnightHealth_', 'syncFlowPromptsToSheet', 'LEDGER_HEADERS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('M2_ENABLED', 'true');
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  STAGES.forEach((k) => props.setProperty(k, HOURS(3).toISOString()));
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(WQ_HEADER);
  const ledger = opts && opts.noLedger ? null : ss.insertSheet('Ledger');
  if (ledger) ledger.appendRow(env.exported.LEDGER_HEADERS.slice());
  env.exported.syncFlowPromptsToSheet();
  return Object.assign(env, { ss, props, wq, ledger });
}

const setupLines = (h) => h.problems.filter((p) => /Ledger columns|Flow prompts|wrong columns|Retention records/.test(p));

test('setup checks: a healthy Ledger, prompts in sync and well-bound returns add nothing', () => {
  const env = loadSetup();
  env.wq.appendRow(['Q1', 'LES-1', 's@ccpsnet.net', 'Sam', 's@ccpsnet.net', '2026-10-19', '{}', '{}', 'DELIVERED']);
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error']);
  ret.appendRow([HOURS(2), 3, 'Q1', 'A warm-up question about pricing.', 'HARVESTED', 1, '']);
  assert.deepEqual(setupLines(env.exported.overnightHealth_(NOW)), []);
});

test('setup checks: a shifted Ledger column, a drifted prompt and a shifted return are each one line', () => {
  const env = loadSetup();
  const headers = env.exported.LEDGER_HEADERS.slice();
  headers.splice(4, 0, 'FileURL');
  env.ledger.getRange(1, 1, 1, headers.length).setValues([headers]);
  const fp = env.ss.getSheetByName('FlowPrompts');
  fp.getRange(2, 1, 1, fp.getLastColumn()).setValues([fp.getRange(2, 1, 1, fp.getLastColumn()).getValues()[0]
    .map((v, i) => (i === 0 ? v : (String(v).length > 40 ? 'edited by hand' : v)))]);
  env.wq.appendRow(['Q1', 'LES-1', 's@ccpsnet.net', 'Sam', 's@ccpsnet.net', '2026-10-19', '{}', '{}', 'DELIVERED']);
  const ret = env.ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(['Timestamp', 'Flow', 'QueueID', 'RawOutput', 'HarvestStatus', 'Attempts', 'Error']);
  ret.appendRow([HOURS(2), '', 3, 'Q1', 'A warm-up question about pricing.', '', '']); // one column right
  ret.appendRow([HOURS(48), '', 3, 'Q1', 'old', '', '']);                               // outside the 24 hours

  const h = env.exported.overnightHealth_(NOW);
  const lines = setupLines(h).join('\n');
  assert.match(lines, /Ledger columns out of order: column 5 is "FileURL", expected "StudentName"/);
  assert.match(lines, /Flow prompts on the FlowPrompts tab: 1 differ from the wording in use, 0 missing/);
  assert.match(lines, /Studio returns in the wrong columns \(last 24 hours\): 1 of 1 WarmUpFlowReturn rows/);
  assert.equal(h.allClear, '');
  assert.doesNotMatch(lines, /Q1|s@ccpsnet|Sam/, 'counts and header names only');
});

// ⚙ Settings (2026-10-27): a Script Property in the Central Ledger would
// override the Teacher Dashboard's switch there without the panel knowing.
test('setup checks: a ⚙ Settings key set as a Central Ledger Script Property is one line, naming it', () => {
  const env = loadSetup();
  env.props.setProperty('ROLLOUT_AUTO_APPLY', '8175');
  env.props.setProperty('WARMUP_TEXT_BOX', '');
  const lines = env.exported.overnightHealth_(NOW).problems.filter((p) => /Settings set as Script Properties/.test(p));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /override the Teacher Dashboard's ⚙ Settings here: ROLLOUT_AUTO_APPLY\. Set each in ⚙ Settings/);
  assert.doesNotMatch(lines[0], /8175|WARMUP_TEXT_BOX/, 'names only, and a blank property is unset');
});

test('setup checks: no weekly Student Context or competency trigger is a line each, naming the setup function', () => {
  const env = load({ noContextTrigger: true });
  const lines = env.exported.overnightHealth_(NOW).problems.filter((p) => /Student Context|Competency suggestions/.test(p));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /no trigger, so no doc is made or updated\. Run setupStudentContextDocs\(\)/);
  assert.match(lines[1], /no new suggestion\. Run setupCompetencySuggestions\(\)/);
});

test('setup checks run at most every 6 hours; in between, the last lines are reused', () => {
  const env = loadSetup();
  const headers = env.exported.LEDGER_HEADERS.slice();
  headers.splice(4, 0, 'FileURL');
  env.ledger.getRange(1, 1, 1, headers.length).setValues([headers]);
  assert.equal(setupLines(env.exported.overnightHealth_(NOW)).length, 1);
  env.ledger.deleteColumn(5);
  assert.equal(setupLines(env.exported.overnightHealth_(new Date(NOW.getTime() + 3600 * 1000))).length, 1, 'cached');
  assert.equal(setupLines(env.exported.overnightHealth_(new Date(NOW.getTime() + 7 * 3600 * 1000))).length, 0, 'rechecked');
});

test('a setup check that throws says unavailable and blocks the all-clear', () => {
  const env = loadSetup({ noLedger: true });
  const h = env.exported.overnightHealth_(NOW);
  assert.ok(h.problems.includes('Ledger columns: unavailable (no Ledger tab)'), JSON.stringify(h.problems));
  assert.equal(h.allClear, '');
});

// 2026-10-29: the rollout fell behind on two nights and the email said
// nothing; its PROBLEM rows reached only the signal doc. 2026-11-08 (plan
// L3): it reports what remains, not every run's stop at the time budget.
test('the lesson rollout: what remains after the day\'s runs, the export note once', () => {
  const env = load();
  const log = env.ss.insertSheet('RolloutLog');
  log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
  log.appendRow([HOURS(40), 'APPLY', '8175', 'CAS-8175-L10', 'PROBLEM', 1, 'enrollment failed: NO_MASTER_TEMPLATE 1']);
  log.appendRow([HOURS(9), 'APPLY', '8175', 'CAS-8175-L10', 'ENROLL', 21, 'enrolled (shared now)']);
  log.appendRow([HOURS(9), 'APPLY', '8177', 'CAS-8177-X-P1', 'CONTINUES', 0, 'enrollment not reached: time budget used; the next run continues']);
  log.appendRow([HOURS(9), 'APPLY', '8175', 'CAS-8175-L10', 'PROBLEM', 0, 'enrollment stopped at the time budget; the next run continues']);
  log.appendRow([HOURS(9), '-', '-', '-', 'PROBLEM', 9, 'the newest Canvas export is 9 days old; export a fresh one']);
  let p = env.exported.overnightHealth_(NOW).problems.join('\n');
  assert.doesNotMatch(p, /problems? needs? you/, 'a stop at the time budget is not a problem; 40 hours ago is outside the day');
  assert.match(p, /Lesson rollout didn't finish: 2 steps not reached; the next run continues/);
  assert.equal((p.match(/Canvas export/g) || []).length, 1);

  // A later run that finished: nothing left, and no problem.
  log.appendRow([HOURS(8), 'APPLY', '8177', 'CAS-8177-X-P1', 'ENROLL', 21, 'enrolled (shared now)']);
  log.appendRow([HOURS(8), 'APPLY', '8175', 'CAS-8175-L10', 'ENROLL', 3, 'enrolled (shared now)']);
  p = env.exported.overnightHealth_(NOW).problems.join('\n');
  assert.doesNotMatch(p, /didn't finish|problems? needs? you/);
  assert.match(p, /Lesson rollout: the newest Canvas export is 9 days old/);
});


// 2026-11-15: Flow 2 writing one answer into several rows of a doc (37's
// Flow2Duplicates tab) is a line, with Module 2 on or off.
test('a Flow 2 answer copied into another row this week is one line, naming StagingRowRef', () => {
  const env = load();
  const tab = env.ss.insertSheet('Flow2Duplicates');
  tab.appendRow(['DetectedAt', 'EarlierBuiltAt', 'NewerBuiltAt', 'EarlierStatus']);
  tab.appendRow([HOURS(5), HOURS(7), HOURS(6), 'EVALUATED']);
  const h = env.exported.overnightHealth_(NOW);
  const line = h.problems.filter((p) => /^Flow 2 wrote one answer/.test(p));
  assert.equal(line.length, 1);
  assert.match(line[0], /1 time\(s\) in the last 7 days/);
  assert.match(line[0], /StagingRowRef \(column B\)/);
  assert.equal(h.allClear, '');
  env.props.setProperty('M2_ENABLED', 'false');
  assert.ok(env.exported.overnightHealth_(NOW).problems.some((p) => /^Flow 2 wrote one answer/.test(p)));
});

// One health run (2026-11-20, the operator): the retired 6 a.m. alert's
// checks and its retention archiving, folded into this run. Counts, where to
// look (row numbers and ages) and each check's fix; no file IDs or names
// (2026-11-21: the rows and the FERPA fixes the 6 a.m. email carried).
test('the 6 a.m. alert\'s checks: stuck submissions, unknown rows, stuck rubrics and each FERPA check, with rows and fixes', () => {
  const env = load();
  const real = Date.now();
  const st = env.ss.insertSheet('STAGING_PIPELINE');
  st.appendRow(['Timestamp', 'Status', 'StudentFileID', 'TeacherEmail']);
  st.appendRow([new Date(real - 60 * 60000), 'IN_PROCESS', 'file-secret-1', 'teacher@ccpsnet.net']);
  st.appendRow([new Date(real - 90 * 60000), 'PENDING_INFERENCE', 'file-secret-2', 'teacher@ccpsnet.net']);
  st.appendRow([new Date(real - 5 * 60000), 'IN_PROCESS', 'file-ok', 'teacher@ccpsnet.net']);
  st.appendRow([new Date(real), '{{step.status}}', 'file-secret-3', '']);
  const rq = env.ss.insertSheet('RubricQueue');
  rq.appendRow(['Timestamp', 'Status', 'TeacherEmail', 'CourseName']);
  rq.appendRow([HOURS(3), 'PENDING_EXTRACTION', 'teacher@ccpsnet.net', 'Sports Marketing']);
  rq.appendRow([HOURS(1), 'PENDING_EXTRACTION', 'teacher@ccpsnet.net', 'Sports Marketing']);
  env.props.setProperty('GEMINI_API_KEY', 'x');
  const h = env.exported.overnightHealth_(NOW);
  const all = h.problems.join('\n');
  assert.match(all, /Submissions stuck evaluating \(15\+ minutes, or with no timestamp\): 1 \(row 2 \(\d+ min\)\)\. ⚙️ Admin Controls → Reset Stuck Pipeline Row/);
  assert.match(all, /Submissions queued 20\+ minutes with no evaluation started: 1 \(row 3 \(\d+ min\)\)\. Check that the Turnstile/);
  assert.match(all, /STAGING_PIPELINE rows with an unknown status: 1 \(row 5\) /);
  assert.match(all, /Rubric extractions stuck 2\+ hours \(Studio Flow 1\): 1 \(row 2 \(3 h\)\)\. Check Flow 1's run history: it may have timed out or hit a quota/);
  assert.match(all, /FERPA: GEMINI_API_KEY is set — direct-API bypass risk\. Delete the GEMINI_API_KEY Script Property \(Project Settings → Script Properties\) unless/,
    'the check\'s own fix, as the 6 a.m. email gave it');
  assert.doesNotMatch(all, /file-secret|teacher@|Sports Marketing|see admin alert|see the overnight email|🚨/, 'no file IDs, teachers, courses or alert markup');
  assert.equal(h.allClear, '');
  // With Module 2 off they still report.
  env.props.setProperty('M2_ENABLED', 'false');
  assert.match(env.exported.overnightHealth_(NOW).problems.join('\n'), /Rubric extractions stuck 2\+ hours/);
});

test('retention archiving: once a day from 5 a.m., failures reported, the all-clear says it ran', () => {
  const env = loadArchive();
  const at = (h) => new Date(Date.UTC(2026, 9, 19, h + 4)); // h o'clock in New York (EDT)
  assert.equal(env.exported.overnightArchiveDaily_(at(4)), null, 'not before 5 a.m.');
  assert.equal(env.calls.length, 0);
  const s = env.exported.overnightArchiveDaily_(at(5));
  assert.deepEqual([...s.failed], []);
  assert.equal(env.calls.length, 6, 'all five tabs, and the reading copies');
  env.exported.overnightArchiveDaily_(at(9));
  assert.equal(env.calls.length, 6, 'once a day');
  const h = env.exported.overnightHealth_(NOW);
  assert.match(h.allClear, / Retention archiving ran\.$/);
  // A failing job: the rest still run, and the night's report says which.
  env.props.deleteProperty('CAS_OVERNIGHT_ARCHIVED');
  env.fail.add('_archiveExpiredLedgerRows_');
  const s2 = env.exported.overnightArchiveDaily_(at(6));
  assert.deepEqual([...s2.failed], ['Ledger']);
  assert.equal(env.calls.length, 12);
  assert.ok(env.exported.overnightHealth_(NOW).problems.includes(
    'Retention archiving failed today for: Ledger (Executions shows why; it runs again tomorrow)'));
});

function loadArchive() {
  const env = load();
  env.calls = [];
  env.fail = new Set();
  ['_archiveExpiredScrDecisions_', '_archiveExpiredLedgerRows_', '_archiveExpiredCompetencyEvidence_',
    '_archiveExpiredParentReports_', '_archiveExpiredWarmUpQueueRows_', 'trashReadingCopiesDaily_'].forEach((fn) => {
    env.sandbox[fn] = () => { env.calls.push(fn); if (env.fail.has(fn)) throw new Error('boom'); };
  });
  return env;
}

test('the retired 6 a.m. alert removes its own trigger and sends nothing', () => {
  const env = loadGasFiles(FILES, ['autoHealthAlert']);
  const sent = [];
  env.sandbox.MailApp.sendEmail = (m) => sent.push(m);
  env.sandbox.ScriptApp.newTrigger('autoHealthAlert').timeBased().everyDays(1).create();
  env.sandbox.ScriptApp.newTrigger('runQueueWatchdog').timeBased().everyMinutes(10).create();
  env.exported.autoHealthAlert();
  assert.deepEqual(env.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()), ['runQueueWatchdog']);
  assert.equal(sent.length, 0);
});

test('the overnight email names a change of KOS_CAS_SIGNAL doc for a week (L16)', () => {
  const env = load();
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CAS_SIGNAL_DOC_NOTE',
    JSON.stringify({ at: HOURS(30).toISOString(), what: 'made a new doc (the old one is gone); paste its link into the RTP\'s instructions' }));
  const r = env.exported.overnightHealth_(NOW, 'America/New_York');
  assert.ok(r.problems.some((p) => /^KOS_CAS_SIGNAL made a new doc .*\(2026-10-18\)$/.test(p)), JSON.stringify(r.problems));
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CAS_SIGNAL_DOC_NOTE',
    JSON.stringify({ at: HOURS(8 * 24).toISOString(), what: 'made a new doc' }));
  assert.ok(!env.exported.overnightHealth_(NOW, 'America/New_York').problems.some((p) => /KOS_CAS_SIGNAL/.test(p)), 'gone after a week');
});

// The agenda (67, 2026-11-30): a week of slides went missing with nothing said.
test('a missing agenda: today\'s in the morning, the next class day\'s late in the evening, not between', () => {
  const env = load();
  const asked = [];
  env.sandbox.agendaMissingDay_ = (ss, cfg, from, days) => { asked.push([from, days]); return from === '2026-10-19' ? from : '2026-10-21'; };
  warmUp(env, 'Q1', '2026-10-19', 'DELIVERED');
  assert.deepEqual(env.exported.overnightHealth_(NOW).problems,
    ['No agenda for 2026-10-19: the 9 p.m. rollout didn\'t make it (RolloutLog says why). ' +
      'The 6:15 morning check makes today\'s; or 📅 Lessons › Today\'s agenda']);
  assert.deepEqual(asked, [['2026-10-19', 1]]);
  assert.equal(env.exported.overnightHealth_(new Date('2026-10-19T22:00:00Z')).problems.length, 0, '6 p.m.: not checked');
  assert.match(env.exported.overnightHealth_(new Date('2026-10-20T02:30:00Z')).problems.join('\n'), /^No agenda for 2026-10-21/m,
    '10:30 p.m.: from tomorrow, a week ahead');
  assert.deepEqual(asked[1], ['2026-10-20', 7]);
});
