// =============================================================================
// 50_StudentDataAccess.js — CAS (CCPS)
// INCLUDE IN: cas-ccps:central-ledger
// PURPOSE: Brings the Drive sharing of student files in line with the student-data access policy, and does the year-end revocation.
// =============================================================================
//
// The policy (cas-ccps/docs/STUDENT_DATA_ACCESS_POLICY.md):
//   1. Student data is visible only to the student and their teachers, and
//      only during the current school year.
//   2. Only the student edits, and only before submission.
//   3. Only the teacher who assigned the work grades it and gives feedback.
// New work already follows it (02 shares each file with its student and
// assigning teacher only). This closes an earlier year's files, and takes away
// access the policy doesn't allow on this year's.
//
// IT NEVER GIVES A STUDENT ACCESS. That is the rollout's job (58, 68), which
// knows what is released, whose part is still locked and who left the course.
// A released file its student can't open is reported, by Ledger row.
//
// WHAT IT DOES, per file (the Ledger's work files, a form, deck or sheet's
// feedback page in FormSnapshots, and the warm-up docs in WarmUpRegistry):
//   an earlier school year → nobody but the file's owner can open it, by name
//     or by link. The file is kept as the record.
//   this school year → anyone but the student and the assigning teacher is
//     removed, and link sharing goes off. The teacher comments (edits a form,
//     which has no comment access). The student keeps what they have, except
//     that work marked COMPLIANT, or a warm-up past its extra-credit window,
//     becomes view only. A form's viewers and link stay: a survey is sent out.
//   a later year, or a row with no year, student or teacher → left alone, and
//     counted with the reason.
// Then:
//   "_Student Shared Folders" class folders: every viewer and editor is
//     removed, which ends the inherited access to the docs inside.
//   "SCR Export — " files: made private (their named viewers stay).
//   The Central Ledger spreadsheet itself: any student account with access is
//     REPORTED, never changed here (removing access from the Ledger by hand
//     is safer than a script guessing who else needs it).
// The file's owner (the admin account) is never touched. A permission that
// comes from a parent folder can't be removed from the file; it is reported,
// and the folder is what needs fixing.
//
// WHICH YEAR: CURRENT_TERM's. It refuses, changing nothing, while an earlier
// school year is still in session by MARKING_PERIOD_ENDS, so a term set early
// can't close work students are using.
//
// The Student Context docs (29) span every year and stay shared, by the
// operator's choice.
//
// ENTRY POINTS (run from the editor, as the admin):
//   previewStudentDataAccessRepair() — dry run: logs the changes it would
//                                      make, changes nothing. Looks at as many
//                                      files as one run has time for.
//   applyStudentDataAccessRepair()   — makes the changes. Stops at a time
//                                      budget and resumes where it stopped
//                                      on the next run, so run it until it
//                                      reports "done".
//   previewReviewQueueTextScrub()    — counts ReviewQueue rows still holding
//                                      a student's writing; changes nothing.
//   applyReviewQueueTextScrub()      — empties that column (see below).
//   previewWarmUpInputNameScrub()    — counts Flow3Input rows that still name
//                                      the student; changes nothing.
//   applyWarmUpInputNameScrub()      — takes the name and email out (see below).
// =============================================================================

const SDA_SUBMITTED_STATUSES = ["COMPLIANT"];
const SDA_TIME_BUDGET_MS = 4.5 * 60 * 1000;
// Where an unfinished run stopped: { year, after: the last file done, at }. By
// file, not by position, since rows come and go between runs. One from another
// school year, or older than SDA_RESUME_MS, starts over: what it had finished
// may have changed since.
const SDA_CURSOR_PROP = "STUDENT_DATA_ACCESS_REPAIR_CURSOR";
const SDA_RESUME_MS = 7 * 24 * 60 * 60 * 1000;
const SDA_CLASS_FOLDERS_NAME = "_Student Shared Folders";

