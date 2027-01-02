// =============================================================================
// FILE: 57b_StudentRecords.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: More ▾ › Student records: how many records and files the system holds on one student, and where, for a records request, an opt-out or a transfer. Read-only.
//
// HOW A ROW IS MATCHED: most tabs hold the student's school account. The
// rest hold an ID that leads back to them, so the account's own rows are read
// first and their IDs looked up in the others: a work file's ConfigID (the
// Ledger), a warm-up's queue ID (WarmUpQueue), a turn-in answer's CheckID
// (TurnInChecks). A column is found by its header; a tab without it, or one
// whose IDs come from a tab that couldn't be read or isn't there, is
// reported as not counted, never as none.
//
// NOTHING LEFT OUT SILENTLY: SR_RECORDS is every tab in 57's retention
// schedule and FERPA_DATA_MAP that holds a student, held to both by
// tests/cas-ccps/student-records.test.js. Any other tab with the account in it
// (a backup of the Ledger, say) is found by searching for the account.
// WritingAlerts is never counted or mentioned as found: how an alert is handled
// in a records request is the division's decision, so the panel says the same
// thing about them for every student.
//
// WHO CAN CALL: getStudentRecords checks _isAuthorizedTeacher_() first and
// takes only an account with this teacher's work on the Ledger, from any year.
// DATA BOUNDARY: counts, dates and file links go to the teacher's own page.
// Nothing is written, no file is opened and the log names no one. The panel is
// 57c_StudentRecordsPanel.html, placed by 07's buildDashboardHtml_.
// =============================================================================

const SR_BUDGET_MS = 3 * 60 * 1000; // what is left after this is named as not counted
const SR_NEVER_COUNTED = ["WritingAlerts"];

