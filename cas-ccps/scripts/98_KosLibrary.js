// =============================================================================
// FILE: 98_KosLibrary.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 34b's runQueueWatchdog() calls
// syncKosLibraryDaily_() every run; it reads the library once a day, the
// first run after midnight, and once an hour after a read that failed.
//
// PURPOSE: A teacher's install checks the central library overnight, keeps the last good copy on its KosLibrary tab for the prompts (40), and passes the newest release on to the Teacher Dashboard's update notice (98b).
//
// The central library is one sheet the person who releases KOS owns and the
// school can only view (tools/kos-library/publish.js writes it): the newest
// release and its note, every Studio prompt with the first version whose code
// can use its wording, and each flow's version. Its ID comes with the push
// (KOS_LIBRARY_ID, run.js), which only a teacher's install has: without one,
// nothing here runs.
//
// A prompt whose wording is newer than this code's own, and works with it, is
// in use from the next flow input on (40's flowPromptText_()), and the
// FlowPrompts tab, which Flow 1 reads, is brought in step the same night. When
// the library moves on to a wording that needs newer code, the one in
// use stays, on a row marked "kept", until the update. The next overnight
// email says that a wording changed, and ConfigChangeLog keeps when.
//
// The whole sheet is checked in memory first, each prompt against its own
// fingerprint. One bad row and none of it is used: the last good copy stays,
// and the overnight email says so once it is a week old. The FlowPrompts tab is
// put right from that copy either way. It is a copy, not a
// live formula, so a library that won't open can't put an error where a
// prompt should be.
//
// DATA BOUNDARY: reads KOS's own prompts and release number from the library
// and sends nothing. No student data.
// =============================================================================

// KL_TAB, its columns and klRows_() are in 00c: 40 reads the copy too.
const KL_STATE_KEY = "KOS_LIBRARY_STATE"; // { since, tried, good: times; why: the last failure, or ""; news: the reworded prompts the email hasn't named yet }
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
  state.why = "";
  const failed = function (e, what) {
    state.why = state.why || String(e && e.message || e).slice(0, 200);
    console.error("[KosLibrary] " + what + ": " + String(e && e.message || e));
  };
  try {
    const library = kosLibraryChecked_(SpreadsheetApp.openById(id).getSheets()[0].getDataRange().getValues());
    _klKeep_(library.rows, state);
    _klPassOn_(library.release);
  } catch (e) { failed(e, "Not read in full, so the last good copy stays"); }
  try {
    const tab = checkFlowPrompts();
    if (tab.drifted || tab.missing) syncFlowPromptsToSheet();
  } catch (e) { failed(e, "The FlowPrompts tab isn't brought in step"); }
  if (!state.why) state.good = state.tried;
  props.setProperty(KL_STATE_KEY, JSON.stringify(state));
  return state.why ? "failed" : "read";
}

// The library's cells as { rows, release: { number, note } }. Throws, naming
// the row, on anything the push that writes it can't have written.
function kosLibraryChecked_(values) {
  const rows = klRows_(values);
  if (!rows.length || rows[0].join("|") !== KL_HEADERS.join("|")) throw new Error("the sheet isn't laid out as the central library is");
  const seen = {};
  let release = null;
  rows.slice(1).forEach(function (r) {
    const part = r[KL.PART], what = part + " " + r[KL.NAME];
    if (part === "about") return;
    if (seen[what]) throw new Error(what + " is there twice");
    seen[what] = true;
    if (!/^\d+$/.test(r[KL.NUMBER])) throw new Error(what + " has no number");
    if (part === "release") {
      if (r[KL.TEXT].length > KL_NOTE_MAX) throw new Error("the release's note is too long");
      release = { number: Number(r[KL.NUMBER]), note: r[KL.TEXT] };
    } else if (part === "prompt") {
      if (!/^\d+$/.test(r[KL.FROM])) throw new Error(what + " doesn't say which version's code can use it");
      if (!klRowIsWhole_(r)) throw new Error(what + " isn't what its fingerprint was made from");
    } else if (part !== "flow") {
      throw new Error("“" + part.slice(0, 30) + "” isn't a part of the library");
    }
  });
  if (!release) throw new Error("no release is named");
  return { rows: rows, release: release };
}

// The copy on the KosLibrary tab, with the wordings in use that the library
// has moved on from. Written over the old one, never cleared first, and only
// when something changed. From here on this run uses it too.
function _klKeep_(library, state) {
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const sheet = ss.getSheetByName(KL_TAB) || ss.insertSheet(KL_TAB);
  const had = sheet.getLastRow();
  const old = had ? klRows_(sheet.getRange(1, 1, had, KL_HEADERS.length).getValues()) : [];
  const inUse = flowPromptNewer_(old), next = flowPromptNewer_(library);
  const newer = function (a, b) { return function (key) { return !b[key] || a[key].version > b[key].version; }; };
  const rows = library.concat(Object.keys(inUse).filter(newer(inUse, next))
    .map(function (key) { return ["kept"].concat(inUse[key].row.slice(1)); }));
  if (had !== rows.length || JSON.stringify(old) !== JSON.stringify(rows)) {
    sheet.getRange(1, 1, rows.length, KL_HEADERS.length).setValues(rows.map(sheetSafeRow_));
    state.news = Object.keys(next).filter(newer(next, inUse)).concat(state.news || [])
      .filter(function (key, i, all) { return all.indexOf(key) === i; });
    if (had > rows.length) sheet.getRange(rows.length + 1, 1, had - rows.length, KL_HEADERS.length).clearContent();
    sheet.setFrozenRows(1);
  }
  flowPromptsFrom_(rows);
}

// KOS_UPDATE on the _CONFIG tab: the newest release, for the Teacher
// Dashboard, which knows its own (98b). No row until there is a release.
function _klPassOn_(release) {
  const have = String(freshConfigValues_().KOS_UPDATE || "");
  const want = JSON.stringify({ n: release.number, note: release.note });
  if (want !== have && (release.number || have)) setSharedConfigValue_("KOS_UPDATE", want);
}

// For the overnight email (34c): the line when a prompt's wording changed by
// itself since the last one, or "". Once it is sent, kosLibraryNewsSaid_().
function kosLibraryNews_() {
  const news = _resolveConfigValues_().values.KOS_LIBRARY_ID && _klState_(PropertiesService.getScriptProperties()).news || [];
  const flows = FLOW_PROMPT_KEYS.filter(function (key) { return news.indexOf(key) !== -1; }).map(function (key) {
    const m = flowPromptMeta_(key);
    return "Flow " + m.flow + " (" + m.title.split(" — ")[0] + ")"; // Flow 3's three prompts are one flow
  });
  return flows.length ? "KOS updates: newer wording of the AI's instructions came in by itself for " +
    flows.filter(function (f, i) { return flows.indexOf(f) === i; }).join(", ") + ". Nothing to do; ConfigChangeLog keeps when." : "";
}

function kosLibraryNewsSaid_() {
  const props = PropertiesService.getScriptProperties(), state = _klState_(props);
  delete state.news;
  props.setProperty(KL_STATE_KEY, JSON.stringify(state));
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
