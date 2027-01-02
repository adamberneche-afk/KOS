// =============================================================================
// FILE: 36_WeeklyParentReport.js
// BOUND TO: Central Ledger spreadsheet
// INCLUDE IN: cas-ccps:central-ledger, cas-ccps:teacher-dashboard
// PURPOSE: Assembles a weekly, per-student progress report the teacher
//          copies and emails to a family from their own account, and
//          records when each was copied. KOS writes the report; it never
//          sends it (decision D1, the operator, 2026-10-23).
//
// ── WHY THIS FILE IS IN TWO PROJECTS ────────────────────────────────────────
// The data lives on the Central Ledger; the review-and-send UI lives in the
// Teacher Dashboard, which is a separate Apps Script project. Rather than
// duplicate the assembly logic, this file is listed under both projects in
// tools/gas-lint/project-map.json — the same arrangement 00_SharedConfig.js,
// 22_LessonContextHandler.js, 23_StudentProfileManager.js,
// 26_CompetencyAlignmentLog.js, 29_StudentContextAggregator.js and
// 31_PacingGuideManager.js already use.
//
// The consequence, and it is a hard constraint: this file may call only
// functions that exist in BOTH projects. In practice that means
// 00_SharedConfig.js, 29_StudentContextAggregator.js, 52c_Unenrolled.js,
// 55b's lesson data, 68_LessonParts.js and 71_TurnInCodes.js. It must NOT call
// anything in 30_SCRSuggestionEngine.js, which is bound to central-ledger
// only — that file's own header calls such a call "a real, silent
// cross-project bug." Reading a *sheet* across projects is fine (it's the
// same spreadsheet, opened by ID); calling a *function* is not.
//
// ── THE DISCLOSURE BOUNDARY ─────────────────────────────────────────────────
// Nothing in cas-ccps sends student data outside the school's Workspace
// domain: the SCR audit export rejects off-domain recipients outright,
// exportToWorkbookGrid_ makes its workbook private at creation, and
// _ferpaHealthChecks_ audits that.
//
// A family is the one legitimate audience off the domain (FERPA gives a
// parent the right to their own child's record), and D1 (2026-10-23) put
// that disclosure in the teacher's hands: the teacher copies the report
// from the dashboard and emails it from their own account, to the guardians
// they know. Until 2026-10-23 this file sent it (MailApp) to an address the
// teacher typed; that path is gone, and with it the need for a verified
// guardian list, 18+ and opt-out checks here (the audit's precondition 6):
// the teacher chooses the recipients, as for any email they write. Two rules
// still hold:
//
//   1. Nothing on a timer reaches a family. generateWeeklyParentReports_()
//      prepares; recordParentReportCopied() logs that the teacher copied one.
//   2. Every number is the teacher's. See the next section.
//
// ── NO UNREVIEWED AI NUMBER REACHES A PARENT ────────────────────────────────
// No score or rating the AI suggests is final until a teacher decides it.
// 30_SCRSuggestionEngine.js puts it harder still: "a suggestion that
// was never acted on by a teacher has no place in the official record, by
// design." A parent is further from the work than the student is, so the
// same rule applies with more force, not less.
//
// So: a confirmed score prints a number. Everything else prints no number at
// all; the item says where the work stands instead (passed, revising,
// waiting for feedback, couldn't be checked, not turned in). "Passed" and "Revising" are the AI
// check's result (LAST_RESULT), which the teacher can change first (94b); the
// report's last lines say parts were suggested by an AI system. Concretely,
// this file reads Ledger TURN_IN_FINAL_SCORE and SCRDecisionLog, and never
// reads TURN_IN_SUGGESTED_SCORE or SCRSuggestions for output. SCRSuggestions'
// column map (SCRS) isn't even in scope in the dashboard project, which makes
// that structural rather than a promise.
//
// One exception, chosen by the operator (2026-11-30, UX-010b): behind the
// HOME_LANGUAGE switch, off by default, a teacher may ask 85 for a machine
// translation of this report into a student's home language. It is made from
// this file's English text, only on request, and labeled in both languages
// as not checked by the teacher; the English report stays the official one,
// and nothing in this file reads the home language.
//
// ── TWO GRAINS, LABELLED AS SUCH ────────────────────────────────────────────
// The report has two sections because the underlying data has two grains and
// conflating them would mislead:
//
//   "This week"          — Ledger rows turned in, assigned or due inside a
//                          7-day window. Genuinely weekly.
//   "Progress so far"    — SCRDecisionLog competency decisions to date.
//                          Cumulative, and labelled cumulative, because
//                          Script 30 deliberately never windows ("the
//                          threshold rule operates over ALL accumulated
//                          evidence") — a competency rating is a statement
//                          about the whole term, not about this week.
//
// ── WHAT THE REPORT SAYS (2026-10-23, the UX audit's preconditions) ─────────
//   - Every rostered student gets one, "nothing due or turned in" included.
//   - Each item is the lesson's title and where the work stands, in words
//     (passed, revising, waiting for feedback, not turned in yet, or
//     couldn't be checked, so it has to be submitted again).
//   - "What to do this week" lists every assignment still open, from any
//     week (_prOpenWork_): what the student's own page shows as not turned in
//     or to revise. Never a doc made ahead that they can't open yet (a later
//     lesson, a locked part), a course they left, or a marking period that
//     has closed; work left unfinished when one closed is named as that.
//   - Progress covers the current marking period only, with each
//     competency's text and the 1-5 scale in words (1 is the highest). One
//     with no text anywhere is counted, not named: never a bare code.
//   - The student's first name, never their account; the teacher's name and
//     address at the end.
//
// ENTRY POINTS
//   generateWeeklyParentReports_()  the dashboard and the Friday trigger's
//                                   function call it; prepares reports,
//                                   sends nothing. Private, so no web page
//                                   can ask for it: each caller checks who
//                                   is asking.
//   runWeeklyParentReportPrep()     the Friday trigger
//   recordParentReportCopied()      the teacher copied ONE report to send
//   installWeeklyParentReportTrigger()  one-time manual setup
// Retention: _archiveExpiredParentReports_(), run nightly by 34c's archive pass.
// =============================================================================

