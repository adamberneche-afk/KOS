// =============================================================================
// FILE: 87_ConfigTabReport.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. Run checkConfigTab() from the editor; 34c's
//           setup checks (every 6 hours) add one line when a row is ignored.
//
// PURPOSE: Names each row of the Ledger's _CONFIG tab that no code reads, and each school setting that can't be read as typed (87b), so a typo is said instead of silently doing nothing.
//
// WHY: getConfig_() reads only SHARED_CONFIG_KEYS (00) and part templates
// (WORK_TEMPLATE_…) from the tab, plus the Ledger's own SYSTEM_ROLE and
// CENTRAL_LEDGER_SS_ID rows. Any other row, a misspelled key or one never
// supported (ROSTER_CONFIG_ID was one until 2026-12-05), had no effect and
// nothing said so (SPRINTS_2027-01, 5.13; Loud Checks A2). It warns and
// never fails (the 11-24 plan's default: a stopped run over a typo is worse).
//
// DATA: key names and row numbers. A value isn't logged, except the short
// entry 87b quotes from a list it can't read.
// =============================================================================

const CFR_MAX_DISTANCE = 2;

// The keys code reads from the tab.
function _cfrKnownKeys_() {
  return SHARED_CONFIG_KEYS.concat([LEDGER_ROLE_KEY, "CENTRAL_LEDGER_SS_ID"]);
}

// Edit distance, for the suggestion (keys are short; a plain table is fine).
function _cfrDistance_(a, b) {
  const row = [];
  for (let j = 0; j <= b.length; j++) row.push(j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

// The known key a typed one most likely meant, or "".
function _cfrSuggestion_(key, known) {
  const k = key.toUpperCase().replace(/[\s-]+/g, "_");
  let best = "", bestD = CFR_MAX_DISTANCE + 1;
  known.forEach(function (c) {
    const d = _cfrDistance_(k, c);
    if (d < bestD) { best = c; bestD = d; }
  });
  return best;
}

// { found, recognized, ignored: [{ row, key, suggestion }] } for the tab.
function configTabReport_(ss) {
  const sheet = ss.getSheetByName(CONFIG_TAB_NAME);
  const out = { found: !!sheet, recognized: 0, ignored: [] };
  if (!sheet || sheet.getLastRow() < 1) return out;
  const known = _cfrKnownKeys_();
  sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().forEach(function (r, i) {
    const key = String(r[0] === undefined ? "" : r[0]).trim();
    if (!key || key === "Key") return;
    if (known.indexOf(key) !== -1 || WORK_TEMPLATE_KEY_RE.test(key)) { out.recognized++; return; }
    out.ignored.push({ row: i + 1, key: key, suggestion: _cfrSuggestion_(key, known) });
  });
  return out;
}

// The editor's entry point: each ignored row by number and key, with the
// key it most likely meant.
function checkConfigTab() { return runRecorded_("checkConfigTab", checkConfigTabRecorded_, this, arguments); }
function checkConfigTabRecorded_() {
  requireScriptOwner_();
  const report = configTabReport_(SpreadsheetApp.openById(getConfig_().ledgerSsId));
  if (!report.found) {
    Logger.log("[S87] No _CONFIG tab in the Central Ledger. seedLedgerConfigTab() makes one.");
    return report;
  }
  Logger.log("[S87] _CONFIG: " + report.recognized + " row(s) read by the code, " + report.ignored.length + " ignored.");
  report.ignored.forEach(function (x) {
    Logger.log("[S87]   row " + x.row + ": " + x.key + " is read by nothing" +
      (x.suggestion ? " (did you mean " + x.suggestion + "?)" : ""));
  });
  report.unread = settingProblems_();
  Logger.log("[S87] School settings that can't be read as typed: " + (report.unread.length || "none") + ".");
  report.unread.forEach(function (p) { Logger.log("[S87]   " + settingProblemLine_(p, "Central Ledger project")); });
  return report;
}
