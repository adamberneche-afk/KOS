// =============================================================================
// FILE: 41c_WarmUpReadingLevel.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 41 calls it when it builds a Flow 3 row (the
// student's writing grade goes into the prompt) and when it delivers a
// warm-up (the warm-up's reading grade is logged); 37 calls it when it
// builds a Flow 2 row, so the feedback is written at the same level.
//
// PURPOSE: Keeps what the AI writes to a student (warm-ups, and the feedback on their work) near the level that student writes at.
//
// THE MEASURE: the Flesch-Kincaid grade, 0.39 × words per sentence + 11.8 ×
// syllables per word − 15.59, with syllables counted by a vowel-group rule.
// A student's writing grade is the median grade of their own last
// RL_STUDENT_LAST warm-up answers within RL_WINDOW_DAYS days (answers of at
// least RL_MIN_WORDS words; RL_STUDENT_MIN of them needed). A period holds
// all four grade levels and readers far apart within each, so the class is
// only the fallback: the course's median over the same window, once it has
// RL_CLASS_MIN answers; then RL_DEFAULT_GRADE.
//
// LOG FIRST: a warm-up more than RL_GAP_GRADES above its student's grade is
// recorded, not held back. reportWarmUpReadingLevel() shows the counts per
// course, so the gap can be checked against the classroom before it gates.
//
// DATA: the WarmUpReadingLevel tab holds numbers only (grades, counts, the
// QueueID); student answers are read in the Ledger and never copied. The
// per-student grades live in the script cache for RL_CACHE_SECONDS.
// =============================================================================

const RL_TAB = TABS.warmUpReadingLevel;
const RL_HEADERS = ["Logged", "QueueID", "Course", "WarmUpGrade", "WritingGrade", "Basis", "AnswersMeasured", "OverBy"];
const RL_GAP_GRADES = 2;      // the operator, 2026-11-28
const RL_WINDOW_DAYS = 90;
const RL_MIN_WORDS = 15;
const RL_STUDENT_LAST = 10;
const RL_STUDENT_MIN = 3;
const RL_CLASS_MIN = 10;
const RL_DEFAULT_GRADE = 9;
const RL_FEEDBACK_MIN = 3, RL_FEEDBACK_MAX = 12; // what rlFeedbackGradeFor_ stays within
const RL_CACHE_KEY = "rl_writing_grades_v2";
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

function rlStudentKey_(value) {
  return String(value || "").trim().toLowerCase();
}

