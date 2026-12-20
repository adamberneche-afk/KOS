// =============================================================================
// FILE: 51d_CourseStartDashboard.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard)
// TRIGGERS: none; the 📅 Lessons panel's "Start a course" calls it
//   (51d_CourseStartScript.html).
//
// PURPOSE: Starts a course from the dashboard, with no Ledger tab or script
// editor: the teacher gives the course's code, word and title and chooses its
// CTE Resource Center export (.imscc); the preview says what starting would
// write, and starting writes it with 51c's own steps (csStartCourse_) and
// records the course as a LIVE row of the Courses tab, so the Ledger's
// readers (55e) see the same course either way. A course already started can
// be started again from a newer export: its competency rows are replaced.
//
// The Ledger project keeps its own caches of the rubrics and the course list
// for up to 10 minutes, so its next runs see a course started here within
// that time.
//
// DATA BOUNDARY: curriculum data only, no student data.
// =============================================================================

const CSD_MAX_BYTES = 20 * 1024 * 1024; // as the turn-in check's ZIP

/**
 * opts: { code, word, title, name, base64, apply }. { success, applied,
 * code, title, competencies, optional, dutyAreas, withoutQuestions, again }
 * or { success: false, error }.
 */
function startCourseFromDashboard(opts) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  opts = opts || {};
  const spec = { code: String(opts.code || "").trim(), word: String(opts.word || "").trim(),
    title: String(opts.title || "").trim(), exportFile: String(opts.name || "").trim() };
  const b64 = String(opts.base64 || "");
  if (!/\.(imscc|zip)$/i.test(spec.exportFile) || !b64) {
    return { success: false, error: "Choose the course's export from the CTE Resource Center (.imscc) first." };
  }
  if (Math.floor(b64.length * 3 / 4) > CSD_MAX_BYTES) return { success: false, error: "That export is over 20 MB." };
  let files = null;
  const readFiles = function () {
    if (files === null) files = csZipTextFiles_(Utilities.newBlob(Utilities.base64Decode(b64), "application/zip", spec.exportFile));
    return files;
  };
  const run = function () {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const tab = csCoursesTab_(ss);
    const mine = tab.rows.filter(function (r) { return r.code === spec.code; })[0] || null;
    const c = csStartCourse_(ss, spec, function () {
      try { return readFiles(); } catch (e) { throw new Error("that file couldn't be opened as a course export: " + e.message); }
    }, !!opts.apply, csOtherRubrics_());
    if (c.problem) return { success: false, error: c.problem.charAt(0).toUpperCase() + c.problem.slice(1) + "." };
    const again = !!(mine && mine.status.toUpperCase() === COURSES_LIVE);
    if (opts.apply) {
      const r = mine || _csdAppendRow_(tab, spec);
      if (mine) {
        ["word", "title", "export_file"].forEach(function (h) {
          if (tab.col(h) !== -1) tab.sheet.getRange(r.row, tab.col(h) + 1).setValue(h === "export_file" ? spec.exportFile : spec[h]);
        });
      }
      csMarkLive_(tab, r, c, "Started from the dashboard, " + spec.exportFile);
      csForget_();
    }
    return { success: true, applied: !!opts.apply, again: again, code: c.code, title: c.title, competencies: c.competencies,
      optional: c.optional, dutyAreas: c.dutyAreas, withoutQuestions: c.withoutQuestions };
  };
  if (!opts.apply) return run();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, error: "Another change is being saved; try again in a minute." };
  try {
    return run();
  } finally {
    lock.releaseLock();
  }
}

// A new Courses row for the spec; its row as csCoursesTab_ gives it.
function _csdAppendRow_(tab, spec) {
  const row = { code: spec.code, word: spec.word, title: spec.title, export_file: spec.exportFile };
  tab.sheet.appendRow(COURSES_TAB_HEADERS.map(function (h) { return row[h] !== undefined ? row[h] : ""; }));
  return { row: tab.sheet.getLastRow(), code: spec.code };
}
