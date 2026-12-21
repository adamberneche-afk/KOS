/**
 * ================================================================
 * 52_CanvasRosterImport.js — CAS-CCPS
 * BOUND TO: Central Ledger (cas-ccps:central-ledger)
 * PURPOSE: Enrolls a class roster from Canvas gradebook exports.
 * ================================================================
 *
 * Enrolls a class roster from Canvas gradebook exports: the way students
 * get a Ledger row, which warm-ups and dashboards need before they see
 * them.
 *
 *   1. In each Canvas course: Grades → Export → Export Entire Gradebook.
 *      Upload the CSV(s) to your Drive. Canvas names them
 *      "<date>_Grades-<course>.csv"; any .csv with "Grades" in its name is
 *      read: from the TEACHER_FOLDER_ID folder when this project has that
 *      property, otherwise from anywhere in your own Drive. Only the newest
 *      export of each Canvas course counts (the part after "Grades-"), so a
 *      student who left isn't kept on the roster by an older export. (The setup
 *      wizard writes TEACHER_* properties into the Unified Manual project,
 *      not this one.)
 *   1a. Before any assignment is LIVE: prepareRosterSections() fills the
 *      CanvasSectionMap tab from the exports and logs each section's student
 *      count, so periods can be mapped ahead of time. It enrolls no one.
 *   2. previewRosterEnrollment("<Assignment Config ID>") lists who would be
 *      enrolled, and fills the CanvasSectionMap tab with every Canvas
 *      section it found. Put each section's class period in that tab.
 *   3. applyRosterEnrollment("<Assignment Config ID>") enrolls them.
 *
 * The editor's Run button can't pass an argument, so run with none and the
 * Config ID comes from ROSTER_CONFIG_ID: a Script Property first, else a row of
 * the Ledger's _CONFIG tab (since 2026-12-05). An ID passed in wins over both.
 *
 * Only students whose section is in the assignment's course (its
 * TeacherMatrix CourseName, 8175 or 8177) are enrolled: one run per course,
 * each with that course's assignment. The section's own name decides the
 * course ("...MARKETING... [74-C8175H-P01]"), since both courses can meet in
 * one period; a section without one takes its period's course (ClassSchedule).
 * A section's period defaults to its code's "-P01" suffix. A student listed in
 * the PeriodOverride tab takes that period instead, whatever their section
 * (seedPeriodOverrides() below). A student who already has a Ledger row for
 * this assignment is skipped.
 *
 * Each student is set up by intakeStudent_() (02): their own copy of the
 * master template for that LIVE
 * assignment, shared with them and the assigning teacher, and a Ledger row
 * for the period and current term. A re-run after a new export only adds new
 * students. Students who left the Canvas course are counted, never removed:
 * the teacher unenrolls one from Admin Controls (setStudentUnenrolled_
 * below; the Unenrolled tab, read by 52c), which keeps their records and
 * takes them out of enrollment, the nightly rollout and the warm-ups.
 *
 * Reads only three columns: Student, SIS Login ID and Section. Every grade
 * column is ignored. The roster never leaves the account: the CSVs stay in
 * your Drive, and the log shows accounts, not names.
 */

const CRI_TIME_BUDGET_MS = 5 * 60 * 1000;

// One late joiner into one earlier lesson (U4, SPRINTS_2027-01 5.16): the
// lesson by its key ("8175-L11"), the student by account; a preview, then
// the same enrollment the roster import does, for that student only. No
// Script Property is read or written. { ok, message }: ok when the student
// would be (or was) enrolled.
const CRI_LATE_REASONS = {
  ALREADY_ENROLLED: "already has a workspace for this lesson",
  OTHER_COURSE: "is in another course's section",
  SECTION_NOT_MAPPED: "is in a Canvas section with no period in CanvasSectionMap",
  INVALID_ACCOUNT: "is not a student account",
  UNRECORDED_WORKSPACE: "has a workspace from before assignments were recorded (run previewRosterRepair() first)",
  UNENROLLED: "is unenrolled from this course (Admin Controls › Re-Enroll a Student in a Course first)",
};
function enrollLateJoiner_(lessonKey, account, apply) {
  const key = String(lessonKey || "").trim();
  const acct = canvasLoginAccount_(account); // 00: a bare student ID gets the student email domain, as the export's does
  if (!key || !acct) return { ok: false, message: "Give the lesson (for example 8175-L11) and the student's account." };
  // A lesson in parts (68) is LIVE part by part, never as the whole lesson.
  const parts = lessonPartsOf_(key);
  if (parts && lessonUsesParts_(SpreadsheetApp.openById(getConfig_().ledgerSsId), key)) {
    return _criLateJoinerParts_(key, acct, parts, apply === true);
  }
  const configId = lessonConfigId_(key);
  const r = enrollCanvasRoster_({ apply: apply === true, assignmentConfigId: configId, onlyAccounts: [acct], quiet: true });
  return _criLateJoinerResult_(r, key + " (" + configId + ")", acct);
}

// One enrollment's outcome as the menu says it: ok, nothing (already has
// it), and a message.
function _criLateJoinerResult_(r, what, acct) {
  if (!r.files) return { ok: false, message: r.message }; // no Config ID, no LIVE assignment, no export
  if (r.failed.length) return { ok: false, message: acct + " could not be enrolled in " + what + " (" + r.failed[0].reason + ")." };
  if (r.enrolled) return { ok: true, message: "Enrolled " + acct + " in " + what + (r.shareFailed
    ? ", but sharing it with them failed: the nightly rollout tries again, or share it from Drive (its Ledger row's Notes says so)." : ".") };
  if (r.planned.length) return { ok: true, message: acct + " would be enrolled in " + what + ", period " + r.planned[0].period + "." };
  const skip = r.skipped[0];
  return { ok: false, nothing: !!skip && skip.reason === "ALREADY_ENROLLED",
    message: skip ? acct + " " + (CRI_LATE_REASONS[skip.reason] || skip.reason) + "; nothing to do."
      : acct + " is not in any Canvas gradebook export. Export the course's gradebook again, then retry." };
}

// Part 1 shared now; the later parts made locked (SCHEDULED, unshared), as
// the nightly rollout makes them, each opened by unlockReadyParts (68) once
// the part before it is MET. A part already made is left alone, so a second
// run fills in only what the first missed.
function _criLateJoinerParts_(key, acct, parts, apply) {
  const lines = [];
  let ok = false, stop = false;
  parts.forEach(function (p) {
    if (stop) return;
    const r = enrollCanvasRoster_({ apply: apply, assignmentConfigId: p.configId, onlyAccounts: [acct],
      deferShare: p.n > 1, quiet: true });
    const res = _criLateJoinerResult_(r, key + " Part " + p.n + " (" + p.configId + ")" + (p.n > 1 ? ", locked" : ""), acct);
    if (p.n === 1 && !res.ok && !res.nothing) { stop = true; lines.push(res.message); return; }
    if (res.ok) ok = true;
    lines.push(r.files ? res.message : res.message + " (Part " + p.n + ": applyLessonPartsCatchUp(\"" + key + "\") seeds it.)");
  });
  if (ok && !stop) lines.push("Each locked part opens once the part before it is MET.");
  return { ok: ok && !stop, message: lines.join("\n") };
}