// { students: { key: { grade, answers } }, courses: { code: { grade, answers } } }
// from WarmUpQueue rows. Pure, so the tests feed it rows.
function rlWritingGradesFromRows_(rows, now) {
  const since = new Date(now.getTime() - RL_WINDOW_DAYS * 86400000);
  const byStudent = {}, byCourse = {};
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const answer = String(r[WQ.RESPONSE_TEXT] || "");
    if (!answer.trim()) continue;
    const d = r[WQ.LESSON_DATE] instanceof Date ? r[WQ.LESSON_DATE] : new Date(String(r[WQ.LESSON_DATE]));
    if (isNaN(d.getTime()) || d < since) continue;
    const g = readingGrade_(answer);
    if (!g || g.words < RL_MIN_WORDS) continue;
    const key = rlStudentKey_(r[WQ.STUDENT_EMAIL]);
    if (key) (byStudent[key] = byStudent[key] || []).push({ t: d.getTime(), grade: g.grade });
    let course = "";
    try { course = schoolCourseOf_(JSON.parse(String(r[WQ.LESSON_CTX_SNAP] || "{}")).course_name) || ""; }
    catch (e) { course = ""; } // an unreadable snapshot names no course; the answer still counts for its student
    if (course) (byCourse[course] = byCourse[course] || []).push(g.grade);
  }
  const out = { students: {}, courses: {} };
  Object.keys(byStudent).forEach(function (k) {
    const recent = byStudent[k].sort(function (a, b) { return b.t - a.t; }).slice(0, RL_STUDENT_LAST);
    if (recent.length >= RL_STUDENT_MIN) {
      out.students[k] = { grade: rlMedian_(recent.map(function (x) { return x.grade; })), answers: recent.length };
    }
  });
  Object.keys(byCourse).forEach(function (c) {
    if (byCourse[c].length >= RL_CLASS_MIN) out.courses[c] = { grade: rlMedian_(byCourse[c]), answers: byCourse[c].length };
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
  let grades = { students: {}, courses: {} };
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

// The grade a student's warm-up is written for: their own, else their
// course's, else RL_DEFAULT_GRADE. Pure over a grades object.
function rlWritingGradeOf_(grades, courseName, student) {
  const s = grades.students[rlStudentKey_(student)];
  if (s) return { grade: s.grade, basis: "student", answers: s.answers };
  const c = grades.courses[schoolCourseOf_(courseName) || ""];
  if (c) return { grade: c.grade, basis: "class", answers: c.answers };
  return { grade: RL_DEFAULT_GRADE, basis: "default", answers: 0 };
}

function rlPromptGradeFor_(courseName, student) {
  return String(Math.round(rlWritingGradeOf_(rlWritingGrades_(), courseName, student).grade));
}

// The grade a student's assignment feedback is written for (Flow 2's
// READING_GRADE): the same level, held between RL_FEEDBACK_MIN and
// RL_FEEDBACK_MAX. The formula puts a run of very short sentences below
// grade 1 and one long run-on past grade 12; neither is a level to write at.
function rlFeedbackGradeFor_(courseName, student) {
  return String(Math.min(RL_FEEDBACK_MAX, Math.max(RL_FEEDBACK_MIN, Number(rlPromptGradeFor_(courseName, student)))));
}

// Records a delivered warm-up's reading grade beside its student's writing
// grade. Never throws: a failed record costs the measure, not the warm-up.
function rlRecordWarmUp_(wqSheet, queueId, courseName, student, text) {
  try {
    const g = readingGrade_(text);
    if (!g) return;
    const w = rlWritingGradeOf_(rlWritingGrades_(), courseName, student);
    const over = Math.round((g.grade - w.grade - RL_GAP_GRADES) * 10) / 10;
    wfbTab_(wqSheet.getParent(), RL_TAB, RL_HEADERS).appendRow([
      new Date(), queueId, schoolCourseOf_(courseName) || "", g.grade, w.grade, w.basis, w.answers,
      over > 0 ? over : "",
    ]);
  } catch (e) {
    Logger.log("[RL] " + queueId + ": reading grade not recorded: " + e.message);
  }
}

// Per course, over the last 14 days: warm-ups measured and their median
// grade, the spread of the writing grades they were written for, how many
// were measured against the student's own grade, and how many went more
// than RL_GAP_GRADES above it.
function rlReportFromRows_(rows, now) {
  const since = new Date(now.getTime() - 14 * 86400000);
  const by = {};
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const d = r[0] instanceof Date ? r[0] : new Date(String(r[0]));
    if (isNaN(d.getTime()) || d < since || r[3] === "") continue;
    const c = String(r[2] || "?");
    const e = by[c] = by[c] || { grades: [], writing: [], own: 0, over: 0 };
    e.grades.push(Number(r[3]));
    e.writing.push(Number(r[4]));
    if (r[5] === "student") e.own++;
    if (r[7] !== "" && Number(r[7]) > 0) e.over++;
  }
  return Object.keys(by).sort().map(function (c) {
    const e = by[c];
    return c + ": " + e.grades.length + " warm-ups, median grade " + rlMedian_(e.grades) +
      "; written for grades " + Math.min.apply(null, e.writing) + " to " + Math.max.apply(null, e.writing) +
      " (" + e.own + " by the student's own writing)" +
      "; " + e.over + " more than " + RL_GAP_GRADES + " grades above their student";
  });
}

/** Run from the editor: the last two weeks of warm-up reading grades, per course. */
function reportWarmUpReadingLevel() { return runRecorded_("reportWarmUpReadingLevel", reportWarmUpReadingLevelRecorded_, this, arguments); }
function reportWarmUpReadingLevelRecorded_() {
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(RL_TAB);
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, RL_HEADERS.length).getValues() : [];
  const lines = rlReportFromRows_(rows, new Date());
  Logger.log("[RL] " + (lines.length ? lines.join("\n[RL] ") : "No warm-ups measured in the last 14 days."));
  return lines;
}
