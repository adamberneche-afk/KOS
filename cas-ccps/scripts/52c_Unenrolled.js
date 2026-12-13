// =============================================================================
// FILE: 52c_Unenrolled.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger: the rollout, the
//   warm-ups, the part unlocks) AND the Teacher Dashboard
//   (cas-ccps:teacher-dashboard: 07's label, and 68's part reads).
// PURPOSE: Who is unenrolled from a course: the read side, records kept, out of the nightly rollout and the warm-ups.
//
// A student who leaves a course is listed in the Ledger's Unenrolled tab
// (StudentAccount, Course, UnenrolledAt, By), one row per account and
// course, by the teacher from ⚙️ Admin Controls. Nothing of theirs changes:
// their Ledger rows, docs, sharing, evidence and grades stay as they are,
// and the Teacher Dashboard still shows their work, labelled Unenrolled (07). What stops, for that
// course:
//   - enrollment (52): no new docs, skipped as UNENROLLED;
//   - the nightly release and share retry (58): their docs made ahead stay
//     unshared;
//   - part unlocks (68): their locked parts stay locked, and a held part
//     raises no overnight alert;
//   - the period's warm-up list (24).
// Re-enrolling removes the row and all of it resumes. Unenrolling is never
// automatic: the rollout's ENROLL row counts the students no longer in the
// newest Canvas export, which says when to do it. The menus that write the
// tab are in 52 (Central Ledger only): this file reads it, nothing more, as
// the Teacher Dashboard web app loads it too.
//
//   unenrolledSet_(ss)            { "<account>|<course code>": true }
//   isUnenrolled_(set, account, courseName)
//
// FERPA: the tab holds the student's account (as the Ledger does), never a
// name; logs are counts.
// =============================================================================

const UNENROLLED_TAB = "Unenrolled";
const UNENROLLED_HEADERS = ["StudentAccount", "Course", "UnenrolledAt", "By"];

function _unenrolledKey_(account, course) {
  return String(account || "").trim().toLowerCase() + "|" + (schoolCourseOf_(course) || String(course || "").trim());
}

// Every unenrolled account and course, read once by each caller.
function unenrolledSet_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(UNENROLLED_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const data = sheet.getDataRange().getValues();
  const head = data[0].map(function (h) { return String(h).trim(); });
  const iAcct = head.indexOf(UNENROLLED_HEADERS[0]), iCourse = head.indexOf(UNENROLLED_HEADERS[1]);
  if (iAcct === -1 || iCourse === -1) {
    throw new Error("The " + UNENROLLED_TAB + " tab needs the headers " + UNENROLLED_HEADERS.slice(0, 2).join(" and ") + ".");
  }
  data.slice(1).forEach(function (r) {
    if (String(r[iAcct] || "").trim()) out[_unenrolledKey_(r[iAcct], r[iCourse])] = true;
  });
  return out;
}

// courseName: a Ledger CourseName or a course code (8175).
function isUnenrolled_(set, account, courseName) {
  return !!set[_unenrolledKey_(account, courseName)];
}
