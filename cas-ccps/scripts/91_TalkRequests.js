// =============================================================================
// FILE: 91_TalkRequests.js
// BOUND TO: Student Dashboard, Teacher Dashboard and Central Ledger
//           (cas-ccps:student-dashboard, cas-ccps:teacher-dashboard,
//           cas-ccps:central-ledger)
// TRIGGERS: none.
//
// PURPOSE: "Talk with my teacher about this": the TalkRequests tab, who may ask, and the counts the three projects share.
//
// WHAT IT IS (sprint 6.1, the operator's decisions of 2026-12-12). A student
// who has revised and still got Revise may ask to talk with the teacher about
// that feedback. The request is a sign-up for a face-to-face conversation,
// not a message: no free text either way, only a fixed reason. Friction keeps
// it for real need:
//   - only after the second Revise on the same work (EvaluationLog's
//     NEEDS_REVISION rows for that ConfigID and file; TALK_MIN_REVISES);
//   - one active request at a time, across all the student's work;
//   - three per marking period (TALK_PER_TERM), counted by the term stored
//     with each request.
// The teacher marks it Talked with an outcome and, if wanted, a concern for
// their own follow-up. Nothing here changes a score, a rating or the
// feedback, and nothing is sent to anyone.
//
// The student's side (the card, the request) is 91b; the teacher's list is
// 91d; the morning check (86) counts the open ones. This file holds only
// what they share, and no public function.
// DATA BOUNDARY: the tab holds the student's account, which work, the
// attempt, the fixed reason, and the teacher's outcome. No student text.
// =============================================================================

const TALK_REQUESTS_TAB = "TalkRequests";
const TALK_HEADERS = ["RequestId", "RequestedAt", "Term", "StudentEmail", "StudentConfigID", "StudentFileID",
  "Attempt", "Reason", "Status", "TalkedAt", "Outcome", "Concern", "TeacherEmail"];
const TK = { ID: 0, REQUESTED_AT: 1, TERM: 2, STUDENT_EMAIL: 3, CONFIG_ID: 4, FILE_ID: 5, ATTEMPT: 6,
  REASON: 7, STATUS: 8, TALKED_AT: 9, OUTCOME: 10, CONCERN: 11, TEACHER_EMAIL: 12 };
const TALK_OPEN = "OPEN";
const TALK_TALKED = "TALKED";
const TALK_REASONS = { UNCLEAR: "I don't understand it", WRONG: "I think it's wrong", OTHER: "Something else" };
const TALK_OUTCOMES = { STANDS: "The feedback stands", WRONG: "The feedback was wrong", RETEACH: "Reteach" };
const TALK_MIN_REVISES = 2;
const TALK_PER_TERM = 3;

// Every request, as objects, oldest first. [] with no tab.
function talkRequests_(ss) {
  const sheet = ss.getSheetByName(TALK_REQUESTS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, TALK_HEADERS.length).getValues().map(function (r, i) {
    return { rowNumber: i + 2, id: String(r[TK.ID] || "").trim(), requestedAt: r[TK.REQUESTED_AT],
      term: String(r[TK.TERM] || "").trim(), email: String(r[TK.STUDENT_EMAIL] || "").trim().toLowerCase(),
      configId: String(r[TK.CONFIG_ID] || "").trim(), fileId: String(r[TK.FILE_ID] || "").trim(),
      attempt: Number(r[TK.ATTEMPT]) || 0, reason: String(r[TK.REASON] || "").trim(),
      status: String(r[TK.STATUS] || "").trim(), talkedAt: r[TK.TALKED_AT],
      outcome: String(r[TK.OUTCOME] || "").trim(), concern: String(r[TK.CONCERN] || "").trim() === "YES",
      teacher: String(r[TK.TEACHER_EMAIL] || "").trim().toLowerCase() };
  });
}

// One student's standing: { open: the active request or null, used: requests
// made this marking period }. term: currentTerm_()'s value.
function talkStanding_(requests, email, term) {
  const who = String(email || "").trim().toLowerCase();
  const out = { open: null, used: 0 };
  requests.forEach(function (q) {
    if (q.email !== who) return;
    if (q.status === TALK_OPEN) out.open = q;
    if (term && q.term === term) out.used++;
  });
  return out;
}

// NEEDS_REVISION results per piece of work, from EvaluationLog read once:
// { "<configId>|<fileId>": n }. keys: the "<configId>|<fileId>" pairs wanted.
// EvaluationLog's columns are 37's EVAL_LOG_HEADERS (ConfigID 1, file 2,
// result 4); this file can't name them, since 37 is only in the Ledger.
const TALK_EVAL = { CONFIG_ID: 1, FILE_ID: 2, RESULT: 4 };
function talkReviseCounts_(ss, keys) {
  const want = {};
  (keys || []).forEach(function (k) { want[k] = true; });
  const out = {};
  const sheet = ss.getSheetByName(TABS.evaluationLog);
  if (!Object.keys(want).length || !sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, TALK_EVAL.RESULT + 1).getValues().forEach(function (r) {
    if (String(r[TALK_EVAL.RESULT] || "").trim() !== "NEEDS_REVISION") return;
    const k = String(r[TALK_EVAL.CONFIG_ID] || "").trim() + "|" + String(r[TALK_EVAL.FILE_ID] || "").trim();
    if (want[k]) out[k] = (out[k] || 0) + 1;
  });
  return out;
}

// Whether a Ledger row could have two Revise results: its latest is Revise and
// it has been checked often enough (twice, or three times once it passed).
// A cheap filter before EvaluationLog is read; the count there decides.
function talkMayQualify_(row) {
  if (String(row[LEDGER.LAST_RESULT] || "").trim() !== "NEEDS_REVISION") return false;
  const checks = Number(row[LEDGER.CHECK_COUNT]) || 0;
  return checks >= (row[LEDGER.FIRST_PASSED_AT] ? TALK_MIN_REVISES + 1 : TALK_MIN_REVISES);
}

// The open requests, for the morning check: { open, oldestDays }.
function talkOpenSummary_(ss, now) {
  const open = talkRequests_(ss).filter(function (q) { return q.status === TALK_OPEN; });
  const t = (now || new Date()).getTime();
  let oldest = 0;
  open.forEach(function (q) {
    const at = q.requestedAt instanceof Date ? q.requestedAt.getTime() : NaN;
    if (!isNaN(at)) oldest = Math.max(oldest, Math.floor((t - at) / 86400000));
  });
  return { open: open.length, oldestDays: oldest };
}