// Caps on the two Drive walks that run after the files (process hardening
// 2b: a loop over a Drive iterator stops at a cap and a time limit, and
// says so). Sized well past today's data: one "_Student Shared Folders"
// (more means copies); a class folder per class period, about ten for
// ~95-120 students, so 200 still holds a folder per student; one
// "SCR Export — " file per export run. A walk that stops early is a
// failure line in the result and the log, never a silent cut, and a cap or
// the time limit is the only way it stops early.
const SDA_MAX_SHARED_ROOTS = 5;
const SDA_MAX_CLASS_FOLDERS = 200;
const SDA_MAX_EXPORTS = 200;
// Apps Script stops a run at 6 minutes; the walks stop at 5.5 from the start.
const SDA_HARD_STOP_MS = 5.5 * 60 * 1000;

function previewStudentDataAccessRepair() { return runRecorded_("previewStudentDataAccessRepair", previewStudentDataAccessRepairRecorded_, this, arguments); }
function previewStudentDataAccessRepairRecorded_() {
  return runStudentDataAccessRepair_({ apply: false });
}

function applyStudentDataAccessRepair() {
  return runStudentDataAccessRepair_({ apply: true });
}

/**
 * @param {{apply?: boolean, now?: Date, budgetMs?: number, hardStopMs?: number,
 *          maxRoots?: number, maxClassFolders?: number, maxExports?: number}} opts
 *        (the last four override the SDA_ caps, for tests)
 * @returns {{apply: boolean, done: boolean, refused: string, schoolYear: string,
 *            total: number, toClose: number, files: number, changes: Object[],
 *            failures: Object[], leftAlone: Object[], cantOpen: string[],
 *            ledgerStudentAccess: string[], stoppedEarly: boolean}}
 */
function runStudentDataAccessRepair_(opts) {
  const o = opts || {};
  const apply = o.apply === true;
  const started = Date.now();
  const budget = o.budgetMs || SDA_TIME_BUDGET_MS;
  const now = o.now ? new Date(o.now) : new Date();
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const year = _currentSchoolYear_(now);
  const props = PropertiesService.getScriptProperties();
  const result = { apply: apply, done: false, refused: _sdaStillInSession_(year, now), schoolYear: year, total: 0,
    toClose: 0, files: 0, changes: [], failures: [], leftAlone: [], cantOpen: [], ledgerStudentAccess: [], stoppedEarly: false };
  if (result.refused) {
    Logger.log("[S50] Nothing checked or changed: " + result.refused);
    return result;
  }

  const targets = _sdaTargets_(cfg, ss, year);
  result.total = targets.length;
  result.toClose = targets.filter(function (t) { return t.close; }).length;
  const start = apply ? _sdaResumeAt_(props, targets, year, now) : 0;
  let i = start;
  for (; i < targets.length; i++) {
    // At least one file per run, so a run always makes progress.
    if (i > start && Date.now() - started > budget) break;
    result.files++;
    _sdaFixFile_(targets[i], apply, result);
  }
  result.done = i >= targets.length;

  // A dry run looks at these even when there was no time for every file.
  if (result.done || !apply) {
    const walk = {
      started: started,
      stopMs: o.hardStopMs || SDA_HARD_STOP_MS,
      maxRoots: o.maxRoots || SDA_MAX_SHARED_ROOTS,
      maxClassFolders: o.maxClassFolders || SDA_MAX_CLASS_FOLDERS,
      maxExports: o.maxExports || SDA_MAX_EXPORTS,
    };
    _sdaFixClassFolders_(apply, result, walk);
    _sdaFixExports_(apply, result, walk);
    result.ledgerStudentAccess = _sdaLedgerStudentAccess_(cfg);
  }
  if (apply && result.done) props.deleteProperty(SDA_CURSOR_PROP);
  else if (apply) props.setProperty(SDA_CURSOR_PROP, JSON.stringify({ year: year, after: targets[i - 1].fileId, at: now.getTime() }));

  _sdaLogResult_(result, i, now);
  return result;
}

