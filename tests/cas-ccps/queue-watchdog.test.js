'use strict';
// 34_QueueWatchdog.js: the stuck contract. A row's age is read from the row
// itself; the watchdog sets a stuck row only to its owner's own timeout
// status (RubricQueue STUDIO_TIMEOUT, STAGING_PIPELINE ERROR_TIMEOUT) and
// reports a stuck warm-up without changing it; alerts are once a day per
// kind and nothing is kept per row. Also: the document lock, known and
// unknown statuses, a missing tab, dry run by default, the repair.
//
// Loaded together with 00_SharedConfig.js because this file calls
// getConfig_() — both are bound to the same GAS project
// (cas-ccps:central-ledger, see tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const SHARED_CONFIG_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00_SharedConfig.js');
// 00's per-project shares (structure audit 4.6): load with 00, as 00 held them.
const SHARED_CONFIG_PATH_PARTS = [path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00r_RunRecord.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00c_CentralLedgerShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00d_TeacherDashboardShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00e_StudentDashboardShared.js')];
const WATCHDOG_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '34_QueueWatchdog.js');

function load(extraGlobals) {
  return loadGasFiles(
    [SHARED_CONFIG_PATH, path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00b_ScriptOwnerGuard.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00k_FlowPause.js'), ...SHARED_CONFIG_PATH_PARTS, WATCHDOG_PATH, path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '64_LedgerCycle.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '80_WarmUpPoints.js')],
    ['runQueueWatchdog', 'installQueueWatchdogTrigger', 'removeQueueWatchdogTrigger', 'previewWatchdogIncompleteRepair',
      'repairWatchdogIncompletes'],
    extraGlobals,
  );
}

function setUpConfig(sandbox, adminSs) {
  sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', adminSs.getId());
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', 'fake-ledger-ss');
}

const MIN = 60 * 1000;
const ago = (mins) => new Date(Date.now() - mins * MIN);
function chat(sent) {
  return { UrlFetchApp: { fetch: (url, opts) => { sent.push(JSON.parse(opts.payload).text); return { getResponseCode: () => 200 }; } } };
}
function withChat(sandbox) {
  sandbox.PropertiesService.getScriptProperties().setProperty('CAS_CHAT_WEBHOOK_URL', 'https://chat.example/webhook');
}

function goLive(sandbox) {
  sandbox.PropertiesService.getScriptProperties().setProperty('CAS_WATCHDOG_DRY_RUN', 'false');
}

// RubricQueue: 10 columns, TIMESTAMP(0)..STATUS(9).
function rubricRow(status, at) {
  const r = new Array(10).fill('');
  r[0] = at === undefined ? '' : at;
  r[9] = status;
  return r;
}
// STAGING_PIPELINE: 6 columns, TIMESTAMP(0), STATUS(5).
function stagingRow(status, at) {
  const r = new Array(6).fill('');
  r[0] = at === undefined ? '' : at;
  r[5] = status;
  return r;
}
// WarmUpQueue: 24 columns, QUEUE_ID=0, LESSON_DATE=5, STATUS=8,
// DELIVERED_AT=22, ANSWERED_AT=23.
function warmUpRow(queueId, status, o) {
  const r = new Array(24).fill('');
  r[0] = queueId;
  r[8] = status;
  if (o && o.date !== undefined) r[5] = o.date;
  if (o && o.delivered !== undefined) r[22] = o.delivered;
  if (o && o.answered !== undefined) r[23] = o.answered;
  return r;
}
function warmUpSheet(ss) {
  const sheet = ss.insertSheet('WarmUpQueue');
  sheet.appendRow(new Array(24).fill('header'));
  return sheet;
}
function ymdIn(sandbox, offsetDays) {
  return sandbox.Utilities.formatDate(new Date(Date.now() + offsetDays * 86400000), 'America/New_York', 'yyyy-MM-dd');
}

function healthCell(sheet, row, col) { return sheet.getRange(row, col).getValue(); }

// ── Fix #3: LockService — must use the document lock, not the script lock ──

test('runQueueWatchdog: acquires the document lock, never the script lock', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);

  let scriptLockCalls = 0, documentLockCalls = 0;
  const realLock = sandbox.LockService.getDocumentLock();
  sandbox.LockService.getScriptLock = () => { scriptLockCalls++; return realLock; };
  sandbox.LockService.getDocumentLock = () => { documentLockCalls++; return realLock; };

  exported.runQueueWatchdog();
  assert.equal(scriptLockCalls, 0);
  assert.equal(documentLockCalls, 1);
});

