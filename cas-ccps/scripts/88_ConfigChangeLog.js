// =============================================================================
// FILE: 88_ConfigChangeLog.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 34c's setup checks (every 6 hours) call
//           configChangeCheck_() and add one line when something changed;
//           reportConfigChanges() runs it from the editor.
//
// PURPOSE: A record of every change to CAS's configuration: what changed, when it was seen, and who made it when that is known.
//
// Sprint 6.4, the first piece of a district managing CAS: a setting that
// changes how students are checked should leave a trace. Four places hold
// configuration, and each check compares them with the last snapshot:
//   _CONFIG          every row of the Ledger's _CONFIG tab
//   Script property  the Ledger's person-set properties (88b, generated),
//                    the shared settings and CURRENT_TERM
//   FlowPrompts      each prompt's text, which Studio reads
//   <project> property  the dashboards' and the Unified Manual's person-set
//                    properties, as each publishes them (88c)
// A change is a ConfigChangeLog row: ADDED, CHANGED or REMOVED. ⚙ Settings
// already logs its own writes, with the teacher, in SettingsLog (07); a
// _CONFIG change it logged since the last check is credited to that teacher.
// What an update's own steps wrote in a teacher's install (35d: the prompts,
// a new part's blank file) is credited to the update, and isn't a line.
// Anything else (a hand edit, a script that keeps no log) says "not
// recorded". Changes are found at the next check, so When is when the
// check saw it, up to 6 hours late.
// The cloned sheets' projects (the matrix, the rubric response sheet, the
// student template) publish nothing: they read only the shared keys.
//
// DATA BOUNDARY: keys and fingerprints only (the first 12 hex characters of
// a SHA-256), never a value: API keys and webhook URLs are among them.
// =============================================================================
const CCL_LOG_TAB = "ConfigChangeLog";
const CCL_LOG_HEADERS = ["When", "Source", "Key", "Change", "OldFingerprint", "NewFingerprint", "By"];
const CCL_SNAPSHOT_TAB = "ConfigSnapshot";
const CCL_SNAPSHOT_HEADERS = ["Source", "Key", "Fingerprint", "SeenAt"];
const CCL_SOURCES = { config: "_CONFIG", prop: "Script property", prompt: "FlowPrompts" };
const CCL_NOT_RECORDED = "not recorded";

// { "source|key": { source, key, fingerprint } } as the configuration is now.
function _cclCurrentState_(ss, props) {
  const state = {};
  const put = function (source, key, value, fingerprint) {
    state[source + "|" + key] = { source: source, key: key, fingerprint: fingerprint || _cclFingerprint_(value) };
  };
  const config = ss.getSheetByName(CONFIG_TAB_NAME);
  if (config && config.getLastRow() > 1) {
    config.getRange(2, 1, config.getLastRow() - 1, 2).getValues().forEach(function (r) {
      const key = String(r[0] || "").trim();
      if (key && key !== "KOS_UPDATE") put(CCL_SOURCES.config, key, r[1]); // 98 writes that one; nobody set it
    });
  }
  const all = props.getProperties();
  CONFIG_AUDIT_PROP_KEYS.concat(SHARED_CONFIG_KEYS, ["CURRENT_TERM"]).forEach(function (key) {
    if (Object.prototype.hasOwnProperty.call(all, key)) put(CCL_SOURCES.prop, key, all[key]);
  });
  const prompts = ss.getSheetByName(FLOW_PROMPT_TAB);
  if (prompts && prompts.getLastRow() > 1) {
    const rows = prompts.getDataRange().getValues();
    const keyCol = rows[0].indexOf("prompt_key");
    const textCol = rows[0].indexOf("prompt_text");
    if (keyCol !== -1 && textCol !== -1) {
      rows.slice(1).forEach(function (r) {
        const key = String(r[keyCol] || "").trim();
        if (key) put(CCL_SOURCES.prompt, key, r[textCol]);
      });
    }
  }
  _cclPublished_(ss).forEach(function (p) { put(p.project + " property", p.key, null, p.fingerprint); });
  return state;
}

// { state, seenAt } from the snapshot tab, or null before the first check.
function _cclReadSnapshot_(ss) {
  const sheet = ss.getSheetByName(CCL_SNAPSHOT_TAB);
  if (!sheet || sheet.getLastRow() < 1) return null;
  const state = {};
  let seenAt = NaN;
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_SNAPSHOT_HEADERS.length).getValues().forEach(function (r) {
      const source = String(r[0] || ""), key = String(r[1] || "");
      if (!source || !key) return;
      state[source + "|" + key] = { source: source, key: key, fingerprint: String(r[2] || "") };
      seenAt = sheetTimestampMs_(r[3]);
    });
  }
  return { state: state, seenAt: seenAt };
}

