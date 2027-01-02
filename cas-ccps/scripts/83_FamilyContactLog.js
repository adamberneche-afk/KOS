// =============================================================================
// FILE: 83_FamilyContactLog.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The family contact log on a student's page: the teacher records each contact with a family (when, how, with whom, a note), in the Ledger's FamilyContactLog tab.
//
// One row per contact. The guardian is free text the teacher types ("mother",
// "Ms. Rivera"), never taken from a roster, and no address or number is
// asked for. The tab is an education record: 57 keeps it as a RECORD, like
// ParentReportLog. The Family Mail Sentinel (another project) will read the
// tab by the Ledger's ID; it can't call this file. The panel's markup and
// script are 83b_FamilyContactPanel.html, placed by 07's buildDashboardHtml_.
//
// WHO CAN CALL: both entry points check _isAuthorizedTeacher_() first, and
// take only this teacher's students this school year (07's
// _tdStudentCourses_). A teacher reads only the contacts they logged.
// =============================================================================

const FAMILY_CONTACT_LOG_TAB = "FamilyContactLog";
const FCL_HEADERS = ["ContactId", "LoggedAt", "ContactDate", "StudentEmail", "How", "Guardian", "Note", "TeacherEmail"];
const FCL = { CONTACT_ID: 0, LOGGED_AT: 1, CONTACT_DATE: 2, STUDENT_EMAIL: 3, HOW: 4, GUARDIAN: 5, NOTE: 6, TEACHER_EMAIL: 7 };
const FCL_HOW = ["Phone call", "Email", "In person", "Video call", "Text message", "Letter or note home", "Other"];
const FCL_NOTE_MAX = 2000;
const FCL_GUARDIAN_MAX = 120;
const FCL_LIST_MAX = 50;
const FCL_PAST_DAYS_MAX = 366; // a contact logged later than this is a typo

// "yyyy-MM-dd" from the page's date box, as a local Date, or null.
function _fclDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

// What's wrong with a contact as typed, or "".
function _fclProblem_(c, now) {
  const when = _fclDate_(c.date);
  if (!when) return "Choose the date of the contact.";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (when > today) return "The date is in the future.";
  if ((today - when) / 86400000 > FCL_PAST_DAYS_MAX) return "The date is more than a year ago.";
  if (FCL_HOW.indexOf(c.how) === -1) return "Choose how you made contact.";
  if (!String(c.note || "").trim()) return "Write a short note on what was said.";
  if (String(c.note).length > FCL_NOTE_MAX) return "The note is over " + FCL_NOTE_MAX + " characters.";
  if (String(c.guardian || "").length > FCL_GUARDIAN_MAX) return "Who you spoke with is over " + FCL_GUARDIAN_MAX + " characters.";
  return "";
}

// { success, how: [...], contacts: [{ date, how, guardian, note, loggedAt }] }:
// this teacher's contacts with this student's family, newest first.
function getFamilyContacts(studentEmail) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const email = String(studentEmail || "").trim().toLowerCase();
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    if (!_tdStudentCourses_(ss, cfg)[email]) return { success: false, error: "Not one of your students this year." };
    return { success: true, how: FCL_HOW, contacts: _fclContactsFor_(ss, cfg, email) };
  } catch (e) {
    Logger.log("[S83] getFamilyContacts failed: " + e.message);
    return { success: false, error: "The contact log could not be read." };
  }
}

function _fclContactsFor_(ss, cfg, email) {
  const sheet = ss.getSheetByName(FAMILY_CONTACT_LOG_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const tz = Session.getScriptTimeZone();
  const fmt = function (d, p) { return d instanceof Date ? Utilities.formatDate(d, tz, p) : ""; };
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, FCL_HEADERS.length).getValues()
    .filter(function (r) {
      return String(r[FCL.STUDENT_EMAIL] || "").trim().toLowerCase() === email &&
        String(r[FCL.TEACHER_EMAIL] || "").trim().toLowerCase() === teacher;
    })
    .sort(function (a, b) {
      return (b[FCL.CONTACT_DATE] - a[FCL.CONTACT_DATE]) || (b[FCL.LOGGED_AT] - a[FCL.LOGGED_AT]);
    })
    .slice(0, FCL_LIST_MAX)
    .map(function (r) {
      return { date: fmt(r[FCL.CONTACT_DATE], "MMM d, yyyy"), how: String(r[FCL.HOW] || ""),
        guardian: String(r[FCL.GUARDIAN] || ""), note: String(r[FCL.NOTE] || ""),
        loggedAt: fmt(r[FCL.LOGGED_AT], "MMM d, h:mm a") };
    });
}

// contact: { date: "yyyy-MM-dd", how, guardian, note }. Appends one row and
// returns the student's contacts as getFamilyContacts does.
function logFamilyContact(studentEmail, contact) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const email = String(studentEmail || "").trim().toLowerCase();
  const c = contact || {};
  const now = new Date();
  const problem = _fclProblem_(c, now);
  if (problem) return { success: false, error: problem };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    if (!_tdStudentCourses_(ss, cfg)[email]) return { success: false, error: "Not one of your students this year." };
    const sheet = ensureTab_(ss, FAMILY_CONTACT_LOG_TAB, FCL_HEADERS);
    sheet.appendRow([Utilities.getUuid(), now, _fclDate_(c.date), email, c.how,
      sheetSafeText_(String(c.guardian || "").trim()), sheetSafeText_(String(c.note).trim()), String(cfg.teacherEmail || "").trim().toLowerCase()]);
    Logger.log("[S83] A family contact was logged.");
    return { success: true, how: FCL_HOW, contacts: _fclContactsFor_(ss, cfg, email) };
  } catch (e) {
    Logger.log("[S83] logFamilyContact failed: " + e.message);
    return { success: false, error: "The contact could not be saved. Try again." };
  } finally {
    lock.releaseLock();
  }
}

// The panel's markup and script (83b_FamilyContactPanel.html), for 07's page.
function familyContactPanelHtml_() {
  return renderPageTemplate_("83b_FamilyContactPanel", {});
}