// The log names no student: the operator pastes it into sessions. A student
// account reads "a student account"; staff addresses are kept so the operator
// knows whose access changed. The returned result keeps the addresses for a
// caller that needs them.
function _sdaLogResult_(result, reached, now) {
  const left = result.total - reached;
  Logger.log("[S50] " + (result.apply ? "APPLIED" : "DRY RUN") + " for school year " + result.schoolYear + ": " +
    (left ? "files up to " + reached + " of " + result.total : "all " + result.total + " file(s)") + " checked (" +
    result.toClose + " of them from an earlier school year), " + result.changes.length + " change(s)" +
    (result.apply ? "" : " would be made") + ", " + result.failures.length + " failure(s)." +
    (!left ? "" : " Stopped at the time limit: " + (result.apply
      ? "run it again to go on, about " + Math.ceil(left / result.files) + " more time(s)."
      : "the other " + left + " weren't looked at. applyStudentDataAccessRepair() works through them all.")) +
    (result.stoppedEarly ? " A Drive walk STOPPED EARLY; see its FAILED line." : ""));
  const lastDay = _sdaLastDay_(result.schoolYear);
  if ((lastDay && localYmd_(now) > lastDay) || _schoolYearForDate_(now) > result.schoolYear) {
    Logger.log("[S50] " + result.schoolYear + " is over, but CURRENT_TERM is still in it, so its files stay open. " +
      "Set the new school year's term first (setCurrentTerm), then run this again.");
  }
  const why = {};
  result.leftAlone.forEach(function (x) { (why[x.why] = why[x.why] || []).push(x.target); });
  Object.keys(why).forEach(function (w) {
    Logger.log("[S50] Left alone: " + why[w].length + " file(s) whose row " + w + ", the first being " + why[w][0] + ".");
  });
  if (result.cantOpen.length) {
    Logger.log("[S50] " + result.cantOpen.length + " released file(s) this year that their own student can't open: " +
      result.cantOpen.slice(0, 20).join("; ") + (result.cantOpen.length > 20 ? "; and more" : "") +
      ". This never gives a student access: share each one from Drive.");
  }
  result.changes.forEach(function (c) {
    Logger.log("[S50]   " + c.what + " " + _sdaWho_(c.email) + " on " + c.target + (c.reason ? " (" + c.reason + ")" : ""));
  });
  result.failures.forEach(function (f) {
    Logger.log("[S50]   FAILED " + f.target + ": " + f.error);
  });
  if (result.failures.length) {
    Logger.log("[S50] What failed was left as it was. Run it again: a refusal like a sharing limit passes. One that " +
      "fails every time may come from the folder the file is in; change the folder's sharing.");
  }
  if (result.ledgerStudentAccess.length) {
    Logger.log("[S50] The Central Ledger itself is shared with " + result.ledgerStudentAccess.length +
      " student account(s). Remove them by hand (Share, in the Ledger).");
  }
}

// How a log line names an account: never a student's address.
function _sdaWho_(email) {
  const e = String(email || "");
  return _studentIdPattern_().test(e) ? "a student account" : e;
}

// A school year's last day by MARKING_PERIOD_ENDS (69c reads the table), or "".
function _sdaLastDay_(year) {
  const ends = _dpsTermTable_().filter(function (p) { return _schoolYearOfTerm_(p.term) === year; });
  return ends.length ? ends[ends.length - 1].end : "";
}

// Why a run must not start: CURRENT_TERM is in a later school year than the
// one the calendar says students are still in. "" when it isn't.
function _sdaStillInSession_(year, now) {
  const inYear = _schoolYearForDate_(now);
  if (inYear >= year) return "";
  const lastDay = _sdaLastDay_(inYear);
  if (lastDay && localYmd_(now) > lastDay) return "";
  return "CURRENT_TERM is in " + year + ", " + (lastDay
    ? "but " + inYear + " runs through " + lastDay + ", so the files students are using now would be closed. " +
      "Set CURRENT_TERM back to " + inYear + " until it is over."
    : "and MARKING_PERIOD_ENDS has no last day for " + inYear + ", so it can't tell whether that year is over. " +
      "Run it on or after August 1.");
}

function _sdaResumeAt_(props, targets, year, now) {
  const saved = props.getProperty(SDA_CURSOR_PROP);
  let c = null;
  try { c = JSON.parse(saved); } catch (e) { return 0; }
  if (!c || c.year !== year || !(now.getTime() - c.at < SDA_RESUME_MS)) return 0;
  return targets.findIndex(function (t) { return t.fileId === c.after; }) + 1; // 0 when that file isn't listed any more
}

