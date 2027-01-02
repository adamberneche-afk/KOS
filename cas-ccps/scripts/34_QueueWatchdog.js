// =============================================================================
// FILE: 34_QueueWatchdog.js
// BOUND TO: Central Ledger spreadsheet
// TRIGGERS: runQueueWatchdog — every 10 minutes, in the Ledger cycle (64)
//           or its own trigger (installQueueWatchdogTrigger)
//
// PURPOSE: The backstop over the Studio-flow queues. It finds rows waiting
//          longer than their owner allows and rows with a status no code
//          writes, says so in Chat (CAS_CHAT_WEBHOOK_URL, else the log) and
//          on the Health tab, and feeds the CAS attention signal (34b).
//
// THE STUCK CONTRACT. Each watched status has an owner, the code that moves
// a row on from it, retries it and decides what becomes of it. The watchdog
// reads a row's age from the row itself and changes a row only to the
// status its owner writes for a row it gave up on; everywhere else it
// reports and leaves the row to its owner. WD_CONTRACT below is the whole
// list:
//   RubricQueue PENDING_EXTRACTION   owner Flow 1. Age from Timestamp (the
//                                    row's queueing). After 90 min:
//                                    STUDIO_TIMEOUT, Flow 1's own "gave up"
//                                    (the canary, 35, and 69b read it).
//   STAGING_PIPELINE IN_PROCESS      owner 06, which times a row out at 12
//                                    min. Age from Timestamp (06 stamps it on
//                                    release). After 90 min, so only when 06
//                                    has stopped running: ERROR_TIMEOUT, 06's
//                                    own status, which 03's backprop drains.
//   WarmUpQueue PENDING,             owner 41 (pacing, retries, the anchor
//     PENDING_BRIDGE                 fallback) and the 6:15 check (86). Stuck
//                                    once its lesson day has passed: never
//                                    delivered. Reported, never changed:
//                                    INCOMPLETE means the student wrote
//                                    nothing, and they never saw it.
//   WarmUpQueue PENDING_EVAL         owner 41, sending it to Flow 4. Age from
//                                    answered_at (else delivered_at). After
//                                    60 min: reported, never changed (the
//                                    answer stays "being checked").
// A paused flow's rows (00k) wait on purpose and are never stuck. A row
// whose age can't be read is counted and reported, never changed.
//
// Alerts: one Chat message per run with everything new: a timeout written
// (each time), and each kind of stuck, undated or unknown-status row at
// most once a day (CAS_WATCHDOG_ALERTED, one date per kind, so it stays
// small). Nothing is kept per row.
//
// DRY RUN by default: unless CAS_WATCHDOG_DRY_RUN is the string "false",
// every read, count and alert happens and the timeout write is skipped
// ("would time out", once a day).
//
// DATA: queue rows' statuses and times. Alerts and logs carry tab names,
// row numbers, counts and dates, never a student's name, email or answer.
// =============================================================================

// STAGING_PIPELINE's columns, from 03_QueueBridge.js's bridgeQueue().
const WD_STAGING_PIPELINE_COLUMNS = {
  TIMESTAMP: 0, QUEUE_ROW_REF: 1, STUDENT_FILE_ID: 2, CONFIG_ID: 3,
  TEACHER_EMAIL: 4, STATUS: 5,
};
// RubricQueue's columns are 00's RBQ; WarmUpQueue's are 00's WQ.
// ARCHIVE_STATUS (21) is self-healing: _ensureWarmUpQueueArchiveColumn_ below.