test('runQueueWatchdog: a lock already held by another run skips this run entirely, no throw', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  sandbox.LockService.getDocumentLock = () => ({ tryLock: () => false, waitLock() {}, releaseLock() {} });

  assert.doesNotThrow(() => exported.runQueueWatchdog());
  assert.ok(!ss.getSheetByName('Health'), 'a skipped run must not write a Health tab');
});

// ── Fix #2: terminal status per queue, and #1: fixes are exercised live ────

test('the contract (LIVE): a RubricQueue row queued over 90 minutes ago is set to STUDIO_TIMEOUT, Flow 1\'s own; a younger one is left', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  const sheet = ss.insertSheet('RubricQueue');
  sheet.appendRow(new Array(10).fill('header'));
  sheet.appendRow(rubricRow('PENDING_EXTRACTION', ago(91)));
  sheet.appendRow(rubricRow('PENDING_EXTRACTION', ago(80)));
  exported.runQueueWatchdog();
  assert.deepEqual([2, 3].map((r) => sheet.getRange(r, 10).getValue()), ['STUDIO_TIMEOUT', 'PENDING_EXTRACTION']);
  assert.ok(sent.some((m) => /RubricQueue: 1 row waiting over 90 min for Flow 1: set to STUDIO_TIMEOUT \(row 2\)/.test(m)), sent.join('\n'));
});

test('the contract (LIVE): a STAGING_PIPELINE row in process over 90 minutes is set to ERROR_TIMEOUT, 06\'s own; 06\'s own window is left to 06', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  const sheet = ss.insertSheet('STAGING_PIPELINE');
  sheet.appendRow(new Array(6).fill('header'));
  sheet.appendRow(stagingRow('IN_PROCESS', ago(95)));
  sheet.appendRow(stagingRow('IN_PROCESS', ago(30)));
  // A Studio flow's "Now." text, which new Date() can't read: aged all the same.
  sheet.appendRow(stagingRow('IN_PROCESS', 'October 20, 2026 at 3:29 AM EDT'));
  exported.runQueueWatchdog();
  // ERROR_TIMEOUT is what 06 writes and 03's backPropagateCompletions() drains.
  assert.deepEqual([2, 3, 4].map((r) => sheet.getRange(r, 6).getValue()), ['ERROR_TIMEOUT', 'IN_PROCESS', 'ERROR_TIMEOUT']);
});

test('the contract (LIVE): a warm-up never delivered is never marked INCOMPLETE; once its day has passed it is reported, once a day', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  const sheet = warmUpSheet(ss);
  sheet.appendRow(warmUpRow('QT', 'PENDING', { date: ymdIn(sandbox, 0) }));                       // today's: 41's
  sheet.appendRow(warmUpRow('QN', 'PENDING', { date: new Date(Date.now() + 86400000) }));         // tomorrow's, a Date cell
  sheet.appendRow(warmUpRow('QB', 'PENDING_BRIDGE', { date: ymdIn(sandbox, 1) }));
  sheet.appendRow(warmUpRow('QP', 'PENDING', { date: ymdIn(sandbox, -1) }));                      // yesterday's: stuck
  sheet.appendRow(warmUpRow('QX', 'PENDING_BRIDGE', { date: ymdIn(sandbox, -3) }));
  exported.runQueueWatchdog();
  assert.deepEqual([2, 3, 4, 5, 6].map((r) => sheet.getRange(r, 9).getValue()),
    ['PENDING', 'PENDING', 'PENDING_BRIDGE', 'PENDING', 'PENDING_BRIDGE'], 'no warm-up changed');
  const said = sent.join('\n');
  assert.match(said, /WarmUpQueue: 1 row never delivered, lesson day passed \(row 5\)/);
  assert.match(said, /WarmUpQueue: 1 row never delivered, lesson day passed \(row 6\)/);
  assert.doesNotMatch(said, /QP|QX/, 'row numbers, never a queue id');
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 7, 3), 2, 'two waiting too long');
  assert.equal(healthCell(health, 7, 4), 0, 'none timed out');
  const told = () => sent.filter((m) => /never delivered/.test(m)).length;
  const before = told();
  exported.runQueueWatchdog();
  assert.equal(told(), before, 'the same day: not said again');
});

