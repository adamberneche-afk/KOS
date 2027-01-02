'use strict';
// Tests for the CAS attention signal (34b_CasAttentionSignal.js) and the
// 2026-10-12 STAGING_PIPELINE gaps it was built alongside: an IN_PROCESS row
// with no timestamp held its teacher's lane forever (06) and the health
// check called it healthy (10); a Studio-residue status was counted nowhere.
//
// All files below are bound to cas-ccps:central-ledger
// (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const FILES = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'].files.map((f) => path.join(ROOT, f));

function load() {
  const env = loadGasFiles(FILES, [
    'runQueueWatchdog', 'writeCasSignal_', 'runStagingTurnstile',
    '_stagingPipelineHealthChecks_', 'getConfig_', 'retryCandidates_', 'scrStandingRows_', 'SCRS',
  ]);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  return Object.assign(env, { ss, props });
}

const STAGING_HEADERS = ['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID', 'TeacherEmail', 'Status'];
function staging(ss, rows) {
  const sh = ss.insertSheet('STAGING_PIPELINE');
  sh.appendRow(STAGING_HEADERS);
  rows.forEach((r) => sh.appendRow(r));
  return sh;
}
function stRow(ts, fileId, status, teacher) {
  return [ts, 'ref', fileId, 'CFG', teacher || 't@x.net', status];
}

// email, comp, suggested, met, notMet, partial, status, computedAt, confirmedRating
function scrRow(email, comp, status, suggested, confirmed) {
  return [email, comp, suggested === undefined ? '' : suggested, 0, 0, 0, status, '', confirmed === undefined ? '' : confirmed, '', ''];
}
function suggestions(ss, rows) {
  const sh = ss.insertSheet('SCRSuggestions');
  sh.appendRow(['StudentEmail', 'CompetencyID', 'SuggestedRating', 'Met', 'NotMet', 'Partial', 'Status',
    'LastComputedAt', 'ConfirmedRating', 'ConfirmedAt', 'ConfirmedBy']);
  rows.forEach((r) => sh.appendRow(r));
  return sh;
}

function signalText(env) {
  const id = env.props.getProperty('CAS_SIGNAL_DOC_ID');
  assert.ok(id, 'the signal doc ID is stored');
  return env.sandbox.DocumentApp.openById(id).getBody().getText();
}

const okWatchdog = (over) => Object.assign({ dryRun: false, error: null, results: {
  rubricQueue: { watched: 0, timedOut: 0, unknown: 0 },
  stagingPipeline: { watched: 0, timedOut: 0, unknown: 0 },
  warmUpQueue: { watched: 0, timedOut: 0, unknown: 0 },
} }, over || {});

// ── The signal doc ──

test('writeCasSignal_: creates the doc once, then rewrites the same doc', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.exported.writeCasSignal_(okWatchdog());
  const id = env.props.getProperty('CAS_SIGNAL_DOC_ID');
  env.exported.writeCasSignal_(okWatchdog());
  assert.equal(env.props.getProperty('CAS_SIGNAL_DOC_ID'), id);
  const text = signalText(env);
  assert.match(text, /^KOS_CAS_SIGNAL\n/);
  assert.match(text, /Generated at: \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(America\/New_York\)/);
  assert.match(text, /1\. STUDENTS & FAMILIES\nNothing waiting on you\./);
  assert.match(text, /2\. ADMIN\nNothing needs attention\./);
  // Its own heartbeat, for 86's morning check (5.17).
  assert.ok(Date.now() - Date.parse(env.props.getProperty('CAS_SIGNAL_WRITTEN_AT')) < 60000);
});