// ParentReportLog column indices (0-based) — canonical order.
// Append-only, one row per student per week.
const PRL = {
  REPORT_ID: 0,
  STUDENT_EMAIL: 1,
  STUDENT_NAME: 2,
  WEEK_START: 3,
  WEEK_END: 4,
  RECIPIENT_ADDRESS: 5,   // blank: the teacher emails it from their own account
                          // (since 2026-10-23), so the system never knows who
  GENERATED_AT: 6,
  COPIED_AT: 7,           // when the teacher copied it to send; blank = not yet
  COPIED_BY: 8,           // teacher email
  CONFIRMED_ITEM_COUNT: 9,
  PENDING_ITEM_COUNT: 10,
  ARCHIVE_STATUS: 11,
  // What the teacher copied (2026-10-28, the operator's choice): the subject
  // and report text as sent, so the student's page can show past weeks.
  // Blank on rows never copied and on rows from before.
  REPORT_SUBJECT: 12,
  REPORT_TEXT: 13,
};

const PARENT_REPORT_LOG_HEADERS = [
  "report_id", "student_email", "student_name", "week_start", "week_end",
  "recipient_address", "generated_at", "copied_at", "copied_by",
  "confirmed_item_count", "pending_item_count", "archive_status",
  "report_subject", "report_text",
];
// A report is a few hundred words; this only bounds a pasted runaway.
const PRL_TEXT_MAX = 20000;

// The retention marker. Deliberately SCRDecisionLog's legal-hold wording
// rather than the reversible "ARCHIVED" that Ledger and CompetencyEvidence
// use. A record of what was disclosed, to whom, and when is the kind of
// thing a district gets asked to produce; making it un-reactivatable by an
// ordinary admin action is the safer default of the two, and matches how
// SCRDecisionLog — the other record that exists to prove what a teacher
// decided — is already treated.
const PARENT_REPORT_ARCHIVED = "ARCHIVED — pending disposition review";

// ---------------------------------------------------------------------------
// _parentReportRetentionYears_
// Same shape as _scrRetentionYears_ / _ledgerRetentionYears_ /
// _competencyEvidenceRetentionYears_ in 30_SCRSuggestionEngine.js: Script
// Property with a conservative default.
//
// 5 years matches the other three, and carries the same caveat
// FERPA_DATA_MAP.md already records about them — it is NOT confirmed against
// a district or state retention schedule. For a disclosure log that question
// is if anything more pressing than for the others, since this record exists
// precisely to answer "what did we tell whom." Treat the default as a
// placeholder awaiting a real answer, not as policy.
// ---------------------------------------------------------------------------
function _parentReportRetentionYears_() {
  const raw = PropertiesService.getScriptProperties()
    .getProperty("PARENT_REPORT_RETENTION_YEARS");
  const n = parseInt(raw, 10);
  return (n && n > 0) ? n : 5;
}

// ---------------------------------------------------------------------------
// _getParentReportLogSheet_
// Get-or-create, header-seeding. Same self-healing convention as
// createSCRTabs_().
// ---------------------------------------------------------------------------
function _getParentReportLogSheet_(cfg) {
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const tabName = cfg.tabs.parentReportLog;
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, PARENT_REPORT_LOG_HEADERS.length)
      .setValues([PARENT_REPORT_LOG_HEADERS]);
    Logger.log("[S36] Created " + tabName + " tab.");
  }
  return sheet;
}

// ---------------------------------------------------------------------------
// _ensureParentReportArchiveColumn_
// Idempotent header add, matching _ensureScrDecisionLogArchiveColumn_.
// Needed for a tab created before this column existed.
// ---------------------------------------------------------------------------
function _ensureParentReportArchiveColumn_(sheet) {
  // And the copied-text columns (2026-10-28), after it.
  [PRL.ARCHIVE_STATUS, PRL.REPORT_SUBJECT, PRL.REPORT_TEXT].forEach(function (i) {
    const cell = sheet.getRange(1, i + 1);
    if (String(cell.getValue()).trim() !== PARENT_REPORT_LOG_HEADERS[i]) cell.setValue(PARENT_REPORT_LOG_HEADERS[i]);
  });
}

// ---------------------------------------------------------------------------
// _weekWindow_
// The Monday-to-Sunday week containing `now`, as { start, end }.
//
// Anchored to a real calendar week rather than "the last 7 days" because a
// parent report is read against a school week — "week of the 3rd" has to
// mean the same thing whichever day the teacher gets to it, and two teachers
// sending on different days must not produce overlapping windows for the
// same child.
// ---------------------------------------------------------------------------
function _weekWindow_(now) {
  const ref = now || new Date();
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  // getDay(): 0=Sunday. Shift back to Monday; Sunday counts as day 7 of the
  // week that began the previous Monday, not the start of a new one.
  const dayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - dayOffset);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59);
  return { start: start, end: end };
}

// ---------------------------------------------------------------------------
// _readConfirmedCompetencyDecisions_
// Map<student_email, [{ competencyId, rating, decidedAt }]> — latest decision
// per student+competency, from SCRDecisionLog only.
//
// Reads the sheet directly rather than calling Script 30's helpers, because
// Script 30 isn't in the dashboard project (see this file's header). Uses
// SCRDL from 00_SharedConfig.js, which is.
//
// Archived rows are excluded, matching how aggregateEvidence_() treats them:
// past the retention window a row is restricted pending disposition, and
// putting it in front of a parent is exactly the use it's restricted from.
// ---------------------------------------------------------------------------
function _readConfirmedCompetencyDecisions_(cfg, decidedBy) {
  return readLatestScrRatings_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, decidedBy);
}