test('the contract (LIVE): an answered warm-up waiting over an hour for Flow 4 is reported, never changed; its age is from answered_at, else delivered_at', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  const sheet = warmUpSheet(ss);
  sheet.appendRow(warmUpRow('Q1', 'PENDING_EVAL', { answered: ago(61) }));
  sheet.appendRow(warmUpRow('Q2', 'PENDING_EVAL', { answered: ago(20), delivered: ago(300) }));
  sheet.appendRow(warmUpRow('Q3', 'PENDING_EVAL', { delivered: ago(120) }));
  sheet.appendRow(warmUpRow('Q4', 'PENDING_EVAL'));
  exported.runQueueWatchdog();
  assert.deepEqual([2, 3, 4, 5].map((r) => sheet.getRange(r, 9).getValue()), ['PENDING_EVAL', 'PENDING_EVAL', 'PENDING_EVAL', 'PENDING_EVAL']);
  const said = sent.join('\n');
  assert.match(said, /WarmUpQueue: 2 rows answered, waiting over 60 min for Flow 4 \(left "being checked"\) \(rows 2, 4\)/);
  assert.match(said, /WarmUpQueue: 1 row at PENDING_EVAL with no time to read its age from \(row 5\)/);
});

test('the contract (LIVE): a paused flow\'s warm-ups wait on purpose: not changed, not reported', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  sandbox.PropertiesService.getScriptProperties().setProperty('FLOW_3_PAUSED', 'all');
  sandbox.PropertiesService.getScriptProperties().setProperty('FLOW_4_PAUSED', 'all');
  const sheet = warmUpSheet(ss);
  sheet.appendRow(warmUpRow('Q1', 'PENDING', { date: ymdIn(sandbox, -2) }));
  sheet.appendRow(warmUpRow('Q2', 'PENDING_EVAL', { answered: ago(600) }));
  exported.runQueueWatchdog();
  assert.equal(sheet.getRange(2, 9).getValue(), 'PENDING');
  assert.equal(sheet.getRange(3, 9).getValue(), 'PENDING_EVAL');
  assert.doesNotMatch(sent.join('\n'), /WarmUpQueue/);
});

test('the contract (LIVE): a row whose age can\'t be read is reported, never changed', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  const sheet = ss.insertSheet('STAGING_PIPELINE');
  sheet.appendRow(new Array(6).fill('header'));
  sheet.appendRow(stagingRow('IN_PROCESS', ''));
  exported.runQueueWatchdog();
  assert.equal(sheet.getRange(2, 6).getValue(), 'IN_PROCESS');
  assert.match(sent.join('\n'), /STAGING_PIPELINE: 1 row at IN_PROCESS with no time to read its age from \(row 2\)/);
});

// The per-row clocks it kept before were one Script Property, which Apps
// Script caps at 9 KB: a backlog of a few hundred rows would have stopped
// every run.
test('a backlog of 500 stuck warm-ups: one read of the tab, a small alert state, the old per-row clocks deleted', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CAS_WATCHDOG_RELEASED', JSON.stringify({ 'WarmUpQueue:PENDING:Q1': 1 }));
  const sheet = warmUpSheet(ss);
  for (let i = 0; i < 500; i++) sheet.appendRow(warmUpRow('Q' + i, i % 2 ? 'PENDING_EVAL' : 'PENDING', { date: ymdIn(sandbox, -1), answered: ago(120) }));
  let reads = 0;
  const proto = Object.getPrototypeOf(sheet);
  const real = proto.getDataRange;
  proto.getDataRange = function () { if (this.getName() === 'WarmUpQueue') reads++; return real.apply(this, arguments); };
  exported.runQueueWatchdog();
  assert.equal(reads, 1, 'WarmUpQueue read once a run');
  assert.equal(props.getProperty('CAS_WATCHDOG_RELEASED'), null);
  const state = props.getProperty('CAS_WATCHDOG_ALERTED');
  assert.ok(state.length < 200, 'a date per kind: ' + state);
  assert.equal(healthCell(ss.getSheetByName('Health'), 7, 3), 500);
});

