// =============================================================================
// FILE: ContractSuite.gs
// PASTE INTO: a new, empty Apps Script project (script.new). Never the
//             Central Ledger or any other KOS project.
// TRIGGERS: none. Run runContractSuite by hand.
//
// PURPOSE: Ten probes that write down how Apps Script really behaves, so the copy of it the repo's tests run against can be checked (README.md).
//
// Each probe prints lines of `probe.case | what happened`. The steps, and what
// to do with the lines, are in tools/contract-suite/README.md. The same file
// runs in the tests' copy (tests/harness/gas-sandbox.js); compare.js puts the
// two side by side, and any difference that isn't explained fails a test.
//
// It makes one new spreadsheet, "KOS contract suite (delete me)", and a few
// Script Properties it removes again. It opens nothing you already have, and
// stops at once in a project that belongs to a file or has settings.
//
// DATA BOUNDARY: made-up values only. No email address, file ID or name is
// printed: an address is only "blank" or "an address".
// =============================================================================

const CS_KEY = "contract_suite_"; // its own Script Properties and cache keys start with this
const CS_ZONE = "America/New_York";

const CS_PROBES = {
  formatDate: csFormatDate_, dateText: csDateText_, cells: csCells_, sheetEdges: csSheetEdges_, properties: csProperties_,
  cache: csCache_, locks: csLocks_, session: csSession_, language: csLanguage_, bytes: csBytes_,
};

/** Run this one. Then copy everything it logged. */
function runContractSuite() {
  const refusal = csRefusal_();
  if (refusal) { Logger.log(refusal); return { refused: refusal }; }
  const ss = SpreadsheetApp.create("KOS contract suite (delete me)");
  const results = {};
  Object.keys(CS_PROBES).forEach(function (name) {
    const lines = [];
    const add = function (label, fn) {
      const value = csTry_(fn);
      results[name + "." + label] = value;
      lines.push(name + "." + label + " | " + value);
    };
    try {
      CS_PROBES[name](add, ss);
    } catch (e) {
      add("stopped", function () { throw e; });
    }
    Logger.log("\n" + lines.join("\n")); // one entry a probe: a single long entry would be cut short
  });
  Logger.log("\ncontract suite done | " + Object.keys(results).length + " lines. Copy everything above. " +
    "Then delete this project and the spreadsheet \"KOS contract suite (delete me)\".");
  return { results: results, probes: Object.keys(CS_PROBES) };
}

// "" in a new, empty project; otherwise why nothing ran.
function csRefusal_() {
  if (SpreadsheetApp.getActiveSpreadsheet()) return "Stopped: this project belongs to a spreadsheet. Use a new, empty project (script.new).";
  const own = Object.keys(PropertiesService.getScriptProperties().getProperties()).filter(function (k) { return k.indexOf(CS_KEY) !== 0; });
  return own.length ? "Stopped: this project already has settings. Use a new, empty project (script.new)." : "";
}

// ---------------------------------------------------------------------------
// What happened, as one line of plain characters
// ---------------------------------------------------------------------------

function csTry_(fn) {
  try { return csShow_(fn()); } catch (e) { return "throws: " + csClean_(e && e.message || e); }
}

