// =============================================================================
// FILE: 55c_Lessons.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger), Teacher Dashboard
//           (cas-ccps:teacher-dashboard), Student Dashboard
//           (cas-ccps:student-dashboard): every project that reads lessons.
// TRIGGERS: none.
//
// PURPOSE: The one way code reads the lessons an install teaches. Every
// reader goes through these functions, never through the generated globals
// (55b's LESSON_ASSIGNMENTS, LESSON_ORDER and LESSON_PARTS; 13c's
// DASH_LESSON_INFO and DASH_LESSON_ORDER); lesson-accessor.test.js holds
// every reader to them (meta/PLAN_COURSE_LIBRARY_2026-12.md, phases 1-2).
//
// Two sources. The library's lessons are built into the code (55b, 13c).
// The install's own are rows of the Central Ledger's Lessons tab
// (LESSONS_TAB_HEADERS), one per lesson. A LIVE row wins over a built-in
// lesson with the same key, or adds a lesson; any other status is ignored.
// With no tab, or no LIVE row, every function returns the generated data
// itself. A row that can't be used (bad JSON, a key that doesn't match its
// course, a record without its fields) is skipped, never half-applied, and
// named by lessonsTabProblems_() for the data axioms (92, R7).
//
// The tab is read once per run and kept in the script cache for
// LESSONS_CACHE_SECONDS, so an edit by hand shows within that time;
// lessonsTabForget_() makes the next read fresh.
//
// A function ending in All_ returns the whole map, or null in a project that
// doesn't carry that data: the Student Dashboard has no 55b, so its lesson
// records stay null there and only its card text (13c) takes the tab's rows.
// The others return one entry: a lesson record, a course's order ([] when it
// has none) or a lesson's parts (undefined when it has none).
//
// DATA BOUNDARY: lesson definitions only, no student data.
// =============================================================================

const LESSONS_TAB = "Lessons";
// record_json: the lesson's 55b record. parts_json: its parts (55b's
// LESSON_PARTS entry), blank for none. card_json: its Student Dashboard card
// (13c's entry, without n), blank to make a plain one from the record.
// position: its place in the course's teaching order, 1 first, blank to keep
// a built-in lesson's place or put a new one last.
const LESSONS_TAB_HEADERS = ["key", "course", "status", "position", "record_json", "parts_json",
  "card_json", "updated_at", "updated_by", "note"];
const LESSONS_LIVE = "LIVE";
const LESSONS_CACHE_KEY = "CAS_LESSONS_TAB_V1";
const LESSONS_CACHE_SECONDS = 600;
const LESSONS_CARD_MILESTONES = 3; // 13c's MAX_MILESTONES

let _lessonsTabMemo_ = null;
let _lessonsTabUnread_ = false; // the memo is empty because the read failed
let _lessonsMergedMemo_ = null;

// ── The generated data, with the tab's LIVE rows over it ──────────────────

/** Every lesson record by key ("8175-L01"), or null where 55b isn't loaded. */
function lessonAll_() {
  if (typeof LESSON_ASSIGNMENTS === "undefined") return null;
  return _lessonsMerged_().assignments || LESSON_ASSIGNMENTS;
}

/** One lesson record, or undefined. */
function lessonGet_(key) {
  return (lessonAll_() || {})[key];
}

/** Each course's lesson keys in teaching order, or null where 55b isn't loaded. */
function lessonOrderAll_() {
  if (typeof LESSON_ORDER === "undefined") return null;
  return _lessonsMerged_().order || LESSON_ORDER;
}

/** One course's lesson keys in teaching order ([] when it has none). */
function lessonOrder_(code) {
  return (lessonOrderAll_() || {})[code] || [];
}

/** Each lesson's parts by lesson key, or null where 55b isn't loaded. */
function lessonPartsAll_() {
  if (typeof LESSON_PARTS === "undefined") return null;
  return _lessonsMerged_().parts || LESSON_PARTS;
}

/** One lesson's parts, or undefined when it has none. */
function lessonParts_(key) {
  return (lessonPartsAll_() || {})[key];
}

/** The Student Dashboard's card text by lesson key (13c), or null where it isn't loaded. */
function dashLessonInfoAll_() {
  if (typeof DASH_LESSON_INFO === "undefined") return null;
  return _lessonsMerged_().dashInfo || DASH_LESSON_INFO;
}

/** The Student Dashboard's teaching order by course (13c), or null where it isn't loaded. */
function dashLessonOrderAll_() {
  if (typeof DASH_LESSON_ORDER === "undefined") return null;
  return _lessonsMerged_().dashOrder || DASH_LESSON_ORDER;
}