test('the repair: an answered warm-up marked INCOMPLETE with no score goes back to PENDING_EVAL; a blank or scored one stays; never-delivered ones are counted per student, not changed', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('WarmUpQueue');
  sheet.appendRow(new Array(24).fill('header'));
  const row = (id, status, answer, total) => { const r = warmUpRow(id, status); r[18] = answer; r[16] = total; return r; };
  sheet.appendRow(row('Q1', 'INCOMPLETE', 'My answer about the event.', ''));  // the watchdog's
  sheet.appendRow(row('Q2', 'INCOMPLETE', '', 0));                             // 25's: nothing written
  sheet.appendRow(row('Q3', 'INCOMPLETE', 'An answer.', 0));                   // scored
  sheet.appendRow(row('Q4', 'PENDING_EVAL', 'Waiting.', ''));
  const undelivered = (id, who) => { const r = row(id, 'INCOMPLETE', '', ''); r[2] = who; return r; };
  sheet.appendRow(undelivered('Q5', 'a@example.invalid'));                    // the watchdog's, never delivered
  sheet.appendRow(undelivered('Q6', 'b@example.invalid'));
  sheet.appendRow(undelivered('Q7', 'A@example.invalid'));                    // the same student as Q5
  sheet.appendRow(warmUpRow('Q8', 'PENDING', { date: '2026-01-05' }));        // never sent, its day passed
  sheet.appendRow(warmUpRow('Q9', 'PENDING', { date: '2099-01-05' }));        // its day is to come
  sheet.getRange(3, 12).setValue(0);                                           // 25 always writes a word count
  sheet.getRange(4, 12).setValue(2);
  assert.deepEqual(JSON.parse(JSON.stringify(exported.previewWatchdogIncompleteRepair())), { found: 1, restored: 0, neverDelivered: 3, students: 2, mostForOneStudent: 2, pendingPastDay: 1 });
  assert.equal(sheet.getRange(2, 9).getValue(), 'INCOMPLETE', 'a preview changes nothing');
  assert.deepEqual(JSON.parse(JSON.stringify(exported.repairWatchdogIncompletes())), { found: 1, restored: 1, neverDelivered: 3, students: 2, mostForOneStudent: 2, pendingPastDay: 1 });
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9].map((r) => sheet.getRange(r, 9).getValue()),
    ['PENDING_EVAL', 'INCOMPLETE', 'INCOMPLETE', 'PENDING_EVAL', 'INCOMPLETE', 'INCOMPLETE', 'INCOMPLETE', 'PENDING']);
  assert.equal(exported.repairWatchdogIncompletes().found, 0, 'a second run finds none');
});

// ── Non-blocking fix: known-status completeness (no false "unknown" alarms) ─

test('runQueueWatchdog: PENDING_INFERENCE (a real, routine STAGING_PIPELINE status) is never flagged unknown', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('STAGING_PIPELINE');
  sheet.appendRow(new Array(6).fill('header'));
  sheet.appendRow(stagingRow('PENDING_INFERENCE'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 11, 2), 0, 'STAGING_PIPELINE unknown-status count must be 0');
});

test('runQueueWatchdog: feedback held for the teacher, and older held work since replaced (39g), are never stuck or unknown', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  goLive(sandbox);
  withChat(sandbox);
  const sheet = ss.insertSheet('STAGING_PIPELINE');
  sheet.appendRow(new Array(6).fill('header'));
  sheet.appendRow(stagingRow('HELD', ago(3 * 24 * 60)));
  sheet.appendRow(stagingRow('SUPERSEDED', ago(3 * 24 * 60)));
  exported.runQueueWatchdog();
  assert.equal(healthCell(ss.getSheetByName('Health'), 11, 2), 0);
  assert.deepEqual([2, 3].map((r) => sheet.getRange(r, 6).getValue()), ['HELD', 'SUPERSEDED']);
  assert.deepEqual(sent.filter((m) => /STAGING_PIPELINE/.test(m)), []);
});

test('runQueueWatchdog: INCOMPLETE (a real, routine WarmUpQueue terminal status) is never flagged unknown', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('WarmUpQueue');
  sheet.appendRow(new Array(21).fill('header'));
  sheet.appendRow(warmUpRow('Q1', 'INCOMPLETE'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 12, 2), 0, 'WarmUpQueue unknown-status count must be 0');
});

// 2026-10-23: the live signal counted 47 "unknown" WarmUpQueue rows, all
// NOT_MEETING (set by 24's retireOffDayWarmUps since the period split).
test('runQueueWatchdog: NOT_MEETING (an off-day warm-up, 24) and EXPIRED (never sent, 41g) are never flagged unknown', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('WarmUpQueue');
  sheet.appendRow(new Array(21).fill('header'));
  sheet.appendRow(warmUpRow('Q1', 'NOT_MEETING'));
  sheet.appendRow(warmUpRow('Q2', 'NOT_A_STATUS'));
  sheet.appendRow(warmUpRow('Q3', 'EXPIRED'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 12, 2), 1, 'only the made-up status counts as unknown');
});

// ── Non-blocking fix: unknown-status scanning wired for all 3 queues ───────

test('runQueueWatchdog: a genuinely unrecognized RubricQueue status is now counted (was dead code before)', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('RubricQueue');
  sheet.appendRow(new Array(10).fill('header'));
  sheet.appendRow(rubricRow('SOME_TYPO_STATUS'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 10, 2), 1);
});

