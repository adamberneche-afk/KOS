/**
 * ================================================================
 * 56_LessonPacing.js — CAS-CCPS
 * BOUND TO: Central Ledger (cas-ccps:central-ledger) AND the Teacher
 *   Dashboard (cas-ccps:teacher-dashboard)
 * PURPOSE: A course's lesson dates from its start date and each lesson's
 *   length in school days, in the LessonSchedule tab (55), edited from the
 *   Teacher Dashboard's 📅 Lessons panel.
 * ================================================================
 *
 * Two LessonSchedule columns: `days` (a lesson's length in school days) and
 * `date_source` (TYPED: a date the teacher set; PACING: worked out). With
 * pacing on for a course (any of its rows has a date_source), its lessons in
 * the tab's row order are re-dated on every change: a TYPED date stays, and
 * every other lesson starts when the one before it ends (its start plus its
 * days, school days only (00's isSchoolDay_); LP_DEFAULT_DAYS when it has no
 * length). So changing one date moves the undated lessons after it.
 *
 * Pacing is turned on per course from the panel (setCoursePacing), never by
 * itself: a lesson's length is taken from the dates already set (the school
 * days to the next lesson's date), a date the pacing reproduces becomes
 * PACING with its value unchanged, the rest stay TYPED, and undated lessons
 * get dates. A course start date re-dates the whole course from the first
 * lesson. A day off added or removed later re-dates nothing by itself: the
 * panel says which lessons it would move (lpAddPacing_), and the teacher
 * updates them. Every writer asks first, with what moves.
 *
 *   setCoursePacing(code, start, confirmed)   turn pacing on, re-date from a start, or catch up with the calendar
 *   setLessonDays(key, days, confirmed)       a lesson's length
 *   lessonPacing_(rows, isDay, opts)          the rule itself, no sheet (tested)
 *   pacingWhatIf_(rows, removedDays, isDay)   what a lost school day would move (tested)
 *
 * The readers (55, 58's rollout, the dashboards) read start_date as before.
 * FERPA: teacher-level only; no student data.
 */

const LP_DEFAULT_DAYS = 5;
const LP_MAX_DAYS = 60;

/** The date n school days after ymd: the day a lesson starting on ymd and running n days hands over. */
function lpAddSchoolDays_(ymd, n, isDay) {
  const p = String(ymd).split("-").map(Number);
  let left = n;
  for (let i = 1; i <= 400 && left > 0; i++) {
    const day = new Date(Date.UTC(p[0], p[1] - 1, p[2] + i)).toISOString().slice(0, 10);
    if (isDay(day)) { left--; if (!left) return day; }
  }
  return "";
}

/** The school days from a (counted) up to b (not counted). */
function lpSchoolDaysBetween_(a, b, isDay) {
  const p = String(a).split("-").map(Number);
  let n = 0;
  for (let i = 0; i <= 400; i++) {
    const day = new Date(Date.UTC(p[0], p[1] - 1, p[2] + i)).toISOString().slice(0, 10);
    if (day >= b) return n;
    if (isDay(day)) n++;
  }
  return 0;
}

function lpDays_(v) {
  const n = Number(v);
  return n >= 1 && n <= LP_MAX_DAYS && Math.floor(n) === n ? n : 0;
}

/**
 * One course's lessons, in order, re-dated. rows: [{ key, start, days,
 * source }] (start "" or "YYYY-MM-DD"; source "TYPED", "PACING" or "").
 * opts.start: re-date the course from this date (the first lesson TYPED on
 * it, every other PACING). A lesson with no length takes one from the dates
 * set: the school days to the next lesson's date, when that is later. A row
 * with no source (pacing just turned on, or a lesson added since) is PACING
 * when undated or when the pacing gives its date, TYPED otherwise.
 * Returns new rows; the input is unchanged.
 */