// Characters outside plain ASCII as \uXXXX, so nothing is lost in a copy and paste.
function csAscii_(s) {
  return s.replace(/[^\x20-\x7e]/g, function (c) { return "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4); });
}

function csClean_(message) {
  return csAscii_(String(message).replace(/^Exception: /, "").replace(/[\w-]{25,}/g, "<id>").replace(/\s+/g, " ")).slice(0, 200).trim();
}

function csShow_(v) {
  if (v === undefined) return "undefined";
  if (Object.prototype.toString.call(v) === "[object Date]") return isNaN(v.getTime()) ? "Invalid Date" : "Date " + v.toISOString();
  if (typeof v === "string") return csAscii_(JSON.stringify(v));
  if (Array.isArray(v)) return "[" + v.map(csShow_).join(", ") + "]";
  return String(v);
}

// The value, or "accepted" when only whether it is taken matters.
function csAccepted_(fn) { return function () { fn(); return "accepted"; }; }

// ---------------------------------------------------------------------------
// 1. Dates as text: every pattern the KOS projects use, and bad input
// ---------------------------------------------------------------------------

function csFormatDate_(add) {
  const winter = new Date(Date.UTC(2026, 10, 19, 20, 5, 9)); // 3:05:09 PM in New York
  const midnight = new Date(Date.UTC(2026, 6, 4, 4, 0, 0));  // July 4, 12:00 AM in New York
  const patterns = ["yyyy-MM-dd HH:mm:ss", "yyyyMMdd-HHmmss", "yyyy-MM", "MMMM d, yyyy", "MMM d, h:mm a", "EEE, MMM d", "EEE MM-dd",
    "EEEE", "h:mm a", "HH", "yyyy-MM-dd'T'HH:mm", "h 'o''clock'"];
  patterns.forEach(function (p) {
    add("winter " + p, function () { return Utilities.formatDate(winter, CS_ZONE, p); });
    add("midnight " + p, function () { return Utilities.formatDate(midnight, CS_ZONE, p); });
  });
  ["UTC", "GMT", "America/Chicago", "Not/AZone", ""].forEach(function (zone) {
    add("zone '" + zone + "'", function () { return Utilities.formatDate(winter, zone, "yyyy-MM-dd HH:mm"); });
  });
  add("clocks go forward", function () { return Utilities.formatDate(new Date(Date.UTC(2027, 2, 14, 7, 30)), CS_ZONE, "HH:mm"); });
  add("clocks go back", function () { return Utilities.formatDate(new Date(Date.UTC(2026, 10, 1, 6, 30)), CS_ZONE, "HH:mm"); });
  add("an invalid date", function () { return Utilities.formatDate(new Date("x"), CS_ZONE, "yyyy-MM-dd"); });
  add("text, not a date", function () { return Utilities.formatDate("2026-11-19", CS_ZONE, "yyyy-MM-dd"); });
}

// ---------------------------------------------------------------------------
// 2. Text as dates: what new Date() makes of what a tab or a flow holds
// ---------------------------------------------------------------------------

function csDateText_(add) {
  ["2026-11-19", "2026-11-19T08:00", "2026-11-19 08:00", "2026-11-19 08:00:00", "2026-11", "11/19/2026", "11/19/2026 3:05 PM", "Nov 19, 2026",
    "November 19, 2026 3:05 PM", "November 19, 2026 at 3:05 PM EST", "November 19, 2026 at 3 PM EST", "November 19, 2026, 3:05 PM EST",
    "8177-5", "8177-74", "12", "46000", "not a date", ""].forEach(function (text) {
    add("'" + text + "'", function () { return new Date(text); });
  });
  add("a number", function () { return new Date(46000); });
  add("null", function () { return new Date(null); });
}

// ---------------------------------------------------------------------------
// 3. Cells: what comes back after a value is written
// ---------------------------------------------------------------------------

function csCells_(add, ss) {
  const texts = ["8177-5", "8177-74", "2026-11-19", "2026-11", "3-4", "10/12", "9:30", "0123456", "1234567", "1e3", "12,345", "50%", "$5", "TRUE",
    "=1+1", "+1+1", "-2", "'quoted", " padded ", "two\nlines", "", "November 19, 2026 at 3:05 PM EST"];
  const column = texts.map(function (t) { return [t]; });
  // As written into an ordinary column, and into one set to plain text first.
  [["plain", false], ["text column", true]].forEach(function (kind) {
    const sheet = ss.insertSheet("cells " + kind[0]);
    const range = sheet.getRange(1, 1, column.length, 1);
    if (kind[1]) range.setNumberFormat("@");
    range.setValues(column);
    SpreadsheetApp.flush();
    const back = range.getValues();
    texts.forEach(function (t, i) { add(kind[0] + " " + JSON.stringify(t), function () { return back[i][0]; }); });
  });
  // appendRow, with the column set to plain text down the whole grid.
  const appended = ss.insertSheet("cells appended");
  appended.getRange(1, 1, appended.getMaxRows(), 1).setNumberFormat("@");
  ["8177-5", "0123456", "=1+1"].forEach(function (t, i) {
    appended.appendRow([t]);
    SpreadsheetApp.flush();
    add("appended to a text column " + JSON.stringify(t), function () { return appended.getRange(i + 1, 1).getValue(); });
  });
  // Values that aren't text.
  const other = ss.insertSheet("cells other");
  const when = new Date(Date.UTC(2026, 10, 19, 20, 5, 9));
  [["a date", when], ["true", true], ["false", false], ["a number", 0.1 + 0.2], ["null", null], ["undefined", undefined]].forEach(function (c, i) {
    add(c[0], function () {
      const cell = other.getRange(i + 1, 1);
      cell.setValue(c[1]);
      SpreadsheetApp.flush();
      return cell.getValue();
    });
  });
  add("a date in a text column", function () {
    const cell = other.getRange(20, 1).setNumberFormat("@");
    cell.setValue(when);
    SpreadsheetApp.flush();
    return typeof cell.getValue();
  });
}

// ---------------------------------------------------------------------------
// 4. The edges of a sheet: empty, cleared, out of range, names, a full cell
// ---------------------------------------------------------------------------

function csSheetEdges_(add, ss) {
  const s = ss.insertSheet("Edges");
  add("empty: last row and column", function () { return [s.getLastRow(), s.getLastColumn()]; });
  add("empty: data range", function () { return s.getDataRange().getValues(); });
  add("a new tab's rows", function () { return s.getMaxRows(); });
  s.getRange(1, 1, 4, 2).setValues([["h1", "h2"], ["a", 1], ["b", 2], ["c", 3]]);
  s.getRange(4, 1, 1, 2).clearContent();
  SpreadsheetApp.flush();
  add("last row cleared", function () { return [s.getLastRow(), s.getDataRange().getValues().length]; });
  s.getRange(9, 1).setValue(" ");
  s.getRange(9, 1).setValue("");
  SpreadsheetApp.flush();
  add("a far cell set to blank", function () { return s.getLastRow(); });
  s.getRange(6, 1).setValue(false);
  SpreadsheetApp.flush();
  add("a row holding only false", function () { return s.getLastRow(); });
  s.getRange(6, 1).clearContent();
  s.getRange(7, 1).setValue("=\"\"");
  SpreadsheetApp.flush();
  add("a formula that shows nothing", function () { return [s.getLastRow(), s.getRange(7, 1).getValue()]; });
  s.getRange(7, 1).clearContent();
  s.appendRow(["d", 4]);
  SpreadsheetApp.flush();
  add("appendRow goes to", function () { return s.getLastRow(); });

  add("range of 0 rows", function () { return s.getRange(1, 1, 0, 1).getValues(); });
  add("range of 0 columns", function () { return s.getRange(1, 1, 1, 0).getValues(); });
  add("range from row 0", function () { return s.getRange(0, 1).getValue(); });
  add("range from column 0", function () { return s.getRange(1, 0).getValue(); });
  add("too few rows of data", csAccepted_(function () { s.getRange(1, 5, 2, 1).setValues([["x"]]); }));
  add("too few columns of data", csAccepted_(function () { s.getRange(1, 5, 1, 2).setValues([["x"]]); }));
  add("read past the last row there is", function () { return s.getRange(s.getMaxRows() + 1, 1).getValue(); });
  add("write past the last row there is", csAccepted_(function () { s.getRange(s.getMaxRows() + 1, 1).setValue("x"); SpreadsheetApp.flush(); }));

  add("find a tab in another case", function () { return ss.getSheetByName("EDGES") ? "found" : "null"; });
  add("find a tab that isn't there", function () { return ss.getSheetByName("Nowhere"); });
  add("add a tab twice", csAccepted_(function () { ss.insertSheet("Edges"); }));
  add("add a tab in another case", csAccepted_(function () { ss.insertSheet("EDGES"); }));

  add("50,000 characters", function () { s.getRange(2, 4).setValue(csLong_("a", 50000)); SpreadsheetApp.flush(); return s.getRange(2, 4).getValue().length; });
  add("delete every row under a frozen header", csAccepted_(function () {
    const d = ss.insertSheet("Delete");
    d.appendRow(["h"]);
    d.setFrozenRows(1);
    d.deleteRows(2, d.getMaxRows() - 1);
    SpreadsheetApp.flush();
  }));
  add("50,001 characters", function () { s.getRange(3, 4).setValue(csLong_("a", 50001)); SpreadsheetApp.flush(); return s.getRange(3, 4).getValue().length; });
}

function csLong_(ch, n) { return new Array(n + 1).join(ch); }

// ---------------------------------------------------------------------------
// 5. Script Properties: what a value turns into, and how much fits
// ---------------------------------------------------------------------------

function csProperties_(add) {
  const p = PropertiesService.getScriptProperties();
  const key = CS_KEY + "a";
  const back = function (value) { return function () { p.setProperty(key, value); return p.getProperty(key); }; };
  try {
    add("missing", function () { return p.getProperty(CS_KEY + "never"); });
    add("a number", back(5));
    add("true", back(true));
    add("blank", back(""));
    add("null", back(null));
    add("undefined", back(undefined));
    [9000, 9216, 9217, 20000].forEach(function (n) {
      add(n + " characters", csAccepted_(function () { p.setProperty(key, csLong_("a", n)); }));
    });
    add("9,000 two-byte characters", csAccepted_(function () { p.setProperty(key, csLong_("\u00e9", 9000)); }));
    add("540,000 characters in all", csAccepted_(function () {
      const many = {};
      for (let i = 0; i < 60; i++) many[CS_KEY + "many" + i] = csLong_("a", 9000);
      p.setProperties(many);
    }));
  } finally {
    Object.keys(p.getProperties()).forEach(function (k) { if (k.indexOf(CS_KEY) === 0) p.deleteProperty(k); });
  }
}

// ---------------------------------------------------------------------------
// 6. The cache: what a value turns into, how much fits, and expiry
// ---------------------------------------------------------------------------

function csCache_(add) {
  const c = CacheService.getScriptCache();
  const key = CS_KEY + "a";
  const back = function (value) { return function () { c.put(key, value, 60); return c.get(key); }; };
  add("missing", function () { return c.get(CS_KEY + "never"); });
  add("a number", back(5));
  add("null", back(null));
  add("blank", back(""));
  [100000, 102400, 102401].forEach(function (n) {
    add(n + " characters", function () { c.put(key, csLong_("a", n), 60); return c.get(key).length; });
  });
  add("60,000 two-byte characters", function () { c.put(key, csLong_("\u00e9", 60000), 60); return c.get(key).length; });
  [250, 251].forEach(function (n) {
    add("a key of " + n, function () { const k = csLong_("k", n); c.put(k, "x", 60); return c.get(k); });
  });
  add("kept 6 hours", csAccepted_(function () { c.put(key, "x", 21600); }));
  add("kept longer than 6 hours", csAccepted_(function () { c.put(key, "x", 21601); }));
  add("after its time is up", function () { c.put(key, "x", 1); Utilities.sleep(3000); return c.get(key); });
  add("removed", function () { c.put(key, "x", 60); c.remove(key); return c.get(key); });
}

// ---------------------------------------------------------------------------
// 7. Locks, within one run. Two runs at once can't be probed by one button.
// ---------------------------------------------------------------------------

function csLocks_(add) {
  const a = LockService.getScriptLock();
  add("before", function () { return a.hasLock(); });
  add("released without being held", csAccepted_(function () { a.releaseLock(); }));
  add("taken", function () { return [a.tryLock(100), a.hasLock()]; });
  add("taken again while held", function () { return [a.tryLock(100), a.hasLock()]; });
  const b = LockService.getScriptLock();
  add("a second lock object, first one held", function () { return b.hasLock(); });
  add("the second takes it too", function () { return [b.tryLock(100), b.hasLock()]; });
  add("the second lets go: does the first still hold it", function () { b.releaseLock(); return a.hasLock(); });
  a.releaseLock();
  add("after letting go", function () { return a.hasLock(); });
  add("a document lock with no document", function () { return LockService.getDocumentLock() ? "a lock" : "null"; });
  add("the user lock while the script lock is held", function () {
    a.tryLock(100);
    try { return LockService.getUserLock().hasLock(); } finally { a.releaseLock(); }
  });
}

// ---------------------------------------------------------------------------
// 8. Who is running this, and in which time zone
// ---------------------------------------------------------------------------

function csSession_(add) {
  const said = function (user) { const e = user.getEmail(); return e === "" ? "blank" : e ? "an address" : csShow_(e); };
  add("script time zone", function () { return Session.getScriptTimeZone(); });
  add("active user", function () { return said(Session.getActiveUser()); });
  add("effective user", function () { return said(Session.getEffectiveUser()); });
  add("local time follows the script's zone", function () { return [new Date(2026, 10, 19).toISOString(), new Date(2026, 6, 4).toISOString()]; });
}

// ---------------------------------------------------------------------------
// 9. JavaScript itself: what the scripts use, and what they'd reach for next
// ---------------------------------------------------------------------------

function csLanguage_(add) {
  add("accents split off", function () { return "Jos\u00e9".normalize("NFD").length; });
  add("letters of any language", function () { return "Jos\u00e9 1".replace(/[^\p{L}]/gu, ""); });
  add("look behind", function () { return "a1b2".replace(/(?<=b)2/, "x"); });
  add("?. and ??", function () { const o = {}; return [o.a?.b, o.a ?? "none"]; });
  add("flatMap", function () { return [1, 2].flatMap(function (x) { return [x, x]; }); });
  add("sort()", function () { return ["b", "A", "a", "B", "\u00e9", "e", "_", "10", "9"].sort(); });
  add("sort by localeCompare", function () { return ["b", "A", "a", "B", "\u00e9", "e", "_", "10", "9"].sort(function (x, y) { return x.localeCompare(y); }); });
  const d = new Date(Date.UTC(2026, 10, 19, 20, 5, 9));
  add("toLocaleDateString", function () { return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }); });
  add("toLocaleTimeString", function () { return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); });
  add("a number's toLocaleString", function () { return (1234.5).toLocaleString(); });
  add("toFixed", function () { return (1.005).toFixed(2); });
  [["Array at", [].at], ["replaceAll", "".replaceAll], ["findLast", [].findLast], ["toSorted", [].toSorted],
    ["Object.fromEntries", Object.fromEntries], ["matchAll", "".matchAll]].forEach(function (f) {
    add("has " + f[0], function () { return typeof f[1]; });
  });
  add("has structuredClone, URL, setTimeout", function () { return [typeof structuredClone, typeof URL, typeof setTimeout]; });
}

