// =============================================================================
// 50_StudentDataAccess.js — CAS (CCPS)
// INCLUDE IN: cas-ccps:central-ledger
// PURPOSE: Brings the Drive sharing of student files in line with the student-data access policy, and does the year-end revocation.
// =============================================================================
//
// Brings existing Drive sharing in line with the student-data access policy,
// and does the year-end revocation. The policy:
//   1. Student data is visible only to the student and their teachers, and
//      only during the current school year.
//   2. Only the student edits, and only before submission.
//   3. Only the teacher who assigned the work grades it and gives feedback.
//
// New work already follows it (02 shares each doc with its student and
// assigning teacher only; 04 and 25 lock a doc at submission). Files made
// before that don't, most visibly because every doc sat in a class folder
// that every student in the class could view. This fixes them, and run again
// after CURRENT_TERM moves to a new school year it revokes last year's.
//
// WHAT IT DOES, per file:
//   Student work docs (Ledger FILE_ID) and warm-up docs (WarmUpRegistry):
//     this school year → the student edits until submission, then views;
//       the assigning teacher comments; nobody else has access.
//     an earlier year → nobody but the file's owner has access. The file is
//       kept as the record.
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
// ENTRY POINTS (run from the editor, as the admin):
//   previewStudentDataAccessRepair() — dry run: logs every change it would
//                                      make, changes nothing.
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
const SDA_CURSOR_PROP = "STUDENT_DATA_ACCESS_REPAIR_CURSOR";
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
 * @returns {{apply: boolean, done: boolean, schoolYear: string, files: number,
 *            changes: Object[], failures: Object[], ledgerStudentAccess: string[],
 *            stoppedEarly: boolean}}
 */
function runStudentDataAccessRepair_(opts) {
  const o = opts || {};
  const apply = o.apply === true;
  const started = Date.now();
  const budget = o.budgetMs || SDA_TIME_BUDGET_MS;
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const year = _currentSchoolYear_(o.now);
  const props = PropertiesService.getScriptProperties();
  const result = { apply: apply, done: false, schoolYear: year, files: 0,
    changes: [], failures: [], ledgerStudentAccess: [], stoppedEarly: false };

  const targets = _sdaTargets_(cfg, ss, year);
  const start = apply ? (Number(props.getProperty(SDA_CURSOR_PROP)) || 0) : 0;
  let i = start;
  for (; i < targets.length; i++) {
    // At least one file per run, so a run always makes progress.
    if (apply && i > start && Date.now() - started > budget) break;
    const t = targets[i];
    result.files++;
    _sdaFixFile_(t, apply, result);
  }
  result.done = i >= targets.length;

  if (result.done) {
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
    if (apply) props.deleteProperty(SDA_CURSOR_PROP);
  } else if (apply) {
    props.setProperty(SDA_CURSOR_PROP, String(i));
  }

  Logger.log("[S50] " + (apply ? "APPLIED" : "DRY RUN") + " for school year " + year + ": " +
    result.files + " file(s) checked, " + result.changes.length + " change(s)" +
    (apply ? "" : " would be made") + ", " + result.failures.length + " failure(s)." +
    (result.done ? "" : " Stopped at the time budget; run it again to continue from file " + i + ".") +
    (result.stoppedEarly ? " A Drive walk STOPPED EARLY; see its FAILED line." : ""));
  // The log names no student: the operator pastes it into sessions. A
  // student account reads "a student account"; staff addresses are kept so
  // the operator knows whose access changed. The returned result keeps the
  // addresses for a caller that needs them.
  result.changes.forEach(function (c) {
    Logger.log("[S50]   " + c.what + " " + _sdaWho_(c.email) + " on " + c.target + (c.reason ? " (" + c.reason + ")" : ""));
  });
  result.failures.forEach(function (f) {
    Logger.log("[S50]   FAILED " + f.target + ": " + f.error);
  });
  if (result.ledgerStudentAccess.length) {
    Logger.log("[S50] The Central Ledger itself is shared with " + result.ledgerStudentAccess.length +
      " student account(s). Remove them by hand (Share, in the Ledger).");
  }
  return result;
}

// How a log line names an account: never a student's address.
function _sdaWho_(email) {
  const e = String(email || "");
  return _studentIdPattern_().test(e) ? "a student account" : e;
}