// ---------------------------------------------------------------------------
// _prLessonTitles_
// { assignmentConfigId: title } from 55b's lessons and their parts (in both
// projects): the title the assignment carries, its task's first line
// ("Assignment: The Sales Management Playbook", an 8175 "Project: ...";
// "Title: Assignment: ..." before 2026-10-28), else the lesson's unit name.
// Both courses alike since 2026-10-28; 8177's used the unit name before. A
// part's is its own ("... — Part 2 of 4: The Sales Contest"). "CAS-8175-L06"
// is lesson key "8175-L06" (55's configIdForLesson_ rule).
// ---------------------------------------------------------------------------
function _prLessonTitles_() {
  const out = {};
  const add = function (key, l) {
    const first = String(l.promptText || "").split("\n")[0];
    const m = /^(?:Title:\s*)?(?:Assignment:\s*)?(.+)$/.exec(first);
    out[casConfigId_(key)] = (m ? m[1] : String(l.unitName || "")).trim();
  };
  const lessons = lessonAll_(), parts = lessonPartsAll_();
  Object.keys(lessons).forEach(function (key) { add(key, lessons[key]); });
  Object.keys(parts).forEach(function (key) {
    parts[key].forEach(function (p) { add(p.key, p); });
  });
  return out;
}

// { competencyId: text }: the CompetencyRegistry tab's VDOE wording, which the
// teacher rates against (95). The lessons' milestones ("8175-39 Explain ...")
// quote only the competencies a lesson lists; they fill in for one the tab lacks.
function _prCompetencyText_(ss) {
  const out = {};
  const registry = getCompetencyTextMap_(ss.getSheetByName(TABS.competencyRegistry));
  Object.keys(registry).forEach(function (id) {
    const text = String(registry[id] || "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
    if (id && text) out[id] = text;
  });
  const lessons = lessonAll_();
  Object.keys(lessons).forEach(function (key) {
    (lessons[key].milestones || []).forEach(function (m) {
      const hit = /^(\d{4}-\d+)\s+(.+)$/.exec(String(m).trim());
      if (hit && !out[hit[1]]) out[hit[1]] = hit[2].replace(/\.\s*$/, "");
    });
  });
  return out;
}

// { studentWorkspaceConfigId: assignmentConfigId } from the StudentAssignments
// tab (54 writes it; read by name here because 54 isn't in the dashboard
// project). The Ledger's ConfigID is the student's workspace, not the lesson.
function _prAssignmentOfWorkspace_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(TABS.studentAssignments);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().forEach(function (r) {
    const ws = String(r[0] || "").trim();
    if (ws) out[ws] = String(r[2] || "").trim();
  });
  return out;
}

// The current marking period as { term, start, end } (00's table and
// currentTerm_), or null when the date isn't in the table: then progress
// isn't windowed by term, only by school year as before.
function _prCurrentTermWindow_(now) {
  const term = currentTerm_(now);
  let raw = PropertiesService.getScriptProperties().getProperty("MARKING_PERIOD_ENDS");
  if (!raw) {
    try { raw = _resolveConfigValues_().values.MARKING_PERIOD_ENDS; } catch (e) { raw = ""; }
  }
  let table = _markingPeriodEnds_(raw);
  if (!table.length) table = _markingPeriodEnds_(DEFAULT_MARKING_PERIOD_ENDS);
  for (let i = 0; i < table.length; i++) {
    if (table[i].term !== term) continue;
    const ymd = function (s) { const p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); };
    let start;
    if (i > 0 && _schoolYearOfTerm_(table[i - 1].term) === _schoolYearOfTerm_(term)) {
      start = ymd(table[i - 1].end);
      start.setDate(start.getDate() + 1);
    } else {
      const y = Number(String(_schoolYearOfTerm_(term)).slice(0, 4));
      start = new Date(y, 7, 1); // the school year starts in August (00's rule)
    }
    const end = ymd(table[i].end);
    end.setHours(23, 59, 59);
    return { term: term, start: start, end: end };
  }
  return null;
}

// Where one item stands, in words a family reads. Same stages the student
// card shows (13's resolveStudentStatus_), from the Ledger's result columns.
// Work turned in again after its last check is waiting, not to revise, unless
// that check stopped (_prStoppedCheck_): then nothing is coming.
function _prItemStatus_(a) {
  if (a.status === "COMPLIANT") return { key: "PASSED", words: "Done: confirmed by the teacher" };
  if (a.lastResult === "PASSED") return { key: "PASSED", words: "Passed: met the standard" };
  const checkedMs = a.lastEval ? sheetTimestampMs_(a.lastEval) || 0 : 0;
  const stopped = !!a.stopped && !(a.submittedAt && a.submittedAt.getTime() <= checkedMs);
  if (stopped && !a.firstPassedAt) {
    return { key: "STOPPED", open: true,
      words: "Turned in, but it couldn't be checked (a problem on our side)" + (a.canRedo ? "; it needs to be submitted again" : "") };
  }
  if (a.lastResult === "NEEDS_REVISION" && !stopped && a.submittedAt && checkedMs > 0 && a.submittedAt.getTime() > checkedMs) {
    return { key: "SUBMITTED", words: "Turned in again; waiting for feedback" };
  }
  if (a.lastResult === "NEEDS_REVISION") {
    return a.firstPassedAt
      ? { key: "REVISING", words: "Passed before; now improving it", open: false }
      : { key: "REVISING", words: "Revising: feedback given, not passing yet", open: true };
  }
  if (a.submittedAt) return { key: "SUBMITTED", words: "Turned in; waiting for feedback" };
  return { key: "NOT_SUBMITTED", words: "Not turned in yet", open: true };
}

// Whether a row's check stopped with no result (it took too long, or its
// answer couldn't be used) and nothing is in line for the file since, nor
// restarting by itself, so only submitting it again brings feedback. The queue
// is read once, and only when some row says so; unread, the Ledger's word stands.
function _prStoppedCheck_(ss, cfg, now) {
  let inLine = null;
  return function (a) {
    if (String(a.status).indexOf("ERROR") !== 0) return false;
    if (!inLine) {
      try { inLine = filesInLine_(ss, cfg, now); } catch (e) { // 68
        Logger.log("[S36] The queue couldn't be read, so a stopped check may have started again: " + e.message);
        inLine = {};
      }
    }
    return !inLine[a.fileId];
  };
}