// One entry per file: { fileId, label, student, teacher, type, close, skip,
// submitted, released }. close: an earlier school year's. skip: why it is left alone.
function _sdaTargets_(cfg, ss, year) {
  const out = [];
  const seen = {};
  const byFile = {};
  const add = function (t, rowYear) {
    if (!t.fileId || seen[t.fileId]) return;
    seen[t.fileId] = true;
    t.close = SCHOOL_YEAR_RE_.test(rowYear) && rowYear < year;
    t.skip = !SCHOOL_YEAR_RE_.test(rowYear) ? "has no school year"
      : rowYear > year ? "is from a later school year"
      : !t.close && (t.student.indexOf("@") === -1 || t.teacher.indexOf("@") === -1) ? "doesn't name both a student and a teacher"
      : "";
    out.push(t);
  };
  const account = function (v) { return String(v || "").trim().toLowerCase(); };
  const unenrolled = unenrolledSet_(ss); // 52c
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (row, idx) {
      const status = String(row[LEDGER.STATUS] || "").trim();
      const t = {
        fileId: String(row[LEDGER.FILE_ID] || "").trim(),
        // Logged, so a Ledger row number, not the student's name.
        label: "work file " + String(row[LEDGER.CONFIG_ID] || "") + " (Ledger row " + (idx + 2) + ")",
        student: account(row[LEDGER.GOOGLE_ID]),
        teacher: account(row[LEDGER.TEACHER_EMAIL]),
        type: workFileTypeOfUrl_(row[LEDGER.ADMIN_FILE_URL]),
        submitted: SDA_SUBMITTED_STATUSES.indexOf(status) !== -1,
        released: status !== "SCHEDULED" && status !== "ARCHIVED" &&
          !isUnenrolled_(unenrolled, row[LEDGER.GOOGLE_ID], row[LEDGER.COURSE_NAME]),
      };
      if (t.fileId && !byFile[t.fileId]) byFile[t.fileId] = { t: t, year: _rowSchoolYear_(row) };
      add(t, _rowSchoolYear_(row));
    });
  }
  // A form, deck or sheet's feedback page goes with its Ledger row. One whose
  // row is gone goes by the day it was made.
  const snaps = ss.getSheetByName(FORM_SNAPSHOTS_TAB);
  if (snaps && snaps.getLastRow() > 1) {
    snaps.getRange(2, 1, snaps.getLastRow() - 1, FORM_SNAPSHOTS_HEADERS.length).getValues().forEach(function (row, idx) {
      const of = byFile[String(row[FS.FORM_FILE_ID] || "").trim()];
      add({
        fileId: String(row[FS.SNAPSHOT_DOC_ID] || "").trim(),
        label: "feedback page (FormSnapshots row " + (idx + 2) + ")",
        student: of ? of.t.student : "",
        teacher: of ? of.t.teacher : "",
        type: "doc",
        submitted: false, // the student only ever comments on it (02)
        released: !!of && of.t.released,
      }, of ? of.year : _schoolYearForDate_(row[FS.MADE_AT]));
    });
  }
  // WarmUpRegistry: student_email 4, teacher_email 6, doc_id 7, generated_at
  // 9, term 12, extra_credit_checked 13 (25_WarmUpWriter.js WR_*). A
  // warm-up is final once its extra-credit window closed (13 is stamped).
  const wr = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  if (wr && wr.getLastRow() > 1) {
    wr.getRange(2, 1, wr.getLastRow() - 1, Math.max(14, wr.getLastColumn())).getValues().forEach(function (row) {
      add({
        fileId: String(row[7] || "").trim(),
        label: "warm-up doc " + String(row[1] || ""),
        student: account(row[4]),
        teacher: account(row[6]),
        type: "doc",
        submitted: String(row[13] || "").trim() !== "",
        released: false, // a warm-up its student can't open isn't reported: the day has passed
      }, _schoolYearOfTerm_(row[12]) || _schoolYearForDate_(row[9]));
    });
  }
  return out;
}