// Each tab: what the panel calls it, the column that identifies the student
// (by: what it holds), the date column, the IDs its rows give to later tabs
// (gives), and the file each row points at. A tab is after those it needs.
const SR_RECORDS = [
  { group: "Work and feedback", list: [
    { tab: TABS.ledger, label: "Assignments", by: "account", key: "GoogleID", date: "Timestamp",
      gives: { config: "ConfigID" }, file: { kind: "Work files", id: "FileID", url: "AdminFileURL", lesson: "ConfigID" } },
    { tab: TABS.studentAssignments, label: "Which lesson each work file is for", by: "account", key: "GoogleID",
      date: "RecordedAt", gives: { config: "StudentConfigID" } },
    { tab: "PartUnlocks", label: "Lesson parts opened for them", by: "config", key: "StudentConfigID", date: "UnlockedAt" },
    { tab: "FormSnapshots", label: "Feedback pages for forms, slides and sheets", by: "config", key: "StudentConfigID", date: "MadeAt",
      file: { kind: "Feedback pages", id: "SnapshotDocID", lesson: "StudentConfigID" } },
    { tab: TABS.reviewQueue, admin: true, label: "Times they asked for feedback", by: "account", key: "GoogleID", date: "Timestamp" },
    { tab: TABS.evaluationLog, label: "AI feedback checks", by: "config", key: "ConfigID", date: "EvaluatedAt" },
    { tab: TABS.competencyEvidence, label: "What the checks found, by competency", by: "account", key: "student_email", date: "evaluated_at" },
    { tab: TABS.reflectionLog, label: "Reflection answers, in their own words", by: "account", key: "GoogleID", date: "SubmittedAt" },
    { tab: "ResultCorrections", label: "AI results you changed", by: "account", key: "GoogleID", date: "CorrectedAt" },
    { tab: "TalkRequests", label: "Requests to talk about feedback", by: "account", key: "StudentEmail", date: "RequestedAt" },
    { tab: "TurnInCodes", label: "Turn-in codes", by: "account", key: "GoogleID", date: "IssuedAt" },
    { tab: "TurnInChecks", label: "Turn-in answers, in their own words", by: "account", key: "GoogleID", date: "SubmittedAt",
      gives: { check: "CheckID" } },
  ] },
  { group: "Competency ratings", list: [
    { tab: TABS.scrDecisionLog, label: "Ratings you gave", by: "account", key: "student_email", date: "decided_at" },
    { tab: TABS.scrSuggestions, label: "Ratings the AI suggested", by: "account", key: "student_email", date: "last_computed_at" },
  ] },
  { group: "Warm-ups", list: [
    { tab: TABS.warmUpQueue, label: "Warm-ups written for them, with answers", by: "account", key: "student_email", date: "lesson_date",
      gives: { queue: "queue_id" }, file: { kind: "Warm-up documents", id: "doc_id", url: "doc_url", day: "lesson_date" } },
    { tab: TABS.warmUpRegistry, label: "Warm-up scores", by: "account", key: "student_email", date: "lesson_date",
      gives: { queue: "queue_id" }, file: { kind: "Warm-up documents", id: "doc_id", url: "doc_url", day: "lesson_date" } },
    { tab: TABS.warmUpTextBox, label: "Warm-up answers typed on their dashboard", by: "queue", key: "queue_id", date: "lesson_date" },
    { tab: TABS.warmUpResponses, label: "Warm-up answers from the old form", by: "account", key: "student_email", date: "timestamp" },
    { tab: TABS.warmUpReadingLevel, label: "Reading and writing grade levels", by: "queue", key: "QueueID", date: "Logged" },
    { tab: "WarmUpScoreChanges", label: "Warm-up scores you changed", by: "account", key: "StudentEmail", date: "ChangedAt" },
  ] },
  { group: "About the student and their family", list: [
    { tab: TABS.studentProfiles, label: "Learning profile", by: "account", key: "student_email", date: "last_updated" },
    { tab: TABS.studentDocRegistry, label: "Student Context document", by: "account", key: "student_email", date: "created_at",
      file: { kind: "Student Context document", id: "doc_id", url: "doc_url" } },
    { tab: "FamilyContactLog", label: "Family contacts logged", by: "account", key: "StudentEmail", date: "ContactDate" },
    { tab: TABS.parentReportLog, label: "Weekly parent reports", by: "account", key: "student_email", date: "generated_at" },
    { tab: "StudentHomeLanguage", label: "Home language", by: "account", key: "StudentEmail", date: "SetAt" },
    { tab: TABS.periodOverride, label: "Class period set by hand", by: "account", key: "student_account" },
    { tab: "Unenrolled", label: "Courses they left", by: "account", key: "StudentAccount", date: "UnenrolledAt" },
    { tab: "CanvasIdBridge", label: "Canvas ID numbers", by: "account", key: "Account", date: "UpdatedAt" },
  ] },
  { group: "Working copies made for the AI", list: [
    { tab: TABS.flowInput, label: "Assignment checks", by: "account", key: "StudentEmail", date: "Timestamp" },
    { tab: TABS.stagingPipeline, admin: true, label: "Assignment checks waiting in line", by: "config", key: "ConfigID", date: "Timestamp" },
    { tab: "Flow3Input", label: "Warm-ups to write", by: "queue", key: "QueueID", date: "Timestamp" },
    { tab: "Flow4Input", label: "Warm-up answers to score", by: "queue", key: "QueueID", date: "Timestamp" },
    { tab: "Flow5Input", label: "Warm-up follow-ups (no longer made)", by: "queue", key: "QueueID", date: "Timestamp" },
    { tab: TABS.warmUpFlowReturn, label: "Warm-up answers from the AI", by: "queue", key: "QueueID", date: "Timestamp" },
    { tab: "TurnInCheckInput", label: "Turn-in answers to check", by: "check", key: "CheckID", date: "Timestamp" },
    { tab: "TurnInCheckReturn", label: "Turn-in answers checked by the AI", by: "check", key: "CheckID", date: "ReturnedAt" },
  ] },
];

// The panel's one call. who: the school account, or the ID number before the @.
// { success, account, name, countedAt, total, groups: [{ title, records:
//   [{ label, tab, count, from, to }] }], none: [label], files: [{ kind,
//   items: [{ label, url }] }], elsewhere: [{ tab, count }], notCounted: [{ label, tab }] }
function getStudentRecords(who) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const typed = String(who || "").trim().toLowerCase();
  if (!typed) return { success: false, error: "Type the student's school account or ID number." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const student = _srStudent_(ss, cfg, typed);
    if (!student) {
      return { success: false, error: "No work of yours is on record for that account. Check it, or type the whole school email address." };
    }
    const out = _srCount_(ss, cfg, student, Date.now());
    Logger.log("[S57b] One student's records were counted: " + out.total + " record(s), " + out.notCounted.length + " list(s) not counted.");
    return out;
  } catch (e) {
    Logger.log("[S57b] getStudentRecords failed: " + e.message);
    return { success: false, error: "The records could not be counted. Try again." };
  }
}