// ── The Lessons tab ───────────────────────────────────────────────────────

/** The tab's usable LIVE rows: [{ key, course, position, record, parts, card }]. */
function lessonsTabRows_() {
  return _lessonsTab_().rows;
}

/** The tab's rows that can't be used: [{ row, key, why }]. */
function lessonsTabProblems_() {
  return _lessonsTab_().problems;
}

/** Forget what was read, so the next read is of the tab itself. */
function lessonsTabForget_() {
  _lessonsTabMemo_ = null;
  _lessonsTabUnread_ = false;
  _lessonsMergedMemo_ = null;
  try { CacheService.getScriptCache().remove(LESSONS_CACHE_KEY); } catch (e) { /* nothing cached */ }
}

/** Reads the tab now, or throws: where a failed read would put a built-in lesson over a teacher's own version of it (53). */
function lessonsTabSure_() {
  lessonsTabForget_();
  _lessonsTab_();
  if (_lessonsTabUnread_) throw new Error("The Lessons tab couldn't be read, so no assignment was checked. Try again.");
}

/** This run reads only the built-in lessons: for a page that opens no sheet (the demo). */
function lessonsUseBuiltInOnly_() {
  _lessonsTabMemo_ = { rows: [], problems: [] };
  _lessonsMergedMemo_ = null;
}

function _lessonsTab_() {
  if (!_lessonsTabMemo_) _lessonsTabMemo_ = lessonsTabParse_(_lessonsTabValues_());
  return _lessonsTabMemo_;
}

// The tab's values, header first; [] without the tab. A failed read isn't
// cached, so the next run tries again.
function _lessonsTabValues_() {
  try {
    const hit = CacheService.getScriptCache().get(LESSONS_CACHE_KEY);
    if (hit) return JSON.parse(hit);
  } catch (e) { /* cache unavailable: read the tab */ }
  let values;
  try {
    const id = getConfig_().ledgerSsId;
    const sheet = id ? SpreadsheetApp.openById(id).getSheetByName(LESSONS_TAB) : null;
    values = sheet && sheet.getLastRow() >= 2
      ? sheet.getRange(1, 1, sheet.getLastRow(), Math.min(sheet.getLastColumn(), LESSONS_TAB_HEADERS.length)).getValues()
      : [];
  } catch (e) {
    console.warn("[S55c] The Lessons tab couldn't be read (" + String(e && e.message || e).slice(0, 120) +
      "); this run uses the built-in lessons only.");
    _lessonsTabUnread_ = true;
    return [];
  }
  try {
    CacheService.getScriptCache().put(LESSONS_CACHE_KEY, JSON.stringify(values), LESSONS_CACHE_SECONDS);
  } catch (e) { /* too large to cache: read each run */ }
  return values;
}

/**
 * The tab's values (header first) as { rows, problems }. A row is used only
 * when it is LIVE and whole; the first LIVE row for a key wins and a later one
 * is a problem.
 */
function lessonsTabParse_(values) {
  const out = { rows: [], problems: [] };
  if (!values || values.length < 2) return out;
  const head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const col = {};
  LESSONS_TAB_HEADERS.forEach(function (h) { col[h] = head.indexOf(h); });
  const missing = ["key", "course", "status", "record_json"].filter(function (h) { return col[h] === -1; });
  if (missing.length) {
    out.problems.push({ row: 1, key: "", why: "the header has no " + missing.join(", ") });
    return out;
  }
  const cell = function (r, h) { return col[h] === -1 ? "" : String(r[col[h]] === undefined ? "" : r[col[h]]).trim(); };
  const seen = {};
  values.slice(1).forEach(function (r, i) {
    const row = i + 2, key = cell(r, "key"), course = cell(r, "course");
    if (!key && !course) return;
    if (cell(r, "status").toUpperCase() !== LESSONS_LIVE) return;
    const bad = function (why) { out.problems.push({ row: row, key: key, why: why }); };
    if (!/^\d{4}$/.test(course)) return bad("the course isn't a four-digit code");
    if (key.indexOf(course + "-") !== 0 || !/^\d{4}-[A-Za-z0-9-]+$/.test(key)) return bad("the key doesn't start with its course");
    if (seen[key]) return bad("row " + seen[key] + " is already the LIVE row for this key");
    const pos = cell(r, "position");
    if (pos && !/^[1-9]\d*$/.test(pos)) return bad("the position isn't a whole number from 1");
    const record = _lessonsJson_(cell(r, "record_json"));
    if (!record || Array.isArray(record)) return bad("record_json isn't a JSON object");
    if (record.key !== key || String(record.code) !== course) return bad("record_json's key or course doesn't match the row");
    if (!String(record.unitName || "").trim() || !String(record.promptText || "").trim()) return bad("record_json has no unitName or promptText");
    if (!Array.isArray(record.milestones) || !Array.isArray(record.milestoneCompetencyIds)) return bad("record_json has no milestones");
    let parts = null, card = null;
    if (cell(r, "parts_json")) {
      parts = _lessonsJson_(cell(r, "parts_json"));
      if (!Array.isArray(parts) || !parts.length) return bad("parts_json isn't a list of parts");
      const wrong = parts.filter(function (p) { return !p || String(p.key || "").indexOf(key + "-P") !== 0; });
      if (wrong.length) return bad("a part's key doesn't start with " + key + "-P");
    }
    if (cell(r, "card_json")) {
      card = _lessonsJson_(cell(r, "card_json"));
      if (!card || Array.isArray(card) || !Array.isArray(card.iCan)) return bad("card_json isn't a card with iCan");
    }
    seen[key] = row;
    out.rows.push({ key: key, course: course, position: pos ? Number(pos) : 0, record: record, parts: parts, card: card });
  });
  return out;
}

