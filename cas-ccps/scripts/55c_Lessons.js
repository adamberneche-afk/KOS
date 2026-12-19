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
// DASH_LESSON_INFO and DASH_LESSON_ORDER), so the lessons can come from more
// than one place without touching the readers
// (meta/PLAN_COURSE_LIBRARY_2026-12.md, phase 1). Today they return the
// generated data itself; lesson-accessor.test.js holds every reader to them.
//
// A function ending in All_ returns the whole map, or null in a project that
// doesn't carry that data (the Student Dashboard has no 55b). The others
// return one entry: a lesson record, a course's order ([] when it has
// none) or a lesson's parts (undefined when it has none).
//
// DATA BOUNDARY: lesson definitions only, no student data.
// =============================================================================

/** Every lesson record by key ("8175-L01"), or null where 55b isn't loaded. */
function lessonAll_() {
  return typeof LESSON_ASSIGNMENTS !== "undefined" ? LESSON_ASSIGNMENTS : null;
}

/** One lesson record, or undefined. */
function lessonGet_(key) {
  return (lessonAll_() || {})[key];
}

/** Each course's lesson keys in teaching order, or null where 55b isn't loaded. */
function lessonOrderAll_() {
  return typeof LESSON_ORDER !== "undefined" ? LESSON_ORDER : null;
}

/** One course's lesson keys in teaching order ([] when it has none). */
function lessonOrder_(code) {
  return (lessonOrderAll_() || {})[code] || [];
}

/** Each lesson's parts by lesson key, or null where 55b isn't loaded. */
function lessonPartsAll_() {
  return typeof LESSON_PARTS !== "undefined" ? LESSON_PARTS : null;
}

/** One lesson's parts, or undefined when it has none. */
function lessonParts_(key) {
  return (lessonPartsAll_() || {})[key];
}

/** The Student Dashboard's card text by lesson key (13c), or null where it isn't loaded. */
function dashLessonInfoAll_() {
  return typeof DASH_LESSON_INFO !== "undefined" ? DASH_LESSON_INFO : null;
}

/** The Student Dashboard's teaching order by course (13c), or null where it isn't loaded. */
function dashLessonOrderAll_() {
  return typeof DASH_LESSON_ORDER !== "undefined" ? DASH_LESSON_ORDER : null;
}