// ---------------------------------------------------------------------------
// 10. Text as bytes: one-way codes, base64, blobs and CSV
// ---------------------------------------------------------------------------

function csBytes_(add) {
  const first = function (bytes) { return Array.from(bytes).slice(0, 4); };
  const U = Utilities;
  add("SHA-256 of abc", function () { return first(U.computeDigest(U.DigestAlgorithm.SHA_256, "abc")); });
  add("SHA-256 of an accented letter", function () { return first(U.computeDigest(U.DigestAlgorithm.SHA_256, "\u00e9")); });
  add("SHA-256 of a question mark", function () { return first(U.computeDigest(U.DigestAlgorithm.SHA_256, "?")); });
  add("the same letter, said to be UTF-8", function () { return first(U.computeDigest(U.DigestAlgorithm.SHA_256, "\u00e9", U.Charset.UTF_8)); });
  add("MD5 of an accented letter", function () { return first(U.computeDigest(U.DigestAlgorithm.MD5, "\u00e9")); });
  add("base64 of an accented letter", function () { return U.base64Encode("\u00e9"); });
  add("web-safe base64 of an accented letter", function () { return U.base64EncodeWebSafe("\u00e9"); });
  add("web-safe base64 of bytes", function () { return U.base64EncodeWebSafe([-1, -2, -3, -4]); });
  add("base64 decoded", function () { return Array.from(U.base64Decode("w6k=")); });
  add("web-safe base64 decoded, no padding", function () { return Array.from(U.base64DecodeWebSafe("w6k")); });
  add("a blob's bytes and text", function () { const b = U.newBlob("\u00e9"); return [b.getBytes().length, b.getDataAsString()]; });
  add("zipped and unzipped", function () {
    return U.unzip(U.zip([U.newBlob("x", "text/plain", "b.txt"), U.newBlob("\u00e9", "text/plain", "a/a.txt")], "z.zip"))
      .map(function (b) { return b.getName() + "=" + b.getDataAsString(); });
  });
  add("unzip what isn't a zip", csAccepted_(function () { U.unzip(U.newBlob("not a zip")); }));
  add("a new ID's shape", function () { return U.getUuid().replace(/[0-9a-f]/g, "x"); });
  [["last line ended", "a,b\n1,2\n"], ["Windows lines", "a,b\r\n1,2\r\n"], ["a blank line", "a,b\n\n1,2"], ["uneven rows", "a,b\n1"],
    ["quotes, commas and lines", "\"a,1\",\"say \"\"hi\"\"\",\"x\ny\""], ["a byte-order mark", "\ufeffa,b"], ["spaces", " a , b "], ["blank", ""]].forEach(function (c) {
    add("CSV " + c[0], function () { return U.parseCsv(c[1]); });
  });
}
