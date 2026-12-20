// =============================================================================
// FILE: 55f_LessonMap.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger) and the Teacher
//           Dashboard (cas-ccps:teacher-dashboard: 55h shows a course's map
//           in the 📅 Lessons panel).
// TRIGGERS: none here. 55g writes the tab (the nightly rollout, 58, and
//   refreshLessonMap()); 55h builds a course's map when the teacher opens it.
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
// pairs, CompetencyRubrics. 55g writes nothing but its own tab, rewritten
// whole each time, so a hand edit there doesn't last; 55h writes nothing.
//
//   lessonMapCourse_(course, input)   one course's rows, pure
//   lessonMapInput_(course, ctx)      lessonMapCourse_'s input, from what
//                                     55g and 55h each read
//   lessonMapCanvasFromTab_(ss)       the Canvas column as the tab last had
//                                     it, for the dashboard (55h), which
//                                     doesn't read the gradebook exports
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
  schedule: "Schedule it: a start date in 📅 Lessons",
  held: "Held: Release it in 📅 Lessons to open it",
  unsure: "Pair it: choose its Canvas assignment in the Canvas column (📅 Lessons, Lesson map)",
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
      p.status === "UNSURE" ? "can't tell: " + _lmUnsureText_(p) : "not yet";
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

// An UNSURE pair's candidates, each with its Canvas ID: "A (ID 1) or B (ID 2)"
// (two with one title, a cartridge imported twice, are told apart by ID).
function _lmUnsureText_(p) {
  if (!p.choices) return p.titles.join(" or ");
  return p.choices.map(function (c) { return c.title + " (ID " + c.id + ")"; }).join(" or ");
}

// _lmUnsureText_ read back: { status: "UNSURE", titles, choices }. A title
// may hold " or "; the IDs mark where each candidate ends.
function _lmUnsureOf_(text) {
  const choices = [];
  const re = / \(ID ([^)]+)\)(?: or |$)/g;
  let m, from = 0;
  while ((m = re.exec(text))) {
    choices.push({ id: m[1], title: text.slice(from, m.index) });
    from = re.lastIndex;
  }
  if (!choices.length) return { status: "UNSURE", titles: text.split(" or ") };
  const titles = [];
  choices.forEach(function (c) { if (titles.indexOf(c.title) === -1) titles.push(c.title); });
  return { status: "UNSURE", titles: titles, choices: choices };
}

// One course's lessonMapCourse_ input. ctx: { drafts, schedule (by course),
// canvas(course, keys) -> canvas or null, rubrics (32's map), fromTab
// ({ key: true } for the Lessons tab's), today }.
function lessonMapInput_(course, ctx) {
  const keys = lessonOrder_(course);
  const rubrics = ctx.rubrics || {};
  const tasks = Object.keys(rubrics).filter(function (id) {
    return String(rubrics[id].course) === course || id.indexOf(course + "-") === 0;
  }).sort(function (a, b) { return (rubrics[a].task_number || 0) - (rubrics[b].task_number || 0); })
    .map(function (id) { return { id: id, text: String(rubrics[id].competency_text || "") }; });
  return {
    lessons: keys.map(function (k) { return { key: k, record: lessonGet_(k), fromTab: !!(ctx.fromTab || {})[k] }; }),
    drafts: (ctx.drafts || {})[course] || [], schedule: (ctx.schedule || {})[course] || [],
    canvas: ctx.canvas(course, keys), tasks: tasks, today: ctx.today,
  };
}

// The lessons from the Lessons tab, { key: true }.
function _lmFromTab_() {
  const out = {};
  lessonsTabRows_().forEach(function (r) { out[r.key] = true; });
  return out;
}

// The Canvas column as the tab's last write had it, by course, in
// lessonMapCourse_'s canvas shape: null for a course with no export (or not
// in the tab yet). A lesson the tab doesn't list yet has no pair.
function lessonMapCanvasFromTab_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(LESSON_MAP_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const H = LESSON_MAP_HEADERS;
  const at = function (h) { return H.indexOf(h); };
  sheet.getRange(2, 1, sheet.getLastRow() - 1, H.length).getValues().forEach(function (r) {
    const course = String(r[at("Course")]).trim();
    const key = String(r[at("Lesson")]).trim();
    const source = String(r[at("Source")]);
    const text = String(r[at("Canvas")]);
    if (!course) return;
    if (!(course in out)) out[course] = { pairs: {}, unpaired: [] };
    const c = out[course];
    if (c === null) return;
    const only = /^Canvas only \(ID (.*)\)$/.exec(source);
    if (only) { c.unpaired.push({ id: only[1], title: String(r[at("Title")]) }); return; }
    if (!key || /^draft /.test(source)) return;
    if (text === "no export") { out[course] = null; return; }
    if (text.indexOf("on Canvas: ") === 0) c.pairs[key] = { status: "PAIRED", title: text.slice("on Canvas: ".length) };
    else if (text.indexOf("can't tell: ") === 0) c.pairs[key] = _lmUnsureOf_(text.slice("can't tell: ".length));
  });
  return out;
}