// { account, name } for an account (or the part before its @) with this
// teacher's work on the Ledger, else null. The newest row's name.
function _srStudent_(ss, cfg, typed) {
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  let found = null;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (row) {
    const account = String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    if (!account || (account !== typed && account.split("@")[0] !== typed)) return;
    if (String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    found = { account: account, name: String(row[LEDGER.STUDENT_NAME] || "").trim() || (found && found.name) || "" };
  });
  return found;
}

function _srCount_(ss, cfg, student, startedMs) {
  const tz = Session.getScriptTimeZone();
  const day = function (ms) { return Utilities.formatDate(new Date(ms), tz, "MMM d, yyyy"); };
  const adminSs = cfg.adminSsId && cfg.adminSsId !== cfg.ledgerSsId ? SpreadsheetApp.openById(cfg.adminSsId) : ss;
  const lessons = _tdLessonContext_(ss); // 07: which lesson a work file is for
  const lessonOf = function (configId) {
    const l = lessons.lessons[lessons.assignmentOf[configId]];
    return (l && l.name) || configId;
  };
  // The old warm-up form's rows can hold the ID number alone, a number cell
  // without its leading zeros.
  const id = student.account.split("@")[0], short = id.replace(/^0+/, "");
  const keys = { account: new Set([student.account, id].concat(studentIdLostZeros_(short) ? [short] : [])),
    config: new Set(), queue: new Set(), check: new Set() };
  // The kinds of ID some tab here gives, and those that may be missing some.
  const files = {}, seen = {}, given = { account: true }, unread = {};
  const out = { success: true, account: student.account, name: student.name,
    countedAt: Utilities.formatDate(new Date(startedMs), tz, "MMM d, yyyy h:mm a"),
    total: 0, groups: [], none: [], files: [], elsewhere: [], notCounted: [] };
  const late = function () { return Date.now() - startedMs > SR_BUDGET_MS; };

  SR_RECORDS.forEach(function (g) {
    const records = [];
    g.list.forEach(function (rec) {
      let got = null;
      try {
        const sheet = late() ? null : (rec.admin ? adminSs : ss).getSheetByName(rec.tab);
        if (sheet) Object.keys(rec.gives || {}).forEach(function (k) { given[k] = true; });
        const lost = unread[rec.by] || (!given[rec.by] && sheet && sheet.getLastRow() > 1);
        if (!late() && !lost) got = _srRowsOf_(sheet, rec, keys);
      } catch (e) {
        Logger.log("[S57b] " + rec.tab + " could not be counted: " + e.message);
      }
      if (!got) {
        out.notCounted.push({ label: rec.label, tab: rec.tab });
        Object.keys(rec.gives || {}).forEach(function (k) { unread[k] = true; });
        return;
      }
      if (!got.count) { out.none.push(rec.label); return; }
      got.unread.forEach(function (k) { unread[k] = true; });
      if (got.noFiles) out.notCounted.push({ label: rec.file.kind, tab: rec.tab });
      Object.keys(rec.gives || {}).forEach(function (k) { got.gives[k].forEach(function (id) { keys[k].add(id); }); });
      got.files.forEach(function (f) {
        if (seen[f.id]) return;
        seen[f.id] = true;
        const kind = files[rec.file.kind] = files[rec.file.kind] || [];
        kind.push({ label: f.lesson ? lessonOf(f.lesson) : f.day ? day(f.day) : rec.file.kind,
          url: f.url || "https://docs.google.com/document/d/" + f.id + "/edit" });
      });
      out.total += got.count;
      records.push({ label: rec.label, tab: rec.tab, count: got.count,
        from: got.from ? day(got.from) : "", to: got.to ? day(got.to) : "" });
    });
    if (records.length) out.groups.push({ title: g.group, records: records });
  });
  out.files = Object.keys(files).map(function (k) { return { kind: k, items: files[k] }; });
  _srElsewhere_(adminSs === ss ? [ss] : [ss, adminSs], student.account, late, out);
  return out;
}