// ⚙️ Admin Controls › Enroll a Student in an Earlier Lesson (10's menu).
function enrollStudentInEarlierLesson() {
  const ui = SpreadsheetApp.getUi();
  const title = "Enroll a Student in an Earlier Lesson";
  const ask = (q) => { const r = ui.prompt(title, q, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText() : null; };
  const key = ask("The lesson, as in LessonSchedule (for example 8175-L11; a lesson in parts by its own key, as 8175-L15):");
  if (key === null) return;
  const account = ask("The student's school Google account, or their student ID:");
  if (account === null) return;
  const preview = enrollLateJoiner_(key, account, false);
  if (!preview.ok) { ui.alert(title, preview.message, ui.ButtonSet.OK); return; }
  if (ui.alert(title, preview.message + "\n\nEnroll now?", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  ui.alert(title, enrollLateJoiner_(key, account, true).message, ui.ButtonSet.OK);
}

// What unenrolling (or re-enrolling) this student from this course would
// touch: { ok, course, rows, scheduled, listed, message }. With apply, it
// writes (or removes) the tab's row.
function setStudentUnenrolled_(account, course, unenroll, apply) {
  const acct = canvasLoginAccount_(account); // 00: a bare student ID as the export reads it
  const code = schoolCourseOf_(course);
  if (!acct || !code) {
    return { ok: false, message: "Give the student's account (or student ID) and the course (for example 8175)." };
  }
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  let rows = 0, scheduled = 0;
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (r) {
      if (String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase() !== acct) return;
      if (schoolCourseOf_(r[LEDGER.COURSE_NAME]) !== code) return;
      const st = String(r[LEDGER.STATUS] || "").trim();
      if (st === "ARCHIVED") return;
      rows++;
      if (st === "SCHEDULED") scheduled++;
    });
  }
  const listed = isUnenrolled_(unenrolledSet_(ss), acct, code);
  const out = { ok: true, course: code, rows: rows, scheduled: scheduled, listed: listed, message: "" };
  if (unenroll && listed) return Object.assign(out, { ok: false, message: acct + " is already unenrolled from " + code + "; nothing to do." });
  if (!unenroll && !listed) return Object.assign(out, { ok: false, message: acct + " is not unenrolled from " + code + "; nothing to do." });
  if (unenroll && !rows) {
    return Object.assign(out, { ok: false, message: acct + " has no Ledger rows in " + code + "; check the account and the course." });
  }
  const kept = rows + " Ledger row(s) and their docs stay as they are";
  out.message = unenroll
    ? (apply ? "Unenrolled " : "Unenroll ") + acct + " from " + code + ": " + kept + "; no new lessons, " +
      scheduled + " doc(s) made ahead stay unshared, and they leave the warm-up list."
    : (apply ? "Re-enrolled " : "Re-enroll ") + acct + " in " + code + ": the nightly rollout and the warm-ups include them again" +
      (scheduled ? ", and " + scheduled + " doc(s) made ahead are shared on their lessons' release nights." : ".");
  if (!apply) return out;
  let sheet = ss.getSheetByName(UNENROLLED_TAB);
  if (unenroll) {
    if (!sheet) {
      sheet = ss.insertSheet(UNENROLLED_TAB);
      sheet.getRange(1, 1, 1, UNENROLLED_HEADERS.length).setValues([UNENROLLED_HEADERS]);
    }
    sheet.appendRow([acct, code, new Date(), Session.getActiveUser().getEmail() || ""]);
  } else {
    const data = sheet.getDataRange().getValues();
    for (let i = data.length - 1; i >= 1; i--) {
      if (_unenrolledKey_(data[i][0], data[i][1]) === _unenrolledKey_(acct, code)) sheet.deleteRow(i + 1);
    }
  }
  Logger.log("[S52] " + (unenroll ? "Unenrolled" : "Re-enrolled") + " a student in " + code + " (" + rows + " row(s) kept).");
  return out;
}

// ⚙️ Admin Controls › Unenroll a Student from a Course / Re-Enroll (10's menu).
// The Unenrolled tab (52c reads it): one row per account and course.
function unenrollStudentFromCourse() { _unenrollMenu_(true); }
function reenrollStudentInCourse() { _unenrollMenu_(false); }

function _unenrollMenu_(unenroll) {
  const ui = SpreadsheetApp.getUi();
  const title = unenroll ? "Unenroll a Student from a Course" : "Re-Enroll a Student in a Course";
  const ask = (q) => { const r = ui.prompt(title, q, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText() : null; };
  const course = ask("The course (for example 8175):");
  if (course === null) return;
  const account = ask(unenroll ? _unenrollLeftHint_(course) + "The student's school Google account, or their student ID:"
    : "The student's school Google account, or their student ID:");
  if (account === null) return;
  const preview = setStudentUnenrolled_(account, course, unenroll, false);
  if (!preview.ok) { ui.alert(title, preview.message, ui.ButtonSet.OK); return; }
  if (ui.alert(title, preview.message + "\n\nGo ahead?", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  ui.alert(title, setStudentUnenrolled_(account, course, unenroll, true).message, ui.ButtonSet.OK);
}

// Who has left, shown in the Unenroll dialog so the accounts stay in Google:
// the preview's log only counts them, since its log is pasted into sessions.
function _unenrollLeftHint_(course) {
  const left = rosterLeftAccounts_(course);
  if (!left.course) return "";
  if (left.skipped) return "A Canvas export was skipped (its student IDs lost their leading zeros), so who has left " +
    "can't be listed. Export it again and put it in Drive without opening it.\n\n";
  if (!left.exports) return "No Canvas gradebook export found, so who has left can't be listed.\n\n";
  return left.accounts.length
    ? "In no Canvas export for " + left.course + " (" + left.accounts.length + "): " + left.accounts.join(", ") + "\n\n"
    : "Every " + left.course + " student on the Ledger is in a Canvas export.\n\n";
}

// { course, exports, skipped, accounts }: this school year's students with a Ledger
// row in the course (this teacher's, not ARCHIVED, not unenrolled) who are in
// no Canvas gradebook export (the newest of each course). Accounts, for the
// Unenroll dialog only; never logged.
function rosterLeftAccounts_(course) {
  const code = schoolCourseOf_(course);
  const out = { course: code, exports: 0, skipped: 0, accounts: [] };
  if (!code) return out;
  const cfg = getConfig_();
  const files = _criFindExports_(cfg);
  out.exports = files.length;
  out.skipped = (files.skipped || []).length;
  if (!files.length || out.skipped) return out;
  const seen = {};
  files.forEach(f => _criParseGradebook_(f.getBlob().getDataAsString("UTF-8")).forEach(s => { if (s.account) seen[s.account] = true; }));
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const unenrolled = unenrolledSet_(ss), term = currentTerm_();
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const left = {};
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(r => {
      if (teacher && String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
      if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
      if (!sameSchoolYearTerm_(r[LEDGER.ACADEMIC_YEAR], term)) return;
      if (schoolCourseOf_(r[LEDGER.COURSE_NAME]) !== code) return;
      const a = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
      if (a && !seen[a] && !isUnenrolled_(unenrolled, a, code)) left[a] = true;
    });
  }
  out.accounts = Object.keys(left).sort();
  return out;
}

function previewRosterEnrollment(assignmentConfigId) { return runRecorded_("previewRosterEnrollment", previewRosterEnrollmentRecorded_, this, arguments); }
function previewRosterEnrollmentRecorded_(assignmentConfigId) {
  return enrollCanvasRoster_({ apply: false, assignmentConfigId: assignmentConfigId });
}

function applyRosterEnrollment(assignmentConfigId) {
  return enrollCanvasRoster_({ apply: true, assignmentConfigId: assignmentConfigId });
}

/**
 * Fills CanvasSectionMap from the gradebook exports and logs, per section,
 * how many student accounts it holds, how many logins aren't district student
 * accounts, and (once mapped) the period and its ClassSchedule course. Needs
 * no Config ID and enrolls no one: the mapping step done ahead of time.
 * Logs counts and section names only, never student names or accounts.
 *
 * @returns {{files: number, students: number, sections: Object[], unmapped: string[], message: string}}
 */
function prepareRosterSections() {
  const cfg = getConfig_();
  const result = { files: 0, students: 0, sections: [], unmapped: [], message: "" };
  const files = _criFindExports_(cfg);
  result.files = files.length;
  if (!files.length) {
    result.message = "No Canvas gradebook export (.csv with \"Grades\" in the name) found in " +
      (cfg.teacherFolderId ? "your teacher folder (TEACHER_FOLDER_ID)." : "your Drive.") +
      ((files.skipped || []).length ? " " + files.skipped.length + " " + CRI_LOST_ZEROS_NOTE + files.skipped.join(", ") : "");
    Logger.log("[S52] " + result.message);
    return result;
  }
  const bySection = {};
  const seen = {};
  files.forEach(file => {
    _criParseGradebook_(file.getBlob().getDataAsString("UTF-8")).forEach(s => {
      if (s.account && seen[s.account]) return;
      if (s.account) seen[s.account] = true;
      const sec = bySection[s.section] = bySection[s.section] || { section: s.section, students: 0, notStudentAccounts: 0 };
      if (s.account && _studentIdPattern_().test(s.account)) sec.students++; else sec.notStudentAccounts++;
    });
  });
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sectionMap = _criSectionMap_(ss, Object.keys(bySection));
  const teacherEmail = _criTeacherEmail_(ss, cfg);
  const courseByPeriod = _criCourseByPeriod_(ss, cfg, teacherEmail);
  Object.keys(bySection).sort().forEach(name => {
    const s = bySection[name];
    s.period = sectionMap[name] || "";
    s.course = s.period ? (_criSectionCourse_(name, s.period, courseByPeriod).code || "?") : "";
    result.students += s.students;
    if (!s.period) result.unmapped.push(name);
    result.sections.push(s);
  });
  result.message = "Read " + result.files + " export(s): " + result.students + " student account(s) in " +
    result.sections.length + " section(s); " + result.unmapped.length + " section(s) still need a period in " +
    TABS.canvasSectionMap + ". Nothing enrolled.";
  Logger.log("[S52] " + result.message);
  result.sections.forEach(s => Logger.log("[S52]   " + s.section + ": " + s.students + " student(s)" +
    (s.notStudentAccounts ? ", " + s.notStudentAccounts + " not a student account" : "") +
    (s.period ? " → period " + s.period + (s.course ? " (" + s.course + ")" : "") : " → no period yet")));
  return result;
}

/**
 * @param {{apply?: boolean, assignmentConfigId: string, deferShare?: boolean,
 *          deadline?: number, quiet?: boolean}} opts
 *   deferShare: make each doc without sharing it with its student, Ledger
 *   status SCHEDULED (58's nightly rollout shares it the night before the
 *   lesson). deadline: stop by this time (ms) instead of after
 *   CRI_TIME_BUDGET_MS. quiet: log counts only, no student accounts.
 * @returns {{apply, files, students, planned: Object[], enrolled: number,
 *            shareFailed: number, skipped: Object[], failed: Object[], unmappedSections: string[],
 *            notInCanvas: string[], timedOut: boolean, left: number, message}}
 *   left: students still to enroll when the deadline stopped it (0 if not).
 */
function enrollCanvasRoster_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const started = Date.now();
  // Run from the editor, the argument is undefined (or, from a trigger, an
  // event object), so only a string counts.
  const passed = typeof opts.assignmentConfigId === "string" ? opts.assignmentConfigId.trim() : "";
  const configId = passed || // a Script Property first, then the Ledger's _CONFIG tab (5.13)
    String(_resolveConfigValues_().values.ROSTER_CONFIG_ID || "").trim();
  const cfg = getConfig_();
  const result = { apply: apply, files: 0, students: 0, planned: [], enrolled: 0, shareFailed: 0, skipped: [], failed: [],
    unmappedSections: [], notInCanvas: [], timedOut: false, left: 0, message: "" };
  const deadline = typeof opts.deadline === "number" ? opts.deadline : started + CRI_TIME_BUDGET_MS;

  if (!configId) {
    result.message = "No Config ID. Set ROSTER_CONFIG_ID (a Script Property, or a row of the Ledger's _CONFIG " +
      "tab) to a LIVE assignment's Config ID and run again, or call previewRosterEnrollment(\"ABC123\"). " +
      "To map sections before any assignment is LIVE, run prepareRosterSections().";
    Logger.log("[S52] " + result.message);
    return result;
  }
  const assignment = fetchAssignment_(cfg, configId);
  if (!assignment) {
    result.message = "No LIVE assignment has Config ID " + configId + ". Confirm it in the Teacher Matrix first.";
    Logger.log("[S52] " + result.message);
    return result;
  }
  // Which course this assignment is for. Without it every export's students
  // would be enrolled in one course's assignment (seen in review 2026-10-06).
  const assignmentCourse = _cybCourseCode_(assignment.courseName);
  if (!assignmentCourse) {
    result.message = "Can't tell which course " + configId + " is for: its TeacherMatrix CourseName is \"" +
      (assignment.courseName || "") + "\". Nothing enrolled.";
    Logger.log("[S52] " + result.message);
    return result;
  }
  const teacherEmail = (assignment.teacherEmail || cfg.teacherEmail || "").toLowerCase();
  // From the assignment's MatrixRegistry row: TEACHER_NAME is set in the
  // Unified Manual project, so it is usually blank here.
  const teacherName = assignment.teacherName || cfg.teacherName || "";

  const files = _criFindExports_(cfg);
  result.files = files.length;
  if (!files.length) {
    result.message = "No Canvas gradebook export (.csv with \"Grades\" in the name) found in " +
      (cfg.teacherFolderId ? "your teacher folder (TEACHER_FOLDER_ID)." : "your Drive.") +
      ((files.skipped || []).length ? " " + files.skipped.length + " " + CRI_LOST_ZEROS_NOTE + files.skipped.join(", ") : "");
    Logger.log("[S52] " + result.message);
    return result;
  }

  // Students from every export; the first export a student appears in wins.
  const roster = [];
  const seenAccounts = {};
  files.forEach(file => {
    _criParseGradebook_(file.getBlob().getDataAsString("UTF-8")).forEach(s => {
      if (s.account && seenAccounts[s.account]) return;
      if (s.account) seenAccounts[s.account] = true;
      roster.push(s);
    });
  });
  result.students = roster.length;

  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sectionMap = _criSectionMap_(ss, roster.map(s => s.section));
  const overrides = _criPeriodOverrides_(ss);
  const courseByPeriod = _criCourseByPeriod_(ss, cfg, teacherEmail);

  // Accounts already in the Ledger for this teacher and term.
  const term = currentTerm_();
  // inTerm: this teacher's students this term (for the "left the course"
  // report). enrolled: those with a workspace for THIS assignment
  // (StudentAssignments, 02), so the next unit's assignment can be imported
  // for the same students. The Ledger's ConfigID is the student's own
  // workspace ID, so it can't say which assignment a row is for; comparing it
  // with the assignment ID never matched, and every re-run enrolled everyone
  // again (seen live 2026-10-07). unrecorded: accounts with a workspace from
  // before StudentAssignments existed. They are not enrolled again until
  // repairRosterDuplicates() records their assignment.
  const inTerm = {};
  const enrolled = {};
  const unrecorded = {};
  const assignments = readStudentAssignments_(ss);
  const unenrolled = unenrolledSet_(ss); // 52c
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, 19).getValues().forEach(r => {
      if (String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail) return;
      if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
      if (!sameSchoolYearTerm_(r[LEDGER.ACADEMIC_YEAR], term)) return;
      const account = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
      // "Left the course": this course's students (or a row whose course
      // can't be read), not already unenrolled from it.
      const rowCourse = _cybCourseCode_(r[LEDGER.COURSE_NAME]);
      if ((!rowCourse || rowCourse === assignmentCourse) && !isUnenrolled_(unenrolled, account, assignmentCourse)) {
        inTerm[account] = true;
      }
      const assignment = assignments.byStudent[String(r[LEDGER.CONFIG_ID] || "").trim()];
      if (assignment === configId) enrolled[account] = true;
      if (!assignment) unrecorded[account] = true;
    });
  }
  // onlyAccounts (U4, 5.16): just these students; everyone else is left
  // alone even if they also lack a workspace for this assignment.
  const only = Array.isArray(opts.onlyAccounts)
    ? opts.onlyAccounts.map(a => String(a || "").trim().toLowerCase()).filter(Boolean) : null;
  result.skippedExports = files.skipped || [];
  result.notInCanvas = only || result.skippedExports.length ? [] : Object.keys(inTerm).filter(a => !seenAccounts[a]);

  const unmapped = {};
  let timedOut = false;
  for (const s of roster) {
    if (only && only.indexOf(s.account) === -1) continue;
    const row = { account: s.account || "(blank)", section: s.section };
    if (!s.account || !_studentIdPattern_().test(s.account)) {
      result.skipped.push(Object.assign(row, { reason: "INVALID_ACCOUNT", sisLogin: s.sisLogin }));
      continue;
    }
    const period = overrides[s.account] || sectionMap[s.section];
    if (!period) {
      unmapped[s.section] = true;
      result.skipped.push(Object.assign(row, { reason: "SECTION_NOT_MAPPED" }));
      continue;
    }
    const course = _criSectionCourse_(s.section, period, courseByPeriod);
    if (course.code !== assignmentCourse) {
      result.skipped.push(Object.assign(row, { reason: "OTHER_COURSE", period: period }));
      continue;
    }
    if (isUnenrolled_(unenrolled, s.account, assignmentCourse)) {
      result.skipped.push(Object.assign(row, { reason: "UNENROLLED" }));
      continue;
    }
    if (enrolled[s.account]) {
      result.skipped.push(Object.assign(row, { reason: "ALREADY_ENROLLED" }));
      continue;
    }
    if (unrecorded[s.account]) {
      result.skipped.push(Object.assign(row, { reason: "UNRECORDED_WORKSPACE" }));
      continue;
    }
    row.period = period;
    result.planned.push(row);
    if (!apply) continue;
    // Past the deadline the rest are still counted (no Drive calls), so the
    // rollout (58) can say how many are left.
    if (timedOut || Date.now() > deadline) { timedOut = true; result.left++; continue; }

    const courseName = course.name;
    const res = intakeStudent_(cfg, {
      googleId: s.account, studentName: s.name, block: period, className: courseName,
      subject: courseName, courseName: courseName, period: period,
      teacherName: teacherName, teacherEmail: teacherEmail, unitConfigId: configId,
      deferShare: opts.deferShare === true
    });
    if (res.ok) {
      result.enrolled++;
      if (res.shareFailed) result.shareFailed++; // made, but the student can't open it yet (02's Notes line)
      enrolled[s.account] = true;
    } else {
      result.failed.push(Object.assign(row, { reason: res.code }));
      // The same for every student: stop at the first.
      if (res.code === "NO_MASTER_TEMPLATE" || res.code === "NO_WORK_TEMPLATE" || res.code === "NO_LIVE_ASSIGNMENT") break;
    }
  }
  result.unmappedSections = Object.keys(unmapped);
  result.timedOut = timedOut;

  result.message = (apply
    ? "Enrolled " + result.enrolled + " of " + result.planned.length + " student(s)"
    : "DRY RUN: " + result.planned.length + " student(s) would be enrolled") +
    " in " + assignment.unitName + " (" + configId + ") from " + result.files + " export(s); " +
    result.skipped.length + " skipped" + (result.failed.length ? ", " + result.failed.length + " FAILED" : "") +
    (result.shareFailed ? ", " + result.shareFailed + " NOT SHARED with the student (see the Ledger row's Notes)" : "") +
    (timedOut ? ". Stopped at the time budget with " + result.left + " left; run applyRosterEnrollment again to continue." : ".") +
    (result.skippedExports.length ? " " + result.skippedExports.length + " " + CRI_LOST_ZEROS_NOTE + result.skippedExports.join(", ") : "");
  Logger.log("[S52] " + result.message);
  if (result.unmappedSections.length) {
    Logger.log("[S52] Put a class period next to each of these sections in the " + TABS.canvasSectionMap +
      " tab, then run again: " + result.unmappedSections.join(" | "));
  }
  const counts = {};
  result.skipped.forEach(s => { counts[s.reason] = (counts[s.reason] || 0) + 1; });
  Object.keys(counts).forEach(k => Logger.log("[S52]   skipped " + k + ": " + counts[k]));
  if (counts.UNRECORDED_WORKSPACE) {
    Logger.log("[S52] " + counts.UNRECORDED_WORKSPACE + " student(s) already have a workspace from before " +
      "assignments were recorded. Run previewRosterRepair(), then repairRosterDuplicates(), then this again.");
  }
  if (!opts.quiet) {
    // By section and count only: the operator pastes these logs into
    // sessions, so no SIS login or student account is printed. The
    // returned result still carries them for the caller.
    const bySection = (list) => {
      const n = {};
      list.forEach(x => { const k = x.section || "(no section)"; n[k] = (n[k] || 0) + 1; });
      return Object.keys(n).map(k => k + ": " + n[k]).join(" | ");
    };
    const invalid = result.skipped.filter(s => s.reason === "INVALID_ACCOUNT");
    if (invalid.length) Logger.log("[S52]   not a student account, by section: " + bySection(invalid));
    const reasons = {};
    result.failed.forEach(f => { (reasons[f.reason] = reasons[f.reason] || []).push(f); });
    Object.keys(reasons).forEach(r => Logger.log("[S52]   FAILED " + r + ", by section: " + bySection(reasons[r])));
  }
  if (result.notInCanvas.length) {
    Logger.log("[S52] " + result.notInCanvas.length + " student(s) in the Ledger are not in any export " +
      "(left the course?). Nothing was removed; Admin Controls › Unenroll a Student from a Course lists them.");
  }
  return result;
}

/**
 * The Canvas ID bridge (52d) from the newest export of each course: run once
 * after a push, or whenever a check needs it before tonight's rollout, which
 * refreshes it on its own. Logs counts only.
 */
function refreshCanvasIdBridge() {
  requireScriptOwner_();
  const cfg = getConfig_();
  const r = refreshCanvasIdBridgeFromExports_(SpreadsheetApp.openById(cfg.ledgerSsId), _criFindExports_(cfg), new Date());
  Logger.log("[S52] Canvas ID bridge: " + r.files + " export(s) read; " + r.added + " student(s) added, " + r.changed +
    " updated; " + r.rows + " in all." + (r.files ? "" : " No Canvas gradebook export found."));
  return r;
}

// files: _criFindExports_'s list (the newest of each course, lost zeros left out).
function refreshCanvasIdBridgeFromExports_(ss, files, now) {
  const entries = [];
  (files || []).forEach(function (f) {
    Array.prototype.push.apply(entries, canvasIdBridgeEntries_(f.getBlob().getDataAsString("UTF-8")));
  });
  return Object.assign({ files: (files || []).length }, updateCanvasIdBridge_(ss, entries, now));
}

/**
 * Canvas gradebook exports, newest first, the newest of each Canvas course
 * only (criExportCourseKey_): in the TEACHER_FOLDER_ID folder when this
 * project has one, otherwise any you own in Drive. An older export of a
 * course would keep a student who has left on the roster, and the nightly
 * rollout would keep making and sharing their lessons.
 */
function _criFindExports_(cfg) {
  const out = [];
  const it = cfg.teacherFolderId
    ? DriveApp.getFolderById(cfg.teacherFolderId).getFiles()
    : DriveApp.searchFiles('title contains "Grades" and trashed = false and \'me\' in owners');
  let n = 0;
  while (it.hasNext() && n < 500) {
    n++;
    const f = it.next();
    const name = String(f.getName());
    if (/grades/i.test(name) && /\.csv$/i.test(name)) out.push(f);
  }
  if (it.hasNext()) Logger.log("[S52] Only the first 500 files were looked at, so a newer Canvas export may be missing. Move older files out of the teacher folder.");
  out.sort((a, b) => (b.getLastUpdated ? b.getLastUpdated() - a.getLastUpdated() : 0));
  const seen = {};
  const newest = out.filter(function (f) {
    const key = criExportCourseKey_(f.getName());
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
  if (newest.length < out.length) Logger.log("[S52] " + (out.length - newest.length) + " older Canvas export(s) skipped: the newest of each course is read.");
  // An export whose student IDs lost their leading zeros (re-saved in a
  // spreadsheet app) is skipped, its course with it, never read as other
  // accounts. The list keeps .skipped, the skipped files' names, for the
  // callers to say so: the rollout's PROBLEM row, the enrollment's message
  // and the Unenroll dialog (which then lists no one as left).
  const usable = newest.filter(f => !criExportLostZeros_(f.getBlob().getDataAsString("UTF-8")));
  usable.skipped = newest.filter(f => usable.indexOf(f) === -1).map(f => String(f.getName()));
  if (usable.skipped.length) Logger.log("[S52] " + CRI_LOST_ZEROS_NOTE + usable.skipped.join(", "));
  return usable;
}

const CRI_LOST_ZEROS_NOTE = "Canvas export(s) skipped: their student IDs lost their leading zeros (opened and saved in a " +
  "spreadsheet app). Export the gradebook again and put it in Drive without opening it: ";

// Whether any SIS Login ID in a gradebook export lost its leading zeros.
function criExportLostZeros_(text) {
  return _criParseGradebook_(text).some(s => studentIdLostZeros_(s.sisLogin));
}

// Which Canvas course an export is of, from Canvas's name for it
// ("2026-12-10T1430_Grades-74-C8175H.csv" → "74-c8175h"): the part after
// "Grades-", without a Drive copy's " (1)". A name without "Grades-" is its
// own course, so a renamed file is still read.
function criExportCourseKey_(name) {
  const n = String(name || "").trim().replace(/\.csv$/i, "").replace(/\s*\(\d+\)$/, "").trim();
  const m = n.match(/grades-(.+)$/i);
  return (m ? m[1] : n).trim().toLowerCase();
}

/**
 * Students from one Canvas gradebook CSV: [{name, sisLogin, account, section}].
 * Skips the "Points Possible" row and Canvas's Test Student.
 */
function _criParseGradebook_(text) {
  const rows = canvasCsvRows_(text);
  if (!rows.length) return [];
  const header = rows[0].map(h => String(h).trim().toLowerCase());
  const col = name => header.indexOf(name);
  const iName = col("student"), iLogin = col("sis login id"), iSection = col("section");
  if (iName === -1 || iLogin === -1) {
    Logger.log("[S52] Not a Canvas gradebook export (no Student / SIS Login ID columns); skipped.");
    return [];
  }
  const out = [];
  rows.slice(1).forEach(r => {
    const rawName = String(r[iName] || "").trim();
    if (!rawName || /points possible/i.test(rawName) || /^student,\s*test$|^test student$/i.test(rawName)) return;
    const sisLogin = String(r[iLogin] || "").trim();
    const account = canvasLoginAccount_(sisLogin);
    const parts = rawName.split(",");
    const name = parts.length === 2 ? (parts[1].trim() + " " + parts[0].trim()) : rawName;
    out.push({ name: name, sisLogin: sisLogin, account: account,
      section: iSection === -1 ? "" : String(r[iSection] || "").trim() });
  });
  return out;
}

/**
 * { "<Canvas section>": "<period>" } from the CanvasSectionMap tab, adding a
 * row for every section seen that isn't there yet. The period comes from the
 * section code ("-P01]" → 1) when the tab has none.
 */
function _criSectionMap_(ss, sections) {
  let sheet = ss.getSheetByName(TABS.canvasSectionMap);
  if (!sheet) {
    sheet = ss.insertSheet(TABS.canvasSectionMap);
    sheet.getRange(1, 1, 1, 2).setValues([["canvas_section", "period"]]);
  }
  const map = {};
  const known = {};
  const width = Math.max(sheet.getLastColumn(), 2);
  const head = sheet.getRange(1, 1, 1, width).getValues()[0];
  const c = hdrMap_(head, { section: "canvas_section", period: "period" }, TABS.canvasSectionMap);
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues().forEach((r, i) => {
      const sec = String(r[c.section] || "").trim();
      if (!sec) return;
      known[sec] = true;
      let p = String(r[c.period] || "").trim();
      // A blank period is filled from the section code ("-P01]" → 1), in the
      // tab, so the operator sees it and can correct it.
      if (!p && (p = _criPeriodFromSection_(sec))) {
        sheet.getRange(i + 2, c.period + 1).setNumberFormat("@").setValue(p);
      }
      if (p) map[sec] = p;
    });
  }
  const add = [];
  sections.forEach(sec => {
    if (sec && !known[sec]) {
      known[sec] = true;
      const p = _criPeriodFromSection_(sec);
      if (p) map[sec] = p;
      add.push(hdrRow_(c, width, { section: sec, period: p }));
    }
  });
  if (add.length) {
    sheet.getRange(2, c.period + 1, sheet.getLastRow() + add.length, 1).setNumberFormat("@");
    sheet.getRange(sheet.getLastRow() + 1, 1, add.length, width).setValues(add);
  }
  return map;
}

/** { period: [course_name, ...] } from this teacher's active ClassSchedule rows. */
function _criCourseByPeriod_(ss, cfg, teacherEmail) {
  const out = {};
  const sheet = ss.getSheetByName(cfg.tabs.classSchedule);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const c = hdrMap_(values[0], { teacher: "teacher_email", period: "period", course: "course_name" },
    cfg.tabs.classSchedule, { active: "active" });
  values.slice(1).forEach(r => {
    if (String(r[c.teacher] || "").trim().toLowerCase() !== teacherEmail) return;
    const active = c.active === -1 ? "" : r[c.active];
    if (active === false || String(active).trim().toUpperCase() === "FALSE") return; // a typed FALSE is boolean false
    const p = String(r[c.period] || "").trim();
    const name = String(r[c.course] || "").trim();
    if (!p || !name) return;
    out[p] = out[p] || [];
    if (out[p].indexOf(name) === -1) out[p].push(name);
  });
  return out;
}

/**
 * A section's course: { code: "8175"|"8177"|"", name: ClassSchedule course
 * name }. 8175 and 8177 can meet in the same period, so the section's own
 * name decides when it carries the course ("...MARKETING... [74-C8175H-P01]");
 * otherwise the period's only course does.
 */
function _criSectionCourse_(section, period, courseByPeriod) {
  const names = courseByPeriod[period] || [];
  const code = _cybCourseCode_(section) || (names.length === 1 ? _cybCourseCode_(names[0]) : "");
  const name = names.filter(n => code && _cybCourseCode_(n) === code)[0] || "";
  return { code: name ? code : "", name: name };
}

// ================================================================
// RELABEL — a changed period for students already enrolled
// ================================================================

function previewPeriodRelabel() { return runRecorded_("previewPeriodRelabel", previewPeriodRelabelRecorded_, this, arguments); }
function previewPeriodRelabelRecorded_() {
  return relabelRosterPeriods_({ apply: false });
}

/**
 * Sets the Block and Period on this teacher's Ledger rows this term (not
 * ARCHIVED) to the student's PeriodOverride row, or else the period
 * CanvasSectionMap now gives their Canvas section, where they differ.
 * Enrollment skips students it already has, so a period changed in the map
 * reaches them only through this (2026-10-19:
 * period 3 split into "3-Odd" and "3-Even", two cross-listed sections that
 * meet on alternate days). Safe to run again. Logs counts per old → new
 * period only, never accounts.
 */
function applyPeriodRelabel() {
  return relabelRosterPeriods_({ apply: true });
}

function relabelRosterPeriods_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const cfg = getConfig_();
  const result = { apply: apply, files: 0, changed: 0, unchanged: 0, notInCanvas: 0, unmapped: 0,
    moves: {}, message: "" };
  const files = _criFindExports_(cfg);
  result.files = files.length;
  if (!files.length) {
    result.message = "No Canvas gradebook export (.csv with \"Grades\" in the name) found. Nothing changed.";
    Logger.log("[S52] " + result.message);
    return result;
  }
  // Each account's section; the first export a student appears in wins, as
  // in enrollment.
  const sectionOf = {};
  files.forEach(file => {
    _criParseGradebook_(file.getBlob().getDataAsString("UTF-8")).forEach(s => {
      if (s.account && !(s.account in sectionOf)) sectionOf[s.account] = s.section;
    });
  });
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sectionMap = _criSectionMap_(ss, Object.keys(sectionOf).map(a => sectionOf[a]));
  const overrides = _criPeriodOverrides_(ss);
  const teacherEmail = _criTeacherEmail_(ss, cfg);
  const term = currentTerm_();
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, 19).getValues().forEach((r, i) => {
      if (String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail) return;
      if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
      if (!sameSchoolYearTerm_(r[LEDGER.ACADEMIC_YEAR], term)) return;
      const account = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
      if (!(account in sectionOf)) { result.notInCanvas++; return; }
      const period = overrides[account] || sectionMap[sectionOf[account]] || "";
      if (!period) { result.unmapped++; return; }
      const current = String(r[LEDGER.PERIOD] || "").trim();
      if (current === period) { result.unchanged++; return; }
      const move = (current || "(blank)") + " → " + period;
      result.moves[move] = (result.moves[move] || 0) + 1;
      result.changed++;
      if (!apply) return;
      // Ledger Block (col 6) and Period (col 12), as intakeStudent_ (02) wrote them.
      ledger.getRange(i + 2, 6).setNumberFormat("@").setValue(period);
      ledger.getRange(i + 2, 12).setNumberFormat("@").setValue(period);
    });
  }
  result.message = (apply ? "Relabeled " : "DRY RUN: would relabel ") + result.changed + " Ledger row(s); " +
    result.unchanged + " already right, " + result.notInCanvas + " not in any export, " + result.unmapped +
    " in a section with no period.";
  Logger.log("[S52] " + result.message);
  Object.keys(result.moves).forEach(m => Logger.log("[S52]   period " + m + ": " + result.moves[m]));
  return result;
}