function _sdaFixFile_(t, apply, result) {
  if (t.skip) {
    result.leftAlone.push({ target: t.label, why: t.skip });
    return;
  }
  let file, owner = "", editors, viewers, linked;
  const accounts = function (users) {
    return users.map(function (u) { return String(u.getEmail() || "").toLowerCase(); })
      .filter(function (e) { return e && e !== owner; });
  };
  try {
    file = DriveApp.getFileById(t.fileId);
    try { owner = String(file.getOwner().getEmail() || "").toLowerCase(); } catch (e) { /* shared drive */ }
    editors = accounts(file.getEditors());
    viewers = accounts(file.getViewers()); // viewers and commenters alike
    linked = file.getSharingAccess() !== DriveApp.Access.PRIVATE;
  } catch (e) {
    result.failures.push({ target: t.label, error: "could not open: " + e.message });
    return;
  }

  const failedBefore = result.failures.length;
  const changedBefore = result.changes.length;
  function change(what, email, fn) {
    result.changes.push({ target: t.label, what: what, email: email, reason: t.close ? "earlier school year" : "" });
    if (!apply) return;
    try { fn(); } catch (e) {
      result.failures.push({ target: t.label, error: what + " " + _sdaWho_(email) + ": " + e.message });
    }
  }

  const teacher = t.teacher === t.student ? "" : t.teacher;
  const teacherRole = WORK_FILE_TEACHER_ROLE[t.type] || "commenter"; // 02
  const stays = function (email) { return !t.close && (email === t.student || email === teacher); };
  // No email either way (02): a year of files is a lot of mail. If Drive refuses,
  // they still edit the file, and the next run tries again.
  const lower = function (email, role) {
    change("lower to " + role + ":", email, function () { lowerFileRole_(file, email, role); });
  };
  editors.forEach(function (email) {
    if (!stays(email)) change("remove editor", email, function () { file.removeEditor(email); });
    else if (email === teacher && teacherRole !== "writer") lower(email, teacherRole);
    else if (email === t.student && t.submitted) lower(email, "reader");
  });
  // This year's form: the people a survey went to may be on its list.
  const sentOut = t.type === "form" && !t.close;
  viewers.forEach(function (email) {
    if (!stays(email) && !sentOut) change("remove viewer/commenter", email, function () { file.removeViewer(email); });
  });
  if (linked && !sentOut) {
    change("turn off", "link sharing", function () { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); });
  }

  if (t.close) {
    if (apply && result.changes.length > changedBefore && result.failures.length === failedBefore) _sdaCheckClosed_(t, file, accounts, result);
    return;
  }
  const has = function (email) { return email === owner || editors.indexOf(email) !== -1 || viewers.indexOf(email) !== -1; };
  if (teacher && !has(teacher)) {
    change("share with the teacher as " + teacherRole + ":", teacher, function () { shareWithoutEmail_(file, teacher, teacherRole); });
  } else if (apply && teacher && viewers.indexOf(teacher) !== -1) {
    // getViewers() can't tell a viewer from a commenter, so make sure of the
    // role without logging a change on every run. A no-op if held.
    try { shareWithoutEmail_(file, teacher, teacherRole); } catch (e) { /* they keep what they had */ }
  }
  if (t.released && !has(t.student)) result.cantOpen.push(t.label);
}

// A closed file is read again: Drive can take a removal without an error and
// leave access that comes from a folder.
function _sdaCheckClosed_(t, file, accounts, result) {
  let still;
  try { still = accounts(file.getEditors()).concat(accounts(file.getViewers())).length; } catch (e) {
    result.failures.push({ target: t.label, error: "closed, but it couldn't be read again to make sure: " + e.message });
    return;
  }
  if (still) {
    result.failures.push({ target: t.label, error: "still open to " + still + " account(s) after closing it, likely through the folder it is in" });
  }
}

