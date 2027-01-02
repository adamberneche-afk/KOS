// =============================================================================
// FILE: 86b_AfternoonNotice.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: runAfternoonNotice, daily at about 3:45 p.m. (installAfternoonNoticeTrigger()); nothing on a day that isn't a school day.
//
// PURPOSE: The day's scheduled notice: Flow 2's checks, today's warm-ups, the Ledger's trigger time and any open system problem, in one email. Then, in the operator's own copy, the end-of-day checks.
//
// The second of the two scheduled notices (the first is 86's morning
// check). A problem with the system waits for one of them and never
// interrupts (the operator, 12-06): the loud channel is for a student who
// may be in danger only (60's safety push). Sent through 86's casNotice_:
// one email to the teacher.
//
// The end-of-day checks (AN_DAILY_CHECKS) need a school day behind them, so
// they run after the notice. Each is a recorded report (00r): its numbers go
// to the month's run results Doc, not to the email. A teacher's install
// doesn't run them; nobody reads them there.
//
// DATA BOUNDARY: counts only: no student, course name, queue ID or file.
// =============================================================================
const AN_TRIGGER_FN = "runAfternoonNotice";
const AN_HOUR = 15, AN_MINUTE = 45;
const AN_TITLE = "CAS afternoon notice";
const AN_LOG = { AT: 0, RESULT: 4 }; // EvaluationLog (37's EVAL_LOG_HEADERS)

// The last also writes the Measures tabs, so it goes last if time runs out.
const AN_DAILY_CHECKS = ["reportWarmUpTiming", "reportWarmUpSetAsides", "reportWarmUpReadingLevel", "reportTurnInAnswers", "reportEvaluationHealth"];
const AN_CHECKS_BUDGET_MS = 3.5 * 60 * 1000; // no check starts after this

function runAfternoonNotice() {
  const now = new Date();
  if (!isSchoolDay_(localYmd_(now))) return null;
  const lines = afternoonNotice_(now);
  const label = Utilities.formatDate(now, Session.getScriptTimeZone(), "EEE MM-dd");
  casNotice_(AN_TITLE, label, label + ": " + lines.join(" "));
  if (!afterUpdateRelease_()) endOfDayChecks_(now); // 35d: a teacher's install has a release
  return lines;
}

// { ran, failed, left }, by name. One that fails doesn't stop the rest.
function endOfDayChecks_(started) {
  const out = { ran: [], failed: [], left: [] };
  AN_DAILY_CHECKS.forEach(function (name) {
    if (Date.now() - started.getTime() > AN_CHECKS_BUDGET_MS) { out.left.push(name); return; }
    try {
      globalThis[name]();
      out.ran.push(name);
    } catch (e) {
      out.failed.push(name);
      Logger.log("[S86b] " + name + " failed: " + e.message);
    }
  });
  Logger.log("[S86b] End-of-day checks: " + out.ran.length + " run" + (out.failed.length ? ", " + out.failed.length + " failed" : "") +
    (out.left.length ? "; no time for " + out.left.join(", ") : "") + ".");
  return out;
}

// The notice's lines, each its own part so one unreadable part doesn't stop the rest.
function afternoonNotice_(now) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const day = localYmd_(now);
  const part = function (label, fn) {
    try { return fn(); } catch (e) { return label + ": unavailable (" + e.message + ")."; }
  };
  return [
    part("Flow 2", function () { return _anFlow2Line_(ss, day); }),
    part("Warm-ups", function () { return _anWarmUpLine_(ss, cfg, day); }),
    part("Ledger", function () { return _anLedgerLine_(now); }),
    part("System", function () {
      const n = overnightHealth_(now).problems.length;
      return n ? "System: " + n + " open problem" + (n === 1 ? "" : "s") + " (KOS_CAS_SIGNAL lists them)." : "System: no open problem.";
    }),
  ];
}

// Today's Flow 2 checks: those that returned a result, and those that failed.
function _anFlow2Line_(ss, day) {
  const log = ss.getSheetByName(TABS.evaluationLog);
  let checks = 0, failed = 0;
  if (log && log.getLastRow() > 1) {
    log.getRange(2, 1, log.getLastRow() - 1, AN_LOG.RESULT + 1).getValues().forEach(function (r) {
      const at = sheetTimestampMs_(r[AN_LOG.AT]);
      if (isNaN(at) || localYmd_(new Date(at)) !== day) return;
      checks++;
      if (/^ERROR/.test(String(r[AN_LOG.RESULT] || "").trim())) failed++;
    });
  }
  return checks ? "Flow 2 today: " + checks + " check" + (checks === 1 ? "" : "s") + ", " + failed + " failed."
    : "Flow 2 today: no checks.";
}

// Today's warm-ups: delivered, and answered of those.
function _anWarmUpLine_(ss, cfg, day) {
  const wq = ss.getSheetByName(cfg.tabs.warmUpQueue);
  let delivered = 0, answered = 0;
  if (wq && wq.getLastRow() > 1) {
    wq.getRange(2, 1, wq.getLastRow() - 1, WQ.ANSWERED_AT + 1).getValues().forEach(function (r) {
      if (wfbNormalizeDateIso_(r[WQ.LESSON_DATE]) !== day || !String(r[WQ.DELIVERED_AT] || "").trim()) return;
      delivered++;
      if (String(r[WQ.ANSWERED_AT] || "").trim()) answered++;
    });
  }
  return delivered ? "Warm-ups today: " + answered + " of " + delivered + " answered." : "Warm-ups today: none delivered.";
}

// The Ledger's trigger time today and its school-day projection (64).
function _anLedgerLine_(now) {
  const props = PropertiesService.getScriptProperties();
  const timing = lcTimingState_(props);
  const c = timing[LC_TIMING_CYCLE];
  const used = c && c.day === lcDayKey_(now.getTime())
    ? Math.round((Number(c.total) || 0) / 60000) + " min of trigger time today" : "no cycle timed today";
  const p = lcProjection_(props, timing);
  return "Ledger: " + used + "; a school day projects to " + Math.round(p.schoolHours / (LC_DAILY_TRIGGER_MINUTES / 60) * 100) +
    "% of Google's daily limit.";
}

function installAfternoonNoticeTrigger() {
  requireScriptOwner_();
  const have = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === AN_TRIGGER_FN; });
  if (!have) ScriptApp.newTrigger(AN_TRIGGER_FN).timeBased().atHour(AN_HOUR).nearMinute(AN_MINUTE).everyDays(1).create();
  Logger.log(have ? "The afternoon notice's trigger was already installed." : "Installed: the afternoon notice at about 3:45 p.m.");
  return !have;
}