// A tab's rows for the student: { count, from, to (ms), gives: { kind: [id] },
// files: [{ id, url, lesson, day }], unread: [kind it has no column for],
// noFiles: true when it has no column of files }. A tab that was never made
// holds none. Throws when the tab has rows and no column to find the student by.
function _srRowsOf_(sheet, rec, keys) {
  const out = { count: 0, from: 0, to: 0, gives: {}, files: [], unread: [], noFiles: false };
  Object.keys(rec.gives || {}).forEach(function (k) { out.gives[k] = []; });
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return out;
  const plain = function (h) { return String(h === null || h === undefined ? "" : h).toLowerCase().replace(/[^a-z0-9]/g, ""); };
  const heads = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(plain);
  const column = function (name) {
    const at = name ? heads.indexOf(plain(name)) : -1;
    return at === -1 ? null : sheet.getRange(2, at + 1, last - 1, 1).getValues().map(function (r) { return r[0]; });
  };
  const text = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

  const ids = column(rec.key);
  if (!ids) throw new Error("no " + rec.key + " column");
  const rows = [];
  ids.forEach(function (v, i) {
    const id = rec.by === "account" ? text(v).toLowerCase() : text(v);
    if (id && keys[rec.by].has(id)) rows.push(i);
  });
  out.count = rows.length;
  if (!rows.length) return out;

  const dates = column(rec.date);
  rows.forEach(function (i) {
    const ms = dates ? _srDayMs_(dates[i]) : NaN;
    if (isNaN(ms)) return;
    if (!out.from || ms < out.from) out.from = ms;
    if (ms > out.to) out.to = ms;
  });
  Object.keys(rec.gives || {}).forEach(function (k) {
    const col = column(rec.gives[k]);
    if (!col) { out.unread.push(k); return; }
    rows.forEach(function (i) { const id = text(col[i]); if (id) out.gives[k].push(id); });
  });
  if (rec.file) {
    const idCol = column(rec.file.id), url = column(rec.file.url), lesson = column(rec.file.lesson), when = column(rec.file.day);
    out.noFiles = !idCol;
    if (idCol) rows.forEach(function (i) {
      const id = text(idCol[i]);
      if (!id) return;
      out.files.push({ id: id, url: url ? text(url[i]) : "", lesson: lesson ? text(lesson[i]) : "",
        day: when ? _srDayMs_(when[i]) || 0 : 0 });
    });
  }
  return out;
}

// A cell's time in milliseconds, or NaN. A "yyyy-MM-dd" cell is that day here,
// not midnight in London, which is the evening before.
function _srDayMs_(v) {
  if (v === "" || v === null || v === undefined) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v).trim());
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime() : sheetTimestampMs_(v);
}

// Cells holding the account, or its ID number alone, in any tab SR_RECORDS
// doesn't list.
function _srElsewhere_(books, account, late, out) {
  const known = SR_NEVER_COUNTED.slice(), id = account.split("@")[0];
  SR_RECORDS.forEach(function (g) { g.list.forEach(function (r) { known.push(r.tab); }); });
  books.forEach(function (book) {
    book.getSheets().forEach(function (sheet) {
      const name = sheet.getName();
      if (known.indexOf(name) !== -1) return;
      try {
        if (late()) throw new Error("out of time");
        const n = sheet.createTextFinder(account).findAll().length +
          (studentIdRegex_().test(id) ? sheet.createTextFinder(id).matchEntireCell(true).findAll().length : 0);
        if (n) out.elsewhere.push({ tab: name, count: n });
      } catch (e) {
        Logger.log("[S57b] A tab could not be searched: " + e.message);
        out.notCounted.push({ label: "Any other mention of the account", tab: name });
      }
    });
  });
}

// The More ▾ item, the panel's markup and its script, for 07's page.
function studentRecordsMenuItemHtml_() {
  return '<button id="student-records-btn" type="button" role="menuitem" tabindex="-1" onclick="openStudentRecords()" aria-haspopup="dialog"><span aria-hidden="true">📇</span> Student records</button>';
}
function studentRecordsPanelHtml_() {
  return renderPageTemplate_("57c_StudentRecordsPanel", {});
}