/**
 * This teacher's email. TEACHER_EMAIL is set in the Unified Manual project,
 * so here it usually comes from the MatrixRegistry row.
 */
function _criTeacherEmail_(ss, cfg) {
  let teacherEmail = String(cfg.teacherEmail || "").trim().toLowerCase();
  const registry = ss.getSheetByName(cfg.tabs.matrixRegistry);
  if (!teacherEmail && registry && registry.getLastRow() > 1) {
    teacherEmail = String(registry.getRange(2, 2).getValue() || "").trim().toLowerCase();
  }
  return teacherEmail;
}

// ================================================================
// PERIOD OVERRIDE — a student's period whatever their Canvas section
// ================================================================
//
// Period 3's odd-day and even-day groups share each P03 Canvas section, so a
// plain export can't tell them apart (2026-10-19). Until this tab, every
// export's Section column was tagged " ODD"/" EVEN" by hand; an untagged one
// put new period-3 students in "3" (no ClassSchedule row), and
// applyPeriodRelabel() would have moved the enrolled ones back to "3".
// Enrollment and relabel read this tab first. Columns: student_account,
// period. It holds accounts and period labels only.

/** { "<account>": "<period>" } from the PeriodOverride tab; {} when there is none. */
function _criPeriodOverrides_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(TABS.periodOverride);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const values = sheet.getRange(1, 1, sheet.getLastRow(), Math.max(sheet.getLastColumn(), 2)).getValues();
  const c = hdrMap_(values[0], { account: "student_account", period: "period" }, TABS.periodOverride);
  values.slice(1).forEach(r => {
    const account = String(r[c.account] || "").trim().toLowerCase();
    const period = String(r[c.period] || "").trim();
    if (account && period) out[account] = period;
  });
  return out;
}