function _cclWriteSnapshot_(ss, state, now) {
  let sheet = ss.getSheetByName(CCL_SNAPSHOT_TAB);
  if (!sheet) sheet = ss.insertSheet(CCL_SNAPSHOT_TAB);
  sheet.clear();
  sheet.getRange(1, 1, 1, CCL_SNAPSHOT_HEADERS.length).setValues([CCL_SNAPSHOT_HEADERS]);
  const rows = Object.keys(state).sort().map(function (k) {
    return [state[k].source, state[k].key, state[k].fingerprint, now];
  });
  if (rows.length) sheet.getRange(2, 1, rows.length, CCL_SNAPSHOT_HEADERS.length).setValues(rows);
}

// { key: "teacher@…" }: the newest SettingsLog row per setting since `since`.
function _cclSettingsLogBy_(ss, since) {
  const by = {};
  const sheet = ss.getSheetByName("SettingsLog");
  if (!sheet || sheet.getLastRow() < 2 || isNaN(since)) return by;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().forEach(function (r) {
    const at = sheetTimestampMs_(r[0]);
    if (!isNaN(at) && at >= since) by[String(r[2] || "").trim()] = "⚙ Settings: " + String(r[1] || "").trim();
  });
  return by;
}

// Compares the configuration with the last snapshot, logs each change and
// takes a new snapshot. The first check only takes the snapshot.
// -> { first, changes: [{ source, key, change, by }] }
function configChangeCheck_(ss, props, now) {
  const at = now || new Date();
  const current = _cclCurrentState_(ss, props);
  const last = _cclReadSnapshot_(ss);
  if (!last) {
    _cclWriteSnapshot_(ss, current, at);
    return { first: true, changes: [] };
  }
  const by = _cclSettingsLogBy_(ss, last.seenAt);
  const changes = [];
  const keys = Object.keys(current).concat(Object.keys(last.state).filter(function (k) { return !current[k]; }));
  keys.sort().forEach(function (k) {
    const was = last.state[k], is = current[k];
    if (was && is && was.fingerprint === is.fingerprint) return;
    const e = is || was;
    const isPrompt = e.source === CCL_SOURCES.prompt;
    const credited = (e.source === CCL_SOURCES.config && by[e.key]) ||
      (isPrompt || (e.source === CCL_SOURCES.config && !was)) && afterUpdateMade_(props, isPrompt, e.key, isPrompt &&
        (is ? is.fingerprint === _cclFingerprint_(flowPromptText_(e.key)) : FLOW_PROMPT_KEYS.indexOf(e.key) === -1)); // 35d
    changes.push({ source: e.source, key: e.key, change: !was ? "ADDED" : !is ? "REMOVED" : "CHANGED",
      old: was ? was.fingerprint : "", now: is ? is.fingerprint : "", by: credited || CCL_NOT_RECORDED });
  });
  if (changes.length) {
    let log = ss.getSheetByName(CCL_LOG_TAB);
    if (!log) {
      log = ss.insertSheet(CCL_LOG_TAB);
      log.getRange(1, 1, 1, CCL_LOG_HEADERS.length).setValues([CCL_LOG_HEADERS]);
    }
    const rows = changes.map(function (c) { return [at, c.source, c.key, c.change, c.old, c.now, c.by]; });
    log.getRange(log.getLastRow() + 1, 1, rows.length, CCL_LOG_HEADERS.length).setValues(rows);
  }
  _cclWriteSnapshot_(ss, current, at);
  return { first: false, changes: changes };
}

// The setup checks' line, or "" when nothing changed but by an update.
function configChangeLine_(result) {
  const changes = ((result && result.changes) || []).filter(function (c) { return c.by.indexOf(AU_CREDIT) !== 0; });
  if (!changes.length) return "";
  const n = changes.length;
  return "Configuration: " + n + " change" + (n === 1 ? "" : "s") + " since the last check (" +
    changes.map(function (c) { return c.key + " " + c.change.toLowerCase(); }).join(", ") +
    "). " + CCL_LOG_TAB + " has when and, where known, who";
}

// Editor: check now and log what changed.
function reportConfigChanges() { return runRecorded_("reportConfigChanges", reportConfigChangesRecorded_, this, arguments); }
function reportConfigChangesRecorded_() {
  requireScriptOwner_();
  const r = configChangeCheck_(SpreadsheetApp.openById(getConfig_().ledgerSsId), PropertiesService.getScriptProperties(), new Date());
  Logger.log("[S88] " + (r.first ? "First check: the configuration is recorded; changes from now on go to " + CCL_LOG_TAB + "."
    : (configChangeLine_(r) || "No configuration change since the last check.")));
  return r;
}
