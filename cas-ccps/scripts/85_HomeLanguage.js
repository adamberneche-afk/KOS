// =============================================================================
// FILE: 85_HomeLanguage.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: A student's home language on their page, and a machine-translated copy of this week's parent report in it, behind a switch.
//
// THE SWITCH: HOME_LANGUAGE in ⚙ Settings (07's TD_SETTINGS; a _CONFIG row,
// per course like the other switches), off unless the operator turns it on.
// Off, nothing here shows or runs: the field is hidden and no translation is
// made. A student's language is used only while the switch is on for one of
// their courses.
//
// THE ENGLISH REPORT NEVER READS THIS. 36 builds every report in English as
// before; the translated copy is made only when the teacher asks for it on
// the student's page, from the same English text the card shows, by Google
// Translate (LanguageApp). It is labeled, in English and in the language, as
// a machine translation the teacher has not checked (the operator's decision,
// 2026-11-30: 36's header records the exception to its rule). Copying it is
// logged like the English copy, so ParentReportLog holds what was sent.
//
// THE FIELD: one row per student in the Ledger's StudentHomeLanguage tab
// (student, language code, when, by whom); a blank language clears it. A home
// language can imply English-learner status, so it stays in the Ledger, is
// shown only to the student's teacher, and is never sent to Claude, the RTP or
// a Studio flow. 57 keeps the tab as a RECORD. The panel's markup and script
// are 85b_HomeLanguagePanel.html, placed by 07's buildDashboardHtml_.
//
// WHO CAN CALL: every entry point checks _isAuthorizedTeacher_() first and
// takes only this teacher's students this school year (07's _tdStudentCourses_).
// =============================================================================

const HOME_LANGUAGE_TAB = "StudentHomeLanguage";
const HL_HEADERS = ["StudentEmail", "Language", "SetAt", "TeacherEmail"];
const HL = { STUDENT_EMAIL: 0, LANGUAGE: 1, SET_AT: 2, TEACHER_EMAIL: 3 };
const HL_SWITCH = "HOME_LANGUAGE";
// Google Translate's codes. The languages most spoken at home in the district after English.
const HL_LANGUAGES = [
  { code: "es", name: "Spanish" }, { code: "ar", name: "Arabic" }, { code: "zh-CN", name: "Chinese (Simplified)" },
  { code: "vi", name: "Vietnamese" }, { code: "ko", name: "Korean" }, { code: "fr", name: "French" },
  { code: "pt", name: "Portuguese" }, { code: "ur", name: "Urdu" }, { code: "am", name: "Amharic" },
  { code: "tl", name: "Tagalog" }, { code: "ps", name: "Pashto" }, { code: "hi", name: "Hindi" },
];
const HL_LABEL = "Machine translation (Google Translate) of your child's weekly report. " +
  "It has not been checked by the teacher; the English report is the official one.";

function _hlLanguage_(code) {
  return HL_LANGUAGES.filter(function (l) { return l.code === code; })[0] || null;
}

// Whether the switch is on for any of the student's courses.
function _hlOn_(courses) {
  return (courses || []).some(function (code) { return pivotFlagFor_(HL_SWITCH, code); });
}

function _hlRowOf_(ss, email) {
  const sheet = ss.getSheetByName(HOME_LANGUAGE_TAB);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HL_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][HL.STUDENT_EMAIL]).trim().toLowerCase() === email) return { sheetRow: i + 2, row: rows[i] };
  }
  return null;
}

// { ss, email, courses } for one of this teacher's students, or { error }.
function _hlStudent_(cfg, studentEmail) {
  if (!_isAuthorizedTeacher_(cfg)) return { error: "Not authorized." };
  const email = String(studentEmail || "").trim().toLowerCase();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const courses = _tdStudentCourses_(ss, cfg)[email];
  if (!courses) return { error: "Not one of your students this year." };
  return { ss: ss, email: email, courses: courses };
}

function _hlState_(s) {
  if (!_hlOn_(s.courses)) return { success: true, enabled: false };
  const found = _hlRowOf_(s.ss, s.email);
  const lang = found ? _hlLanguage_(String(found.row[HL.LANGUAGE]).trim()) : null;
  return { success: true, enabled: true, languages: HL_LANGUAGES, language: lang ? lang.code : "", languageName: lang ? lang.name : "" };
}

// { success, enabled } and, when on, { languages, language, languageName }.
function getStudentHomeLanguage(studentEmail) {
  const cfg = getConfig_();
  try {
    const s = _hlStudent_(cfg, studentEmail);
    return s.error ? { success: false, error: s.error } : _hlState_(s);
  } catch (e) {
    Logger.log("[S85] getStudentHomeLanguage failed: " + e.message);
    return { success: false, error: "The home language could not be read." };
  }
}

// code: one of HL_LANGUAGES' codes, or "" to clear. Refused while the switch is off.
function setStudentHomeLanguage(studentEmail, code) {
  const cfg = getConfig_();
  const want = String(code || "").trim();
  if (want && !_hlLanguage_(want)) return { success: false, error: "Choose a language from the list." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const s = _hlStudent_(cfg, studentEmail);
    if (s.error) return { success: false, error: s.error };
    if (!_hlOn_(s.courses)) return { success: false, error: "Home language is turned off in ⚙ Settings." };
    const sheet = ensureTab_(s.ss, HOME_LANGUAGE_TAB, HL_HEADERS);
    const row = [s.email, want, new Date(), String(cfg.teacherEmail || "").trim().toLowerCase()];
    const found = _hlRowOf_(s.ss, s.email);
    if (found) sheet.getRange(found.sheetRow, 1, 1, HL_HEADERS.length).setValues([row]);
    else sheet.appendRow(row);
    Logger.log("[S85] A student's home language was " + (want ? "set." : "cleared."));
    return _hlState_(s);
  } catch (e) {
    Logger.log("[S85] setStudentHomeLanguage failed: " + e.message);
    return { success: false, error: "The home language could not be saved. Try again." };
  } finally {
    lock.releaseLock();
  }
}

// { success, languageName, subject, text }: this week's report for the
// student, as the card shows it, translated into their home language with the
// label first. Refused while the switch is off or no language is set.
function translateParentReport(studentEmail) {
  const cfg = getConfig_();
  try {
    const s = _hlStudent_(cfg, studentEmail);
    if (s.error) return { success: false, error: s.error };
    const state = _hlState_(s);
    if (!state.enabled) return { success: false, error: "Home language is turned off in ⚙ Settings." };
    if (!state.language) return { success: false, error: "Set the student's home language first." };
    const generated = generateWeeklyParentReports_(undefined, s.email);
    const report = ((generated && generated.reports) || []).filter(function (r) {
      return String(r.studentEmail).trim().toLowerCase() === s.email;
    })[0];
    if (!report) return { success: false, error: "No report for this student this week." };
    const tr = function (t) { return LanguageApp.translate(t, "en", state.language); };
    const label = tr(HL_LABEL) + "\n(" + HL_LABEL + ")";
    return {
      success: true, language: state.language, languageName: state.languageName,
      subject: tr(weeklyParentReportSubject_(report)) + " (" + state.languageName + ", machine translation)",
      text: label + "\n\n" + tr(renderWeeklyParentReportText_(report)),
    };
  } catch (e) {
    Logger.log("[S85] translateParentReport failed: " + e.message);
    return { success: false, error: "The report could not be translated. Try again." };
  }
}

// The panel's markup and script (85b_HomeLanguagePanel.html), for 07's page.
function homeLanguagePanelHtml_() {
  return renderPageTemplate_("85b_HomeLanguagePanel", {});
}
