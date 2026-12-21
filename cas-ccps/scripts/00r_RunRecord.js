// =============================================================================
// FILE: 00r_RunRecord.js
// INCLUDE IN: cas-ccps:central-ledger, cas-ccps:teacher-dashboard, cas-ccps:unified-manual
// PURPOSE: Keeps what each check, report and preview logged in the month's
//   "KOS run results" Google Doc, so a run's numbers are kept without being
//   copied out of the editor's log. The Doc is a NotebookLM source and Claude
//   Code reads it through Drive.
// HOW: the recorder itself is shared/run-record/run-record.js, copied below by
//   tools/flow-harness-sync/sync-run-record.js. A public check*/report*/preview*
//   function is one line that hands its body to runRecorded_():
//     function previewX(a) { return runRecorded_("previewX", previewXRecorded_, this, arguments); }
//     function previewXRecorded_(a) { …the body… }
//   gas-lint's run-record check holds every such function in a recorded
//   project to that form. Only the outermost recorded run of an execution
//   writes, after it returns or throws; the same output from the same
//   function within RUN_RECORD_REPEAT_S is written once. What console.* and
//   Logger.log print is kept. A recording problem is logged and never stops
//   the run.
// DATA BOUNDARY: counts and words only. A line with an email address, a Drive
//   file ID, a student ConfigID, a 7-digit number or a word that is a name
//   on the Ledger's roster is left out, and the entry says how many lines
//   were. The editor's log keeps every line. When the roster can't be read,
//   nothing is written.
// =============================================================================

const RUN_RECORD_NAMES_KEY = "rr:roster-names";

