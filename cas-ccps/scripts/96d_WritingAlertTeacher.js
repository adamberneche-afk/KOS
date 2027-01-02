// =============================================================================
// FILE: 96d_WritingAlertTeacher.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The teacher's list of student writing that may mean someone is in danger (96): how many are waiting, the writing itself once opened, closing one, and sending a test alert.
//
// The page loads with a count only, since a dashboard is often on a
// projector: a name and the writing show when the teacher presses Read now,
// which also records that the alert was opened, so the backup person isn't
// told (96c). An alert stays in the list until the teacher closes it with one
// of three choices (WRITING_ALERT_OUTCOMES). What was done, and any detail,
// belongs in the school's own records: there is nowhere here to type it.
//
// THE TEST ALERT is a WritingAlerts row with no student in it. 96c sends its
// emails the way it sends a real alert's, marked TEST, so it proves the whole
// path from the dashboard to the inbox. It works with the check on or off.
//
// WHO CAN CALL: every function checks _isAuthorizedTeacher_() first and acts
// only on alerts addressed to this teacher.
// DATA BOUNDARY: a name and the writing go only to this teacher's page, on
// request. The log holds no student.
// =============================================================================

/** Teacher: how many alerts wait. Counts and a time, never a name. watch: whether the page should keep asking. */
function getWritingAlertCount() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    return _writingAlertCount_(_myOpenWritingAlerts_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg), cfg);
  } catch (e) {
    Logger.log("[S96] getWritingAlertCount failed: " + e.message);
    return { success: false, error: "The alerts about student writing could not be read." };
  }
}

/** Teacher: the open alerts with the student, the work and the writing. Records that each was opened. */
function openWritingAlerts() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const alerts = _myOpenWritingAlerts_(ss, cfg);
    const list = _writingAlertList_(ss, cfg, alerts);
    try {
      const sheet = ss.getSheetByName(WRITING_ALERTS_TAB), now = new Date();
      alerts.forEach(function (a) {
        if (!a.openedAt) sheet.getRange(a.rowNumber, WAL.OPENED_AT + 1).setValue(now);
      });
    } catch (e) { // the teacher still gets the writing; the second email goes out as if it weren't opened
      Logger.log("[S96] An alert's opening wasn't recorded: " + e.message);
    }
    return list;
  } catch (e) {
    Logger.log("[S96] openWritingAlerts failed: " + e.message);
    return { success: false, error: "The writing could not be opened. Try again; if it keeps failing, open the WritingAlerts tab of the Central Ledger." };
  }
}

/** Teacher: closes one alert. outcome: a WRITING_ALERT_OUTCOMES key. */
function closeWritingAlert(alertId, outcome) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  if (!Object.prototype.hasOwnProperty.call(WRITING_ALERT_OUTCOMES, String(outcome || ""))) {
    return { success: false, error: "Choose what you did first." };
  }
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const id = String(alertId || "").trim();
    const a = _myOpenWritingAlerts_(ss, cfg).filter(function (x) { return x.id === id; })[0];
    if (a) {
      const sheet = ss.getSheetByName(WRITING_ALERTS_TAB), now = new Date();
      sheet.getRange(a.rowNumber, WAL.CLOSED_AT + 1, 1, 2).setValues([[now, outcome]]);
      if (!a.openedAt) sheet.getRange(a.rowNumber, WAL.OPENED_AT + 1).setValue(now);
      sheet.getRange(a.rowNumber, WAL.STATUS + 1).setValue(WRITING_ALERT_CLOSED);
    }
    return Object.assign(_writingAlertList_(ss, cfg, _myOpenWritingAlerts_(ss, cfg)),
      { note: a ? "Closed: " + WRITING_ALERT_OUTCOMES[outcome].toLowerCase() + "." : "That one was already closed." });
  } catch (e) {
    Logger.log("[S96] closeWritingAlert failed: " + e.message);
    return { success: false, error: "It could not be closed. Try again." };
  }
}