// Every class folder under "_Student Shared Folders" loses every viewer and
// editor except its owner: those grants are what gave each classmate access
// to every doc inside.
function _sdaFixClassFolders_(apply, result, walk) {
  let roots;
  try { roots = DriveApp.getFoldersByName(SDA_CLASS_FOLDERS_NAME); } catch (e) {
    _sdaStoppedEarly_(result, "class folders", "Drive couldn't list them (" + e.message + "); none were checked");
    return;
  }
  let rootCount = 0;
  let folderCount = 0;
  while (roots.hasNext()) {
    if (rootCount >= walk.maxRoots) {
      _sdaStoppedEarly_(result, "class folders", "more than " + walk.maxRoots + " folders named \"" +
        SDA_CLASS_FOLDERS_NAME + "\" (SDA_MAX_SHARED_ROOTS); the rest were not checked");
      break;
    }
    if (Date.now() - walk.started > walk.stopMs) {
      _sdaStoppedEarly_(result, "class folders", "stopped at the time limit after " + folderCount +
        " class folder(s); the rest were not checked. Run it again.");
      break;
    }
    rootCount++;
    const root = roots.next();
    const classFolders = root.getFolders();
    while (classFolders.hasNext()) {
      if (folderCount >= walk.maxClassFolders) {
        _sdaStoppedEarly_(result, "class folders", "more than " + walk.maxClassFolders +
          " class folders (SDA_MAX_CLASS_FOLDERS); the rest were not checked");
        return;
      }
      if (Date.now() - walk.started > walk.stopMs) {
        _sdaStoppedEarly_(result, "class folders", "stopped at the time limit after " + folderCount +
          " class folder(s); the rest were not checked. Run it again.");
        return;
      }
      folderCount++;
      const folder = classFolders.next();
      let owner = "";
      try { owner = String(folder.getOwner().getEmail() || "").toLowerCase(); } catch (e) { /* shared drive */ }
      const label = "class folder " + folder.getName();
      folder.getEditors().concat(folder.getViewers()).forEach(function (u) {
        const email = String(u.getEmail() || "").toLowerCase();
        if (!email || email === owner) return;
        result.changes.push({ target: label, what: "remove folder access", email: email, reason: "class-wide sharing" });
        if (!apply) return;
        try { folder.removeEditor(email); folder.removeViewer(email); } catch (e) {
          result.failures.push({ target: label, error: _sdaWho_(email) + ": " + e.message });
        }
      });
    }
  }
}

