// =============================================================================
// FILE: 41c_WarmUpReadingLevel.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 41 calls it when it builds a Flow 3 row (the
// class's writing grade goes into the prompt) and when it delivers a warm-up
// (the warm-up's reading grade is logged).
//
// PURPOSE: Keeps a warm-up's reading level within RL_GAP_GRADES of the level its class writes at.
//
// THE MEASURE: the Flesch-Kincaid grade, 0.39 × words per sentence + 11.8 ×
// syllables per word − 15.59, with syllables counted by a vowel-group rule.
// A class's writing grade is the median grade of its students' warm-up
// answers from the last RL_WINDOW_DAYS days (answers of at least
// RL_MIN_WORDS words; a course needs RL_MIN_ANSWERS of them). Until it has
// them, the prompt asks for grade RL_DEFAULT_GRADE.
//
// LOG FIRST: a warm-up more than RL_GAP_GRADES above its class is recorded,
// not held back. reportWarmUpReadingLevel() shows the counts per course, so
// the gap can be checked against the classroom before it gates anything.
//
// DATA: the WarmUpReadingLevel tab holds numbers only (grades, counts, the
// QueueID); student answers are read in the Ledger and never copied.
// =============================================================================

const RL_TAB = "WarmUpReadingLevel";
const RL_HEADERS = ["Logged", "QueueID", "Course", "WarmUpGrade", "ClassWritingGrade", "AnswersMeasured", "OverBy"];
const RL_GAP_GRADES = 2;      // the operator, 2026-11-28
const RL_WINDOW_DAYS = 28;
const RL_MIN_WORDS = 15;
const RL_MIN_ANSWERS = 10;
const RL_DEFAULT_GRADE = 9;
const RL_CACHE_KEY = "rl_writing_grades_v1";
const RL_CACHE_SECONDS = 6 * 60 * 60;

// Syllables in one word: vowel groups, less a silent final e, at least one.
function rlSyllables_(word) {
  let w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = w.match(/[aeiouy]+/g);
  // Vowel pairs that are two syllables (stadium, video, period), but not
  // the -tion/-sion/-cious kind.
  const splits = w.match(/(?:ia|eo|iu|ua|uo|[^tscx]io)/g);
  return Math.max(1, (groups ? groups.length : 1) + (splits ? splits.length : 0));
}

// { grade, words, sentences } for a text, or null under 8 words. Line
// breaks end sentences too, since students often skip the full stop.
function readingGrade_(text) {
  const t = String(text || "").trim();
  const words = t.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  if (words.length < 8) return null;
  const sentences = Math.max(1, t.split(/[.!?]+(?=\s|$)|\n+/).filter(function (s) {
    return /[A-Za-z]/.test(s);
  }).length);
  let syllables = 0;
  for (let i = 0; i < words.length; i++) syllables += rlSyllables_(words[i]);
  const grade = 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
  return { grade: Math.round(grade * 10) / 10, words: words.length, sentences: sentences };
}

function rlMedian_(values) {
  if (!values.length) return null;
  const v = values.slice().sort(function (a, b) { return a - b; });
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) * 5) / 10;
}

// { courseCode: { grade, answers } } from WarmUpQueue rows: the median grade
// of each course's answers in the window. Pure, so the tests feed it rows.
function rlWritingGradesFromRows_(rows, now) {
  const since = new Date(now.getTime() - RL_WINDOW_DAYS * 86400000);
  const byCourse = {};
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const answer = String(r[WQ.RESPONSE_TEXT] || "");
    if (!answer.trim()) continue;
    const d = r[WQ.LESSON_DATE] instanceof Date ? r[WQ.LESSON_DATE] : new Date(String(r[WQ.LESSON_DATE]));
    if (isNaN(d.getTime()) || d < since) continue;
    const g = readingGrade_(answer);
    if (!g || g.words < RL_MIN_WORDS) continue;
    let course = "";
    try { course = schoolCourseOf_(JSON.parse(String(r[WQ.LESSON_CTX_SNAP] || "{}")).course_name) || ""; }
    catch (e) { continue; } // an unreadable snapshot names no course; that answer isn't counted
    if (!course) continue;
    (byCourse[course] = byCourse[course] || []).push(g.grade);
  }
  const out = {};
  Object.keys(byCourse).forEach(function (c) {
    if (byCourse[c].length >= RL_MIN_ANSWERS) out[c] = { grade: rlMedian_(byCourse[c]), answers: byCourse[c].length };
  });
  return out;
}