test('writeCasSignal_: in an install, the central library is checked too, and a failure there never stops the signal', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.exported.writeCasSignal_(okWatchdog());
  assert.equal(env.props.getProperty('KOS_LIBRARY_STATE'), null, 'no library in this build');
  env.sandbox.INSTALL_VALUES = { KOS_LIBRARY_ID: 'NO-SUCH-SHEET' };
  env.exported.writeCasSignal_(okWatchdog());
  assert.ok(JSON.parse(env.props.getProperty('KOS_LIBRARY_STATE')).why, 'tried');
  env.props.deleteProperty('CAS_SIGNAL_WRITTEN_AT');
  env.sandbox.syncKosLibraryDaily_ = () => { throw new Error('boom'); };
  env.exported.writeCasSignal_(okWatchdog());
  assert.ok(env.props.getProperty('CAS_SIGNAL_WRITTEN_AT'), 'the signal is written all the same');
});

test('writeCasSignal_: students first, counts only, no identifiers in the doc', () => {
  const env = load();
  const now = new Date();
  staging(env.ss, [
    stRow(now, 'FILE-AAA', 'PENDING_INFERENCE'),
    stRow(now, 'FILE-AAA', 'IN_PROCESS'), // same student doc: one student waiting
    stRow(now, 'FILE-BBB', 'PENDING_INFERENCE'),
    stRow(now, 'FILE-CCC', 'ERROR_TIMEOUT'),
    stRow(now, 'FILE-DDD', 'COMPLETE'),
  ]);
  suggestions(env.ss, [
    scrRow('ann@student.net', 'C1', 'SUGGESTED', 3),
    scrRow('ann@student.net', 'C2', 'SUGGESTED', 2),
    scrRow('bo@student.net', 'C1', 'CONFIRMED', '', 2),
    scrRow('cy@student.net', 'C1', 'OVERRIDDEN', '', 4),
    scrRow('di@student.net', 'C1', 'INSUFFICIENT_EVIDENCE'),
  ]);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });

  env.exported.writeCasSignal_(okWatchdog());
  const text = signalText(env);
  assert.match(text, /- Submissions waiting on feedback: 2/);
  assert.match(text, /- Submissions whose evaluation failed or timed out: 1/);
  assert.match(text, /- SCR suggestions awaiting your confirm: 2 \(1 student\)/);
  // Only cy (overridden to 4): 1-3 are satisfactory on the state scale.
  assert.match(text, /- Students below satisfactory on the SCR \(a 4 or 5\): 1 \(no count from yesterday yet\)/);
  assert.ok(text.indexOf('1. STUDENTS') < text.indexOf('2. ADMIN'));
  for (const id of ['FILE-', '@student.net', 'C1', 'CFG', 't@x.net']) {
    assert.ok(!text.includes(id), 'the doc must not carry ' + id);
  }
});

function submitFailures(ss, rows) {
  const sh = ss.insertSheet('SubmitFailures');
  sh.appendRow(['Timestamp', 'Code']);
  rows.forEach((r) => sh.appendRow(r));
  return sh;
}

test('writeCasSignal_: Student Dashboard submit failures in the last 24 hours are counted by code', () => {
  const env = load();
  const now = new Date();
  staging(env.ss, []);
  suggestions(env.ss, []);
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000);
  submitFailures(env.ss, [
    [hoursAgo(1), 'DOC_UNREADABLE'],
    [hoursAgo(2), 'DOC_UNREADABLE'],
    [hoursAgo(3), 'NO_QUEUE'],
    [hoursAgo(30), 'DOC_UNREADABLE'], // yesterday's: already out of the window
  ]);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  env.exported.writeCasSignal_(okWatchdog(), now);
  const text = signalText(env);
  const admin = text.slice(text.indexOf('2. ADMIN'));
  assert.match(admin, /- Student submissions that failed on the system side in the last 24 hours: 3 \(DOC_UNREADABLE 2, NO_QUEUE 1\)/);
  assert.ok(!text.includes('Nothing needs attention.'));
});

test('writeCasSignal_: no SubmitFailures tab and no recent rows add no line', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  env.exported.writeCasSignal_(okWatchdog());
  assert.match(signalText(env), /2\. ADMIN\nNothing needs attention\./);
  const sh = env.ss.getSheetByName('SubmitFailures') || submitFailures(env.ss, []);
  sh.appendRow([new Date(Date.now() - 48 * 3600 * 1000), 'NO_QUEUE']);
  env.exported.writeCasSignal_(okWatchdog());
  assert.match(signalText(env), /2\. ADMIN\nNothing needs attention\./);
});

