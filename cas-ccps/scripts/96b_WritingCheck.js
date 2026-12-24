// =============================================================================
// FILE: 96b_WritingCheck.js
// BOUND TO: Student Dashboard and Central Ledger (cas-ccps:student-dashboard,
//           cas-ccps:central-ledger)
// TRIGGERS: none: 13, 71b and 25 call writingCheck_ where a student's words arrive; 96c's second pass calls writingCheckItem_.
//
// PURPOSE: The check itself: whether a piece of student writing holds the words in 00s, and the WritingAlerts row when it does. Off unless STUDENT_WRITING_CHECK is "all" (96).
//
// WHERE IT RUNS. Before any rule can turn the writing away, so a four-word
// answer is read though a reflection needs ten:
//   13   Submit for Feedback: a Doc's response section, a form's, deck's or
//        sheet's content; the reflection answers; each save of a warm-up
//        answer or extra-credit reply
//   71b  Send answer: the turn-in answer
//   25   the overnight read of a warm-up answered in a Doc
// It runs even while an AI flow is paused.
//
// IT NEVER CHANGES WHAT THE STUDENT SEES. writingCheck_ returns nothing a
// caller acts on and never throws: the submission goes on as it would have. A
// check that couldn't run is a SubmitFailures row (WRITING_CHECK_FAILED),
// which the 6:15 email counts; 96c reads again what was saved.
//
// ONE ALERT PER THING SAID. The mark is a one-way code of the sentences that
// matched, so submitting the same words again, or editing around them, adds
// nothing, and a new sentence that matches adds a new alert.
//
// DATA BOUNDARY: the log says only that a check failed, never whose, and
// never a word of the writing.
// =============================================================================

const WRITING_CHECK_FAILED = "WRITING_CHECK_FAILED";

// cfg: getConfig_()'s, or null to have it read here.
// item: { kind, ref, student, fileId, typed, text }. kind: a WRITING_ALERT_KINDS
// key. text: the writing, or a function that gives it. typed: true keeps a
// copy with the alert (an answer typed into CAS, not a file). student: the
// account; blank for a warm-up in a Doc, found from its queue ID.
function writingCheck_(cfg, item) {
  let c = cfg;
  try {
    c = c || getConfig_();
    if (!writingCheckOn_(c)) return;
    writingCheckItem_(null, c, item);
  } catch (e) {
    Logger.log("[S96] A piece of student writing couldn't be checked: " + writingError_(e));
    if (c) dashRecordFailure_(c, WRITING_CHECK_FAILED);
  }
}

// The check, whatever the switch says; throws. "clear", "known" (already
// alerted) or "added".
function writingCheckItem_(ss, cfg, item) {
  const text = String((typeof item.text === "function" ? item.text() : item.text) || "");
  const mark = writingMark_(text);
  if (!mark) return "clear";
  const book = ss || SpreadsheetApp.openById(cfg.ledgerSsId);
  const ref = String(item.ref || "").trim().slice(0, 200);
  const student = String(item.student || "").trim().toLowerCase() || _writingWarmUpStudent_(book, cfg, ref);
  const known = writingAlerts_(book).some(function (a) {
    return a.mark === mark && a.student === student && a.kind === item.kind && a.ref === ref;
  });
  if (known) return "known";
  writingAlertAppend_(book, { student: student, kind: item.kind, ref: ref, fileId: item.fileId,
    answer: item.typed ? text.trim() : "", mark: mark, teacher: _writingTeacher_(book, cfg, student, ref) }, new Date());
  return "added";
}

// "" when nothing matches; else a one-way code of the sentences that did
// (of the whole text, when the words matched only across a line break).
function writingMark_(text) {
  if (!_fmsSafetyTripwire_(text)) return "";
  const seen = {};
  String(text).split(/[.!?\r\n]+/).forEach(function (s) {
    if (_fmsSafetyTripwire_(s)) seen[_fmsWordText_(s).trim()] = true;
  });
  const said = Object.keys(seen).sort().join("|") || _fmsWordText_(text).trim();
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, said);
  // "m" first: Sheets would read a code like 12e34567 as a number.
  return "m" + bytes.slice(0, 10).map(function (b) { return ("0" + (b & 0xff).toString(16)).slice(-2); }).join("");
}

// The teacher this student's work belongs to: the Ledger row for the work,
// else the student's latest row (a warm-up has none of its own), else this
// project's teacher. "" when none is known: 96c fills it in.
function _writingTeacher_(ss, cfg, student, ref) {
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  const rows = sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_COL_COUNT).getValues() : [];
  let latest = "";
  for (let i = rows.length - 1; i >= 0; i--) {
    const teacher = String(rows[i][LEDGER.TEACHER_EMAIL] || "").trim();
    if (!teacher || String(rows[i][LEDGER.GOOGLE_ID]).trim().toLowerCase() !== student) continue;
    if (String(rows[i][LEDGER.CONFIG_ID]).trim() === ref) return teacher;
    latest = latest || teacher;
  }
  return latest || cfg.teacherEmail || "";
}

function _writingWarmUpStudent_(ss, cfg, queueId) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue);
  if (!sheet || sheet.getLastRow() < 2) return "";
  const row = sheet.getRange(2, 1, sheet.getLastRow() - 1, WQ_BASE_WIDTH).getValues()
    .filter(function (r) { return String(r[WQ.QUEUE_ID]).trim() === queueId; })[0];
  return row ? String(row[WQ.GOOGLE_ID] || row[WQ.STUDENT_EMAIL] || "").trim().toLowerCase() : "";
}

// One row per system-side failure (a doc the admin account can't open, a
// missing ReviewQueue tab): timestamp and error code, nothing about the
// student or the doc. The CAS attention signal (34b) counts them, so a
// failure that hits every student shows up in the teacher's start brief, not
// only in this project's Executions log; a check that couldn't run is 86's
// line instead. A failure here is swallowed: it must never change what the
// student is told.
function dashRecordFailure_(cfg, code) {
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const name = TABS.submitFailures;
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sheet.getLastRow() === 0) sheet.appendRow(["Timestamp", "Code"]);
    sheet.appendRow([new Date(), code]);
  } catch (e) {
    Logger.log("submitMyWork: couldn't record failure " + code + ": " + e.message);
  }
}