function lessonPacing_(rows, isDay, opts) {
  const o = opts || {};
  const out = rows.map(function (r) {
    return { key: r.key, start: r.start || "", days: lpDays_(r.days) || "", source: String(r.source || "").toUpperCase() };
  });
  out.forEach(function (r, i) {
    const next = out[i + 1];
    if (r.days || !r.start || !next || !next.start || next.start <= r.start) return;
    const n = lpSchoolDaysBetween_(r.start, next.start, isDay);
    if (n >= 1 && n <= LP_MAX_DAYS) r.days = n;
  });
  if (o.start && out.length) {
    out.forEach(function (r, i) { r.source = i === 0 ? "TYPED" : "PACING"; });
    out[0].start = o.start;
  }
  let prev = null;
  out.forEach(function (r) {
    const expected = prev && prev.start ? lpAddSchoolDays_(prev.start, prev.days || LP_DEFAULT_DAYS, isDay) : "";
    if (!r.source) r.source = !r.start || r.start === expected ? "PACING" : "TYPED";
    if (r.source === "TYPED" && !r.start) r.source = "PACING";
    if (r.source === "PACING") r.start = expected;
    prev = r;
  });
  return out;
}

/**
 * What would move if the given school days were lost (a snow day, say), for
 * one course: its rows in the tab's order, as lessonPacing_ takes them.
 * Writes nothing. Each lesson's length is fixed under the calendar as it is
 * first, so a lesson with no length shifts rather than shrinks; then, with
 * pacing on, the course is re-dated without the lost days (with it off, no
 * start moves and only due days do). Returns the lessons whose start or due
 * day changes, or that are flagged: [{ key, startFrom, startTo, dueFrom,
 * dueTo, flags }], flags from STARTS_ON_LOST_DAY, DUE_BEFORE_START and
 * OFF_THE_YEAR (pushed past the year's last school day). A lost day that is
 * not a school day changes nothing.
 */
function pacingWhatIf_(rows, removedDays, isDay) {
  const ok = isDay || isSchoolDay_;
  const lost = {};
  (removedDays || []).forEach(function (d) { const day = String(d || "").trim(); if (day && ok(day)) lost[day] = true; });
  if (!Object.keys(lost).length) return [];
  const less = function (d) { return ok(d) && !lost[d]; };
  const pacing = (rows || []).some(function (r) { return !!String(r.source || "").trim(); });
  const before = pacing ? lessonPacing_(rows, ok) : (rows || []).map(function (r) { return { key: r.key, start: r.start || "" }; });
  const after = pacing ? lessonPacing_(before, less) : before;
  const dated = function (list) { return list.filter(function (r) { return r.start; }); };
  const out = [];
  before.forEach(function (b, i) {
    const a = after[i];
    const dueFrom = b.start ? lessonDueDay_(dated(before), b, ok) : "";
    const dueTo = a.start ? lessonDueDay_(dated(after), a, less) : "";
    const flags = [];
    if (a.start && lost[a.start]) flags.push("STARTS_ON_LOST_DAY");
    if (a.start && dueTo && dueTo < a.start) flags.push("DUE_BEFORE_START");
    if (b.start && !a.start) flags.push("OFF_THE_YEAR");
    if (a.start === b.start && dueFrom === dueTo && !flags.length) return;
    out.push({ key: b.key, startFrom: b.start, startTo: a.start, dueFrom: dueFrom, dueTo: dueTo, flags: flags });
  });
  return out;
}

// The tab's columns by name (0-based), adding days and date_source when write is set.
function _lpColumns_(sheet, write) {
  const width = Math.max(sheet.getLastColumn(), 1);
  const head = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  ["days", "date_source"].forEach(function (name) {
    if (head.indexOf(name) !== -1 || !write) return;
    head.push(name);
    sheet.getRange(1, head.length).setValue(name).setFontWeight("bold");
  });
  const at = function (name) { return head.indexOf(name); };
  return { course: at("course"), key: at("lesson_key"), lesson: at("lesson"), start: at("start_date"),
    days: at("days"), source: at("date_source"), width: head.length };
}

// One course's rows in the tab's order: [{ row, key, lesson, start, days, source }].
function _lpCourseRows_(sheet, col, code) {
  if (sheet.getLastRow() < 2) return [];
  const out = [];
  sheet.getRange(2, 1, sheet.getLastRow() - 1, col.width).getValues().forEach(function (r, i) {
    if (String(r[col.course]).trim() !== String(code) || !String(r[col.key]).trim()) return;
    out.push({ row: i + 2, key: String(r[col.key]).trim(), lesson: String(r[col.lesson] || r[col.key]),
      start: _schoolDateCell_(r[col.start]),
      days: col.days === -1 ? "" : r[col.days], source: col.source === -1 ? "" : String(r[col.source]).trim() });
  });
  return out;
}

function _lpSheet_() {
  return SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(TABS.lessonSchedule);
}