test('writeCasSignal_: a failure row carries nothing but a code in the doc', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  submitFailures(env.ss, [[new Date(), 'ben@student.net'], [new Date(), 'DOC_UNREADABLE']]);
  env.exported.writeCasSignal_(okWatchdog());
  const text = signalText(env);
  assert.match(text, /2 \(DOC_UNREADABLE 1, UNKNOWN 1\)/);
  assert.ok(!text.includes('ben@student.net'));
});

test('writeCasSignal_: an unreadable count says unavailable, never all clear', () => {
  const env = load(); // no STAGING_PIPELINE, no SCRSuggestions tab
  env.exported.writeCasSignal_(okWatchdog());
  const text = signalText(env);
  assert.match(text, /Submissions waiting on feedback: unavailable/);
  assert.match(text, /SCR counts: unavailable/);
  assert.ok(!text.includes('Nothing waiting on you.'));
});

test('writeCasSignal_: admin lines for dry run, timeouts, unknown statuses, no-timestamp rows and a failed watchdog', () => {
  const env = load();
  staging(env.ss, [stRow('', 'FILE-X', 'IN_PROCESS')]);
  suggestions(env.ss, []);
  const wd = okWatchdog({ dryRun: true });
  wd.results.stagingPipeline.unknown = 1;
  wd.results.warmUpQueue.timedOut = 2;
  env.exported.writeCasSignal_(wd);
  let text = signalText(env);
  assert.match(text, /- Queue watchdog: DRY RUN/);
  assert.match(text, /- Queue rows that would have timed out this run: 2/);
  assert.match(text, /- Queue rows with an unknown status \(check for Studio residue\): 1/);
  assert.match(text, /- Queue rows in flight with no timestamp \(they never time out\): 1/);

  env.exported.writeCasSignal_({ dryRun: false, results: null, error: 'boom' });
  text = signalText(env);
  assert.match(text, /- Queue watchdog: the last run failed \(boom\)/);
});

// Plan L3 (2026-11-08): the rollout's lines say what remains, once. 34c
// carries them under LAST NIGHT; ADMIN says them only when it doesn't.
test('writeCasSignal_: the rollout\'s remaining problems and the export note appear once', () => {
  for (const m2 of [false, true]) {
    const env = load();
    if (m2) env.props.setProperty('M2_ENABLED', 'true');
    staging(env.ss, []);
    suggestions(env.ss, []);
    const log = env.ss.insertSheet('RolloutLog');
    log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
    const t = new Date(Date.now() - 3600 * 1000);
    log.appendRow([t, 'APPLY', '8175', 'CAS-8175-L06', 'CONTINUES', 12, 'enrollment stopped at the time budget: 12 student doc(s) left to make; the next run continues']);
    log.appendRow([t, 'APPLY', '8175', 'CAS-8175-L07', 'PROBLEM', 1, 'enrollment failed: NO_MASTER_TEMPLATE 1']);
    log.appendRow([t, '-', '-', '-', 'PROBLEM', 9, 'the newest Canvas export is 9 days old; export a fresh one']);
    env.exported.writeCasSignal_(okWatchdog());
    const text = signalText(env);
    const once = (re) => assert.equal((text.match(new RegExp(re, 'g')) || []).length, 1, (m2 ? 'M2 on: ' : 'M2 off: ') + re + '\n' + text);
    once('Lesson rollout: 1 problem needs you \\(see the RolloutLog tab\\)');
    once('Lesson rollout didn\'t finish: 12 docs left; the next run continues');
    once('Canvas export is 9 days old');
    const admin = text.slice(text.indexOf('2. ADMIN'));
    assert.equal(/Lesson rollout: 1 problem/.test(admin), !m2, 'in ADMIN only when LAST NIGHT lacks it');
  }
});