// The name screen (see the shared block): every word of three letters or more
// in the Ledger's student names, as written ("Avery", "Lee-Smith"), cached
// for an hour.
function runRecordNames_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(RUN_RECORD_NAMES_KEY);
  if (hit) return { roster: new Set(JSON.parse(hit)) };
  const words = {};
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(TABS.ledger);
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, LEDGER.STUDENT_NAME + 1, sheet.getLastRow() - 1, 1).getValues().forEach(function (r) {
      (String(r[0] || "").match(/[A-Za-z][A-Za-z'’-]+/g) || []).forEach(function (w) { if (w.length >= 3) words[w] = 1; });
    });
  }
  const list = Object.keys(words);
  try { cache.put(RUN_RECORD_NAMES_KEY, JSON.stringify(list), 3600); } catch (e) { /* too large to cache: read again next time */ }
  return { roster: new Set(list) };
}

// The overnight email's line on the 1st of a month (34c): the new month's
// run results Doc, made now if no run has made it yet. "" on other days.
function runRecordMonthLine_(now, tz) {
  if (Utilities.formatDate(now, tz, "dd") !== "01") return "";
  try {
    return "This month's run results (what each check, report and preview logged): " +
      runRecordDoc_(Utilities.formatDate(now, tz, "yyyy-MM")).getUrl();
  } catch (e) {
    return "This month's run results: unavailable (" + e.message + ")";
  }
}

// ===== BEGIN run record: generated from shared/run-record/run-record.js by tools/flow-harness-sync/sync-run-record.js. Edit there, then run it. =====
// The run record, shared by every system that records its checks, reports and
// previews. Each system's file adds runRecordNames_(), the name screen:
// { roster: Set } (a word on the roster is a name) or { known: Set } (a
// capitalized word the system's own code never uses is taken for a name).

const RUN_RECORD_FOLDER = "KOS run results";
const RUN_RECORD_TITLE = "KOS run results — "; // + yyyy-MM
const RUN_RECORD_DOC_PROP = "RUN_RECORD_DOC";  // "yyyy-MM|<the month's Doc ID>"
const RUN_RECORD_REPEAT_S = 6 * 60 * 60;
const RUN_RECORD_MAX_LINES = 200;
// A line matching any of these is left out.
const RUN_RECORD_SENSITIVE = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,           // an email address
  /\bVDOE-[A-Z0-9]{4,}/,                                     // a student ConfigID
  /(?:^|[^\d])\d{7}(?!\d)/,                                  // a 7-digit student number
];
// A Drive file ID: a run of 25 or more ID characters with a letter and a digit.
function runRecordHasFileId_(line) {
  return (line.match(/[A-Za-z0-9_-]{25,}/g) || []).some(function (t) { return /\d/.test(t) && /[A-Za-z]/.test(t); });
}
// The editor log's line prefix, "[26-12-21 10:05:01:123 EST] ".
const RUN_RECORD_LOG_PREFIX = /^\[\d{2}-\d{2}-\d{2} \d{1,2}:\d{2}:\d{2}:\d{3} [A-Z]{2,5}\] ?/;
const RUN_RECORD_WORD = /[A-Za-z][A-Za-z'’-]+/g;

let RUN_RECORD_DEPTH_ = 0;

// Runs fn with args, then records what it logged (the outermost run only).
function runRecorded_(name, fn, self, args) {
  const rr = runRecordStart_(name);
  try {
    return fn.apply(self, args);
  } catch (e) {
    rr.error = e && e.message ? e.message : String(e);
    throw e;
  } finally {
    runRecordEnd_(rr);
  }
}

// Recording needs Logger.getLog(), which Apps Script has and a test sandbox
// doesn't. While the outermost run lasts, console.* and Logger.log also copy
// each line to rr.lines; where Logger.log can't be tapped, its lines are read
// back from Logger.getLog().
function runRecordStart_(name) {
  const rr = { name: name, from: -1, outer: RUN_RECORD_DEPTH_++ === 0, at: new Date(), error: "",
    lines: [], restore: [], loggerTapped: false };
  try { if (typeof Logger.getLog === "function") rr.from = String(Logger.getLog() || "").length; } catch (e) { rr.from = -1; }
  if (rr.outer && rr.from >= 0) runRecordTap_(rr);
  return rr;
}

function runRecordTap_(rr) {
  const keep = function (args) { rr.lines.push(Array.prototype.map.call(args, runRecordText_).join(" ")); };
  const tap = function (owner, key) {
    try {
      const orig = owner[key];
      if (typeof orig !== "function") return false;
      const copy = function () { keep(arguments); return orig.apply(owner, arguments); };
      owner[key] = copy;
      if (owner[key] !== copy) return false;
      rr.restore.push(function () { owner[key] = orig; });
      return true;
    } catch (e) { return false; }
  };
  if (typeof console !== "undefined") ["log", "info", "warn", "error"].forEach(function (k) { tap(console, k); });
  rr.loggerTapped = tap(Logger, "log");
}

function runRecordText_(v) {
  if (typeof v === "string") return v;
  if (v instanceof Error) return v.message;
  try { return JSON.stringify(v); } catch (e) { return String(v); }
}

function runRecordEnd_(rr) {
  RUN_RECORD_DEPTH_ = Math.max(0, RUN_RECORD_DEPTH_ - 1);
  rr.restore.forEach(function (undo) { try { undo(); } catch (e) { /* leave it */ } });
  if (!rr.outer || rr.from < 0) return;
  try {
    const fromLog = rr.loggerTapped ? [] : String(Logger.getLog() || "").slice(rr.from).split("\n")
      .map(function (l) { return l.replace(RUN_RECORD_LOG_PREFIX, ""); });
    const lines = [];
    fromLog.concat(rr.lines).forEach(function (l) {
      String(l).split("\n").forEach(function (part) { part = part.replace(/\s+$/, ""); if (part) lines.push(part); });
    });
    if (rr.error) lines.push("Stopped with an error: " + rr.error);
    runRecordWrite_(rr, runRecordScreen_(lines, runRecordNames_()));
  } catch (e) {
    Logger.log("[RUN RECORD] " + rr.name + " was not recorded: " + e.message);
  }
}

// { kept, left }: the lines that may be kept, and how many were left out.
function runRecordScreen_(lines, screen) {
  const roster = screen.roster || null;
  const known = screen.known || null;
  if (!roster && !known) throw new Error("no name screen");
  const isName = function (w) {
    return (roster && roster.has(w)) || (known && /^[A-Z]/.test(w) && !known.has(w));
  };
  const kept = [];
  let left = 0;
  lines.forEach(function (l) {
    const sensitive = RUN_RECORD_SENSITIVE.some(function (re) { return re.test(l); }) || runRecordHasFileId_(l) ||
      (l.match(RUN_RECORD_WORD) || []).some(isName);
    if (sensitive) left++; else kept.push(l);
  });
  return { kept: kept, left: left };
}

// Appends one entry to the month's Doc, unless this function's last entry,
// within RUN_RECORD_REPEAT_S, said the same.
function runRecordWrite_(rr, screened) {
  const shown = screened.kept.slice(0, RUN_RECORD_MAX_LINES);
  const more = screened.kept.length - shown.length;
  const sig = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
    rr.name + "\n" + screened.kept.join("\n") + "\n" + screened.left));
  const cache = CacheService.getScriptCache();
  if (cache.get("rr:" + rr.name) === sig) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error("the run record's lock was busy");
  try {
    const tz = Session.getScriptTimeZone();
    const body = runRecordDoc_(Utilities.formatDate(rr.at, tz, "yyyy-MM")).getBody();
    const secs = Math.round((Date.now() - rr.at.getTime()) / 1000);
    body.appendParagraph(Utilities.formatDate(rr.at, tz, "yyyy-MM-dd HH:mm") + " · " + rr.name + "() · " +
      secs + " s" + (rr.error ? " · stopped with an error" : "")).setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph(shown.length ? shown.join("\n") : "(it logged nothing)");
    const notes = [];
    if (more > 0) notes.push(more + " more line" + (more === 1 ? "" : "s") + " in the editor's log");
    if (screened.left > 0) notes.push(screened.left + " line" + (screened.left === 1 ? "" : "s") +
      " left out: they may name a person or carry an ID (the editor's log has them)");
    if (notes.length) body.appendParagraph(notes.join("; ") + ".").setItalic(true);
    cache.put("rr:" + rr.name, sig, RUN_RECORD_REPEAT_S);
  } finally {
    lock.releaseLock();
  }
}