function _lessonsJson_(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

// The merged maps, made once per run, only when the tab has LIVE rows: {}
// otherwise, so every accessor returns the generated object itself.
function _lessonsMerged_() {
  if (_lessonsMergedMemo_) return _lessonsMergedMemo_;
  const rows = lessonsTabRows_();
  const m = {};
  if (rows.length) {
    if (typeof LESSON_ASSIGNMENTS !== "undefined") {
      m.assignments = Object.assign({}, LESSON_ASSIGNMENTS);
      rows.forEach(function (x) { m.assignments[x.key] = x.record; });
    }
    if (typeof LESSON_PARTS !== "undefined") {
      m.parts = Object.assign({}, LESSON_PARTS);
      rows.forEach(function (x) { if (x.parts) m.parts[x.key] = x.parts; else delete m.parts[x.key]; });
    }
    if (typeof LESSON_ORDER !== "undefined") m.order = lessonsPlace_(LESSON_ORDER, rows);
    if (typeof DASH_LESSON_ORDER !== "undefined") m.dashOrder = lessonsPlace_(DASH_LESSON_ORDER, rows);
    if (typeof DASH_LESSON_INFO !== "undefined" && m.dashOrder) {
      const cards = {};
      rows.forEach(function (x) { cards[x.key] = x.card || lessonsPlainCard_(x.record, x.parts); });
      m.dashInfo = {};
      Object.keys(m.dashOrder).forEach(function (code) {
        m.dashOrder[code].forEach(function (key, i) {
          const base = cards[key] || DASH_LESSON_INFO[key];
          if (base) m.dashInfo[key] = Object.assign({}, base, { n: i + 1 });
        });
      });
    }
  }
  _lessonsMergedMemo_ = m;
  return m;
}

/**
 * Each course's order with the rows placed: a row whose key is already in its
 * course keeps its place unless it gives a position; a new key goes at its
 * position, or last. Courses the rows don't touch keep their own arrays.
 */
function lessonsPlace_(order, rows) {
  const out = Object.assign({}, order);
  const byCourse = {};
  rows.forEach(function (x) { (byCourse[x.course] = byCourse[x.course] || []).push(x); });
  Object.keys(byCourse).forEach(function (code) {
    const list = (order[code] || []).slice();
    byCourse[code].forEach(function (x) {
      const at = list.indexOf(x.key);
      if (at !== -1 && !x.position) return;
      if (at !== -1) list.splice(at, 1);
      if (x.position) list.splice(Math.min(x.position - 1, list.length), 0, x.key);
      else list.push(x.key);
    });
    out[code] = list;
  });
  return out;
}

/**
 * A card for a lesson the tab gives none: the task's title, and its first
 * milestone competencies without the student's words (the card shows a
 * competency only with them). 13c's builder makes the full card.
 */
function lessonsPlainCard_(record, parts) {
  const first = String(record.promptText || "").split("\n")[0].trim();
  const ids = [];
  (record.milestoneCompetencyIds || []).forEach(function (id) {
    id = String(id || "").trim();
    if (id && ids.length < LESSONS_CARD_MILESTONES && ids.indexOf(id) === -1) ids.push(id);
  });
  const card = {
    task: first.replace(/^(Assignment|Project|Discussion|Extra Credit|Activity)\s*:\s*/i, "").trim(),
    m: ids.length,
    iCan: ids.map(function (id) { return { id: id, text: "" }; }),
  };
  if (parts && parts.length) card.parts = parts.map(function (p) { return String(p.objective || "").trim(); });
  return card;
}