// Since 2026-11-20 (one health run) each failing FERPA check is named under
// LAST NIGHT (34c), not counted again under ADMIN.
test('writeCasSignal_: a failing FERPA check is named under LAST NIGHT, once', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.props.setProperty('GEMINI_API_KEY', 'x');
  env.exported.writeCasSignal_(okWatchdog());
  const text = signalText(env);
  assert.match(text, /- FERPA: GEMINI_API_KEY is set — direct-API bypass risk/);
  assert.doesNotMatch(text, /FERPA checks failing/);
  assert.equal(text.split('FERPA:').length - 1, 1);
});

// The safety alert's last send (60e) is in the doc as well as the email: the
// RTP reads this doc at startup, and doesn't open the email.
test('writeCasSignal_: LAST NIGHT says the safety alert\'s last send, and is never all clear when it failed or went quiet', () => {
  const lastNight = (row, before) => {
    const env = load();
    staging(env.ss, []);
    suggestions(env.ss, []);
    const at = (h) => new env.sandbox.Date(Date.now() - h * 3600000);
    const sh = env.ss.insertSheet('SafetyAlertRecord');
    sh.appendRow(['LastAlertAt', 'Test', 'Email', 'ReportedAt', 'MailReadAt']);
    sh.appendRow([at(row.alert), false, row.email, at(row.reported), at(row.read)]);
    if (before) before(env);
    env.exported.writeCasSignal_(okWatchdog());
    return signalText(env).split('1. STUDENTS & FAMILIES')[0].split('LAST NIGHT')[1];
  };
  const calm = (env) => { env.sandbox._onNightHealth_ = () => ({ problems: [], allClear: 'All clear: ok.' }); };
  const fine = { alert: 5, email: 'sent', reported: 0.2, read: 0.2 };

  assert.match(lastNight(fine, calm), /\nAll clear: ok\. Safety alert \d\d-\d\d \d\d:\d\d: email sent; new mail last read \d\d-\d\d \d\d:\d\d\.\n/,
    'on the all-clear\'s own line, which the RTP reads out word for word');
  assert.match(lastNight(fine), /\n- Module 2 is off[^\n]*\n(- [^\n]*\n)*Safety alert \d\d-\d\d/, 'under the problems, when there are some');
  const failed = lastNight(Object.assign({}, fine, { alert: 1, email: 'failed: Gmail send failed' }), calm);
  assert.match(failed, /\n- Safety alert [^\n]*: email failed: Gmail send failed/);
  assert.doesNotMatch(failed, /All clear/);
  const quiet = lastNight(Object.assign({}, fine, { reported: 5, read: 5 }), calm);
  assert.match(quiet, /\n- Family Mail Sentinel: no report for 5 hours/);
  assert.doesNotMatch(quiet, /All clear/);
  const broken = lastNight(Object.assign({}, fine, { reported: 5, read: 5 }), (env) => { env.sandbox._onNightHealth_ = () => { throw new Error('no'); }; });
  assert.match(broken, /\n- Overnight check: unavailable[^\n]*\n- Family Mail Sentinel: no report for 5 hours/, 'even when the rest of the check fails');
});

test('writeCasSignal_: "since yesterday" compares against the end of the previous day', () => {
  const env = load();
  staging(env.ss, []);
  const sh = suggestions(env.ss, [scrRow('a@s.net', 'C1', 'SUGGESTED', 3)]);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });

  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T15:00:00Z'));
  sh.appendRow(scrRow('b@s.net', 'C1', 'SUGGESTED', 4));
  sh.appendRow(scrRow('c@s.net', 'C1', 'SUGGESTED', 4));
  // Next day, past the hourly SCR cache.
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-13T15:00:00Z'));
  // a is at 3 (satisfactory); b and c are at 4.
  assert.match(signalText(env), /below satisfactory on the SCR \(a 4 or 5\): 2 \(\+2 since yesterday\)/);
});

