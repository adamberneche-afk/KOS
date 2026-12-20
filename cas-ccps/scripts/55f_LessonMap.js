// =============================================================================
// FILE: 55f_LessonMap.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger)
// TRIGGERS: the nightly lesson rollout (58) rewrites the tab; refreshLessonMap()
//   from the editor.
// PURPOSE: The LessonMap tab: every lesson of each course, from wherever it started, with the stages it has and the next step for the first it lacks.
//
// A lesson can start anywhere: a lesson CAS already has, a teacher's draft in
// the lesson editor (65), or an assignment already in the course's Canvas.
// Each goes through the same stages, and the map shows each stage filled or
// blank:
//
//   Text          the lesson's title, objective, warm-up anchor, vocabulary
//                 and student task (a draft: also its activity)
//   Competencies  its VDOE tasks with tiers: one primary, one or two
//                 secondary, the rest tertiary
//   In CAS        LIVE, or a draft's status (DRAFT, SUBMITTED, PROPOSED,
//                 ACCEPTED, RETURNED); a live lesson's open edit is named
//   Scheduled     its start date in LessonSchedule (55), or HELD
//   Canvas        its pair in the course's newest gradebook export (52e)
//
// and "Next step" names where the first blank is filled. Below each course's
// lessons: each Canvas assignment no lesson is paired with, and each of the
// course's tasks (CompetencyRubrics, 32) no lesson lists.
//
// The map only reads: the lessons (55c), the LessonDrafts tab (65's
// columns, read by header name), LessonSchedule, the Canvas exports and
// pairs, CompetencyRubrics. It writes nothing but its own tab, rewritten
// whole each time, so a hand edit there doesn't last.
//
//   lessonMapCourse_(course, input)   one course's rows, pure
//   lessonMapWrite_(ss, now)          the tab; { rows, courses }
//   refreshLessonMap()                from the editor
//
// DATA BOUNDARY: lesson definitions, Canvas assignment titles and IDs,
// competency IDs; no student data.
// =============================================================================

const LESSON_MAP_TAB = "LessonMap";
const LESSON_MAP_HEADERS = ["Course", "Lesson", "Title", "Source", "Text", "Competencies", "In CAS", "Scheduled",
  "Canvas", "Next step"];
const LESSON_MAP_DONE_DRAFTS = ["MERGED", "WITHDRAWN"];

// The text a live lesson needs, by its record's field, and a draft's (65's
// required fields), each with its name on the map.
const LESSON_MAP_TEXT = [["unitName", "title"], ["objective", "objective"], ["warmupAnchor", "warm-up anchor"],
  ["vocabulary", "vocabulary"], ["promptText", "student task"]];
const LESSON_MAP_DRAFT_TEXT = [["title", "title"], ["objective", "objective"], ["activity", "activity"],
  ["warmupAnchor", "warm-up anchor"], ["vocabulary", "vocabulary"]];

const LESSON_MAP_NEXT = {
  canvasOnly: "Bring it into CAS: give the designer its Canvas description, then paste the block in 📅 Lessons (Paste from your designer)",
  text: "Lesson text: the designer, from your own material",
  competencies: "Competencies: the designer, with the course's competencies file (📅 Lessons, Paste from your designer)",
  DRAFT: "Submit the draft in 📅 Lessons",
  RETURNED: "Revise and submit the draft again in 📅 Lessons",
  SUBMITTED: "Waiting for its proposal to be built",
  PROPOSED: "Accept or return the proposal in 📅 Lessons",
  ACCEPTED: "Waiting to go live",
  schedule: "Schedule it: a start date in LessonSchedule",
  held: "Held in LessonSchedule: clear the hold to open it",
  unsure: "Pair it by its Canvas ID in the CanvasAssignments tab",
  noExport: "Export the course's Canvas gradebook, so the map can see Canvas",
  cartridge: "Nothing: the weekly cartridge carries it to Canvas",
  notOnCanvas: "Post it in Canvas (it opened before the weekly cartridge could carry it), then export again",
  uncovered: "No lesson lists it: design one with the designer, or add it to a lesson's competencies",
  done: "",
};

