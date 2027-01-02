// =============================================================================
// FILE: 96_WritingAlerts.js
// BOUND TO: Student Dashboard, Teacher Dashboard and Central Ledger
//           (cas-ccps:student-dashboard, cas-ccps:teacher-dashboard,
//           cas-ccps:central-ledger)
// TRIGGERS: none.
//
// PURPOSE: Student writing that may mean someone is in danger: the switch, the WritingAlerts tab, and what the three projects share.
//
// WHAT IT IS. When a student sends CAS their own words, a word list (00s)
// looks for signs that they or someone else may be in danger. A match emails
// the teacher and puts the writing at the top of their dashboard. A person
// reads it and decides; CAS never replies to the student about it, contacts a
// family, or judges how serious it is.
//   96b  the check, on every place a student's words arrive (13, 71b, 25)
//   96c  the emails and the second pass, in the Ledger's cycle (64)
//   96d  the teacher's list, and the test alert (96e is its panel)
//
// THE SWITCH. STUDENT_WRITING_CHECK, a row of the Ledger's _CONFIG tab or a
// Script Property: only "all" turns the check on. Blank, the default, is off:
// nothing is checked and no row is written. It stays off until a counselor
// has approved the word list and the school has answered who the backup
// person is (STUDENT_WRITING_BACKUP_EMAIL), what students and families are
// told, and how long an alert is kept. A test alert (96d) works either way.
//
// CAS does not watch over students, and no alert doesn't mean no one needs help.
//
// DATA BOUNDARY: a row holds the student's account, which work, the times and
// how it was closed. The words that matched are never recorded: Mark is a
// one-way code, so the same words aren't alerted twice. Answer is a copy of a
// typed answer only, because a refused or replaced one exists nowhere else;
// work in a file has none. No other file may read this tab: never parent
// reports, AI prompts, the class list or a count by student. Nothing is
// deleted until the division names a period (57).
// =============================================================================

const WRITING_ALERTS_TAB = "WritingAlerts";
const WRITING_ALERT_HEADERS = ["AlertID", "FoundAt", "StudentEmail", "Kind", "Ref", "FileID", "Answer", "Mark",
  "TeacherEmail", "Status", "FirstEmailAt", "SecondEmailAt", "OpenedAt", "ClosedAt", "Outcome"];
const WAL = { ID: 0, FOUND_AT: 1, STUDENT_EMAIL: 2, KIND: 3, REF: 4, FILE_ID: 5, ANSWER: 6, MARK: 7,
  TEACHER_EMAIL: 8, STATUS: 9, FIRST_EMAIL_AT: 10, SECOND_EMAIL_AT: 11, OPENED_AT: 12, CLOSED_AT: 13, OUTCOME: 14 };
const WRITING_ALERT_OPEN = "OPEN";
const WRITING_ALERT_CLOSED = "CLOSED";
const WRITING_ALERT_TEST = "TEST";
// Kind → what the teacher's list calls it. Ref is the work's ConfigID, or a warm-up's queue ID.
const WRITING_ALERT_KINDS = { WORK: "Assignment", REFLECTION: "Reflection answer", TURN_IN: "Turn-in answer",
  WARM_UP: "Warm-up answer", WARM_UP_REPLY: "Extra-credit reply", WARM_UP_DOC: "Warm-up in a document", TEST: "Test" };
const WRITING_ALERT_OUTCOMES = { HANDED_ON: "Handed to a counselor or administrator", ACTED: "I acted on it myself",
  NO_CONCERN: "Not a concern" };
// A cell holds 50,000 characters.
const WRITING_ALERT_ANSWER_MAX = 45000;

function writingCheckOn_(cfg) { return _pivotValueOn_((cfg || getConfig_()).writingCheck, ""); }

// An error's message without an address, a file's ID or an email in it, for a log line or an email.
function writingError_(e) {
  return String(e && e.message || e).replace(/https?:\/\/[^\s)"']+|[^\s@]+@[^\s@]+|[\w-]{20,}/g, "<…>").slice(0, 120);
}

// Every alert as an object, oldest first; times in ms, 0 when blank. [] with no tab.
function writingAlerts_(ss) {
  const sheet = ss.getSheetByName(WRITING_ALERTS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return writingAlertsFrom_(sheet.getRange(2, 1, sheet.getLastRow() - 1, WRITING_ALERT_HEADERS.length).getValues());
}

function writingAlertsFrom_(values) {
  const text = function (v) { return String(v === undefined || v === null ? "" : v).trim(); };
  const time = function (v) { return sheetTimestampMs_(v) || 0; };
  return values.map(function (r, i) {
    return { rowNumber: i + 2, id: text(r[WAL.ID]), foundAt: time(r[WAL.FOUND_AT]), student: text(r[WAL.STUDENT_EMAIL]).toLowerCase(),
      kind: text(r[WAL.KIND]), test: text(r[WAL.KIND]) === WRITING_ALERT_TEST, ref: text(r[WAL.REF]), fileId: text(r[WAL.FILE_ID]),
      answer: String(r[WAL.ANSWER] || ""), mark: text(r[WAL.MARK]), teacher: text(r[WAL.TEACHER_EMAIL]).toLowerCase(),
      open: text(r[WAL.STATUS]) === WRITING_ALERT_OPEN, firstEmailAt: time(r[WAL.FIRST_EMAIL_AT]),
      secondEmailAt: time(r[WAL.SECOND_EMAIL_AT]), openedAt: time(r[WAL.OPENED_AT]) };
  }).filter(function (a) { return a.id; });
}

// Adds an open alert. a: { student, kind, ref, fileId, answer, mark, teacher }.
function writingAlertAppend_(ss, a, now) {
  const row = new Array(WRITING_ALERT_HEADERS.length).fill("");
  const answer = String(a.answer || "");
  row[WAL.ID] = "WAL-" + String(Utilities.getUuid()).replace(/-/g, "").slice(0, 12);
  row[WAL.FOUND_AT] = now;
  row[WAL.STUDENT_EMAIL] = String(a.student || "").trim().toLowerCase();
  row[WAL.KIND] = a.kind;
  row[WAL.REF] = String(a.ref || "").trim().slice(0, 200);
  row[WAL.FILE_ID] = String(a.fileId || "").trim().slice(0, 200);
  row[WAL.ANSWER] = answer.length > WRITING_ALERT_ANSWER_MAX
    ? answer.slice(0, WRITING_ALERT_ANSWER_MAX) + "\n[Cut here: the answer was longer.]" : answer;
  row[WAL.MARK] = String(a.mark || "");
  row[WAL.TEACHER_EMAIL] = String(a.teacher || "").trim().toLowerCase();
  row[WAL.STATUS] = WRITING_ALERT_OPEN;
  ensureTab_(ss, WRITING_ALERTS_TAB, WRITING_ALERT_HEADERS).appendRow(sheetSafeRow_(row));
  return row[WAL.ID];
}