test('writeCasSignal_: a rating the weekly run had added twice is counted once, as its decided row says', () => {
  const env = load();
  staging(env.ss, []);
  const may = new Date(8177, 4, 1); // "8177-5" as Sheets stored it
  suggestions(env.ss, [scrRow('a@s.net', may, 'CONFIRMED', 4, 2), scrRow('a@s.net', may, 'SUGGESTED', 4), scrRow('b@s.net', may, 'SUGGESTED', 3), scrRow('b@s.net', '8177-5', 'SUGGESTED', 3)]);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T15:00:00Z'));
  assert.match(signalText(env), /SCR suggestions awaiting your confirm: 1\b/);
  assert.doesNotMatch(signalText(env), /below satisfactory/, 'the extra row\'s 4 is not the student\'s rating');
});

test('writeCasSignal_: SCR counts are cached for an hour', () => {
  const env = load();
  staging(env.ss, []);
  const sh = suggestions(env.ss, [scrRow('a@s.net', 'C1', 'SUGGESTED', 3)]);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T15:00:00Z'));
  sh.appendRow(scrRow('b@s.net', 'C1', 'SUGGESTED', 3));
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T15:30:00Z'));
  assert.match(signalText(env), /awaiting your confirm: 1 /);
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T16:05:00Z'));
  assert.match(signalText(env), /awaiting your confirm: 2 /);
});

test('writeCasSignal_: retry scan runs once a day and counts only students new since yesterday', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, [
    scrRow('a@s.net', 'C1', 'CONFIRMED', '', 3),
    scrRow('b@s.net', 'C1', 'OVERRIDDEN', '', 4),
    scrRow('c@s.net', 'C1', 'CONFIRMED', '', 2), // not a retry candidate
  ]);
  let eligible = new Set(['a@s.net']);
  let calls = 0;
  env.sandbox.checkRetryEligibility_ = (email) => { calls++; return { eligible: eligible.has(email) }; };

  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T15:00:00Z'));
  assert.match(signalText(env), /newly eligible for a retry: 1 \(first scan/);
  assert.equal(calls, 2);
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-12T17:00:00Z'));
  assert.equal(calls, 2, 'no second scan the same day');

  eligible = new Set(['a@s.net', 'b@s.net']);
  env.exported.writeCasSignal_(okWatchdog(), new Date('2026-10-13T15:00:00Z'));
  assert.match(signalText(env), /newly eligible for a retry: 1\. The Teacher Dashboard's SCR Review lists them/);
  const state = env.props.getProperty('CAS_SIGNAL_STATE');
  assert.ok(!state.includes('@'), 'no emails kept between runs');
});

test('retryCandidates_: teacher-decided ratings of 3 or 4 only', () => {
  const env = load();
  const rows = [['h'],
    scrRow('a', 'C1', 'CONFIRMED', '', 3), scrRow('b', 'C1', 'OVERRIDDEN', '', 4),
    scrRow('c', 'C1', 'CONFIRMED', '', 2), scrRow('d', 'C1', 'SUGGESTED', 3)];
  assert.deepEqual(env.exported.retryCandidates_(env.exported.scrStandingRows_(rows, env.exported.SCRS)).map((c) => c.studentEmail), ['a', 'b']);
});

test('runQueueWatchdog: writes the signal, and still writes it when the run fails', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.exported.runQueueWatchdog();
  assert.match(signalText(env), /- Queue watchdog: DRY RUN/);

  env.props.setProperty('ADMIN_SS_ID', 'missing-ss');
  env.exported.runQueueWatchdog();
  assert.match(signalText(env), /- Queue watchdog: the last run failed/);
});

test('runQueueWatchdog: a fully blank row is not an unknown status', () => {
  const env = load();
  staging(env.ss, [['', '', '', '', '', '']]);
  suggestions(env.ss, []);
  env.props.setProperty('CAS_WATCHDOG_DRY_RUN', 'false');
  env.exported.runQueueWatchdog();
  assert.ok(!signalText(env).includes('unknown status'));
});

// ── 03: Flow 2 not answering (2026-11-14) ──