function previewPeriodOverrideSeed() { return runRecorded_("previewPeriodOverrideSeed", previewPeriodOverrideSeedRecorded_, this, arguments); }
function previewPeriodOverrideSeedRecorded_() {
  return seedPeriodOverrides_({ apply: false });
}

/**
 * Adds a PeriodOverride row for each of this teacher's students this term
 * (not ARCHIVED) whose Ledger period isn't the one their Canvas section code
 * gives ("-P03]" → 3): today, the period-3 students relabeled to "3-Odd" and
 * "3-Even". Run it while the Ledger's periods are right. Never changes or
 * removes a row already in the tab; a row that disagrees with the Ledger is
 * counted, not changed. Safe to run again. Logs counts per period only,
 * never accounts.
 */
function seedPeriodOverrides() {
  return seedPeriodOverrides_({ apply: true });
}

function seedPeriodOverrides_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const cfg = getConfig_();
  const result = { apply: apply, files: 0, added: 0, alreadyListed: 0, disagree: 0, byPeriod: {}, message: "" };
  const files = _criFindExports_(cfg);
  result.files = files.length;
  if (!files.length) {
    result.message = "No Canvas gradebook export (.csv with \"Grades\" in the name) found. Nothing added.";
    Logger.log("[S52] " + result.message);
    return result;
  }
  const sectionOf = {};
  files.forEach(file => {
    _criParseGradebook_(file.getBlob().getDataAsString("UTF-8")).forEach(s => {
      if (s.account && !(s.account in sectionOf)) sectionOf[s.account] = s.section;
    });
  });
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const existing = _criPeriodOverrides_(ss);
  const teacherEmail = _criTeacherEmail_(ss, cfg);
  const term = currentTerm_();
  const add = [];
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, 19).getValues().forEach(r => {
      if (String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail) return;
      if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
      if (!sameSchoolYearTerm_(r[LEDGER.ACADEMIC_YEAR], term)) return;
      const account = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
      const period = String(r[LEDGER.PERIOD] || "").trim();
      if (!(account in sectionOf) || !period) return;
      if (existing[account]) {
        if (existing[account] === period) result.alreadyListed++; else result.disagree++;
        return;
      }
      if (period === _criPeriodFromSection_(sectionOf[account])) return;
      existing[account] = period;
      add.push([account, period]);
      result.byPeriod[period] = (result.byPeriod[period] || 0) + 1;
    });
  }
  result.added = add.length;
  if (apply && add.length) {
    let sheet = ss.getSheetByName(TABS.periodOverride);
    if (!sheet) {
      sheet = ss.insertSheet(TABS.periodOverride);
      sheet.getRange(1, 1, 1, 2).setValues([["student_account", "period"]]);
    }
    const width = Math.max(sheet.getLastColumn(), 2);
    const c = hdrMap_(sheet.getRange(1, 1, 1, width).getValues()[0],
      { account: "student_account", period: "period" }, TABS.periodOverride);
    const range = sheet.getRange(sheet.getLastRow() + 1, 1, add.length, width);
    range.setNumberFormat("@");
    range.setValues(add.map(a => hdrRow_(c, width, { account: a[0], period: a[1] })));
  }
  result.message = (apply ? "Added " : "DRY RUN: would add ") + result.added + " row(s) to " +
    TABS.periodOverride + "; " + result.alreadyListed + " already listed" +
    (result.disagree ? ", " + result.disagree + " listed with a period the Ledger doesn't have (left as is)" : "") + ".";
  Logger.log("[S52] " + result.message);
  Object.keys(result.byPeriod).sort().forEach(p => Logger.log("[S52]   period " + p + ": " + result.byPeriod[p]));
  return result;
}