function _sdaFixExports_(apply, result, walk) {
  let files;
  try { files = DriveApp.searchFiles('title contains "SCR Export — "'); } catch (e) {
    _sdaStoppedEarly_(result, "SCR exports", "Drive couldn't list them (" + e.message + "); none were checked");
    return;
  }
  let count = 0;
  while (files.hasNext()) {
    if (count >= walk.maxExports) {
      _sdaStoppedEarly_(result, "SCR exports", "more than " + walk.maxExports +
        " \"SCR Export — \" files (SDA_MAX_EXPORTS); the rest were not checked. Delete old exports.");
      break;
    }
    if (Date.now() - walk.started > walk.stopMs) {
      _sdaStoppedEarly_(result, "SCR exports", "stopped at the time limit after " + count +
        " file(s); the rest were not checked. Run it again.");
      break;
    }
    count++;
    const f = files.next();
    if (f.getSharingAccess() === DriveApp.Access.PRIVATE) continue;
    result.changes.push({ target: "export " + f.getName(), what: "make private", email: "(link sharing)", reason: "" });
    if (!apply) continue;
    try { f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {
      result.failures.push({ target: "export " + f.getName(), error: e.message });
    }
  }
}

// A Drive walk that stopped before the end: a failure (so the summary's
// failure count and the FAILED lines show it) and a log line now.
function _sdaStoppedEarly_(result, target, why) {
  result.stoppedEarly = true;
  result.failures.push({ target: target, error: "STOPPED EARLY: " + why });
  Logger.log("[S50] " + target + ": STOPPED EARLY: " + why);
}

// Student accounts with access to the Central Ledger spreadsheet. Reported
// only: with the student dashboard running as the admin, no student needs it.
function _sdaLedgerStudentAccess_(cfg) {
  try {
    const f = DriveApp.getFileById(cfg.ledgerSsId);
    return f.getEditors().concat(f.getViewers())
      .map(function (u) { return String(u.getEmail() || "").toLowerCase(); })
      .filter(function (e) { return _studentIdPattern_().test(e); });
  } catch (e) {
    return [];
  }
}

// ── ReviewQueue's StudentText column ────────────────────────────────────────
// Until the Student Dashboard stopped storing it (13_StudentDashboard.js),
// every "Run Assignment Check" copied the student's whole response, up to
// 100,000 characters, into column 5 of ReviewQueue on the Admin spreadsheet.
// Nothing ever read it (Flow 2 reads the student's own Doc), so emptying it
// loses nothing. The rows themselves stay: the bridge tracks them by status.
const SDA_RQ_TEXT_COL = RVQ.STUDENT_TEXT + 1; // 1-based; 00's RVQ

function previewReviewQueueTextScrub() { return runRecorded_("previewReviewQueueTextScrub", previewReviewQueueTextScrubRecorded_, this, arguments); }
function previewReviewQueueTextScrubRecorded_() {
  return scrubReviewQueueText_({ apply: false });
}

function applyReviewQueueTextScrub() {
  return scrubReviewQueueText_({ apply: true });
}

/**
 * @param {{apply?: boolean}} opts
 * @returns {{apply: boolean, rowsWithText: number, cleared: number, message: string}}
 */
function scrubReviewQueueText_(opts) {
  const apply = !!(opts && opts.apply);
  const found = _sdaReviewQueueText_();
  const sheet = found.sheet;
  const rows = found.rows;
  const rowsWithText = found.rowsWithText;
  let cleared = 0;
  if (apply && rowsWithText) {
    sheet.getRange(2, SDA_RQ_TEXT_COL, rows.length, 1)
      .setValues(rows.map(function () { return [""]; }));
    cleared = rowsWithText;
  }
  const message = apply
    ? "Emptied the student text in " + cleared + " ReviewQueue row(s)."
    : "DRY RUN: " + rowsWithText + " ReviewQueue row(s) hold a student's writing; applyReviewQueueTextScrub() empties them.";
  Logger.log("[ReviewQueue scrub] " + message);
  return { apply: apply, rowsWithText: rowsWithText, cleared: cleared, message: message };
}

// For the health check (10_AdminRecoveryPanel.js): ReviewQueue rows still
// holding a student's writing. 0 when the tab is missing.
// Logs nothing: the CAS attention signal (34b) runs the health checks on
// every watchdog run, every 10 minutes, and the scrub's "DRY RUN" line
// there read like the watchdog's own dry-run mode.
function _countReviewQueueRowsWithText_() {
  return _sdaReviewQueueText_().rowsWithText;
}

function _sdaReviewQueueText_() {
  const sheet = _sdaReviewQueue_();
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, SDA_RQ_TEXT_COL, sheet.getLastRow() - 1, 1).getValues()
    : [];
  const rowsWithText = rows.filter(function (r) { return String(r[0]).trim() !== ""; }).length;
  return { sheet: sheet, rows: rows, rowsWithText: rowsWithText };
}

function _sdaReviewQueue_() {
  const cfg = getConfig_();
  return SpreadsheetApp.openById(cfg.adminSsId).getSheetByName(cfg.tabs.reviewQueue);
}

// ── The student's name in Flow3Input ────────────────────────────────────────
// 41 never writes who the student is into this tab. Rows from before
// 2026-12-24 do: a first name, a full name and an email in WFB_FLOW3_BLANK's
// columns, and a "Name:" line in the saved prompt. This empties the cells and
// takes out the line; the rows stay, since the timing and flow reports count
// them. An edit can start Studio again on a row still marked READY, so a READY
// row for today or later is left for a later run, and one whose lesson day has
// passed is marked CONSUMED first, as 41g finishes an expired warm-up. Safe to
// run again, which is also how it finishes when it stops at its time limit.
const SDA_F3_CHUNK = 500; // rows read and written at a time: a saved prompt is several KB
const SDA_F3_NAME_LINE = /^(STUDENT(?: CONTEXT)?:\n)Name: .*\n/m; // both forms 40 has had

