// =============================================================================
// FILE: 55h_LessonMapPanel.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard)
// TRIGGERS: none; the 📅 Lessons panel's "Lesson map" calls it
//   (55h_LessonMapScript.html).
//
// PURPOSE: One course's lesson map (55f) in the dashboard, so the teacher
// never opens the Ledger's LessonMap tab: every lesson, open draft and
// Canvas-only assignment, each stage filled or blank, the next step, and
// the course's competencies no lesson lists. Built when it is opened, from
// the lessons, drafts, schedule and competencies as they are now. The
// Canvas column is the one exception: it comes from the tab's last write by
// the nightly rollout (55g), which reads the gradebook exports, and the
// panel says when that ran.
//
// DATA BOUNDARY: lesson definitions, Canvas assignment titles and IDs,
// competency IDs; no student data. Writes nothing.
// =============================================================================

/** { success, course, headers, rows, canvasAsOf } or { success: false, error }. */
function getLessonMap(course) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  course = String(course || "").trim();
  if (schoolCourseCodes_().indexOf(course) === -1) return { success: false, error: "No course " + course + "." };
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const tz = Session.getScriptTimeZone();
  const schedule = {};
  const all = lessonScheduleRows_(ss, tz);
  schedule[course] = (all[course] || []).filter(function (r) { return lessonGet_(r.key); });
  let rubrics = {};
  try { rubrics = _loadAllRubrics_() || {}; } catch (e) { rubrics = {}; }
  const fromTab = lessonMapCanvasFromTab_(ss);
  const rows = lessonMapCourse_(course, lessonMapInput_(course, {
    drafts: _lmDrafts_(ss), schedule: schedule, rubrics: rubrics, fromTab: _lmFromTab_(), today: ymd_(new Date(), tz),
    canvas: function (c) { return fromTab[c] || null; },
  }));
  const run = _tdLastRollout_(ss).at;
  return { success: true, course: course, headers: LESSON_MAP_HEADERS.slice(1),
    rows: rows.map(function (r) { return r.slice(1).map(String); }),
    canvasAsOf: run ? Utilities.formatDate(run, tz, "EEE MMM d, h:mm a") : "" };
}