test('writeCasSignal_: Flow 2 timeouts in a row show under ADMIN, with when and the last answer; gone at zero', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  const since = new Date(2026, 10, 13, 9, 5).getTime();
  env.props.setProperty('FLOW2_ALERT_STATE', JSON.stringify({ streak: 14, since, lastAnswerAt: 0, alertedAt: since + 1 }));
  env.exported.writeCasSignal_(okWatchdog());
  assert.match(signalText(env), /- Flow 2 isn't answering: 14 submission checks timed out in a row since 2026-11-13 09:05, last answer not recorded \(the admin was emailed\)\. Check Flow 2's activity in Studio\./);

  env.props.setProperty('FLOW2_ALERT_STATE', JSON.stringify({ streak: 1, since, lastAnswerAt: since, alertedAt: 0 }));
  env.exported.writeCasSignal_(okWatchdog());
  assert.ok(!signalText(env).includes('Flow 2 isn'), 'one timeout is not a line');
});

// ── 06: a no-timestamp IN_PROCESS row no longer holds the lane ──

test('runStagingTurnstile: an IN_PROCESS row with no timestamp does not hold the teacher lane', () => {
  const env = load();
  const sh = staging(env.ss, [
    stRow('', 'FILE-TEST', 'IN_PROCESS', 't@x.net'),
    stRow(new Date(), 'FILE-REAL', 'PENDING_INFERENCE', 't@x.net'),
  ]);
  env.exported.runStagingTurnstile();
  assert.equal(sh.getRange(3, 6).getValue(), 'IN_PROCESS', 'the queued row is promoted');
  assert.equal(sh.getRange(2, 6).getValue(), 'IN_PROCESS', 'the no-timestamp row is left as it is');
});

test('runStagingTurnstile: a timed IN_PROCESS row still holds the lane (one lane per teacher)', () => {
  const env = load();
  // FLOW2_PARALLEL_LANES (06, 2026-11-14): with the default 3 the second row
  // would go too; staging-turnstile.test.js covers more lanes.
  env.props.setProperty('FLOW2_PARALLEL_LANES', '1');
  const sh = staging(env.ss, [
    stRow(new Date(), 'FILE-A', 'IN_PROCESS', 't@x.net'),
    stRow(new Date(), 'FILE-B', 'PENDING_INFERENCE', 't@x.net'),
  ]);
  env.exported.runStagingTurnstile();
  assert.equal(sh.getRange(3, 6).getValue(), 'PENDING_INFERENCE');
});

// ── 10: health check sees no-timestamp rows and Studio residue ──

test('_stagingPipelineHealthChecks_: no-timestamp rows are stuck; unknown statuses are listed; blank rows skipped', () => {
  const env = load();
  staging(env.ss, [
    stRow('', 'FILE-1', 'IN_PROCESS'),
    stRow('', 'FILE-2', 'PENDING_INFERENCE'),
    stRow(new Date(), 'FILE-3', '{{Step 3.Status}}'),
    ['', '', '', '', '', ''],
    stRow(new Date(), 'FILE-4', 'COMPLETE'),
    stRow(new Date('2026-10-01T10:00:00'), 'FILE-5', 'HELD'), // waiting for the teacher on purpose (39g)
    stRow(new Date('2026-10-01T10:00:00'), 'FILE-6', 'SUPERSEDED'),
  ]);
  const cfg = env.exported.getConfig_();
  const r = env.exported._stagingPipelineHealthChecks_(env.ss, cfg);
  assert.equal(r.counts.held, 1);
  assert.equal(r.counts.complete, 1);
  assert.equal(r.inProcessStuckRows.length, 1);
  assert.match(r.inProcessStuckRows[0], /no timestamp/);
  assert.equal(r.pendingStuckRows.length, 1);
  assert.match(r.pendingStuckRows[0], /no timestamp/);
  assert.deepEqual(r.unknownStatusRows, ['Row 4 — status "{{Step 3.Status}}"']);
});