// Every status a queue's own code writes. Anything else, and not a
// terminal failure (matched by prefix: more than one queue writes these),
// is reported as unknown. EXTRACTION_ERROR is for Flow 1 once it writes one
// (setup note 4 below).
const WD_TERMINAL_FAILED_STATUSES = ['STUDIO_TIMEOUT', 'ERROR', 'ERROR_TIMEOUT', 'ERROR_EVALUATION', 'EVAL_ERROR', 'EXTRACTION_ERROR'];
const WD_RUBRIC_QUEUE_KNOWN_STATUSES = ['PENDING_EXTRACTION', 'COMPLETE'];
// HELD: checked, and waiting for the teacher on purpose (39g), so never stuck.
// SUPERSEDED: held, and the student has sent newer work since. Final.
const WD_STAGING_PIPELINE_KNOWN_STATUSES = ['PENDING_INFERENCE', 'IN_PROCESS', 'COMPLETE', 'HELD', 'SUPERSEDED'];
// NOT_MEETING (24's retireOffDayWarmUps): a warm-up for a day the student's
// period doesn't meet. EXPIRED (41g): not delivered by the end of its day,
// never sent. Both final; no flow picks them up.
const WD_WARMUP_QUEUE_KNOWN_STATUSES = [
  'PENDING', 'PENDING_BRIDGE', 'PENDING_EVAL', 'DELIVERED', 'SCORED', 'INCOMPLETE', 'NOT_MEETING', 'EXPIRED',
];

function _wdIsKnownStatus_(status, knownList) {
  const s = String(status);
  if (knownList.indexOf(s) !== -1) return true;
  return WD_TERMINAL_FAILED_STATUSES.some(function (prefix) { return s.indexOf(prefix) === 0; });
}

const WD_RUBRIC_STUCK_MIN = 90;
const WD_STAGING_STUCK_MIN = 90; // 06 times out at 12: this is for 06 not running
const WD_EVAL_STUCK_MIN = 60;

// The contract, per queue: for each watched status, how a row is judged
// (stuck(row, ctx) -> "ok", "stuck" or "undated"), what a stuck row is
// called in an alert, and the owner's own status to write (null: report
// only). ctx: { nowMs, today, tz, paused3, paused4 }.
const WD_CONTRACT = {
  RubricQueue: {
    statusCol: function () { return RBQ.STATUS; },
    known: WD_RUBRIC_QUEUE_KNOWN_STATUSES,
    watch: {
      PENDING_EXTRACTION: {
        stuck: function (row, ctx) { return _wdAgeOver_(row[RBQ.TIMESTAMP], WD_RUBRIC_STUCK_MIN, ctx); },
        what: 'waiting over ' + WD_RUBRIC_STUCK_MIN + ' min for Flow 1',
        timeoutStatus: 'STUDIO_TIMEOUT',
      },
    },
  },
  STAGING_PIPELINE: {
    statusCol: function () { return WD_STAGING_PIPELINE_COLUMNS.STATUS; },
    known: WD_STAGING_PIPELINE_KNOWN_STATUSES,
    watch: {
      IN_PROCESS: {
        stuck: function (row, ctx) { return _wdAgeOver_(row[WD_STAGING_PIPELINE_COLUMNS.TIMESTAMP], WD_STAGING_STUCK_MIN, ctx); },
        what: 'in process over ' + WD_STAGING_STUCK_MIN + ' min (06 times these out at 12: is it running?)',
        timeoutStatus: 'ERROR_TIMEOUT',
      },
    },
  },
  WarmUpQueue: {
    statusCol: function () { return WQ.STATUS; },
    known: WD_WARMUP_QUEUE_KNOWN_STATUSES,
    watch: {
      PENDING: { stuck: _wdUndeliveredPastDay_, what: 'never delivered, lesson day passed', timeoutStatus: null },
      PENDING_BRIDGE: { stuck: _wdUndeliveredPastDay_, what: 'never delivered, lesson day passed', timeoutStatus: null },
      PENDING_EVAL: {
        stuck: function (row, ctx) {
          if (ctx.paused4) return 'ok';
          const a = row[WQ.ANSWERED_AT];
          const answered = a === '' || a === null || a === undefined ? row[WQ.DELIVERED_AT] : a;
          return _wdAgeOver_(answered, WD_EVAL_STUCK_MIN, ctx);
        },
        what: 'answered, waiting over ' + WD_EVAL_STUCK_MIN + ' min for Flow 4 (left "being checked")',
        timeoutStatus: null,
      },
    },
  },
};

