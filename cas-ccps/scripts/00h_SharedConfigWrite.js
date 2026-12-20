// =============================================================================
// FILE: 00h_SharedConfigWrite.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard), the Family
//           Mail Sentinel (cas-ccps:family-sentinel) and the Central Ledger
//           (cas-ccps:central-ledger)
// TRIGGERS: none.
//
// PURPOSE: Writes one shared setting to the Ledger's _CONFIG tab, and reads the tab fresh for a read-modify-write.
//
// One copy, three projects: ⚙ Settings (07) writes the teacher's choices, the
// agenda mail reader (60c) writes an approved bell day into SCHEDULE_DAYS,
// and starting a course (51c) adds it to SCHOOL_COURSES.
// =============================================================================

// Sets one SHARED_CONFIG_KEYS value in the Ledger's _CONFIG tab, replacing
// the row if there is one, and clears this project's cache so the change
// shows here at once (other projects see it within the cache TTL). For
// settings a dashboard control changes, such as FEEDBACK_AS_COMMENT; callers
// check who may change it.
function setSharedConfigValue_(key, value) {
  if (SHARED_CONFIG_KEYS.indexOf(key) === -1) throw new Error(key + " is not a shared setting.");
  const ledgerId = _resolveConfigValues_().values.CENTRAL_LEDGER_SS_ID;
  const ss = SpreadsheetApp.openById(ledgerId);
  let sheet = ss.getSheetByName(CONFIG_TAB_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG_TAB_NAME);
    sheet.appendRow(["Key", "Value"]);
  }
  const rows = sheet.getDataRange().getValues();
  let written = false;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() !== key) continue;
    sheet.getRange(i + 1, 2).setValue(value);
    written = true;
    break;
  }
  if (!written) sheet.appendRow([key, value]);
  try { CacheService.getScriptCache().remove(SHARED_CONFIG_CACHE_PREFIX + ledgerId); } catch (e) { /* ignore */ }
  _sharedConfigMemo_ = null;
}

// The config as the Ledger's _CONFIG tab has it now, not this project's
// cached copy (up to 10 minutes old): for a read-modify-write of a shared
// setting, under the caller's lock (07's ⚙ Settings, Docket IV).
function freshConfigValues_() {
  const ledgerId = _resolveConfigValues_().values.CENTRAL_LEDGER_SS_ID;
  if (ledgerId) {
    try { CacheService.getScriptCache().remove(SHARED_CONFIG_CACHE_PREFIX + ledgerId); } catch (e) { /* ignore */ }
  }
  _sharedConfigMemo_ = null;
  return _resolveConfigValues_().values;
}