// One entry per file: { fileId, label, student, teacher, current, submitted }.
function _sdaTargets_(cfg, ss, year) {
  const out = [];
  const seen = {};
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER.ACADEMIC_YEAR + 1).getValues().forEach(function (row, idx) {
      const fileId = String(row[LEDGER.FILE_ID] || "").trim();
      if (!fileId || seen[fileId]) return;
      seen[fileId] = true;
      out.push({
        fileId: fileId,
        // Logged, so a Ledger row number, not the student's name.
        label: "work doc " + String(row[LEDGER.CONFIG_ID] || "") + " (Ledger row " + (idx + 2) + ")",
        student: String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase(),
        teacher: String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase(),
        current: _isCurrentSchoolYearRow_(row, year),
        submitted: SDA_SUBMITTED_STATUSES.indexOf(String(row[LEDGER.STATUS] || "").trim()) !== -1,
      });
    });
  }
  // WarmUpRegistry: student_email 4, teacher_email 6, doc_id 7, generated_at
  // 9, term 12, extra_credit_checked 13 (25_WarmUpWriter.js WR_*). A
  // warm-up is final once its extra-credit window closed (13 is stamped).
  const wr = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  if (wr && wr.getLastRow() > 1) {
    wr.getRange(2, 1, wr.getLastRow() - 1, Math.max(14, wr.getLastColumn())).getValues().forEach(function (row) {
      const fileId = String(row[7] || "").trim();
      if (!fileId || seen[fileId]) return;
      seen[fileId] = true;
      const rowYear = _schoolYearOfTerm_(row[12]) || _schoolYearForDate_(row[9]);
      out.push({
        fileId: fileId,
        label: "warm-up doc " + String(row[1] || ""),
        student: String(row[4] || "").trim().toLowerCase(),
        teacher: String(row[6] || "").trim().toLowerCase(),
        current: rowYear === year,
        submitted: String(row[13] || "").trim() !== "",
      });
    });
  }
  return out;
}

function _sdaFixFile_(t, apply, result) {
  let file;
  try {
    file = DriveApp.getFileById(t.fileId);
  } catch (e) {
    result.failures.push({ target: t.label, error: "could not open: " + e.message });
    return;
  }
  let owner = "";
  try { owner = String(file.getOwner().getEmail() || "").toLowerCase(); } catch (e) { /* shared drive */ }

  // What each person should end with: "edit", "comment", or nothing.
  const want = {};
  if (t.current) {
    if (t.student) want[t.student] = t.submitted ? "view" : "edit";
    if (t.teacher && t.teacher !== t.student) want[t.teacher] = "comment";
  }
  const reason = t.current ? "" : "earlier school year";

  function change(what, email, fn) {
    result.changes.push({ target: t.label, what: what, email: email, reason: reason });
    if (!apply) return;
    try { fn(); } catch (e) {
      result.failures.push({ target: t.label, error: what + " " + _sdaWho_(email) + ": " + e.message +
        " (likely inherited from a parent folder)" });
    }
  }

  file.getEditors().forEach(function (u) {
    const email = String(u.getEmail() || "").toLowerCase();
    if (!email || email === owner) return;
    const w = want[email];
    if (w === "edit") return;
    change(w ? "downgrade to " + w + ":" : "remove editor", email, function () {
      file.removeEditor(email);
      if (w === "comment") file.addCommenter(email);
      if (w === "view") file.addViewer(email);
    });
  });
  // getViewers() returns viewers and commenters alike.
  file.getViewers().forEach(function (u) {
    const email = String(u.getEmail() || "").toLowerCase();
    if (!email || email === owner) return;
    if (want[email]) return; // kept; a missing role is added below
    change("remove viewer/commenter", email, function () { file.removeViewer(email); });
  });

  const hasAny = {};
  file.getEditors().concat(file.getViewers()).forEach(function (u) { hasAny[String(u.getEmail()).toLowerCase()] = true; });
  Object.keys(want).forEach(function (email) {
    if (email === owner) return;
    const w = want[email];
    if (w === "edit" && !file.getEditors().some(function (u) { return String(u.getEmail()).toLowerCase() === email; })) {
      change("grant edit:", email, function () { file.addEditor(email); });
    } else if (w === "comment" && !hasAny[email]) {
      change("grant comment:", email, function () { file.addCommenter(email); });
    } else if (w === "comment" && apply) {
      // getViewers() can't tell a viewer from a commenter, so make sure of
      // the role without logging a change on every run. A no-op if held.
      try { file.addCommenter(email); } catch (e) { /* reported by the next dry run */ }
    } else if (w === "view" && !hasAny[email]) {
      change("grant view:", email, function () { file.addViewer(email); });
    }
  });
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

function previewWarmUpInputNameScrub() { return runRecorded_("previewWarmUpInputNameScrub", previewWarmUpInputNameScrubRecorded_, this, arguments); }
function previewWarmUpInputNameScrubRecorded_() {
  return scrubWarmUpInputNames_({ apply: false });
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
