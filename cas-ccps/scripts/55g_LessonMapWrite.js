// =============================================================================
// FILE: 55g_LessonMapWrite.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger)
// TRIGGERS: the nightly lesson rollout (58) calls lessonMapWrite_;
//   refreshLessonMap() from the editor.
// PURPOSE: Writes the LessonMap tab (55f's map) for every course, with the
// Canvas column from each course's newest gradebook export (58's reader) and
// the recorded pairs (52e).
//
//   lessonMapWrite_(ss, now)   the tab; { rows, courses }
//   refreshLessonMap()         from the editor
//
// DATA BOUNDARY: lesson definitions, Canvas assignment titles and IDs,
// competency IDs; no student data. The gradebook exports are read for their
// assignment columns only.
// =============================================================================

// Rewrites the tab from every course this install teaches. Canvas is read
// once: the newest export per course and the recorded pairs.
function lessonMapWrite_(ss, now) {
  now = now || new Date();
  const tz = Session.getScriptTimeZone();
  const drafts = _lmDrafts_(ss);
  const schedule = _lsRows_();
  let exports = {}, recorded = {};
  try {
    exports = _lrExportsByCourse_(_criFindExports_(getConfig_()));
    recorded = canvasPairingRead_(ss);
  } catch (e) {
    Logger.log("[S55g] Canvas exports not read (" + e.message + "): the map's Canvas column says no export.");
  }
  let rubrics = {};
  try { rubrics = _loadAllRubrics_() || {}; } catch (e) {
    Logger.log("[S55g] CompetencyRubrics not read (" + e.message + "): no uncovered competencies listed.");
  }
  const rows = [];
  const courses = schoolCourseCodes_();
  const ctx = { drafts: drafts, schedule: schedule, rubrics: rubrics, fromTab: _lmFromTab_(), today: ymd_(now, tz),
    canvas: function (course, keys) {
      if (!exports[course]) return null;
      const pairs = canvasCoursePairs_(course, exports[course].assignments, recorded, keys);
      // Unpaired: no lesson has its ID, and no lesson is unsure about its title.
      const usedId = {}, unsureTitle = {};
      Object.keys(pairs).forEach(function (k) {
        const p = pairs[k];
        if (p.status === "PAIRED") usedId[p.id] = true;
        if (p.status === "UNSURE") p.titles.forEach(function (t) { unsureTitle[t] = true; });
      });
      return { pairs: pairs, unpaired: exports[course].assignments.filter(function (x) {
        return !usedId[x.id] && !unsureTitle[x.title];
      }) };
    } };
  courses.forEach(function (course) {
    lessonMapCourse_(course, lessonMapInput_(course, ctx)).forEach(function (r) { rows.push(r); });
  });
  const sheet = ensureTab_(ss, LESSON_MAP_TAB, LESSON_MAP_HEADERS);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, LESSON_MAP_HEADERS.length).clearContent();
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, LESSON_MAP_HEADERS.length).setNumberFormat("@")
      .setValues(rows.map(function (r) { return r.map(function (v) { return String(v); }); }));
  }
  return { rows: rows.length, courses: courses.length };
}

function refreshLessonMap() {
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const r = lessonMapWrite_(ss, new Date());
  Logger.log("[S55g] " + LESSON_MAP_TAB + ": " + r.rows + " row(s) for " + r.courses + " course(s).");
  return r;
}
