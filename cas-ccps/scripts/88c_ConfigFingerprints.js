// =============================================================================
// FILE: 88c_ConfigFingerprints.js
// INCLUDE IN: cas-ccps:central-ledger, teacher-dashboard, student-dashboard, unified-manual
// TRIGGERS: none of its own. Each of the three other projects' reportDeployVersion (44, 48, 49; every 6 hours) calls publishConfigFingerprints_.
//
// PURPOSE: The settings fingerprint the config change log (88) compares, and how the projects the Ledger can't read publish theirs to it.
//
// A project's Script Properties are readable only from that project, so the
// Teacher Dashboard, the Student Dashboard and the Unified Manual each write
// their own person-set keys' fingerprints (88b's CONFIG_AUDIT_PROJECT_KEYS)
// to the Ledger's ConfigFingerprints tab, replacing their earlier rows. 88's
// next check reads the tab like its own settings, so a change made in one of
// them is logged as "<project> property", up to 12 hours late (6 to publish,
// 6 to check).
//
// DATA BOUNDARY: keys and fingerprints only (the first 12 hex characters of
// a SHA-256), never a value: API keys and tokens are among them.
// =============================================================================
const CCL_PUBLISHED_TAB = "ConfigFingerprints";
const CCL_PUBLISHED_HEADERS = ["Project", "Key", "Fingerprint", "PublishedAt"];

// A value's fingerprint: equal values match, and the value can't be read back.
function _cclFingerprint_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value));
  return bytes.slice(0, 6).map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, "0"); }).join("");
}

// Writes this project's person-set keys' fingerprints to the Ledger, in
// place of its earlier rows. project: a key of CONFIG_AUDIT_PROJECT_KEYS.
// A project with none of its keys set publishes one row with no key, so the
// Ledger still sees that it reported (35b); 88 skips that row. Returns the
// number of keys published; never throws (a failed publish must not stop the
// deploy report that calls it).
function publishConfigFingerprints_(project, now) {
  try {
    const all = PropertiesService.getScriptProperties().getProperties();
    const rows = (CONFIG_AUDIT_PROJECT_KEYS[project] || []).filter(function (key) {
      return Object.prototype.hasOwnProperty.call(all, key);
    }).map(function (key) { return [project, key, _cclFingerprint_(all[key]), now || new Date()]; });
    const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
    let sheet = ss.getSheetByName(CCL_PUBLISHED_TAB);
    if (!sheet) {
      sheet = ss.insertSheet(CCL_PUBLISHED_TAB);
      sheet.getRange(1, 1, 1, CCL_PUBLISHED_HEADERS.length).setValues([CCL_PUBLISHED_HEADERS]);
    }
    const kept = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_PUBLISHED_HEADERS.length).getValues()
        .filter(function (r) { return String(r[0]) !== project; })
      : [];
    const out = kept.concat(rows.length ? rows : [[project, "", "", now || new Date()]]);
    if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_PUBLISHED_HEADERS.length).clearContent();
    if (out.length) sheet.getRange(2, 1, out.length, CCL_PUBLISHED_HEADERS.length).setValues(out);
    console.log("[S88c] " + project + ": " + rows.length + " setting fingerprint(s) published to the Ledger.");
    return rows.length;
  } catch (e) {
    console.log("[S88c] " + project + ": settings not published (" + e.message + ").");
    return 0;
  }
}

// [{ project, key, fingerprint }] from the Ledger's ConfigFingerprints tab.
function _cclPublished_(ss) {
  const sheet = ss.getSheetByName(CCL_PUBLISHED_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_PUBLISHED_HEADERS.length).getValues()
    .filter(function (r) { return r[0] && r[1]; })
    .map(function (r) { return { project: String(r[0]), key: String(r[1]), fingerprint: String(r[2] || "") }; });
}