let _rlWritingGrades_ = null;
function rlWritingGrades_() {
  if (_rlWritingGrades_) return _rlWritingGrades_;
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = cache.get(RL_CACHE_KEY);
    if (hit) return (_rlWritingGrades_ = JSON.parse(hit));
  } catch (e) {
    Logger.log("[RL] cache unavailable, reading WarmUpQueue: " + e.message);
  }
  let grades = {};
  try {
    const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(TABS.warmUpQueue);
    const rows = sheet && sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, WQ.RESPONSE_TEXT + 1).getValues() : [];
    grades = rlWritingGradesFromRows_(rows, new Date());
  } catch (e) {
    Logger.log("[RL] writing grades not read; prompts ask for grade " + RL_DEFAULT_GRADE + ": " + e.message);
  }
  if (cache) {
    try { cache.put(RL_CACHE_KEY, JSON.stringify(grades), RL_CACHE_SECONDS); }
    catch (e) { Logger.log("[RL] writing grades not cached: " + e.message); }
  }
  return (_rlWritingGrades_ = grades);
}

// The grade a course's prompt asks for: its class writing grade, rounded,
// or RL_DEFAULT_GRADE while it has too few answers.
function rlPromptGradeFor_(courseName) {
  const c = rlWritingGrades_()[schoolCourseOf_(courseName) || ""];
  return String(c ? Math.round(c.grade) : RL_DEFAULT_GRADE);
}

// Records a delivered warm-up's reading grade beside its class's writing
// grade. Never throws: a failed record costs the measure, not the warm-up.
function rlRecordWarmUp_(wqSheet, queueId, courseName, text) {
  try {
    const g = readingGrade_(text);
    if (!g) return;
    const course = schoolCourseOf_(courseName) || "";
    const c = rlWritingGrades_()[course];
    const over = c ? Math.round((g.grade - c.grade - RL_GAP_GRADES) * 10) / 10 : "";
    wfbTab_(wqSheet.getParent(), RL_TAB, RL_HEADERS).appendRow([
      new Date(), queueId, course, g.grade, c ? c.grade : "", c ? c.answers : 0,
      over !== "" && over > 0 ? over : "",
    ]);
  } catch (e) {
    Logger.log("[RL] " + queueId + ": reading grade not recorded: " + e.message);
  }
}

// Per course, over the last 14 days: warm-ups measured, their median grade,
// the class writing grade, and how many were more than RL_GAP_GRADES above.
function rlReportFromRows_(rows, now) {
  const since = new Date(now.getTime() - 14 * 86400000);
  const by = {};
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const d = r[0] instanceof Date ? r[0] : new Date(String(r[0]));
    if (isNaN(d.getTime()) || d < since || r[3] === "") continue;
    const c = String(r[2] || "?");
    const e = by[c] = by[c] || { grades: [], over: 0, writing: "" };
    e.grades.push(Number(r[3]));
    if (r[6] !== "" && Number(r[6]) > 0) e.over++;
    if (r[4] !== "") e.writing = r[4];
  }
  return Object.keys(by).sort().map(function (c) {
    const e = by[c];
    return c + ": " + e.grades.length + " warm-ups, median grade " + rlMedian_(e.grades) +
      "; class writes at " + (e.writing === "" ? "(too few answers yet)" : "grade " + e.writing) +
      "; " + e.over + " more than " + RL_GAP_GRADES + " grades above";
  });
}

/** Run from the editor: the last two weeks of warm-up reading grades, per course. */
function reportWarmUpReadingLevel() {
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(RL_TAB);
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, RL_HEADERS.length).getValues() : [];
  const lines = rlReportFromRows_(rows, new Date());
  Logger.log("[RL] " + (lines.length ? lines.join("\n[RL] ") : "No warm-ups measured in the last 14 days."));
  return lines;
}