// dueOn(assignmentConfigId) -> "yyyy-MM-dd", or "" when the lesson isn't on
// the schedule or is its course's last dated one: 00's lessonDueDay_, the day
// the Student Dashboard and Canvas show. A part is due with its lesson.
function _prDueDays_(ss) {
  const schedule = lessonScheduleRows_(ss, Session.getScriptTimeZone()), known = {};
  return function (assignmentId) {
    const id = parseCasId_(assignmentId);
    if (!id) return "";
    if (known[id.lessonKey] === undefined) {
      const rows = schedule[id.course] || [];
      const lesson = rows.filter(function (r) { return r.key.toUpperCase() === id.lessonKey; })[0];
      known[id.lessonKey] = lesson ? lessonDueDay_(rows, lesson) : "";
    }
    return known[id.lessonKey];
  };
}

// Whether a row can still be worked on, by its marking period: "open" (the
// one today is in, none on the row, or opened past its end by the teacher,
// as on the student's page), "ended" (the one the report's week began in,
// over since) or "past". weekTerm: the week's marking period.
function _prTermState_(ss, today, weekTerm) {
  const scope = String(currentTerm_(today) || "").trim().toUpperCase(), cache = {};
  return function (a, assignmentId) {
    if (!MP_TERM_RE_.test(scope) || !MP_TERM_RE_.test(a.term) || a.term === scope) return "open";
    if (_turnInOpenOverride_(ss, assignmentId || a.configId, today, cache)) return "open";
    return a.term === weekTerm ? "ended" : "past";
  };
}

// The report's items split by the lists they belong in: week (turned in,
// assigned or due in the window), open (unfinished and still possible, the
// earliest due first) and ended (unfinished when the week's marking period
// closed).
function _prSortWork_(studentEmail, items, window, ctx) {
  const out = { week: [], open: [], ended: [] };
  const tz = Session.getScriptTimeZone(), from = ymd_(window.start, tz), to = ymd_(window.end, tz);
  items.filter(openToStudent_).forEach(function (row) {
    const assignmentId = ctx.assignmentOf[row.configId] || "";
    const left = isUnenrolled_(ctx.unenrolled, studentEmail, row.courseName);
    const stopped = ctx.stopped(row);
    // Asked for again only where the student can still turn it in.
    const a = Object.assign({}, row, { stopped: stopped, canRedo: stopped && !left && ctx.termState(row, assignmentId) === "open" });
    const due = ctx.dueOn(assignmentId);
    const inWeek = !!a.timestamp && a.timestamp >= window.start && a.timestamp <= window.end;
    const item = Object.assign({}, a, { dueOn: due, byDue: !inWeek });
    if ((inWeek || (due && due >= from && due <= to)) && (!left || a.submittedAt)) out.week.push(item);
    // Assigned after the week (last week's report) isn't in it yet.
    if (left || !_prItemStatus_(a).open || (a.assignedAt && a.assignedAt > window.end)) return;
    const state = ctx.termState(a, assignmentId);
    if (out[state]) out[state].push(item);
  });
  const at = function (a) { return (a.dueOn || "9999") + "|" + (a.assignedAt ? ymd_(a.assignedAt, tz) : ""); };
  const byDue = function (a, b) { return at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0; };
  out.open.sort(byDue);
  out.ended.sort(byDue);
  return out;
}

function _prFirstName_(name) {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  return first;
}

// ---------------------------------------------------------------------------
// buildWeeklyParentReport_
// Assembles ONE student's report into a plain object. No I/O, no sending —
// which is what makes the disclosure rules testable in isolation.
//
// work: { week, open, ended } from _prSortWork_.
// ctx: { titles, competencyText, assignmentOf, term, endedTerm, today }
// (generateWeeklyParentReports_ fills it; each part may be missing, and the
// label falls back to the course name).
//
// thisWeek entries carry `score: number|null`. A null score means "no number
// may be printed for this item" — the renderer must not fall back to the
// suggested value, and there is deliberately no suggested value on the entry
// to fall back to.
// ---------------------------------------------------------------------------
function buildWeeklyParentReport_(studentEmail, studentName, work, decisions, window, ctx) {
  const c = ctx || {};
  const titles = c.titles || {};
  const assignmentOf = c.assignmentOf || {};
  const competencyText = c.competencyText || {};
  const thisWeek = [];
  let confirmedCount = 0;
  let pendingCount = 0;
  const labelOf = function (a) { return titles[assignmentOf[a.configId] || ""] || a.courseName || "Coursework"; };
  const unfinished = function (list) {
    return (list || []).map(function (a) {
      return { label: labelOf(a), stageWords: _prItemStatus_(a).words, dueOn: a.dueOn || "" };
    });
  };

  (work.week || []).forEach(function (a) {
    // finalScore is the ONLY score that may reach a parent. See the header.
    const hasConfirmedScore = (a.finalScore !== null && a.finalScore !== undefined);
    if (hasConfirmedScore) confirmedCount++; else pendingCount++;
    const status = _prItemStatus_(a);

    thisWeek.push({
      courseName: a.courseName || "",
      configId: a.configId || "",
      status: a.status || "",
      date: a.timestamp || null,
      dueOn: a.byDue ? a.dueOn : "", // here because it was due this week
      label: labelOf(a),
      stage: status.key,
      stageWords: status.words,
      score: hasConfirmedScore ? a.finalScore : null,
    });
  });

  const progress = (decisions || []).filter(function (d) {
    // The current marking period only (precondition 4); a decision with no
    // date can't be placed in one.
    if (!c.term) return true;
    return d.decidedAt instanceof Date && d.decidedAt >= c.term.start && d.decidedAt <= c.term.end;
  }).map(function (d) {
    return { competencyId: d.competencyId, text: competencyText[d.competencyId] || "",
      rating: d.rating, decidedAt: d.decidedAt };
  });

  return {
    studentEmail: studentEmail,
    studentName: studentName || "",
    firstName: _prFirstName_(studentName),
    weekStart: window.start,
    weekEnd: window.end,
    termLabel: c.term ? termLabel_(c.term.term) : "",
    thisWeek: thisWeek,
    open: unfinished(work.open),
    ended: unfinished(work.ended),
    endedLabel: c.endedTerm ? termLabel_(c.endedTerm) : "",
    today: c.today || "",
    progress: progress,
    confirmedCount: confirmedCount,
    pendingCount: pendingCount,
    teacherName: c.teacherName || "",
    teacherEmail: c.teacherEmail || "",
  };
}

