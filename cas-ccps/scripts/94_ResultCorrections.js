// =============================================================================
// FILE: 94_ResultCorrections.js
// PROJECTS: cas-ccps:teacher-dashboard (94b writes a correction)
//           cas-ccps:student-dashboard (13g says a result was changed)
// TRIGGERS: none.
//
// PURPOSE: The ResultCorrections tab: a teacher's change to an AI result, one row per save, and which work has one standing now.
//
// A correction belongs to one check of one piece of work (its Attempt, the
// Ledger's CheckCount at the time). A newer check is a new result, so an
// older correction stops standing by itself. Stands is NO on a save that put
// everything back as the AI had it.
//
// DATA BOUNDARY: the student's email, the work's IDs, and outcomes from fixed
// lists. No typed text. 57 keeps it as long as the Ledger row it explains.
// =============================================================================

const RESULT_CORRECTIONS_TAB = "ResultCorrections";
const RESULT_CORRECTIONS_HEADERS = ["CorrectedAt", "TeacherEmail", "GoogleID", "StudentFileID", "ConfigID", "Attempt",
  "CheckerResult", "ResultFrom", "ResultTo", "EvidenceChanges", "Reason", "Stands"];
const RC = { AT: 0, TEACHER: 1, GOOGLE_ID: 2, FILE_ID: 3, CONFIG_ID: 4, ATTEMPT: 5,
  CHECKER_RESULT: 6, RESULT_FROM: 7, RESULT_TO: 8, CHANGES: 9, REASON: 10, STANDS: 11 };

function resultCorrectionKey_(configId, fileId, attempt) {
  return String(configId).trim() + "|" + String(fileId).trim() + "|" + (Number(attempt) || 0);
}

// Every save, oldest first: the tab's rows, or [] with no tab.
function resultCorrectionRows_(ss) {
  const sheet = ss.getSheetByName(RESULT_CORRECTIONS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, RESULT_CORRECTIONS_HEADERS.length).getValues();
}

// { resultCorrectionKey_: true } for the work whose latest save stands. A tab
// that can't be read is logged: it never stops a dashboard from loading.
function standingCorrections_(ss) {
  const out = {};
  let rows = [];
  try { rows = resultCorrectionRows_(ss); } catch (e) { Logger.log("[S94] ResultCorrections unreadable: " + e.message); }
  rows.forEach(function (r) {
    const key = resultCorrectionKey_(r[RC.CONFIG_ID], r[RC.FILE_ID], r[RC.ATTEMPT]);
    if (String(r[RC.STANDS]).trim() === "YES") out[key] = true;
    else delete out[key];
  });
  return out;
}

// Whether the result on this Ledger row now is one the teacher changed.
function isCorrectedRow_(standing, row) {
  return !!standing[resultCorrectionKey_(row[LEDGER.CONFIG_ID], row[LEDGER.FILE_ID], row[LEDGER.CHECK_COUNT])];
}