function _wdAgeOver_(cell, minutes, ctx) {
  const ms = cell === '' || cell === null || cell === undefined ? NaN : sheetTimestampMs_(cell);
  if (isNaN(ms)) return 'undated';
  return ctx.nowMs - ms > minutes * 60 * 1000 ? 'stuck' : 'ok';
}

// A warm-up not yet delivered is 41's and the morning check's until its
// lesson day is over.
function _wdUndeliveredPastDay_(row, ctx) {
  if (ctx.paused3) return 'ok';
  const d = cellYmd_(row[WQ.LESSON_DATE], ctx.tz);
  if (d === '') return 'undated';
  return d < ctx.today ? 'stuck' : 'ok';
}

// =============================================================================
// runQueueWatchdog — headless: one queue's problem doesn't hide another's,
// and a failed run says so in Chat and in the CAS signal.
// =============================================================================
function runQueueWatchdog() {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    console.log('[Watchdog] Could not acquire lock — another run is active. Skipping.');
    return;
  }
  // What the CAS attention signal (34b) reports about this run.
  const signalInput = { dryRun: true, results: null, error: null };
  try {
    const cfg = getConfig_();
    const ss = SpreadsheetApp.openById(cfg.adminSsId);
    const props = PropertiesService.getScriptProperties();
    const dryRun = props.getProperty('CAS_WATCHDOG_DRY_RUN') !== 'false';
    signalInput.dryRun = dryRun;
    const tz = Session.getScriptTimeZone();
    const ctx = { nowMs: Date.now(), today: ymd_(new Date(), tz), tz: tz, paused3: flowPaused_(3), paused4: flowPaused_(4) };
    const findings = [];

    const results = {
      rubricQueue: _wdCheckQueue_(ss, 'RubricQueue', ctx, dryRun, findings),
      stagingPipeline: _wdCheckQueue_(ss, 'STAGING_PIPELINE', ctx, dryRun, findings),
      warmUpQueue: _wdCheckQueue_(ss, 'WarmUpQueue', ctx, dryRun, findings),
    };

    _wdAlert_(findings, ctx.today, dryRun);
    props.deleteProperty('CAS_WATCHDOG_RELEASED'); // the per-row clocks it kept before the contract
    _wdWriteHealthTab_(ss, results, dryRun);
    signalInput.results = results;

    const totalTimedOut = results.rubricQueue.timedOut + results.stagingPipeline.timedOut + results.warmUpQueue.timedOut;
    const totalUnknown = results.rubricQueue.unknown + results.stagingPipeline.unknown + results.warmUpQueue.unknown;
    if (totalTimedOut > 0 || totalUnknown > 0) {
      console.log('[Watchdog]' + (dryRun ? ' [DRY RUN]' : '') + ' ' + totalTimedOut +
        ' row(s) timed out, ' + totalUnknown + ' unknown-status row(s) this run.');
    }
  } catch (e) {
    console.error('[Watchdog] Run failed: ' + e.message);
    signalInput.error = e.message;
    _wdSendChatAlert_('🔴 cas-ccps Queue Watchdog itself failed to run: ' + e.message);
  } finally {
    lock.releaseLock();
  }
  // Written after the lock is released, and even when the run failed, so
  // the signal says the watchdog failed rather than going quiet.
  try {
    writeCasSignal_(signalInput);
  } catch (e) {
    console.error('[Watchdog] CAS attention signal failed: ' + e.message);
  }
}