// ================================================================
// REPAIR — duplicate workspaces from re-runs before StudentAssignments
// ================================================================

function previewRosterRepair() { return runRecorded_("previewRosterRepair", previewRosterRepairRecorded_, this, arguments); }
function previewRosterRepairRecorded_() {
  return repairRosterDuplicates_({ apply: false });
}

/**
 * For this teacher's Ledger rows this term with no StudentAssignments entry:
 * works out the assignment from the workspace doc's name ("<UnitName> — …",
 * 02) and the TeacherMatrix row with that UnitName in the student's course;
 * keeps one workspace per student and assignment and records its
 * assignment; archives the others (Status ARCHIVED, a Notes line) and
 * trashes their docs. Rows whose assignment can't be worked out are left
 * alone and counted. Logs counts only, no names or accounts.
 *
 * Every duplicate is opened before anything happens to it (KOS Audit
 * Docket III item 18, closed 2026-10-31): it used to trash the later docs
 * unread, so a student who had worked in the "duplicate" lost that work.
 * A workspace has the student's work when its Ledger row shows a submit or
 * a check, or the doc has writing below the response line (or any text,
 * for a doc without that line); a doc that can't be opened counts as work.
 * The one kept is one with work if any, then the recorded one, then the
 * earliest. Any other duplicate with work is left as it is, with a Notes
 * line, for the teacher to look at: only empty duplicates are archived and
 * trashed.
 */
