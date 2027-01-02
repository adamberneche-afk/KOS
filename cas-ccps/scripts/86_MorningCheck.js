// =============================================================================
// FILE: 86_MorningCheck.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: runMorningCheck, daily at about 6:15 a.m. (installMorningCheckTrigger()); it does nothing on a day that isn't a school day.
//           86b's 3:45 notice uses casNotice_ below.
//
// PURPOSE: The last chance before class. On a school day it makes today's agenda slide if the 9 p.m. rollout didn't, builds today's warm-ups if the 3:30 run missed any, gives every warm-up still waiting on Studio the teacher's anchor question, and sends the morning's scheduled notice.
//
// WHAT IT DOES, IN ORDER
//   1. The agenda (67): today's slide is in AgendaDecks, or today is not a
//      class day for any course, or makeAgendaDeck_ makes it now. Whatever
//      the rollout's mode, since the slide is the teacher's, not students'.
//   2. Today's warm-ups (24, 41), with Module 2 on: buildWarmUpQueuesFor_
//      for today (a lesson and student already queued is skipped, so after a
//      good night it adds nothing), then every row for today still PENDING
//      gets the teacher's anchor through 41's own delivery, recorded as an
//      ANCHOR_FALLBACK return so 34c counts it. A Studio answer that arrives
//      later finds the row DELIVERED and is set aside as a duplicate.
//   3. The signal writer (34b): its last write over an hour old (or none) is
//      a line too, since a stopped writer also stops the overnight email.
//      A lesson set to start on a day without school (92) is a line.
//      Students on the Talk to list (91) are a line: how many, and how old
//      the oldest request is, so it is in front of the teacher before class.
//      A flow paused on purpose (00k's FLOW_<n>_PAUSED) is a line, and so
//      is a switch set to a value that doesn't pause. Student writing that may
//      mean danger and is still open (96c) comes before all of them.
//   4. The notice: every school day, one email to the teacher (Google's
//      own mail, nothing outside the domain): what 1–3 did, or "all clear",
//      and the overnight check's count (34c). The run is stamped in
//      CAS_MORNING_CHECK_LAST.
//
// SCHEDULED, NEVER URGENT (the operator, 12-06): a problem with the system
// waits for a scheduled notice (this one, or 86b's at 3:45) and never
// interrupts. The loud channel is for a student who may be in danger only:
// the Family Mail Sentinel's email (60d) and the student-writing alert's (96c).
//
// DATA BOUNDARY: the email carries dates and counts only: no student,
// course name, queue ID or file. It goes to the teacher's own address.
// =============================================================================

const MC_TRIGGER_FN = "runMorningCheck";
const MC_HOUR = 6, MC_MINUTE = 15;
const MC_LAST_KEY = "CAS_MORNING_CHECK_LAST";
const MC_ALERT_TITLE = "CAS morning notice";
const MC_NO_RETURN_REASON = "no warm-up from Studio by the 6:15 morning check";
// Each anchor makes a doc; the rest are left for 41's own fallback, and said.
const MC_TIME_BUDGET_MS = 4 * 60 * 1000;

function runMorningCheck() {
  const now = new Date();
  // Weekends, days off and the summer (00's isSchoolDay_, with SCHOOL_YEAR_DAYS).
  if (!isSchoolDay_(localYmd_(now))) return null;
  const result = morningCheck_(now);
  PropertiesService.getScriptProperties().setProperty(MC_LAST_KEY, JSON.stringify({
    at: now.toISOString(), lines: result.lines,
  }));
  morningCheckAlert_(result, _mcOvernightLine_(now));
  return result;
}

