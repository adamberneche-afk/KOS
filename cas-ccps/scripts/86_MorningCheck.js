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
//   4. The notice: every school day, one push through ntfy at normal
//      priority (its own topic, Script Property CAS_ALERT_NTFY_TOPIC, from
//      makeCasAlertTopic()) and the same text by email: what 1–3 did, or
//      "all clear", and the overnight check's count (34c). The run is
//      stamped in CAS_MORNING_CHECK_LAST.
//
// SCHEDULED, NEVER URGENT (the operator, 12-06): a problem with the system
// waits for a scheduled notice (this one, or 86b's at 3:45) and never
// interrupts. The loud channel is for a student who may be in danger only:
// the Family Mail Sentinel's safety push (60), on its own topic.
//
// DATA BOUNDARY: the push and the email carry dates and counts only: no
// student, course name, queue ID or file. ntfy is a public service, so the
// topic is a random name, and nothing in a push could identify anyone.
// =============================================================================

const MC_TRIGGER_FN = "runMorningCheck";
const MC_HOUR = 6, MC_MINUTE = 15;
const MC_LAST_KEY = "CAS_MORNING_CHECK_LAST";
const MC_TOPIC_KEY = "CAS_ALERT_NTFY_TOPIC";
const MC_NTFY_SERVER = "https://ntfy.sh";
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
  const lines = [];

  let agenda;
  try {
    agenda = _mcAgenda_(ss, cfg, day);
  } catch (e) {
    agenda = { status: "failed", error: e.message };
  }
  if (agenda.status === "made") lines.push("Today's agenda was missing: made it.");
  if (agenda.status === "failed") lines.push("Today's agenda is missing and couldn't be made (" + agenda.error +
    "). Make it from 📅 Lessons › Today's agenda.");

  let warmUps = { built: 0, anchored: 0, left: 0 };
  if (PropertiesService.getScriptProperties().getProperty("M2_ENABLED") === "true") {
    try {
      warmUps = _mcWarmUps_(ss, cfg, now, day);
    } catch (e) {
      warmUps.error = e.message;
    }
    if (warmUps.built) lines.push(warmUps.built + " of today's warm-ups weren't built at 3:30: built now.");
    if (warmUps.anchored) lines.push(warmUps.anchored + " warm-ups had no answer from Studio: your anchor question went out.");
    if (warmUps.left) lines.push(warmUps.left + " warm-ups still have nothing (no anchor in the lesson, or no time left). " +
      "Check today's lesson context.");
    if (warmUps.error) lines.push("The warm-up check failed (" + warmUps.error + ").");
  }
  // The signal writer's heartbeat (5.17): 34b runs every 10 minutes and
  // sends the overnight email itself, so only a check on another trigger
  // can say it stopped.
  const signal = _mcSignalLine_(PropertiesService.getScriptProperties().getProperty(CAS_SIGNAL_WRITTEN_KEY), now);
  if (signal) lines.push(signal);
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

// A scheduled notice: one push at normal priority, and the same text by
// email (the record, and the way through when the push fails).
function casNotice_(title, label, text) {
  const topic = PropertiesService.getScriptProperties().getProperty(MC_TOPIC_KEY);
  const pushed = topic ? casAlertPush_(topic, text, title) : { ok: false, error: "no " + MC_TOPIC_KEY };
  const cfg = getConfig_();
  const to = cfg.adminNotifyEmail || cfg.teacherEmail;
  if (to) {
    MailApp.sendEmail(casMail_(to, title + " — " + label, text + (pushed.ok ? "" :
      "\n\n(The phone push didn't go: " + pushed.error + ". Run makeCasAlertTopic() for pushes.)")));
  }
  return pushed;
}

// One POST to ntfy. Returns { ok } or { ok:false, error }.
function casAlertPush_(topic, text, title) {
  try {
    const res = UrlFetchApp.fetch(MC_NTFY_SERVER + "/" + encodeURIComponent(topic), {
      method: "post", payload: text, muteHttpExceptions: true,
      headers: { Title: title || MC_ALERT_TITLE, Priority: "default", Tags: "school" },
    });
    const code = res.getResponseCode();
    return code >= 200 && code < 300 ? { ok: true } : { ok: false, error: "ntfy answered " + code };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Run once: a random topic for this deployment's pushes. Won't replace one.
function makeCasAlertTopic() {
  requireScriptOwner_();
  const props = PropertiesService.getScriptProperties();
  let topic = props.getProperty(MC_TOPIC_KEY);
  if (!topic) {
    topic = "kos-cas-" + Utilities.getUuid().replace(/-/g, "").slice(0, 20);
    props.setProperty(MC_TOPIC_KEY, topic);
  }
  Logger.log("In the ntfy app: + → Subscribe to topic → " + topic + " (server ntfy.sh). Then run sendCasAlertTest().");
  return topic;
}

function sendCasAlertTest() {
  requireScriptOwner_();
  const topic = PropertiesService.getScriptProperties().getProperty(MC_TOPIC_KEY);
  if (!topic) throw new Error("Run makeCasAlertTopic() first and subscribe to its topic in the ntfy app.");
  const res = casAlertPush_(topic, "A test from the Central Ledger: the morning check's pushes reach this phone.");
  Logger.log(res.ok ? "Sent." : "Not sent: " + res.error);
  return res;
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