/** Whether a course's dates follow its pacing (any of its rows has a date_source). */
function lpPacingOn_(sheet, code) {
  return _lpCourseRows_(sheet, _lpColumns_(sheet, false), code).some(function (r) { return !!r.source; });
}

/**
 * Re-dates one course. opts: lessonPacing_'s, plus edit: { key, start }
 * (one lesson's date set, or cleared with "") or { key, days }. Writes only
 * when write is set. Returns [{ key, lesson, from, to }]: the dates that move,
 * the edited lesson's own included.
 */
function lpReflow_(sheet, code, opts, write) {
  const o = opts || {};
  const col = _lpColumns_(sheet, write);
  const rows = _lpCourseRows_(sheet, col, code);
  const input = rows.map(function (r) {
    const x = { key: r.key, start: r.start, days: r.days, source: r.source };
    if (o.edit && o.edit.key === r.key) {
      if ("start" in o.edit) { x.start = o.edit.start; x.source = o.edit.start ? "TYPED" : "PACING"; }
      if ("days" in o.edit) x.days = o.edit.days;
    }
    return x;
  });
  const out = lessonPacing_(input, isSchoolDay_, o);
  const moves = [];
  out.forEach(function (r, i) {
    const was = rows[i];
    if (r.start !== was.start) moves.push({ key: r.key, lesson: was.lesson, from: was.start, to: r.start });
    if (!write) return;
    if (r.start !== was.start) sheet.getRange(was.row, col.start + 1).setNumberFormat("@").setValue(r.start);
    if (String(r.days) !== String(was.days)) sheet.getRange(was.row, col.days + 1).setValue(r.days);
    if (r.source !== was.source) sheet.getRange(was.row, col.source + 1).setValue(r.source);
  });
  if (write) SpreadsheetApp.flush();
  return moves;
}

// "3 lessons move: Lesson 04 Nov 12 → Nov 19, …" for a confirm, or "".
function lpMovesText_(moves, skipKey) {
  const list = moves.filter(function (m) { return m.key !== skipKey; });
  if (!list.length) return "";
  const shown = list.slice(0, 4).map(function (m) { return m.lesson + " " + (m.from || "no date") + " → " + (m.to || "no date"); });
  return list.length + " other lesson" + (list.length === 1 ? "" : "s") + " move" + (list.length === 1 ? "s" : "") + ": " +
    shown.join("; ") + (list.length > 4 ? "; and " + (list.length - 4) + " more" : "") + ".";
}

/** For 07's setLessonStartDate: what else moves when key's date becomes date ("" when pacing is off). */
function lpShiftNote_(sheet, code, key, date) {
  if (!lpPacingOn_(sheet, code)) return "";
  return lpMovesText_(lpReflow_(sheet, code, { edit: { key: key, start: date } }, false), key);
}

/** For 07's setLessonStartDate, after the date is written: the course re-dated, when pacing is on. */
function lpAfterStartDate_(sheet, code, key, date) {
  if (lpPacingOn_(sheet, code)) lpReflow_(sheet, code, { edit: { key: key, start: date } }, true);
}

// Runs fn under the script lock, as 07's writers do.
function _lpLocked_(fn) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return { success: false, error: "Another change is being saved; try again." }; }
  try { return fn(); } finally { lock.releaseLock(); }
}

/**
 * Turns pacing on for a course (start ""), or re-dates it from a start date.
 * Without confirmed, returns { success: false, confirm } saying what moves,
 * and writes nothing.
 */
function setCoursePacing(code, start, confirmed) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const course = String(code || "").trim();
  const date = String(start || "").trim();
  if (date && !_tdIsRealYmd_(date)) return { success: false, error: "Not a date: " + date + " (use YYYY-MM-DD)." };
  return _lpLocked_(function () {
    const sheet = _lpSheet_();
    if (!sheet || sheet.getLastRow() < 2) return { success: false, error: "The Central Ledger's LessonSchedule tab has no lessons yet." };
    if (!_lpCourseRows_(sheet, _lpColumns_(sheet, false), course).length) return { success: false, error: "No lessons for " + course + " in LessonSchedule." };
    const opts = date ? { start: date } : {};
    if (!confirmed) {
      const moves = lpReflow_(sheet, course, opts, false);
      const note = moves.length ? lpMovesText_(moves, null).replace(/^\d+ other /, moves.length + " ") : "No date changes.";
      if (!date && lpPacingOn_(sheet, course)) {
        return { success: false, confirm: "Update " + course + "'s dates to the school calendar as it is now? " + note };
      }
      const what = date ? "Re-date " + course + " from " + date + "?" : "Turn on pacing for " + course + "?";
      return { success: false, confirm: what + " Each lesson's length comes from the dates set now; a lesson then starts when the one before it ends. " + note };
    }
    lpReflow_(sheet, course, opts, true);
    Logger.log("[S56] " + course + ": pacing " + (date ? "re-dated from " + date : "turned on") + ".");
    return _tdLessonSchedule_(cfg, new Date());
  });
}