// One read of a queue's tab, every row judged by its status's contract.
// Returns { watched, waiting, timedOut, unknown } (or sheetMissing) for the
// Health tab and the signal; adds what to say to findings.
function _wdCheckQueue_(ss, label, ctx, dryRun, findings) {
  const sheet = ss.getSheetByName(label);
  if (!sheet) return _wdReportMissingTab_(label);
  const out = { watched: 0, waiting: 0, timedOut: 0, unknown: 0 };
  if (sheet.getLastRow() <= 1) return out;
  const c = WD_CONTRACT[label];
  const col = c.statusCol();
  const data = sheet.getDataRange().getValues();
  const note = function (kind, rowNum, text, always) {
    let f = findings.find(function (x) { return x.kind === kind; });
    if (!f) { f = { kind: kind, label: label, text: text, rows: [], always: !!always }; findings.push(f); }
    f.rows.push(rowNum);
  };
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    // A row cleared by hand isn't a queue row.
    if (row.every(function (v) { return v === '' || v === null; })) continue;
    const status = String(row[col]).trim();
    const rule = c.watch[status];
    if (!rule) {
      if (!_wdIsKnownStatus_(status, c.known)) {
        out.unknown++;
        note(label + ':unknown:' + status, i + 1, 'status "' + status + '", which no code writes');
      }
      continue;
    }
    out.watched++;
    const verdict = rule.stuck(row, ctx);
    if (verdict === 'ok') continue;
    if (verdict === 'undated') {
      out.waiting++;
      note(label + ':' + status + ':undated', i + 1, 'at ' + status + ' with no time to read its age from');
    } else if (rule.timeoutStatus && !dryRun) {
      sheet.getRange(i + 1, col + 1).setValue(rule.timeoutStatus);
      out.timedOut++;
      note(label + ':' + status + ':timedOut', i + 1, rule.what + ': set to ' + rule.timeoutStatus, true);
    } else if (rule.timeoutStatus) {
      out.timedOut++;
      note(label + ':' + status + ':wouldTimeOut', i + 1, rule.what + ': [DRY RUN] would be set to ' + rule.timeoutStatus);
    } else {
      out.waiting++;
      note(label + ':' + status + ':stuck', i + 1, rule.what);
    }
  }
  return out;
}

function _wdReportMissingTab_(sheetLabel) {
  const msg = sheetLabel + ' tab not found — the watchdog cannot monitor this queue at all.';
  console.error('[Watchdog] ' + msg);
  _wdSendChatAlert_('🔴 ' + msg);
  return { watched: 0, waiting: 0, timedOut: 0, unknown: 0, sheetMissing: true };
}

// One Chat message for the run: a timeout written every time, any other
// kind once a day. CAS_WATCHDOG_ALERTED keeps the day each kind was last
// said, only for kinds still found, so it stays a few entries long.
function _wdAlert_(findings, today, dryRun) {
  const props = PropertiesService.getScriptProperties();
  let said = {};
  try { said = JSON.parse(props.getProperty('CAS_WATCHDOG_ALERTED') || '{}') || {}; } catch (e) { said = {}; }
  const lines = [];
  const kept = {};
  findings.forEach(function (f) {
    kept[f.kind] = said[f.kind] || '';
    if (!f.always && said[f.kind] === today) return;
    kept[f.kind] = today;
    const shown = f.rows.slice(0, 5).join(', ') + (f.rows.length > 5 ? ', …' : '');
    lines.push('• ' + f.label + ': ' + f.rows.length + ' row' + (f.rows.length === 1 ? '' : 's') + ' ' + f.text + ' (row' + (f.rows.length === 1 ? ' ' : 's ') + shown + ')');
    console.error('[Watchdog]' + (dryRun ? ' [DRY RUN]' : '') + ' ' + lines[lines.length - 1].slice(2));
  });
  props.setProperty('CAS_WATCHDOG_ALERTED', JSON.stringify(kept));
  if (lines.length) {
    _wdSendChatAlert_('🟠 cas-ccps queues' + (dryRun ? ' [DRY RUN]' : '') + '\n' + lines.join('\n'));
  }
}