// The email's subject line. The first name only: a subject shows on a
// phone's lock screen, and the student's account address is an ID.
function weeklyParentReportSubject_(report) {
  return "Weekly progress" + (report.firstName ? " for " + report.firstName : "") +
    ", week of " + Utilities.formatDate(report.weekStart, Session.getScriptTimeZone(), "MMMM d");
}

// ---------------------------------------------------------------------------
// renderWeeklyParentReportText_
// Turns a report object into the plain-text body the teacher copies.
//
// Plain text on purpose: it pastes the same into any mail client, it
// cannot carry a tracking pixel or a remote image, and there is nothing in
// this report that formatting would clarify.
// ---------------------------------------------------------------------------
function renderWeeklyParentReportText_(report) {
  const tz = Session.getScriptTimeZone();
  // Full month name, not "MMM": this is read by a parent on a phone, where
  // "March 2, 2026" is unambiguous and "Mar 2, 2026" is just terser.
  const fmt = function (d) {
    return (d instanceof Date) ? Utilities.formatDate(d, tz, "MMMM d, yyyy") : "";
  };
  const fmtDay = function (ymd) { return fmt(new Date(ymd + "T12:00:00")); };
  const who = report.firstName || "your student";

  const lines = [];
  lines.push("Weekly progress for " + who);
  lines.push("Week of " + fmt(report.weekStart) + " – " + fmt(report.weekEnd));
  lines.push("");

  lines.push("THIS WEEK");
  if (report.thisWeek.length === 0) {
    lines.push("  Nothing was due or turned in this week.");
  } else {
    report.thisWeek.forEach(function (item) {
      const when = item.dueOn ? " (due " + fmtDay(item.dueOn) + ")" : item.date ? " (" + fmt(item.date) + ")" : "";
      let line = "  • " + item.label + when + ": " + (item.stageWords || "with your teacher");
      if (item.score !== null && item.score !== undefined) {
        // Only a score the teacher decided. See this file's header.
        line += ". Teacher's rating: " + (SCR_RATING_LABELS[item.score] ? item.score + " (" + SCR_RATING_LABELS[item.score].toLowerCase() + ")" : item.score);
      }
      lines.push(line);
    });
  }

  lines.push("");
  lines.push("WHAT TO DO THIS WEEK");
  if (report.open.length) {
    lines.push("  Ask " + who + " to finish:");
    report.open.forEach(function (i) {
      const due = i.dueOn ? " (" + (i.dueOn < report.today ? "was due " : "due ") + fmtDay(i.dueOn) + ")" : "";
      lines.push("  • " + i.label + due + ": " + i.stageWords);
    });
    lines.push("  Feedback is a comment on each assignment's Google Doc, and " + who +
      " can submit again as often as they like.");
  }
  if (report.ended.length) {
    lines.push("  " + report.endedLabel + " has ended with this work not finished: " +
      report.ended.map(function (i) { return i.label; }).join("; ") + ". Reply to this email to ask about it.");
  }
  if (!report.open.length && !report.ended.length) {
    lines.push("  Nothing assigned so far this marking period is left to finish. Ask " + who + " what they worked on this week.");
  }

  lines.push("");
  lines.push("PROGRESS SO FAR" + (report.termLabel ? ", " + report.termLabel.toUpperCase() : " THIS TERM"));
  lines.push("  Cumulative: these reflect all work this marking period, not just this week.");
  lines.push("  Ratings use Virginia's 1 to 5 competency scale, where 1 is the highest.");
  if (report.progress.length === 0) {
    lines.push("  No competency ratings confirmed yet.");
  } else {
    const named = report.progress.filter(function (p) { return p.text; }), more = report.progress.length - named.length;
    named.forEach(function (p) {
      const words = SCR_RATING_LABELS[p.rating] ? p.rating + " (" + SCR_RATING_LABELS[p.rating].toLowerCase() + ")" : String(p.rating);
      lines.push("  • " + p.text + " [" + p.competencyId + "]: " + words);
    });
    // Never a bare code: a family can't look one up. The teacher's card names it (07).
    if (more) lines.push("  • " + more + (named.length ? " more" : "") + (more === 1 ? " competency was" : " competencies were") +
      " rated. Reply to this email to ask about " + (more === 1 ? "it." : "them."));
  }

  lines.push("");
  lines.push("Parts of this report were suggested by CAS, an AI system; your child's teacher reviewed and sent it.");
  lines.push("Questions about anything here? Reply to this email.");
  if (report.teacherName || report.teacherEmail) {
    lines.push("");
    lines.push((report.teacherName || "") +
      (report.teacherName && report.teacherEmail ? ", " : "") + (report.teacherEmail || ""));
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// generateWeeklyParentReports_
// Builds this week's reports for every student the teacher has this school
// year, including those with nothing due or turned in this week
// (precondition 3).
//
// PREPARES ONLY. This is what the weekly trigger calls and what the
// dashboard calls to populate its panel. The report reaches a family only
// when the teacher copies it and emails it themselves.
//
// Returns { weekStart, weekEnd, reports: [...], excludedStudentCount }
//
// excludedStudentCount is not incidental. getWeeklyAssignments_ filters on
// _studentIdPattern_() (^\d{7}@ccpsnet\.net$) and silently skips anything
// else. In an aggregator a skipped row is a cosmetic gap; here it is a family
// that never hears from the school, so the count is surfaced for the
// dashboard to display rather than swallowed.
// ---------------------------------------------------------------------------
// onlyEmail (optional): build just that student's report, for the Teacher
// Dashboard's one-student page; the roster scope and excluded count are the
// same either way.
// today (optional): the day the report is read on, when now names an earlier
// week (36b): what is still open, and what is past due, are as of today.
function generateWeeklyParentReports_(now, onlyEmail, today) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const ledgerSheet = ss.getSheetByName(cfg.tabs.ledger);
  if (!ledgerSheet) {
    Logger.log("[S36] No Ledger tab — nothing to report.");
    return { weekStart: null, weekEnd: null, reports: [], excludedStudentCount: 0 };
  }

  // Access policy: a teacher reports only on their own students, this
  // school year, and only their own courses and decisions. This runs in the
  // teacher's own dashboard project, so cfg.teacherEmail is that teacher;
  // with none configured there is nobody to scope to, so report nothing.
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  if (!teacher) {
    Logger.log("[S36] TEACHER_EMAIL is not set — no reports prepared.");
    return { weekStart: null, weekEnd: null, reports: [], excludedStudentCount: 0 };
  }
  const asOf = now instanceof Date ? now : undefined;
  const schoolYear = _currentSchoolYear_(asOf);

  const window = _weekWindow_(now);
  const day = today instanceof Date ? today : (asOf || new Date());
  const weekTerm = String(currentTerm_(window.start) || "").trim().toUpperCase();
  // Every assignment this school year: work left open in an earlier week
  // still has to be finished.
  const assignmentsByStudent = getWeeklyAssignments_(ledgerSheet, null,
    { teacherEmail: teacher, schoolYear: schoolYear });
  const decisionsByStudent = _readConfirmedCompetencyDecisions_(cfg, teacher);
  const ctx = {
    titles: _prLessonTitles_(),
    competencyText: _prCompetencyText_(ss),
    assignmentOf: _prAssignmentOfWorkspace_(ss),
    term: _prCurrentTermWindow_(asOf),
    endedTerm: weekTerm,
    today: ymd_(day, Session.getScriptTimeZone()),
    unenrolled: unenrolledSet_(ss),
    dueOn: _prDueDays_(ss),
    termState: _prTermState_(ss, day, weekTerm),
    stopped: _prStoppedCheck_(ss, cfg, day),
    teacherName: String(cfg.teacherName || "").trim(),
    teacherEmail: String(cfg.teacherEmail || "").trim(),
  };

  // The roster (this teacher's students this school year), names and the
  // excluded count all come from the Ledger directly: getWeeklyAssignments_
  // drops the name and the excluded rows.
  const names = new Map();
  let excludedStudentCount = 0;
  const excludedSeen = new Set();
  const rows = ledgerSheet
    .getRange(1, 1, Math.max(1, ledgerSheet.getLastRow()), LEDGER_COL_COUNT)
    .getValues();
  for (let i = 1; i < rows.length; i++) {
    const email = String(rows[i][LEDGER.GOOGLE_ID] || "").trim();
    if (!email) continue;
    if (String(rows[i][LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) continue;
    if (!_isCurrentSchoolYearRow_(rows[i], schoolYear)) continue;
    if (!_studentIdPattern_().test(email)) {
      if (!excludedSeen.has(email.toLowerCase())) {
        excludedSeen.add(email.toLowerCase());
        excludedStudentCount++;
      }
      continue;
    }
    if (!names.has(email)) {
      names.set(email, String(rows[i][LEDGER.STUDENT_NAME] || "").trim());
    }
  }

  const reports = [];
  const only = String(onlyEmail || "").trim().toLowerCase();
  names.forEach(function (name, email) {
    if (only ? String(email).toLowerCase() !== only : isPracticeAccount_(email)) return; // 52f: no family reads its report
    reports.push(buildWeeklyParentReport_(
      email,
      name,
      _prSortWork_(email, assignmentsByStudent.get(email) || [], window, ctx),
      decisionsByStudent.get(String(email).toLowerCase()) || [],
      window,
      ctx
    ));
  });
  reports.sort((a, b) => String(a.studentName || a.studentEmail)
    .localeCompare(String(b.studentName || b.studentEmail)));

  Logger.log("[S36] Prepared " + reports.length + " report(s) for week of " +
    window.start + "; " + excludedStudentCount + " student(s) excluded by ID pattern.");

  return {
    weekStart: window.start,
    weekEnd: window.end,
    reports: reports,
    excludedStudentCount: excludedStudentCount,
  };
}

// ---------------------------------------------------------------------------
// _findParentReportRow_
// Row index (1-based) of this student's log row for the week, or -1.
//
// The key is (student_email, week_start): one row per student per week,
// whether the weekly prep or a copy wrote it first.
// ---------------------------------------------------------------------------
function _findParentReportRow_(sheet, studentEmail, weekStart) {
  if (sheet.getLastRow() < 2) return -1;
  const data = sheet.getRange(1, 1, sheet.getLastRow(), PARENT_REPORT_LOG_HEADERS.length).getValues();
  const targetEmail = String(studentEmail || "").trim().toLowerCase();
  const targetWeek = (weekStart instanceof Date) ? weekStart.getTime() : null;
  for (let i = 1; i < data.length; i++) {
    const email = String(data[i][PRL.STUDENT_EMAIL] || "").trim().toLowerCase();
    if (email !== targetEmail) continue;
    const ws = data[i][PRL.WEEK_START];
    const wsTime = (ws instanceof Date) ? ws.getTime() : null;
    if (wsTime !== null && targetWeek !== null && wsTime === targetWeek) return i + 1;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// recordParentReportCopied
// The teacher copied ONE student's report to email it from their own
// account (D1, 2026-10-23). Records when and by whom, so the dashboard can
// show "Copied" and the log says which reports went home; the recipients
// are the teacher's choice and aren't recorded. Copying again updates the
// time: a teacher may need to resend. The subject and text are kept too
// (2026-10-28): copied, when the dashboard sends what it put on the
// clipboard, or else this week's report as built now.
// ---------------------------------------------------------------------------
function recordParentReportCopied(studentEmail, now, copied) {
  requireScriptOwnerInteractive_();
  const cfg = getConfig_();
  const generated = generateWeeklyParentReports_(now);
  const report = generated.reports.filter(function (r) {
    return String(r.studentEmail).toLowerCase() === String(studentEmail || "").toLowerCase();
  })[0];
  if (!report) return { success: false, error: "No report for this student that week." };

  const sheet = _getParentReportLogSheet_(cfg);
  _ensureParentReportArchiveColumn_(sheet);
  const c = copied || {};
  // copied.at: when it was copied, for a past week's report (now picks the week).
  const stamp = c.at || now || new Date();
  const teacherEmail = Session.getActiveUser().getEmail();
  const existingRow = _findParentReportRow_(sheet, report.studentEmail, report.weekStart);
  const subject = String(c.subject || weeklyParentReportSubject_(report)).slice(0, 500);
  const text = String(c.text || renderWeeklyParentReportText_(report)).slice(0, PRL_TEXT_MAX);
  if (existingRow > 0) {
    sheet.getRange(existingRow, PRL.COPIED_AT + 1, 1, 4)
      .setValues([[stamp, teacherEmail, report.confirmedCount, report.pendingCount]]);
    sheet.getRange(existingRow, PRL.REPORT_SUBJECT + 1, 1, 2).setValues([sheetSafeRow_([subject, text])]);
  } else {
    sheet.appendRow(sheetSafeRow_([
      Utilities.getUuid(), report.studentEmail, report.studentName, report.weekStart, report.weekEnd,
      "", stamp, stamp, teacherEmail, report.confirmedCount, report.pendingCount, "", subject, text,
    ]));
  }
  Logger.log("[S36] A weekly report was copied to send (ParentReportLog).");
  return { success: true, copiedAt: Utilities.formatDate(stamp, Session.getScriptTimeZone(), "MMM d, h:mm a") };
}

// When each of this week's reports was copied: { studentEmail: Date }.
function _parentReportsCopiedThisWeek_(cfg, weekStart) {
  const out = {};
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.parentReportLog);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const target = (weekStart instanceof Date) ? weekStart.getTime() : null;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PARENT_REPORT_LOG_HEADERS.length).getValues().forEach(function (r) {
    const ws = r[PRL.WEEK_START];
    if (!(ws instanceof Date) || ws.getTime() !== target || !(r[PRL.COPIED_AT] instanceof Date)) return;
    out[String(r[PRL.STUDENT_EMAIL] || "").trim().toLowerCase()] = r[PRL.COPIED_AT];
  });
  return out;
}

// One student's past copied reports, newest first: the weeks before
// beforeWeekStart whose report the teacher copied (and so has its text),
// not archived. [{ weekStart, weekEnd, copiedAt, subject, text }], dates as
// Dates.
const PRL_PAST_MAX = 52;
function _parentReportsPastFor_(cfg, studentEmail, beforeWeekStart) {
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.parentReportLog);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const want = String(studentEmail || "").trim().toLowerCase();
  // Only this dashboard's teacher's reports: the log is shared by every
  // teacher on the Ledger (Docket IV, Low; latent while there is one).
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  if (!teacher) return [];
  const before = beforeWeekStart instanceof Date ? beforeWeekStart.getTime() : Infinity;
  const out = [];
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PARENT_REPORT_LOG_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[PRL.STUDENT_EMAIL] || "").trim().toLowerCase() !== want) return;
    if (String(r[PRL.COPIED_BY] || "").trim().toLowerCase() !== teacher) return;
    const ws = r[PRL.WEEK_START];
    if (!(ws instanceof Date) || ws.getTime() >= before) return;
    if (String(r[PRL.ARCHIVE_STATUS] || "").trim() !== "" || !String(r[PRL.REPORT_TEXT] || "").trim()) return;
    out.push({ weekStart: ws, weekEnd: r[PRL.WEEK_END], copiedAt: r[PRL.COPIED_AT],
      subject: String(r[PRL.REPORT_SUBJECT] || ""), text: String(r[PRL.REPORT_TEXT]) });
  });
  out.sort(function (a, b) { return b.weekStart.getTime() - a.weekStart.getTime(); });
  return out.slice(0, PRL_PAST_MAX);
}