test('runQueueWatchdog: a genuinely unrecognized STAGING_PIPELINE status is now counted (was dead code before)', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('STAGING_PIPELINE');
  sheet.appendRow(new Array(6).fill('header'));
  sheet.appendRow(stagingRow('SOME_TYPO_STATUS'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 11, 2), 1);
});

test('runQueueWatchdog: a genuinely unrecognized WarmUpQueue status is counted exactly once, not triple-counted across its 3 passes', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('WarmUpQueue');
  sheet.appendRow(new Array(21).fill('header'));
  sheet.appendRow(warmUpRow('Q1', 'SOME_TYPO_STATUS'));

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 12, 2), 1, 'must be counted exactly once, not once per of the 3 WarmUpQueue passes');
});

// ── Non-blocking fix: a missing tab fails loudly, not silent-healthy ───────

test('runQueueWatchdog: a missing WarmUpQueue tab is reported distinctly on the Health tab, not as a clean zero', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  // No WarmUpQueue tab inserted at all.

  exported.runQueueWatchdog();
  const health = ss.getSheetByName('Health');
  assert.equal(healthCell(health, 7, 2), 'TAB MISSING');
});

test('runQueueWatchdog: a missing tab sends a Chat alert naming which tab', () => {
  const sentMessages = [];
  const { exported, sandbox } = load({
    UrlFetchApp: { fetch: (url, opts) => { sentMessages.push(JSON.parse(opts.payload).text); return { getResponseCode: () => 200 }; } },
  });
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('CAS_CHAT_WEBHOOK_URL', 'https://chat.example/webhook');

  exported.runQueueWatchdog();
  assert.ok(sentMessages.some((m) => m.includes('WarmUpQueue tab not found')));
});

// ── Dry run: on by default, real escalation needs an explicit opt-out ──────

test('runQueueWatchdog: DRY RUN (default, no CAS_WATCHDOG_DRY_RUN set) never writes the timeout status, and says what it would do once a day', () => {
  const sent = [];
  const { exported, sandbox } = load(chat(sent));
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  withChat(sandbox);
  // CAS_WATCHDOG_DRY_RUN deliberately left unset.
  const sheet = ss.insertSheet('RubricQueue');
  sheet.appendRow(new Array(10).fill('header'));
  sheet.appendRow(rubricRow('PENDING_EXTRACTION', ago(120)));

  exported.runQueueWatchdog();
  assert.equal(sheet.getRange(2, 10).getValue(), 'PENDING_EXTRACTION', 'the row must be untouched in dry run');
  const health = ss.getSheetByName('Health');
  assert.match(healthCell(health, 1, 1), /DRY RUN/);
  assert.equal(healthCell(health, 5, 4), 1, 'the Health tab still reports it as "would have timed out" this run');
  assert.equal(sent.filter((m) => /\[DRY RUN\] would be set to STUDIO_TIMEOUT/.test(m)).length, 1);
  exported.runQueueWatchdog();
  assert.equal(sent.filter((m) => /would be set to/.test(m)).length, 1, 'not again the same day');
});

// ── Chat alert graceful degradation ─────────────────────────────────────────

test('a missing CAS_CHAT_WEBHOOK_URL never throws -- the run still completes and writes the Health tab', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Admin');
  setUpConfig(sandbox, ss);
  const sheet = ss.insertSheet('RubricQueue');
  sheet.appendRow(new Array(10).fill('header'));
  sheet.appendRow(rubricRow('SOME_TYPO_STATUS')); // triggers an alert path
  assert.doesNotThrow(() => exported.runQueueWatchdog());
  assert.ok(ss.getSheetByName('Health'));
});

// ── Trigger installer ───────────────────────────────────────────────────────

test('installQueueWatchdogTrigger: one 10-minute trigger, and a re-run adds no second copy', () => {
  const { exported, sandbox } = load();
  assert.equal(exported.installQueueWatchdogTrigger(), true);
  assert.equal(exported.installQueueWatchdogTrigger(), false);
  const triggers = sandbox.ScriptApp.getProjectTriggers();
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].getHandlerFunction(), 'runQueueWatchdog');
  assert.deepEqual(triggers[0].__calls.map((c) => c.method), ['timeBased', 'everyMinutes']);
  assert.deepEqual(triggers[0].__calls[1].args, [10]);
  assert.equal(exported.removeQueueWatchdogTrigger(), 1);
  assert.equal(sandbox.ScriptApp.getProjectTriggers().length, 0);
});
