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
// A lesson whose title matches two Canvas assignments ("can't tell") gets a
// button per candidate: pairCanvasAssignment records the one chosen as a
// TEACHER row of CanvasAssignments (52e), kept by its Canvas ID, which the
// nightly run and the weekly cartridge then use. Until that run the map
// shows the choice from the row itself.
//
// DATA BOUNDARY: lesson definitions, Canvas assignment titles and IDs,
// competency IDs; no student data. Writes only a CanvasAssignments row, when
// the teacher chooses one.
// =============================================================================

/**
 * { success, course, headers, rows, choices, canvasAsOf } or { success: false,
 * error }. choices: { lessonKey: [{ id, title }] } for each lesson the map
 * can't pair, its Canvas candidates, for the teacher to choose one.
 */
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
  const canvas = _lmpWithChosen_(fromTab[course] || null, canvasPairingRead_(ss));
  const choices = {};
  if (canvas) {
    Object.keys(canvas.pairs).forEach(function (k) {
      const p = canvas.pairs[k];
      if (p.status === "UNSURE" && p.choices) choices[k] = p.choices;
    });
  }
  const rows = lessonMapCourse_(course, lessonMapInput_(course, {
    drafts: _lmDrafts_(ss), schedule: schedule, rubrics: rubrics, fromTab: _lmFromTab_(), today: ymd_(new Date(), tz),
    canvas: function () { return canvas; },
  }));
  const run = _tdLastRollout_(ss).at;
  return { success: true, course: course, headers: LESSON_MAP_HEADERS.slice(1),
    rows: rows.map(function (r) { return r.slice(1).map(String); }),
    choices: choices,
    canvasAsOf: run ? Utilities.formatDate(run, tz, "EEE MMM d, h:mm a") : "" };
}

// The tab's Canvas pairs with the teacher's choices since: an UNSURE lesson
// whose recorded row names one of its candidates is PAIRED with it.
function _lmpWithChosen_(canvas, recorded) {
  if (!canvas) return canvas;
  const pairs = {};
  Object.keys(canvas.pairs).forEach(function (k) {
    const p = canvas.pairs[k];
    const r = recorded[k];
    const chosen = p.status === "UNSURE" && p.choices && r ? p.choices.filter(function (c) { return c.id === r.id; })[0] : null;
    pairs[k] = chosen ? { status: "PAIRED", how: "RECORDED", id: chosen.id, title: chosen.title } : p;
  });
  return { pairs: pairs, unpaired: canvas.unpaired };
}

/**
 * The teacher's choice for a lesson the map can't pair: opts { course, key,
 * id }, the id one of that lesson's candidates. { success, title } or
 * { success: false, error }.
 */
function pairCanvasAssignment(opts) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  opts = opts || {};
  const course = String(opts.course || "").trim(), key = String(opts.key || "").trim(), id = String(opts.id || "").trim();
  if (schoolCourseCodes_().indexOf(course) === -1) return { success: false, error: "No course " + course + "." };
  if (lessonOrder_(course).indexOf(key) === -1) return { success: false, error: "No lesson " + key + " in " + course + "." };
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const p = ((lessonMapCanvasFromTab_(ss)[course] || { pairs: {} }).pairs || {})[key];
  const chosen = p && p.status === "UNSURE" && p.choices ? p.choices.filter(function (c) { return c.id === id; })[0] : null;
  if (!chosen) return { success: false, error: "That isn't one of the assignments the map found for this lesson. Open the map again." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, error: "Another change is being saved; try again in a minute." };
  try {
    canvasPairingSet_(ss, course, key, id, chosen.title, new Date());
  } finally {
    lock.releaseLock();
  }
  return { success: true, title: chosen.title };
}