// ---------------------------------------------------------------------------
// _archiveExpiredParentReports_
// Marks rows past the retention window. Never deletes — permanent deletion
// stays a human decision made outside any script, same as the other three
// retention mechanisms.
// ---------------------------------------------------------------------------
function _archiveExpiredParentReports_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.parentReportLog);
  if (!sheet || sheet.getLastRow() < 2) return { archived: 0, checked: 0 };
  _ensureParentReportArchiveColumn_(sheet);

  const cutoff = _retentionCutoff_(_parentReportRetentionYears_());

  const data = sheet.getRange(1, 1, sheet.getLastRow(), PARENT_REPORT_LOG_HEADERS.length).getValues();
  let archived = 0;
  let checked = 0;
  for (let i = 1; i < data.length; i++) {
    checked++;
    if (String(data[i][PRL.ARCHIVE_STATUS] || "").trim() !== "") continue;
    const generatedAt = data[i][PRL.GENERATED_AT];
    if (!(generatedAt instanceof Date) || generatedAt >= cutoff) continue;
    sheet.getRange(i + 1, PRL.ARCHIVE_STATUS + 1).setValue(PARENT_REPORT_ARCHIVED);
    archived++;
  }
  if (archived > 0) Logger.log("[S36] Archived " + archived + " parent-report row(s).");
  return { archived: archived, checked: checked };
}

