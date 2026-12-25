// =============================================================================
// FILE: 55e_Courses.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger) and Teacher Dashboard
//           (cas-ccps:teacher-dashboard).
// TRIGGERS: none.
//
// PURPOSE: The one way code reads a course's settings: its title, the title
// documents use, subject and persona. A course built into the code is a
// COURSE_TABLE row (00, generated from cas-ccps/data/courses/courses.json);
// a course the install started itself is a LIVE row of the Central Ledger's
// Courses tab (51c writes it), which wins for the same code. With no tab, or
// no LIVE row, courseInfo_() returns the table's row.
//
// The tab is read once per run and kept in the script cache for
// COURSES_CACHE_SECONDS; coursesTabForget_() makes the next read fresh.
//
// DATA BOUNDARY: course settings only, no student data.
// =============================================================================

const COURSES_TAB = "Courses";
// code: four digits. word: a word that names the course in a class's course
// name (SCHOOL_COURSES, 00). export_file: the CTE Resource Center export's
// name in Drive. status: NEW (fill in the row), LIVE once started (51c).
// competencies / optional: what the start wrote.
const COURSES_TAB_HEADERS = ["code", "word", "title", "doc_title", "subject", "persona", "export_file",
  "status", "competencies", "optional", "updated_at", "note"];
const COURSES_LIVE = "LIVE";
const COURSES_CACHE_KEY = "CAS_COURSES_TAB_V1";
const COURSES_CACHE_SECONDS = 600;

let _coursesTabMemo_ = null;
let _coursesTabUnread_ = false; // the memo is empty because the read failed

/**
 * One course's settings: { code, word, title, docTitle, subject, persona,
 * competencies } (competencies: the count a start wrote, 0 for a built-in
 * course), or null for a course this install doesn't know.
 */
function courseInfo_(code) {
  code = String(code || "").trim();
  const row = coursesTabRows_().filter(function (r) { return r.code === code; })[0];
  if (row) return row;
  const t = COURSE_TABLE.filter(function (c) { return c.code === code; })[0];
  return t ? { code: t.code, word: t.word, title: t.title, docTitle: t.docTitle || t.title,
    subject: t.subject || "", persona: t.persona || "", competencies: 0 } : null;
}

/** The tab's LIVE rows, as courseInfo_ returns them. */
function coursesTabRows_() {
  if (!_coursesTabMemo_) _coursesTabMemo_ = coursesTabParse_(_coursesTabValues_());
  return _coursesTabMemo_;
}

/** The same, but a tab that couldn't be read is an error: the importers (22b, 32) would take it for no course started here. */
function coursesTabRowsSure_() {
  const rows = coursesTabRows_();
  if (_coursesTabUnread_) throw new Error("The Courses tab couldn't be read, so this wasn't imported. Try again.");
  return rows;
}

/** Forget what was read, so the next read is of the tab itself. */
function coursesTabForget_() {
  _coursesTabMemo_ = null;
  _coursesTabUnread_ = false;
  try { CacheService.getScriptCache().remove(COURSES_CACHE_KEY); } catch (e) { /* nothing cached */ }
}

// The tab's values, header first; [] without the tab. A failed read isn't
// cached, so the next run tries again.
function _coursesTabValues_() {
  try {
    const hit = CacheService.getScriptCache().get(COURSES_CACHE_KEY);
    if (hit) return JSON.parse(hit);
  } catch (e) { /* cache unavailable: read the tab */ }
  let values;
  try {
    const id = getConfig_().ledgerSsId;
    const sheet = id ? SpreadsheetApp.openById(id).getSheetByName(COURSES_TAB) : null;
    values = sheet && sheet.getLastRow() >= 2 ? sheet.getDataRange().getValues() : [];
  } catch (e) {
    console.warn("[S55e] The Courses tab couldn't be read (" + String(e && e.message || e).slice(0, 120) +
      "); this run uses the built-in courses only.");
    _coursesTabUnread_ = true;
    return [];
  }
  try {
    CacheService.getScriptCache().put(COURSES_CACHE_KEY, JSON.stringify(values), COURSES_CACHE_SECONDS);
  } catch (e) { /* too large to cache: read each run */ }
  return values;
}

/** The tab's values (header first) as its LIVE rows with a four-digit code and a title; the first row for a code wins. */
function coursesTabParse_(values) {
  const out = [];
  if (!values || values.length < 2) return out;
  const head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const cell = function (r, h) { const i = head.indexOf(h); return i === -1 ? "" : String(r[i] === undefined ? "" : r[i]).trim(); };
  values.slice(1).forEach(function (r) {
    const code = cell(r, "code"), title = cell(r, "title");
    if (cell(r, "status").toUpperCase() !== COURSES_LIVE || !/^\d{4}$/.test(code) || !title) return;
    if (out.some(function (x) { return x.code === code; })) return;
    out.push({ code: code, word: cell(r, "word"), title: title, docTitle: cell(r, "doc_title") || title,
      subject: cell(r, "subject"), persona: cell(r, "persona"), competencies: Number(cell(r, "competencies")) || 0 });
  });
  return out;
}
