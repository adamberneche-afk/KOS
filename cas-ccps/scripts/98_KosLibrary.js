// =============================================================================
// FILE: 98_KosLibrary.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 34b's runQueueWatchdog() calls
// syncKosLibraryDaily_() every run; it reads the library once a day, the
// first run after midnight, and once an hour after a read that failed.
//
// PURPOSE: A teacher's install checks the central library overnight, keeps the last good copy on its KosLibrary tab, and passes the newest release on to the Teacher Dashboard's update notice (98b).
//
// The central library is one sheet the person who releases KOS owns and the
// school can only view (tools/kos-library/publish.js writes it): the newest
// release and its note, every Studio prompt with the lowest release its
// wording works with, and each flow's version. Its ID comes with the push
// (KOS_LIBRARY_ID, run.js), which only a teacher's install has: without one,
// nothing here runs.
//
// The whole sheet is checked in memory first, each prompt against its own
// fingerprint. One bad row and none of it is used: the last good copy stays,
// and the overnight email says so once it is a week old. It is a copy, not a
// live formula, so a library that won't open can't put an error where a
// prompt should be. No flow reads the copy: a prompt comes with the push (40).
//
// DATA BOUNDARY: reads KOS's own prompts and release number from the library
// and sends nothing. No student data.
// =============================================================================

const KL_TAB = "KosLibrary";
const KL_HEADERS = ["part", "name", "number", "fingerprint", "text"]; // tools/kos-library/publish.js writes the same
const KL_STATE_KEY = "KOS_LIBRARY_STATE"; // { since, tried, good: times; why: the last failure, or "" }
const KL_RETRY_MS = 60 * 60 * 1000;
const KL_STALE_DAYS = 7;
const KL_NOTE_MAX = 200;

function _klState_(props) {
  try { return JSON.parse(props.getProperty(KL_STATE_KEY)) || {}; } catch (e) { return {}; }
}

// Returns "read", "failed", or null when there is no library or it isn't time.
function syncKosLibraryDaily_(now, tz) {
  const id = _resolveConfigValues_().values.KOS_LIBRARY_ID;
  if (!id) return null;
  now = now ? new Date(now) : new Date();
  tz = tz || Session.getScriptTimeZone();
  const props = PropertiesService.getScriptProperties();
  const state = _klState_(props);
  if (state.good && ymd_(new Date(state.good), tz) === ymd_(now, tz)) return null;
  if (state.tried && now.getTime() - new Date(state.tried).getTime() < KL_RETRY_MS) return null;
  state.since = state.since || now.toISOString();
  state.tried = now.toISOString();
  try {
    const library = kosLibraryChecked_(SpreadsheetApp.openById(id).getSheets()[0].getDataRange().getValues());
    _klKeep_(library.rows);
    _klPassOn_(library.release);
    state.good = state.tried;
    state.why = "";
  } catch (e) {
    state.why = String(e && e.message || e).slice(0, 200);
    console.error("[KosLibrary] Not read, so the last good copy stays: " + state.why);
  }
  props.setProperty(KL_STATE_KEY, JSON.stringify(state));
  return state.why ? "failed" : "read";
}

// The library's cells as { rows, release: { number, note } }. Throws, naming
// the row, on anything the push that writes it can't have written.
function kosLibraryChecked_(values) {
  const rows = values.map(function (r) { return r.slice(0, KL_HEADERS.length).map(_klText_); })
    .filter(function (r) { return r.join(""); });
  if (!rows.length || rows[0].join("|") !== KL_HEADERS.join("|")) throw new Error("the sheet isn't laid out as the central library is");
  const seen = {};
  let release = null;
  rows.slice(1).forEach(function (r) {
    const what = r[0] + " " + r[1], number = Number(r[2]);
    if (r[0] === "about") return;
    if (seen[what]) throw new Error(what + " is there twice");
    seen[what] = true;
    if (!/^\d+$/.test(r[2])) throw new Error(what + " has no number");
    if (r[0] === "release") {
      if (r[4].length > KL_NOTE_MAX) throw new Error("the release's note is too long");
      release = { number: number, note: r[4] };
    } else if (r[0] === "prompt") {
      if (!r[4] || r[3] !== "sha256:" + _klSha256_(r[4])) throw new Error(what + " isn't the text its fingerprint was made from");
    } else if (r[0] !== "flow") {
      throw new Error("“" + r[0].slice(0, 30) + "” isn't a part of the library");
    }
  });
  if (!release) throw new Error("no release is named");
  return { rows: rows, release: release };
}

// A cell as release.js's normal() has it: line ends as \n, no space around.
function _klText_(cell) {
  return String(cell === undefined || cell === null ? "" : cell).replace(/\r\n?/g, "\n").trim();
}

function _klSha256_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ("0" + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join("");
}

// The copy on the KosLibrary tab. Written over the old one, never cleared
// first, and only when something changed.
function _klKeep_(rows) {
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const sheet = ss.getSheetByName(KL_TAB) || ss.insertSheet(KL_TAB);
  const had = sheet.getLastRow();
  const old = had ? sheet.getRange(1, 1, had, KL_HEADERS.length).getValues().map(function (r) { return r.map(_klText_); }) : [];
  if (JSON.stringify(old) === JSON.stringify(rows)) return;
  sheet.getRange(1, 1, rows.length, KL_HEADERS.length).setValues(rows.map(sheetSafeRow_));
  if (had > rows.length) sheet.getRange(rows.length + 1, 1, had - rows.length, KL_HEADERS.length).clearContent();
  sheet.setFrozenRows(1);
}

// KOS_UPDATE on the _CONFIG tab: the newest release, for the Teacher
// Dashboard, which knows its own (98b). No row until there is a release.
function _klPassOn_(release) {
  const have = String(freshConfigValues_().KOS_UPDATE || "");
  const want = JSON.stringify({ n: release.number, note: release.note });
  if (want !== have && (release.number || have)) setSharedConfigValue_("KOS_UPDATE", want);
}

// For the overnight email (34c): a problem line once the library hasn't been
// read for a week, or "".
function kosLibraryProblem_(now) {
  if (!_resolveConfigValues_().values.KOS_LIBRARY_ID) return "";
  const state = _klState_(PropertiesService.getScriptProperties());
  const last = state.good || state.since;
  if (!last || !state.why || now.getTime() - new Date(last).getTime() < KL_STALE_DAYS * 86400000) return "";
  return "KOS updates: the central library hasn't been read for " + Math.floor((now.getTime() - new Date(last).getTime()) / 86400000) +
    " days (" + state.why + "), so this copy of KOS can't say when an update is ready." + supportLine_("this line");
}