// A lesson's tiers from its record: the first milestone's competency is the
// primary, the other milestones' the secondary (65's reading), and
// tertiaryCompetencyIds the tertiary.
function _lmTiersOfRecord_(a) {
  const ms = (a.milestoneCompetencyIds || []).filter(Boolean);
  return { primary: ms[0] || "", secondary: ms.slice(1), tertiary: (a.tertiaryCompetencyIds || []).slice() };
}

function _lmTiersText_(t) {
  if (!t.primary) return "";
  return ["P " + t.primary, t.secondary.length ? "S " + t.secondary.join(", ") : "",
    t.tertiary.length ? "T " + t.tertiary.join(", ") : ""].filter(Boolean).join("; ");
}

function _lmMissing_(obj, fields) {
  return fields.filter(function (f) { return !String(obj[f[0]] === undefined || obj[f[0]] === null ? "" : obj[f[0]]).trim(); })
    .map(function (f) { return f[1]; });
}

// input: {
//   lessons:  [{ key, record, fromTab }] in teaching order
//   drafts:   [{ draftId, kind, key, status, fields }] not MERGED or WITHDRAWN
//   schedule: [{ key, start, hold }]
//   canvas:   null with no export, else { pairs: { key: 52e result },
//             unpaired: [{ id, title }] }
//   tasks:    [{ id, text }] the course's competencies
//   today:    "yyyy-MM-dd"
// }. Returns rows in LESSON_MAP_HEADERS' order.
function lessonMapCourse_(course, input) {
  const rows = [];
  const sched = {};
  (input.schedule || []).forEach(function (s) { sched[s.key] = s; });
  const editOf = {};
  (input.drafts || []).forEach(function (d) { if (d.kind !== "NEW" && d.key) editOf[d.key] = d; });
  const covered = {};
  const canvas = input.canvas;

  (input.lessons || []).forEach(function (l) {
    const a = l.record || {};
    (a.competencyIds || []).forEach(function (id) { covered[id] = true; });
    const missing = _lmMissing_(a, LESSON_MAP_TEXT);
    const tiers = _lmTiersOfRecord_(a);
    const edit = editOf[l.key];
    const s = sched[l.key];
    const p = canvas ? (canvas.pairs[l.key] || { status: "NONE" }) : null;
    const canvasText = !canvas ? "no export" : p.status === "PAIRED" ? "on Canvas: " + p.title :
      p.status === "UNSURE" ? "can't tell: " + p.titles.join(" or ") : "not yet";
    let next = LESSON_MAP_NEXT.done;
    if (missing.length) next = LESSON_MAP_NEXT.text + " (" + missing.join(", ") + ")";
    else if (!tiers.primary) next = LESSON_MAP_NEXT.competencies;
    else if (!s) next = LESSON_MAP_NEXT.schedule;
    else if (s.hold) next = LESSON_MAP_NEXT.held;
    else if (!canvas) next = LESSON_MAP_NEXT.noExport;
    else if (p.status === "UNSURE") next = LESSON_MAP_NEXT.unsure;
    else if (p.status !== "PAIRED") next = s.start > input.today ? LESSON_MAP_NEXT.cartridge : LESSON_MAP_NEXT.notOnCanvas;
    rows.push([course, l.key, a.unitName || "", l.fromTab ? "Ledger lesson" : "built in",
      missing.length ? "missing: " + missing.join(", ") : "filled", _lmTiersText_(tiers) || "none",
      "LIVE" + (edit ? "; edit " + edit.status : ""), s ? (s.hold ? "HELD " : "") + s.start : "",
      canvasText, next]);
  });

  (input.drafts || []).forEach(function (d) {
    if (d.kind !== "NEW") return;
    const f = d.fields || {};
    const missing = _lmMissing_(f, LESSON_MAP_DRAFT_TEXT);
    if (!String(f.promptText || f.brief || "").trim()) missing.push("student task");
    const tiers = { primary: String(f.primary || ""), secondary: f.secondary || [], tertiary: f.tertiary || [] };
    let next = LESSON_MAP_NEXT[d.status] || "";
    if (missing.length) next = LESSON_MAP_NEXT.text + " (" + missing.join(", ") + ")";
    else if (!tiers.primary) next = LESSON_MAP_NEXT.competencies;
    rows.push([course, d.key || "", f.title || "", "draft " + d.draftId,
      missing.length ? "missing: " + missing.join(", ") : "filled", _lmTiersText_(tiers) || "none",
      d.status, "", "after it is live", next]);
  });

  if (canvas) {
    canvas.unpaired.forEach(function (x) {
      rows.push([course, "", x.title, "Canvas only (ID " + x.id + ")", "not in CAS", "none", "", "", "on Canvas",
        LESSON_MAP_NEXT.canvasOnly]);
    });
  }
  (input.tasks || []).forEach(function (t) {
    if (covered[t.id]) return;
    rows.push([course, "", t.id + " " + t.text, "uncovered competency", "", "", "", "", "",
      LESSON_MAP_NEXT.uncovered]);
  });
  return rows;
}