// UX audit fix-first 5 (2026-10-22): a Ledger cycle job that keeps failing
// shows in ADMIN, by function name and counts only.
test('writeCasSignal_: a failing Ledger cycle job is named with its counts', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.sandbox.checkRetryEligibility_ = () => ({ eligible: false });
  const day = env.sandbox.Utilities.formatDate(new Date(), env.sandbox.Session.getScriptTimeZone(), 'yyyy-MM-dd');
  env.props.setProperty('LEDGER_CYCLE_ERRORS', JSON.stringify({
    bridgeQueue: { streak: 4, since: Date.now() - 4 * 60000, day, dayCount: 6 },
    harvestFlowInputResults: { streak: 0, since: 0, day: '2000-01-01', dayCount: 3 },
  }));
  env.exported.writeCasSignal_(okWatchdog());
  const text = signalText(env);
  assert.match(text, /- Ledger job bridgeQueue: failing, 4 runs in a row, 6 failures today/);
  assert.doesNotMatch(text, /harvestFlowInputResults/, 'an old day with no streak is not shown');
});

// ── The signal doc is never silently replaced (L16: on 11-11 a failed open
// made a new doc, and the RTP's link kept reading the dead one) ──

function failOpens(env, times) {
  const real = env.sandbox.DocumentApp.openById.bind(env.sandbox.DocumentApp);
  let left = times;
  env.sandbox.DocumentApp.openById = (id) => { if (left > 0) { left--; throw new Error('Service unavailable'); } return real(id); };
}

test('the signal doc: a failed open is tried again, and a doc that exists is never replaced', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.exported.writeCasSignal_(okWatchdog());
  const id = env.props.getProperty('CAS_SIGNAL_DOC_ID');
  failOpens(env, 1);
  env.exported.writeCasSignal_(okWatchdog());
  assert.equal(env.props.getProperty('CAS_SIGNAL_DOC_ID'), id, 'one failed open: the second try writes the same doc');
  failOpens(env, 2);
  env.exported.writeCasSignal_(okWatchdog());
  assert.equal(env.props.getProperty('CAS_SIGNAL_DOC_ID'), id, 'two failed opens on a doc that exists: skipped, not replaced');
  assert.equal(env.props.getProperty('CAS_SIGNAL_DOC_NOTE'), null);
});

test('the signal doc: a doc of its title that someone else shared is never written to', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  const theirs = env.sandbox.DocumentApp.create('KOS_CAS_SIGNAL');
  theirs.getBody().setText('theirs');
  env.sandbox.DriveApp.getFileById(theirs.getId()).sharedWithMe = true;
  env.exported.writeCasSignal_(okWatchdog());
  assert.notEqual(env.props.getProperty('CAS_SIGNAL_DOC_ID'), theirs.getId());
  assert.equal(theirs.getBody().getText(), 'theirs');
  assert.match(signalText(env), /^KOS_CAS_SIGNAL\n/);
});

test('the signal doc: a gone doc is re-linked to the newest of its title, or made, with a note for the overnight email', () => {
  const env = load();
  staging(env.ss, []);
  suggestions(env.ss, []);
  env.exported.writeCasSignal_(okWatchdog());
  const first = env.props.getProperty('CAS_SIGNAL_DOC_ID');
  const other = env.sandbox.DocumentApp.create('KOS_CAS_SIGNAL').getId();
  env.sandbox.DriveApp.getFileById(first).setTrashed(true);
  failOpens(env, 2);
  env.exported.writeCasSignal_(okWatchdog());
  assert.equal(env.props.getProperty('CAS_SIGNAL_DOC_ID'), other, 'the other doc of that name');
  assert.match(env.props.getProperty('CAS_SIGNAL_DOC_NOTE'), /re-linked/);
  env.sandbox.DriveApp.getFileById(other).setTrashed(true);
  failOpens(env, 2);
  env.exported.writeCasSignal_(okWatchdog());
  const made = env.props.getProperty('CAS_SIGNAL_DOC_ID');
  assert.ok(made !== first && made !== other, 'none left: a new doc');
  assert.match(env.props.getProperty('CAS_SIGNAL_DOC_NOTE'), /made a new doc/);
  assert.match(signalText(env), /^KOS_CAS_SIGNAL\n/);
});