// -----------------------------------------------------------------------
// Health tab — a Sheets-native dashboard, matching how cas-ccps actually
// surfaces things (custom menus + sheet tabs) rather than kos-personal's
// web-app-centric getQueueMetrics(), which cas-ccps has no equivalent
// surface for. Overwrites a single "Health" tab in place each run rather
// than appending a growing log — this is a current-state snapshot, not
// a history (ERROR_LOG-style history logging would be a reasonable next
// addition, not built here).
// -----------------------------------------------------------------------
function _wdWriteHealthTab_(ss, results, dryRun) {
  let sheet = ss.getSheetByName('Health');
  if (!sheet) sheet = ss.insertSheet('Health');
  sheet.clear();

  const cell = function (r, k) { return r.sheetMissing ? (k === 'watched' ? 'TAB MISSING' : '—') : r[k]; };
  const line = function (name, r) { return [name, cell(r, 'watched'), cell(r, 'waiting'), cell(r, 'timedOut')]; };

  const rows = [
    ['cas-ccps Queue Health' + (dryRun ? ' (DRY RUN)' : ''), '', '', ''],
    ['Last checked', new Date(), '', ''],
    ['', '', '', ''],
    ['Queue', 'Watched (in-flight)', 'Waiting too long (left to its flow)', 'Timed out this run'],
    line('RubricQueue (Flow 1)', results.rubricQueue),
    line('STAGING_PIPELINE (Flow 2)', results.stagingPipeline),
    line('WarmUpQueue (Flows 3/4/5)', results.warmUpQueue),
    ['', '', '', ''],
    ['Unknown-status rows found', '', '', ''],
    ['RubricQueue', cell(results.rubricQueue, 'unknown'), '', ''],
    ['STAGING_PIPELINE', cell(results.stagingPipeline, 'unknown'), '', ''],
    ['WarmUpQueue', cell(results.warmUpQueue, 'unknown'), '', ''],
  ];
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  sheet.getRange(2, 2).setNumberFormat('yyyy-mm-dd hh:mm'); // a bare date hides whether the trigger runs
  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sheet.getRange(4, 1, 1, 4).setFontWeight('bold');
  sheet.autoResizeColumns(1, 4);
}

// =============================================================================
// WARMUP QUEUE RETENTION — a third-party review found WarmUpQueue was the
// one major operational tab (alongside Ledger, SCRDecisionLog,
// CompetencyEvidence, ParentReportLog) with zero retention/archival
// mechanism at all. Same pattern as the other four: a configurable
// *_RETENTION_YEARS Script Property (default 5, same "unconfirmed against
// a primary source" caveat FERPA_DATA_MAP.md already carries for the
// others), a self-healing archive_status column, never deletes — just
// flips a status marker — and a read-only counter for
// _ferpaHealthChecks_() in 10_AdminRecoveryPanel.js. Lives here rather than
// in 25_WarmUpWriter.js because this file is already this tab's dedicated
// health/monitoring owner (see this file's own header) and already keeps
// 00's WQ map — WarmUpQueue is operational
// instructional data like CompetencyEvidence/Ledger, not a legal
// disposition/disclosure record like SCRDecisionLog/ParentReportLog, so it
// gets the same plain, reversible "ARCHIVED" marker and a reactivate path,
// not a "pending disposition review" legal-hold marker.
// =============================================================================

// Working data: one school year after the year ends (57_RetentionSchedule.js,
// adopted 2026-10-13; was 5 years).
function _warmUpQueueRetentionYears_() {
  const raw = PropertiesService.getScriptProperties().getProperty('WARMUP_QUEUE_RETENTION_YEARS');
  const n = Number(raw);
  return (n && n > 0) ? n : 1;
}

// Idempotent header add for the archive_status column — same self-healing
// pattern as _ensureCompetencyEvidenceArchiveColumn_/_ensureParentReportArchiveColumn_.
function _ensureWarmUpQueueArchiveColumn_(sheet) {
  const cell = sheet.getRange(1, WQ.ARCHIVE_STATUS + 1);
  if (String(cell.getValue()).trim() !== WQ_HEADERS[WQ.ARCHIVE_STATUS]) {
    cell.setValue(WQ_HEADERS[WQ.ARCHIVE_STATUS]);
  }
}