/** Teacher: adds a test alert, which 96c emails like a real one. One at a time. */
function sendTestWritingAlert() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const open = _myOpenWritingAlerts_(ss, cfg).some(function (a) { return a.test; });
    if (!open) {
      writingAlertAppend_(ss, { kind: WRITING_ALERT_TEST, teacher: cfg.teacherEmail,
        answer: "This is a test. No student wrote it, and no one is in danger." }, new Date());
    }
    return Object.assign(_writingAlertCount_(_myOpenWritingAlerts_(ss, cfg), cfg),
      { note: open ? "A test alert is already waiting. Close it before you send another." : "Test sent. The email should arrive within about five minutes." });
  } catch (e) {
    Logger.log("[S96] sendTestWritingAlert failed: " + e.message);
    return { success: false, error: "The test could not be sent. Try again." };
  }
}

function _myOpenWritingAlerts_(ss, cfg) {
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  return writingAlerts_(ss).filter(function (a) { return a.open && teacher && a.teacher === teacher; });
}

function _writingAlertTime_(ms) {
  return ms ? Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), "EEE MMM d, h:mm a") : "";
}

function _writingAlertCount_(alerts, cfg) {
  const real = alerts.filter(function (a) { return !a.test; });
  return { success: true, count: real.length, tests: alerts.length - real.length,
    oldest: _writingAlertTime_((real[0] || alerts[0] || {}).foundAt), watch: writingCheckOn_(cfg) || alerts.length > 0 };
}

// The count, with what the opened list shows: [{ id, test, name, period, what,
// foundAt, answer, workUrl, workType, emails }].
function _writingAlertList_(ss, cfg, alerts) {
  const out = Object.assign(_writingAlertCount_(alerts, cfg), { alerts: [],
    outcomes: Object.keys(WRITING_ALERT_OUTCOMES).map(function (k) { return { key: k, label: WRITING_ALERT_OUTCOMES[k] }; }) });
  if (!alerts.length) return out;
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const rows = ledger && ledger.getLastRow() > 1 ? ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues() : [];
  const lessons = _tdLessonContext_(ss); // 07
  out.alerts = alerts.map(function (a) {
    const own = rows.filter(function (r) { return a.student && String(r[LEDGER.GOOGLE_ID]).trim().toLowerCase() === a.student; });
    const work = own.filter(function (r) { return String(r[LEDGER.CONFIG_ID]).trim() === a.ref; })[0];
    const who = work || own[own.length - 1] || [];
    const lesson = lessons.lessons[lessons.assignmentOf[a.ref]];
    const type = work ? workFileTypeOfUrl_(work[LEDGER.ADMIN_FILE_URL]) : "doc"; // a warm-up in a Doc has no row
    return { id: a.id, test: a.test, name: a.test ? "Test alert" : String(who[LEDGER.STUDENT_NAME] || "").trim() || a.student || "Student not known",
      period: String(who[LEDGER.PERIOD] || "").trim(),
      what: a.test ? "" : (WRITING_ALERT_KINDS[a.kind] || "Writing") + (work ? ": " + ((lesson && lesson.name) || String(work[LEDGER.COURSE_NAME] || "").trim() || a.ref) : ""),
      foundAt: _writingAlertTime_(a.foundAt), answer: a.answer, workUrl: a.fileId ? workFileUrl_(a.fileId, type) || "" : "", workType: type,
      emails: "Email to you: " + (_writingAlertTime_(a.firstEmailAt) || "not sent yet") +
        (a.secondEmailAt ? ". Second email: " + _writingAlertTime_(a.secondEmailAt) : "") + "." };
  });
  return out;
}

// The panel's markup and script (96e_WritingAlertPanel.html), for 07's page.
// checkOn: a count that couldn't be read is said only while the check is on.
function writingAlertPanelHtml_(cfg) {
  return renderPageTemplate_("96e_WritingAlertPanel", { checkOn: writingCheckOn_(cfg || {}) });
}

// More ▾'s item, beside "View as a student".
function writingTestMenuItemHtml_() {
  return '<button id="writing-test-btn" type="button" role="menuitem" tabindex="-1" onclick="sendTestAlert()"><span aria-hidden="true">🔔</span> Send a test alert</button>';
}