// The LessonDrafts tab's open rows by course (65's columns, by header name).
function _lmDrafts_(ss) {
  const out = {};
  const sheet = ss.getSheetByName("LessonDrafts");
  if (!sheet || sheet.getLastRow() < 2) return out;
  const data = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const at = hdrMap_(data[0], { id: "draft_id", kind: "kind", course: "course", key: "lesson_key", status: "status",
    fields: "fields_json" }, "LessonDrafts");
  data.slice(1).forEach(function (r) {
    const status = String(r[at.status]).trim();
    if (!String(r[at.id]).trim() || LESSON_MAP_DONE_DRAFTS.indexOf(status) !== -1) return;
    let fields = {};
    try { fields = JSON.parse(String(r[at.fields] || "{}")) || {}; } catch (e) { fields = {}; }
    const course = String(r[at.course]).trim();
    (out[course] = out[course] || []).push({ draftId: String(r[at.id]).trim(), kind: String(r[at.kind]).trim(),
      key: String(r[at.key]).trim(), status: status, fields: fields });
  });
  return out;
}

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
    Logger.log("[S55f] Canvas exports not read (" + e.message + "): the map's Canvas column says no export.");
  }
  let rubrics = {};
  try { rubrics = _loadAllRubrics_() || {}; } catch (e) {
    Logger.log("[S55f] CompetencyRubrics not read (" + e.message + "): no uncovered competencies listed.");
  }
  const fromTab = {};
  lessonsTabRows_().forEach(function (r) { fromTab[r.key] = true; });
  const rows = [];
  const courses = schoolCourseCodes_();
  courses.forEach(function (course) {
    const keys = lessonOrder_(course);
    let canvas = null;
    if (exports[course]) {
      const pairs = canvasCoursePairs_(course, exports[course].assignments, recorded, keys);
      // Unpaired: no lesson has its ID, and no lesson is unsure about its title.
      const usedId = {}, unsureTitle = {};
      Object.keys(pairs).forEach(function (k) {
        const p = pairs[k];
        if (p.status === "PAIRED") usedId[p.id] = true;
        if (p.status === "UNSURE") p.titles.forEach(function (t) { unsureTitle[t] = true; });
      });
      canvas = { pairs: pairs, unpaired: exports[course].assignments.filter(function (x) {
        return !usedId[x.id] && !unsureTitle[x.title];
      }) };
    }
    const tasks = Object.keys(rubrics).filter(function (id) {
      return String(rubrics[id].course) === course || id.indexOf(course + "-") === 0;
    }).sort(function (a, b) { return (rubrics[a].task_number || 0) - (rubrics[b].task_number || 0); })
      .map(function (id) { return { id: id, text: String(rubrics[id].competency_text || "") }; });
    lessonMapCourse_(course, {
      lessons: keys.map(function (k) { return { key: k, record: lessonGet_(k), fromTab: !!fromTab[k] }; }),
      drafts: drafts[course] || [], schedule: schedule[course] || [], canvas: canvas, tasks: tasks,
      today: ymd_(now, tz),
    }).forEach(function (r) { rows.push(r); });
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
  Logger.log("[S55f] " + LESSON_MAP_TAB + ": " + r.rows + " row(s) for " + r.courses + " course(s).");
  return r;
}