// ---------------------------------------------------------------------------
// _countParentReportsPastRetentionUnarchived_
// Read-only companion for _ferpaHealthChecks_(). Callers run the archiver
// immediately before this, so a nonzero result means archival itself failed
// — a real signal, not a tautology. Same shape as the SCRDecisionLog,
// Ledger and CompetencyEvidence counters.
// ---------------------------------------------------------------------------
function _countParentReportsPastRetentionUnarchived_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.parentReportLog);
  if (!sheet || sheet.getLastRow() < 2) return 0;

  const cutoff = _retentionCutoff_(_parentReportRetentionYears_());

  const data = sheet.getRange(1, 1, sheet.getLastRow(), PARENT_REPORT_LOG_HEADERS.length).getValues();
  let count = 0;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][PRL.ARCHIVE_STATUS] || "").trim() !== "") continue;
    const generatedAt = data[i][PRL.GENERATED_AT];
    if (generatedAt instanceof Date && generatedAt < cutoff) count++;
  }
  return count;
}

// ---------------------------------------------------------------------------
// runWeeklyParentReportPrep
// Weekly trigger handler. Prepares the week's rows so the teacher opens the
// dashboard to a ready list; SENDS NOTHING.
//
// Public name, unlike the two existing weekly handlers — 8 of the 10
// ScriptApp.newTrigger call sites in cas-ccps already use public names, and
// a public one can be run by hand from the editor when someone needs to
// check what it does.
// ---------------------------------------------------------------------------
function runWeeklyParentReportPrep(now) {
  requireScriptOwner_();
  const cfg = getConfig_();
  // `now` is optional and normally absent — a trigger passes an event
  // object, not a date, and the default is the current week. It exists so a
  // teacher who needs last week's rows rebuilt can ask for that week
  // explicitly, and so this function is testable against a fixed week
  // rather than only against whatever week the suite happens to run in.
  const asOf = (now instanceof Date) ? now : null;
  // ⚙ Settings' "Parent reports ready on Fridays" (2026-10-27): off for
  // every course, nothing is prepared; otherwise only students in a course
  // that has it on.
  let flag = "";
  try { flag = String(_resolveConfigValues_().values.PARENT_REPORT_PREP || "").trim(); } catch (e) { flag = ""; }
  if (!flag || flag.toLowerCase() === "off") {
    Logger.log("[S36] Weekly prep: Parent reports ready on Fridays is off in ⚙ Settings.");
    return { prepared: 0, off: true };
  }
  const generated = generateWeeklyParentReports_(asOf);
  if (flag.toLowerCase() !== "all") {
    const courses = _prStudentCourses_(cfg);
    generated.reports = generated.reports.filter(function (r) {
      const mine = courses.get(String(r.studentEmail).toLowerCase()) || [];
      return mine.some(function (c) { return _pivotValueOn_(flag, c); });
    });
  }
  if (!generated.reports.length) {
    Logger.log("[S36] Weekly prep: nothing to prepare.");
    return { prepared: 0 };
  }

  const sheet = _getParentReportLogSheet_(cfg);
  _ensureParentReportArchiveColumn_(sheet);

  let prepared = 0;
  generated.reports.forEach(function (report) {
    if (_findParentReportRow_(sheet, report.studentEmail, report.weekStart) > 0) return;
    sheet.appendRow(sheetSafeRow_([
      Utilities.getUuid(),
      report.studentEmail,
      report.studentName,
      report.weekStart,
      report.weekEnd,
      "",                 // recipient_address — the teacher's choice, never recorded
      asOf || new Date(),
      "",                 // copied_at — blank until the teacher copies it
      "",
      report.confirmedCount,
      report.pendingCount,
      "",
    ]));
    prepared++;
  });

  Logger.log("[S36] Weekly prep: " + prepared + " row(s) prepared.");
  return { prepared: prepared };
}