// { day, agenda, warmUps, lines }: lines are what the alert says, empty
// when nothing was missing.
function morningCheck_(now) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const day = localYmd_(now);
  let lines = [];
  try {
    lines = writingAlertLines_(ss, cfg, now); // 96c
  } catch (e) {
    lines.push("The alerts about student writing couldn't be read (" + e.message + "): open your Teacher Dashboard.");
  }

  let agenda;
  try {
    agenda = _mcAgenda_(ss, cfg, day);
  } catch (e) {
    agenda = { status: "failed", error: e.message };
  }
  if (agenda.status === "made") lines.push("Today's agenda was missing: made it.");
  if (agenda.status === "failed") lines.push("Today's agenda is missing and couldn't be made (" + agenda.error +
    "). Make it from 📅 Lessons › Today's agenda.");

  // A lesson date that can't be true (92). It warns; the rollout goes on.
  try {
    const dates = lessonDateLine_(ss, day);
    if (dates) lines.push(dates);
  } catch (e) {
    lines.push("The lesson dates couldn't be checked (" + e.message + ").");
  }

  let warmUps = { built: 0, anchored: 0, left: 0 };
  if (PropertiesService.getScriptProperties().getProperty("M2_ENABLED") === "true") {
    try {
      warmUps = _mcWarmUps_(ss, cfg, now, day);
    } catch (e) {
      warmUps.error = e.message;
    }
    if (warmUps.built) lines.push(warmUps.built + " of today's warm-ups weren't built at 3:30: built now.");
    if (warmUps.anchored) lines.push(warmUps.anchored + " warm-ups had no answer from Studio" +
      (flowPaused_(3) ? " (Flow 3 is paused)" : "") + ": your anchor question went out.");
    if (warmUps.left) lines.push(warmUps.left + " warm-ups still have nothing (no anchor in the lesson, or no time left). " +
      "Check today's lesson context.");
    if (warmUps.error) lines.push("The warm-up check failed (" + warmUps.error + ").");
  }
  // The signal writer's heartbeat (5.17): 34b runs every 10 minutes and
  // sends the overnight email itself, so only a check on another trigger
  // can say it stopped.
  const signal = _mcSignalLine_(PropertiesService.getScriptProperties().getProperty(CAS_SIGNAL_WRITTEN_KEY), now);
  if (signal) lines.push(signal);
  // The steps after an update (35d), or in the operator's own copy after a push (35e): what is stuck.
  const pushed = afterUpdateRelease_() ? afterUpdateLine_(now) : ownPushLine_(now);
  if (pushed) lines.push(pushed);
  // The flows paused on purpose, and a switch set to a value that doesn't pause (00k).
  flowPauseLines_().forEach(function (l) { lines.push(l); });
  // Students waiting to talk with the teacher about their feedback (91).
  try {
    const talk = talkOpenSummary_(ss, now);
    if (talk.open) lines.push(talk.open + (talk.open === 1 ? " student is" : " students are") +
      " on your Talk to list (Teacher Dashboard)" + (talk.oldestDays >= 2 ? ", the oldest " + talk.oldestDays + " days" : "") + ".");
  } catch (e) {
    lines.push("The Talk to list couldn't be read (" + e.message + ").");
  }
  return { day: day, agenda: agenda, warmUps: warmUps, lines: lines };
}

// A line when the CAS signal's last write is missing, unreadable or older
// than MC_SIGNAL_STALE_MS; "" when it is fresh.
const MC_SIGNAL_STALE_MS = 60 * 60 * 1000;
function _mcSignalLine_(writtenAt, now) {
  const at = new Date(writtenAt || "").getTime();
  if (isNaN(at)) return "The CAS signal has no recorded write: the queue watchdog (and its overnight email) may not be running.";
  if (now.getTime() - at <= MC_SIGNAL_STALE_MS) return "";
  return "The CAS signal hasn't been written for " + Math.round((now.getTime() - at) / 60000) +
    " minutes: the queue watchdog, the Ledger cycle or the daily trigger time stopped it, and with it the overnight email.";
}

// { status: "none" (made already, or not a class day) | "made" | "failed", error }.
function _mcAgenda_(ss, cfg, day) {
  if (!agendaMissingDay_(ss, cfg, day, 1)) return { status: "none" };
  const res = makeAgendaDeck_("", day);
  return res.success ? { status: "made" } : { status: "failed", error: res.error };
}