function repairRosterDuplicates() {
  return repairRosterDuplicates_({ apply: true });
}

function repairRosterDuplicates_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const result = { apply: apply, kept: 0, duplicates: 0, unresolved: 0, recorded: 0, archived: 0, trashed: 0,
    message: "" };
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (!ledger || ledger.getLastRow() < 2) { result.message = "No Ledger rows."; Logger.log("[S52] " + result.message); return result; }

  let teacherEmail = String(cfg.teacherEmail || "").trim().toLowerCase();
  const registry = ss.getSheetByName(cfg.tabs.matrixRegistry);
  if (!teacherEmail && registry && registry.getLastRow() > 1) {
    teacherEmail = String(registry.getRange(2, 2).getValue() || "").trim().toLowerCase();
  }
  // TeacherMatrix: "<UnitName>|<course code>" → ConfigID.
  const byUnit = {};
  if (registry && registry.getLastRow() > 1) {
    registry.getRange(2, 1, registry.getLastRow() - 1, 3).getValues().forEach(r => {
      if (String(r[MR.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail || !String(r[MR.MATRIX_SS_ID] || "").trim()) return;
      const tm = SpreadsheetApp.openById(String(r[MR.MATRIX_SS_ID]).trim()).getSheetByName(cfg.tabs.teacherMatrix);
      if (!tm || tm.getLastRow() < 2) return;
      tm.getRange(2, 1, tm.getLastRow() - 1, 15).getValues().forEach(m => {
        if (String(m[TM.STATUS]).trim() !== "LIVE") return;
        byUnit[String(m[TM.UNIT_NAME]).trim() + "|" + _cybCourseCode_(m[TM.COURSE_NAME])] = String(m[TM.CONFIG_ID]).trim();
      });
    });
  }

  const term = currentTerm_();
  const assignments = readStudentAssignments_(ss);
  const width = Math.max(19, Math.min(ledger.getLastColumn(), LEDGER.CHECK_COUNT + 1));
  const data = ledger.getRange(2, 1, ledger.getLastRow() - 1, width).getValues();
  const groups = {};
  data.forEach((r, i) => {
    if (String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail) return;
    if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
    if (!sameSchoolYearTerm_(r[LEDGER.ACADEMIC_YEAR], term)) return;
    const sid = String(r[LEDGER.CONFIG_ID] || "").trim();
    const account = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    let assignment = assignments.byStudent[sid] || "";
    const recorded = !!assignment;
    if (!assignment) {
      let name = "";
      try { name = DriveApp.getFileById(String(r[LEDGER.FILE_ID]).trim()).getName(); } catch (e) { name = ""; }
      assignment = byUnit[name.split(" — ")[0].trim() + "|" + _cybCourseCode_(r[LEDGER.COURSE_NAME])] || "";
    }
    if (!assignment) { result.unresolved++; return; }
    const key = account + "|" + assignment;
    (groups[key] = groups[key] || []).push({ row: i + 2, at: new Date(r[LEDGER.TIMESTAMP]).getTime() || 0, sid: sid,
      account: account, fileId: String(r[LEDGER.FILE_ID]).trim(), assignment: assignment, recorded: recorded,
      notes: String(r[LEDGER.NOTES] || ""),
      submitted: String(r[LEDGER.SUBMISSION_TS] || "").trim() !== "" || Number(r[LEDGER.CHECK_COUNT] || 0) > 0 });
  });

  result.leftWithWork = 0;
  Object.keys(groups).forEach(key => {
    const g = groups[key];
    if (g.length > 1) g.forEach(d => { d.hasWork = d.submitted || _criDocHasWork_(d.fileId); });
    // Keep one with the student's work, else the recorded one, else the earliest.
    g.sort((a, b) => (!!b.hasWork - !!a.hasWork) || (b.recorded - a.recorded) || (a.at - b.at));
    const keep = g[0];
    result.kept++;
    const others = g.slice(1);
    const withWork = others.filter(d => d.hasWork);
    const empty = others.filter(d => !d.hasWork);
    result.duplicates += empty.length;
    result.leftWithWork += withWork.length;
    if (!apply) return;
    if (!keep.recorded) { recordStudentAssignment_(ss, keep.sid, keep.account, keep.assignment); result.recorded++; }
    withWork.forEach(d => {
      if (/Possible duplicate workspace/.test(d.notes)) return;
      ledger.getRange(d.row, 15).setValue((d.notes ? d.notes + " | " : "") +
        "Possible duplicate workspace with the student's work in it; left for the teacher " +
        new Date().toISOString().slice(0, 10) + ".");
    });
    empty.forEach(d => {
      ledger.getRange(d.row, 13).setValue("ARCHIVED");
      ledger.getRange(d.row, 15).setValue((d.notes ? d.notes + " | " : "") +
        "Duplicate workspace from a roster import re-run; archived " + new Date().toISOString().slice(0, 10) + ".");
      result.archived++;
      try { DriveApp.getFileById(d.fileId).setTrashed(true); result.trashed++; } catch (e) { /* counted by the gap */ }
    });
  });

  result.message = (apply
    ? "Kept " + result.kept + " workspace(s) (" + result.recorded + " newly recorded); archived " +
      result.archived + " duplicate(s) and trashed " + result.trashed + " doc(s)"
    : "DRY RUN: " + result.kept + " workspace(s) to keep, " + result.duplicates + " duplicate(s) to archive") +
    (result.leftWithWork ? "; " + result.leftWithWork + " duplicate(s) with the student's work in them left for the teacher" +
      " (a Notes line on each)" : "") +
    "; " + result.unresolved + " row(s) whose assignment couldn't be found were left alone.";
  Logger.log("[S52] " + result.message);
  return result;
}

// Whether a workspace doc holds the student's work: writing below the
// response line (03's responseZoneBounds_), or any text in a doc without
// that line. A doc that can't be opened counts as work, so it is never
// trashed unread. Reads the doc; returns only true or false.
function _criDocHasWork_(fileId) {
  let text;
  try { text = DocumentApp.openById(fileId).getBody().getText(); } catch (e) { return true; }
  const zone = responseZoneBounds_(text);
  return (zone ? text.substring(zone.from, zone.to) : text).trim() !== "";
}

/** "1" from a CCPS section code ending "-P01]"; "" when there is none. */
function _criPeriodFromSection_(section) {
  const m = /-P0*(\d+)\]\s*$/.exec(String(section || ""));
  return m ? m[1] : "";
}