// Map<lower-case student email, [course codes]> from this teacher's Ledger
// rows (00's ledgerRowCourseCode_), for the per-course prep setting.
function _prStudentCourses_(cfg) {
  const out = new Map();
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const sheet = SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName(cfg.tabs.ledger);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (row) {
    if (String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    const email = String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    const code = ledgerRowCourseCode_(row);
    if (!email || !code) return;
    if (!out.has(email)) out.set(email, []);
    if (out.get(email).indexOf(code) === -1) out.get(email).push(code);
  });
  return out;
}

// ---------------------------------------------------------------------------
// installWeeklyParentReportTrigger
// ⚙ Settings' "Parent reports ready on Fridays" calls this in the Teacher
// Dashboard's project when it turns on (07), and removes the trigger when
// it is off for every course. Can still be run from the Script Editor; the
// job does nothing while the setting is off.
//
// onWeekDay(FRIDAY), not everyDays(7). The two existing weekly triggers use
// everyDays(7), which is a rolling interval anchored to whenever it happened
// to be installed — fine for an overnight recompute nobody sees, wrong for
// something a person expects on a particular day. A report that arrives on a
// drifting weekday is a report nobody learns to look for.
//
// Public (no trailing underscore) so it can be picked from the editor's Run menu.
// ---------------------------------------------------------------------------
function installWeeklyParentReportTrigger() {
  requireScriptOwnerInteractive_();
  const existing = ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === "runWeeklyParentReportPrep"; });
  if (existing.length > 0) {
    Logger.log("[S36] Trigger already installed — nothing to do.");
    return { installed: false, reason: "already installed" };
  }
  ScriptApp.newTrigger("runWeeklyParentReportPrep")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.FRIDAY)
    .atHour(5)   // after Script 29 (3am) and Script 30 (4am), so the week's
                 // aggregation and SCR recompute are already done
    .create();
  Logger.log("[S36] Trigger installed: runWeeklyParentReportPrep, Fridays ~5am.");
  return { installed: true };
}