// The month's Doc, in the "KOS run results" folder in My Drive: found by its
// title (every recording project finds the same one), made when the month has none.
function runRecordDoc_(month) {
  const props = PropertiesService.getScriptProperties();
  const saved = String(props.getProperty(RUN_RECORD_DOC_PROP) || "").split("|");
  if (saved[0] === month && saved[1]) {
    try { return DocumentApp.openById(saved[1]); } catch (e) { /* gone: find or make it again */ }
  }
  const folders = DriveApp.getFoldersByName(RUN_RECORD_FOLDER);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(RUN_RECORD_FOLDER);
  const title = RUN_RECORD_TITLE + month;
  const files = folder.getFilesByName(title);
  let doc;
  if (files.hasNext()) {
    doc = DocumentApp.openById(files.next().getId());
  } else {
    doc = DocumentApp.create(title);
    DriveApp.getFileById(doc.getId()).moveTo(folder);
    doc.getBody().getChild(0).asParagraph().setText(title).setHeading(DocumentApp.ParagraphHeading.TITLE);
    doc.getBody().appendParagraph("What KOS's checks, reports and previews logged this month, oldest first: " +
      "the time, the function, how long it ran and what it said. A line that may name a person or carries an " +
      "ID is left out and counted. Written by the run record (shared/run-record); a new Doc starts each month.");
  }
  props.setProperty(RUN_RECORD_DOC_PROP, month + "|" + doc.getId());
  return doc;
}
// ===== END run record =====