function previewWarmUpInputNameScrub(budgetMs) { return runRecorded_("previewWarmUpInputNameScrub", previewWarmUpInputNameScrubRecorded_, this, arguments); }
function previewWarmUpInputNameScrubRecorded_(budgetMs) {
  return scrubWarmUpInputNames_({ apply: false, budgetMs: budgetMs });
}

function applyWarmUpInputNameScrub() {
  return scrubWarmUpInputNames_({ apply: true });
}

/**
 * @param {{apply?: boolean, now?: Date, budgetMs?: number, chunk?: number}} opts
 * @returns {{apply: boolean, done: boolean, holding: number, cleared: number, waiting: number, message: string}}
 */
function scrubWarmUpInputNames_(opts) {
  const o = opts || {};
  const started = Date.now();
  const budget = o.budgetMs || SDA_TIME_BUDGET_MS;
  const chunk = o.chunk || SDA_F3_CHUNK;
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(WFB_INPUT_TABS[3]);
  const out = { apply: !!o.apply, done: true, holding: 0, cleared: 0, waiting: 0, message: "" };
  const say = function (text) {
    out.message = text;
    Logger.log("[Flow3Input scrub] " + text);
    return out;
  };
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return say("No Flow3Input rows.");
  const at = function (h) { return WFB_FLOW3_HEADERS.indexOf(h); };
  const names = WFB_FLOW3_BLANK.map(at);
  const status = at("Status"), day = at("LessonDate"), prompt = at("PromptText");
  const heads = sheet.getRange(1, 1, 1, WFB_FLOW3_HEADERS.length).getValues()[0];
  const moved = names.concat([status, day, prompt]).filter(function (c) { return heads[c] !== WFB_FLOW3_HEADERS[c]; });
  if (moved.length) {
    return say("Stopped, nothing changed: Flow3Input's column " + (moved[0] + 1) + " isn't headed " + WFB_FLOW3_HEADERS[moved[0]] + ".");
  }
  const today = localYmd_(o.now || new Date());
  for (let top = 2; top <= last; top += chunk) {
    if (Date.now() - started > budget) { out.done = false; break; }
    const clear = []; // { row (1-based), prompt }
    sheet.getRange(top, 1, Math.min(chunk, last - top + 1), WFB_FLOW3_HEADERS.length).getValues().forEach(function (r, i) {
      const was = String(r[prompt]);
      const bare = was.replace(SDA_F3_NAME_LINE, "$1");
      if (bare === was && !names.some(function (c) { return String(r[c]).trim(); })) return;
      out.holding++;
      if (String(r[status]).trim() === "READY") {
        const ymd = wfbNormalizeDateIso_(r[day]);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd >= today) { out.waiting++; return; }
        if (out.apply) sheet.getRange(top + i, status + 1).setValue("CONSUMED");
      }
      clear.push({ row: top + i, prompt: bare });
    });
    if (!out.apply) continue;
    // A run of rows at a time: one edit per column for each run, not for each row.
    for (let a = 0, b; a < clear.length; a = b) {
      b = a + 1;
      while (b < clear.length && clear[b].row === clear[b - 1].row + 1) b++;
      names.forEach(function (c) { sheet.getRange(clear[a].row, c + 1, b - a, 1).clearContent(); });
      sheet.getRange(clear[a].row, prompt + 1, b - a, 1)
        .setValues(clear.slice(a, b).map(function (x) { return [sheetSafeText_(x.prompt)]; }));
    }
    out.cleared += clear.length;
  }
  return say((out.apply
    ? "Took the student's name and email out of " + out.cleared + " Flow3Input row(s)."
    : "DRY RUN: " + out.holding + " Flow3Input row(s) name the student; applyWarmUpInputNameScrub() takes it out.") +
    (out.waiting ? " " + out.waiting + " still waiting for Studio " + (out.apply ? "were left" : "would be left") +
      ": run it again after their lesson day." : "") +
    (out.done ? "" : " Stopped at the time limit: run it again for the rest."));
}