// { built, anchored, left }: rows queued now, anchors delivered, rows for
// today still without a warm-up.
function _mcWarmUps_(ss, cfg, now, day) {
  const p = day.split("-").map(Number);
  const built = buildWarmUpQueuesFor_(new Date(p[0], p[1] - 1, p[2]), { morning: true }) || 0;
  const wqSheet = ss.getSheetByName(cfg.tabs.warmUpQueue);
  const out = { built: built, anchored: 0, left: 0 };
  if (!wqSheet || wqSheet.getLastRow() < 2) return out;
  const lock = LockService.getDocumentLock(); // the harvest's lock (41)
  if (!lock.tryLock(60000)) throw new Error("the warm-up harvest held the lock for a minute");
  try {
    const ret = wfbTab_(ss, TABS.warmUpFlowReturn, WFB_RETURN_HEADERS);
    const data = wqSheet.getRange(2, 1, wqSheet.getLastRow() - 1, WQ_BASE_WIDTH).getValues();
    const deadline = Date.now() + MC_TIME_BUDGET_MS;
    data.forEach(function (row, i) {
      const id = String(row[WQ.QUEUE_ID]).trim();
      if (!id || id.indexOf(WFB_CANARY_PREFIX) === 0) return;
      if (String(row[WQ.STATUS]).trim() !== "PENDING" || wfbNormalizeDateIso_(row[WQ.LESSON_DATE]) !== day) return;
      if (Date.now() > deadline) { out.left++; return; }
      const res = wfbApplyFlow3_(wqSheet, { sheetRow: i + 2, row: row }, id, "", MC_NO_RETURN_REASON);
      if (!res.ok) { out.left++; return; }
      if (res.duplicate) return;
      ret.appendRow([now, 3, id, "", "HARVESTED", 0, WFB_ANCHOR_FALLBACK + ": " + MC_NO_RETURN_REASON]);
      wfbConsumeInputRow_(ss, 3, id);
      out.anchored++;
    });
  } finally {
    lock.releaseLock();
  }
  return out;
}

// The morning notice: what the check did, or all clear, then the overnight line.
function morningCheckAlert_(result, overnight) {
  const tz = Session.getScriptTimeZone();
  const p = result.day.split("-").map(Number);
  const label = Utilities.formatDate(new Date(p[0], p[1] - 1, p[2]), tz, "EEE MM-dd");
  const text = label + ": " + (result.lines.length ? result.lines.join(" ") : "All clear this morning.") +
    (overnight ? " " + overnight : "");
  return casNotice_(MC_ALERT_TITLE, label, text);
}

// The overnight check's count (34c), for the morning notice; "" if it can't run.
function _mcOvernightLine_(now) {
  try {
    const n = overnightHealth_(now).problems.length;
    return n ? "Overnight check: " + n + " problem" + (n === 1 ? "" : "s") + " (the 5 a.m. email and KOS_CAS_SIGNAL list them)."
      : "Overnight check: all clear.";
  } catch (e) {
    return "Overnight check: unavailable (" + e.message + ").";
  }
}

// A scheduled notice: one email to the teacher (the admin address when one
// is set). Returns { ok } or { ok:false, error }.
function casNotice_(title, label, text) {
  const cfg = getConfig_();
  const to = cfg.adminNotifyEmail || cfg.teacherEmail;
  if (!to) {
    Logger.log("[S86] " + title + " not sent: no TEACHER_EMAIL or ADMIN_NOTIFY_EMAIL.");
    return { ok: false, error: "no recipient" };
  }
  MailApp.sendEmail(casMail_(to, title + " — " + label, text));
  return { ok: true };
}

function installMorningCheckTrigger() {
  requireScriptOwner_();
  const have = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === MC_TRIGGER_FN; });
  if (!have) {
    ScriptApp.newTrigger(MC_TRIGGER_FN).timeBased().atHour(MC_HOUR).nearMinute(MC_MINUTE).everyDays(1).create();
  }
  Logger.log(have ? "The morning check's trigger was already installed." : "Installed: the morning check at about 6:15 a.m.");
  return !have;
}