/**
 * Sets one lesson's length in school days (1–60, or "" for the default); the
 * course re-dated when pacing is on. When that would move any other lesson
 * (a day off added since the dates were set moves earlier ones too), returns
 * { success: false, confirm } saying what moves, and writes nothing until
 * confirmed.
 */
function setLessonDays(lessonKey, days, confirmed) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const key = String(lessonKey || "").trim();
  const n = String(days === undefined || days === null ? "" : days).trim();
  if (n !== "" && !lpDays_(n)) return { success: false, error: "A lesson's length is a whole number of school days, 1 to " + LP_MAX_DAYS + "." };
  return _lpLocked_(function () {
    const sheet = _lpSheet_();
    if (!sheet || sheet.getLastRow() < 2) return { success: false, error: "The Central Ledger's LessonSchedule tab has no lessons yet." };
    const col = _lpColumns_(sheet, true);
    let found = null;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, col.width).getValues().forEach(function (r, i) {
      if (String(r[col.key]).trim() === key) found = { row: i + 2, key: key, code: String(r[col.course]).trim(), lesson: String(r[col.lesson] || key).trim() };
    });
    if (!found) return { success: false, error: "No lesson " + key + " in LessonSchedule." };
    const value = n === "" ? "" : Number(n);
    const pacing = lpPacingOn_(sheet, found.code);
    if (pacing && !confirmed) {
      const moves = lpReflow_(sheet, found.code, { edit: { key: key, days: value } }, false);
      if (moves.length) return { success: false, confirm: _lpDaysConfirm_(sheet, found, n, moves) };
    }
    sheet.getRange(found.row, col.days + 1).setValue(value);
    if (pacing) lpReflow_(sheet, found.code, {}, true);
    else SpreadsheetApp.flush();
    return _tdLessonSchedule_(cfg, new Date());
  });
}

// The setLessonDays confirm: every date that moves, and, when a lesson up to
// this one moves, that the calendar changed since those dates were set.
function _lpDaysConfirm_(sheet, found, n, moves) {
  const keys = _lpCourseRows_(sheet, _lpColumns_(sheet, false), found.code).map(function (r) { return r.key; });
  const at = keys.indexOf(found.key);
  const earlier = moves.some(function (m) { return keys.indexOf(m.key) <= at; });
  return "Make " + found.lesson + " " + (n === "" ? "the default " + LP_DEFAULT_DAYS : n) + " school days? " +
    lpMovesText_(moves, null).replace(/^\d+ other /, moves.length + " ") +
    (earlier ? " Lessons up to this one move too: a day off was added or removed since their dates were set." : "");
}

/** Adds each lesson's days and source, and each course's pacing flag, to 07's schedule. */
function lpAddPacing_(sheet, courses) {
  const col = _lpColumns_(sheet, false);
  (courses || []).forEach(function (c) {
    const byKey = {};
    _lpCourseRows_(sheet, col, c.code).forEach(function (r) { byKey[r.key] = r; });
    c.pacing = c.lessons.some(function (l) { return byKey[l.key] && byKey[l.key].source; });
    // Dates out of step with the calendar (a day off added or removed since
    // they were set): what re-dating now would move, written nowhere.
    const stale = c.pacing ? lpReflow_(sheet, c.code, {}, false) : [];
    c.stale = stale.length ? lpMovesText_(stale, null).replace(/^\d+ other /, stale.length + " ") : "";
    c.lessons.forEach(function (l) {
      const r = byKey[l.key] || {};
      l.days = lpDays_(r.days) || "";
      l.source = String(r.source || "").toUpperCase();
    });
  });
}

function lessonPacingPanelHtml_() {
  return renderPageTemplate_("56b_LessonPacingControls", { LP_DEFAULT_DAYS: String(LP_DEFAULT_DAYS) });
}