// Anchors "how old is this row" on lesson_date, the same "age of the record
// itself" anchor Ledger (TIMESTAMP), SCRDecisionLog (DECIDED_AT),
// CompetencyEvidence (evaluated_at), and ParentReportLog (GENERATED_AT) all
// use. Never deletes. Safe with WarmUpQueue missing (returns zeros).
function _archiveExpiredWarmUpQueueRows_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue || 'WarmUpQueue');
  if (!sheet || sheet.getLastRow() < 2) return { archived: 0, checked: 0 };
  _ensureWarmUpQueueArchiveColumn_(sheet);

  const C = WQ;
  const cutoff = _retentionCutoff_(_warmUpQueueRetentionYears_());

  const data = sheet.getRange(1, 1, sheet.getLastRow(), C.ARCHIVE_STATUS + 1).getValues();
  let archived = 0;
  let checked = 0;
  for (let i = 1; i < data.length; i++) {
    checked++;
    if (String(data[i][C.ARCHIVE_STATUS] || '').trim() !== '') continue; // already archived

    const lessonDate = _normalizeLessonDateCell_(data[i][C.LESSON_DATE]);
    if (!lessonDate) continue;
    const lessonDateObj = new Date(lessonDate);
    if (isNaN(lessonDateObj.getTime()) || lessonDateObj >= cutoff) continue;

    sheet.getRange(i + 1, C.ARCHIVE_STATUS + 1).setValue('ARCHIVED');
    archived++;
  }
  if (archived > 0) {
    Logger.log('[Watchdog] Archived ' + archived + ' WarmUpQueue row(s) past the ' +
      _warmUpQueueRetentionYears_() + '-year retention window.');
  }
  return { archived: archived, checked: checked };
}

// Read-only companion for _ferpaHealthChecks_(). Callers run
// _archiveExpiredWarmUpQueueRows_() immediately before this, so a nonzero
// result means archival itself failed — a real signal, not a tautology.
// Same shape as the Ledger/SCRDecisionLog/CompetencyEvidence/ParentReportLog
// counters.
function _countWarmUpQueueRowsPastRetentionUnarchived_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue || 'WarmUpQueue');
  if (!sheet || sheet.getLastRow() < 2) return 0;

  const C = WQ;
  const cutoff = _retentionCutoff_(_warmUpQueueRetentionYears_());

  const data = sheet.getRange(1, 1, sheet.getLastRow(), C.ARCHIVE_STATUS + 1).getValues();
  let count = 0;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][C.ARCHIVE_STATUS] || '').trim() !== '') continue;
    const lessonDate = _normalizeLessonDateCell_(data[i][C.LESSON_DATE]);
    if (!lessonDate) continue;
    const lessonDateObj = new Date(lessonDate);
    if (!isNaN(lessonDateObj.getTime()) && lessonDateObj < cutoff) count++;
  }
  return count;
}

// Admin menu action — matches reactivateCompetencyEvidence()'s UI shape
// (30_SCRSuggestionEngine.js): WarmUpQueue is operational data, not a legal
// hold, so — like CompetencyEvidence and unlike SCRDecisionLog/
// ParentReportLog — it gets a real way back for a reopened case.
function reactivateWarmUpQueueArchival() {
  const ui = SpreadsheetApp.getUi();
  const cfg = getConfig_();

  const emailRes = ui.prompt(
    'Reactivate WarmUpQueue Rows',
    "Enter the student's email address to reactivate archived warm-up rows for.\n\n" +
    'This clears the archived status on every matching WarmUpQueue row.',
    ui.ButtonSet.OK_CANCEL
  );
  if (emailRes.getSelectedButton() !== ui.Button.OK) return;

  const email = emailRes.getResponseText().trim().toLowerCase();
  if (!email) { ui.alert('Email cannot be blank.'); return; }

  const confirm = ui.alert(
    'Reactivate warm-up rows for "' + email + '"?',
    "This will clear the archived status on all of this student's WarmUpQueue rows.\n\n" +
    'Are you sure?',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue || 'WarmUpQueue');
  if (!sheet) { ui.alert('⚠️ WarmUpQueue tab not found.'); return; }

  const C = WQ;
  const data = sheet.getDataRange().getValues();
  let cleared = 0;
  for (let i = 1; i < data.length; i++) {
    const rowEmail = String(data[i][2] || '').trim().toLowerCase(); // WQ.STUDENT_EMAIL
    if (rowEmail !== email) continue;
    if (String(data[i][C.ARCHIVE_STATUS] || '').trim() === '') continue;
    sheet.getRange(i + 1, C.ARCHIVE_STATUS + 1).setValue('');
    cleared++;
  }
  ui.alert('Reactivated ' + cleared + ' WarmUpQueue row(s) for ' + email + '.');
}

