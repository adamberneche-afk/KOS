// =============================================================================
// FILE: 60e_SafetyAlertRecord.js
// INCLUDE IN: cas-ccps:family-sentinel, cas-ccps:central-ledger (the tab's shape, and the Ledger's reader)
// TRIGGERS: none of its own. 34c's overnightMaybeMail_ calls safetyAlertLine_ once a day;
//           the Sentinel writes the tab with 60d's publishSafetyAlertRecord_ every run.
//
// PURPOSE: The safety push's last send, in the overnight email, so a push
// that fails (ntfy answered 429 on 2026-12-07) or a Sentinel that stops
// running is seen the next morning.
//
// The Sentinel keeps its last alert in its own Script Properties
// (60d), which the Central Ledger can't read, so 60d copies it to one row
// of the Ledger's SafetyAlertRecord tab with the time it reported: when the
// alert changed, or hourly. The writer is in 60d so the Ledger's copy of
// this file names none of the Sentinel's settings. The overnight email says: sent, failed (with the reason, a
// problem line), or none in the last 24 hours; and, once the Sentinel has
// reported at all, a problem line when it hasn't for SAR_STALE_HOURS.
//
// DATA BOUNDARY: times, the test flag and the push and email results only,
// with no web address or ntfy topic (60d takes them out before writing); no
// student, sender, thread or message detail exists in the record to copy.
// =============================================================================

const SAR_TAB = "SafetyAlertRecord";
const SAR_HEADERS = ["LastAlertAt", "Test", "Push", "Email", "ReportedAt"];
const SAR_WINDOW_MS = 24 * 60 * 60 * 1000;
const SAR_STALE_HOURS = 3;

// The Ledger's side: { line } for the email's top, or { problem } when the
// push failed in the last 24 hours or the Sentinel has gone quiet.
function safetyAlertLine_(now, tz) {
  now = now ? new Date(now) : new Date();
  tz = tz || Session.getScriptTimeZone();
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(SAR_TAB);
  const row = sheet && sheet.getLastRow() >= 2 ? sheet.getRange(2, 1, 1, SAR_HEADERS.length).getValues()[0] : null;
  if (!row) {
    return { line: "Safety push: nothing recorded yet (the Family Mail Sentinel writes its last send to " + SAR_TAB +
      " once its project is pushed with this file)." };
  }
  const when = function (d) { return Utilities.formatDate(new Date(d), tz, "MM-dd HH:mm"); };
  const reported = new Date(row[4]).getTime();
  const quietHours = Math.floor((now.getTime() - reported) / 3600000);
  if (!(quietHours < SAR_STALE_HOURS)) {
    return { problem: "Family Mail Sentinel: no report for " + (isNaN(quietHours) ? "an unknown time" : quietHours + " hours") +
      " (last " + (isNaN(reported) ? "unknown" : when(reported)) + "), so a safety alert may not go out. Check its trigger " +
      "(installFamilySentinelTrigger) and FAMILY_SENTINEL_ENABLED in its project" };
  }
  if (!row[0]) return { line: "Safety push: none sent yet; the Family Mail Sentinel last reported " + when(reported) + "." };
  const said = "push " + row[2] + "; email " + row[3];
  const at = new Date(row[0]).getTime();
  if (now.getTime() - at > SAR_WINDOW_MS) {
    return { line: "Safety push: none in the last 24 hours (the last, " + when(at) + (row[1] === true ? ", a test" : "") + ": " + said + ")." };
  }
  const text = "Safety push " + when(at) + (row[1] === true ? " (a test)" : "") + ": " + said;
  return /^failed/.test(String(row[2])) ? { problem: text + ". It is tried again every run; familyAlertStatus() in the Sentinel says more" } : { line: text + "." };
}