// -----------------------------------------------------------------------
// Chat alert — same shape as kos-personal's _sendChatAlert
// (5_Error_And_Utilities.gs): gracefully degrades to console.log if
// CAS_CHAT_WEBHOOK_URL isn't configured, never throws. A SEPARATE
// property from kos-personal's KOS_CHAT_WEBHOOK_URL — different Google
// account, different Chat space, per SMP-004.
// -----------------------------------------------------------------------
function _wdSendChatAlert_(message) {
  try {
    const url = PropertiesService.getScriptProperties().getProperty('CAS_CHAT_WEBHOOK_URL');
    if (!url) {
      console.log('[Watchdog:ChatAlert] No CAS_CHAT_WEBHOOK_URL configured — logging only: ' + message);
      return false;
    }
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ text: message }),
      muteHttpExceptions: true,
    });
    return true;
  } catch (e) {
    console.error('[Watchdog:ChatAlert] Failed to send: ' + e.message);
    return false;
  }
}

// =============================================================================
// SETUP NOTES
//
// 1. Time-driven trigger: run installQueueWatchdogTrigger() once
//    (runQueueWatchdog, every 10 minutes). Nothing else installs it; until
//    2026-10-12 the live Ledger had none, so the watchdog and the CAS
//    signal ran only when someone ran them from the editor.
// 2. Deploys in DRY RUN by default — see runQueueWatchdog's own header.
//    Watch at least one full cycle's Health tab / Chat alerts, then set
//    CAS_WATCHDOG_DRY_RUN = "false" as a Script Property to go live.
// 3. Optional: PropertiesService script property CAS_CHAT_WEBHOOK_URL,
//    a Google Chat incoming-webhook URL for this account's own Chat
//    space. Without it, alerts still happen — they just go to the
//    Apps Script execution log (console.error) instead of Chat.
// 4. A REAL GAP THIS FILE MAKES VISIBLE BUT CAN'T FIX ITSELF: Flow 1, as
//    configured per its build spec (docs/RUBRIC_EXTRACTION_FLOW.md; the
//    retired DEPLOYMENT_AND_FLOW_GUIDE.md before it), marks RubricQueue rows
//    COMPLETE unconditionally in its Step 4 — even when
//    CommitRubricDraftStep's own output was VALIDATION_FAILED and no
//    TeacherMatrix draft row was ever written. A teacher would see
//    "Complete" and never know the extraction actually failed silently.
//    That's a Studio flow-wiring fix, not something this script can
//    correct after the fact: add a native "Check if status =
//    VALIDATION_FAILED" branch before Step 4, and on that branch, write
//    "EXTRACTION_ERROR" to RubricQueue's Status column instead of
//    COMPLETE. EXTRACTION_ERROR is already in this file's
//    WD_TERMINAL_FAILED_STATUSES list, ready to be watched, the moment
//    the flow itself is fixed to write it.
// =============================================================================

const WD_TRIGGER_FN = 'runQueueWatchdog';

// Safe to re-run: a second copy would run every check twice.
// Through 64's lcInstallJob_ (2026-11-20, audit 1.1): into the Ledger cycle
// when it is installed, its own 10-minute trigger only when it isn't. True
// when something was added.
function installQueueWatchdogTrigger() {
  return lcInstallJob_(WD_TRIGGER_FN).changed;
}

function removeQueueWatchdogTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === WD_TRIGGER_FN) { ScriptApp.deleteTrigger(t); removed++; }
  });
  Logger.log('[Watchdog] Removed ' + removed + ' ' + WD_TRIGGER_FN + ' trigger(s).');
  return removed;
}

// -----------------------------------------------------------------------
// Warm-ups the watchdog marked INCOMPLETE before the stuck contract.
// Answered ones (an answer in response_text, no total score; 25 marks a
// blank warm-up INCOMPLETE with an empty answer and 0s) go back to
// PENDING_EVAL, so 41 sends them to Flow 4 and they are scored as answered
// on time. Never-delivered ones (no delivered_at, no word count: 25 always
// writes one) are counted, not changed: what they should become is the
// operator's call. They were never registered, so 80's points leave them
// out. Preview first; both log counts only (students touched, the most for
// one student), never who.
// -----------------------------------------------------------------------
function previewWatchdogIncompleteRepair() { return runRecorded_("previewWatchdogIncompleteRepair", previewWatchdogIncompleteRepairRecorded_, this, arguments); }
function previewWatchdogIncompleteRepairRecorded_() { return _wdRepairIncompletes_(false); }
function repairWatchdogIncompletes() { return _wdRepairIncompletes_(true); }

function _wdRepairIncompletes_(apply) {
  requireScriptOwner_();
  const sheet = SpreadsheetApp.openById(getConfig_().adminSsId).getSheetByName('WarmUpQueue');
  const out = { found: 0, restored: 0, neverDelivered: 0, students: 0, mostForOneStudent: 0, pendingPastDay: 0 };
  if (!sheet || sheet.getLastRow() < 2) return out;
  const tz = Session.getScriptTimeZone();
  const today = ymd_(new Date(), tz);
  const width = Math.min(sheet.getLastColumn(), WQ.DELIVERED_AT + 1);
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  const perStudent = {};
  data.forEach(function (r, i) {
    const status = String(r[WQ.STATUS]).trim();
    if (status === 'PENDING' || status === 'PENDING_BRIDGE') {
      const d = cellYmd_(r[WQ.LESSON_DATE], tz);
      if (d && d < today) out.pendingPastDay++;
      return;
    }
    if (status !== 'INCOMPLETE') return;
    const answer = String(r[WQ.RESPONSE_TEXT] || '').trim();
    if (!answer && String(r[WQ.WORD_COUNT]).trim() === '' && String(r[WQ.DELIVERED_AT] === undefined ? '' : r[WQ.DELIVERED_AT]).trim() === '') {
      out.neverDelivered++;
      const who = String(r[WQ.STUDENT_EMAIL] || '').trim().toLowerCase();
      perStudent[who] = (perStudent[who] || 0) + 1;
      return;
    }
    if (!answer || String(r[WQ.TOTAL_SCORE]).trim() !== '') return;
    out.found++;
    if (apply) { sheet.getRange(i + 2, WQ.STATUS + 1).setValue('PENDING_EVAL'); out.restored++; }
  });
  Object.keys(perStudent).forEach(function (k) {
    out.students++;
    out.mostForOneStudent = Math.max(out.mostForOneStudent, perStudent[k]);
  });
  Logger.log('[Watchdog] Answered warm-ups marked INCOMPLETE while waiting for Flow 4: ' + out.found +
    (apply ? '; ' + out.restored + ' put back to PENDING_EVAL for Flow 4.' : '. repairWatchdogIncompletes() puts them back.') +
    ' Never delivered and marked INCOMPLETE: ' + out.neverDelivered + ' across ' + out.students +
    ' student(s), at most ' + out.mostForOneStudent + ' for one student (' + out.mostForOneStudent * WUP_MAX +
    ' points they had no chance to earn toward the goal; none is in the points, which count delivered warm-ups only);' +
    ' left as they are. Still PENDING after their lesson day: ' + out.pendingPastDay + '.');
  return out;
}
