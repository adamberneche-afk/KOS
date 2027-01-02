// =============================================================================
// FILE: 60e_SafetyAlertRecord.js
// INCLUDE IN: cas-ccps:family-sentinel, cas-ccps:central-ledger (the tab's shape, and the Ledger's reader)
// TRIGGERS: none of its own. 34c's withSafetyAlert_ calls safetyAlertLine_ on every watchdog run;
//           the Sentinel writes the tab with 60d's publishSafetyAlertRecord_ every run.
//
// PURPOSE: The safety alert's last send, in the overnight email and the CAS signal, so an alert
// that fails, or a Sentinel that stops running or can't read the mail, is seen the next morning.
//
// The Sentinel keeps its last alert in its own Script Properties
// (60d), which the Central Ledger can't read, so 60d copies it to one row
// of the Ledger's SafetyAlertRecord tab with the time it reported: when the
// alert changed, or hourly. The writer is in 60d so the Ledger's copy of
// this file names none of the Sentinel's settings. The Ledger's line says: sent, failed (with the reason, a
// problem line), or none in the last 24 hours, and when the new mail was last
// read in full; and, once the Sentinel has reported at all, a problem line
// when it hasn't, or hasn't read all the new mail, for SAR_STALE_HOURS.
//
// DATA BOUNDARY: times, the test flag and the email result only, with no
// web or email address (60d takes them out before writing); no
// student, sender, thread or message detail exists in the record to copy.
// =============================================================================

const SAR_TAB = "SafetyAlertRecord";
const SAR_HEADERS = ["LastAlertAt", "Test", "Email", "ReportedAt", "MailReadAt"];
const SAR_WINDOW_MS = 24 * 60 * 60 * 1000;
const SAR_STALE_HOURS = 3;

// The Ledger's side: { line } when all is well, or { problem } when the
// alert failed in the last 24 hours, or the Sentinel has gone quiet or isn't
// reading all the mail.
function safetyAlertLine_(now, tz) {
  now = now ? new Date(now) : new Date();
  tz = tz || Session.getScriptTimeZone();
  const sheet = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(SAR_TAB);
  const both = sheet && sheet.getLastRow() >= 2 ? sheet.getRange(1, 1, 2, SAR_HEADERS.length).getValues() : null; // headers, then the record
  const row = both && both[1];
  if (!row) {
    return { line: "Safety alert: nothing recorded yet (the Family Mail Sentinel writes its last send to " + SAR_TAB +
      " once its project is pushed with this file)." };
  }
  const when = function (d) { return Utilities.formatDate(new Date(d), tz, "MM-dd HH:mm"); };
  const reported = new Date(row[3]).getTime();
  const quietHours = Math.floor((now.getTime() - reported) / 3600000);
  if (!(quietHours < SAR_STALE_HOURS)) {
    return { problem: "Family Mail Sentinel: no report for " + (isNaN(quietHours) ? "an unknown time" : quietHours + " hours") +
      " (last " + (isNaN(reported) ? "unknown" : when(reported)) + "), so a safety alert may not go out. Check its trigger " +
      "(installFamilySentinelTrigger) and FAMILY_SENTINEL_ENABLED in its project" };
  }
  if (both[0][SAR_HEADERS.length - 1] !== SAR_HEADERS[SAR_HEADERS.length - 1]) {
    return { problem: "Family Mail Sentinel: its project runs older code, which can't say whether it read all your new mail. " +
      "Push it (node run.js --latest), and read your family mail yourself until this line is gone" };
  }
  const said = "email " + row[2];
  const at = row[0] ? new Date(row[0]).getTime() : NaN;
  const lately = now.getTime() - at <= SAR_WINDOW_MS;
  const text = "Safety alert " + (lately ? when(at) : "") + (row[1] === true ? " (a test)" : "") + ": " + said;
  const problems = [];
  if (lately && /^failed/.test(String(row[2]))) problems.push(text + ". It is tried again every run; familyAlertStatus() in the Sentinel says more");
  // Running isn't reading: a run Gmail refuses still reports.
  const readAt = row[4] ? new Date(row[4]).getTime() : NaN;
  if (!(now.getTime() - readAt < SAR_STALE_HOURS * 3600000)) {
    problems.unshift("Family Mail Sentinel: it runs, but has " +
      (isNaN(readAt) ? "no record of reading all your new mail" : "not read all your new mail since " + when(readAt)) +
      ", so a safety message may be waiting. Read your family mail yourself until this line is gone. " +
      "runFamilySentinelPreflight() in its project says more");
  }
  if (problems.length) return { problem: problems.join(". ") };
  const read = "; new mail last read " + when(readAt) + ".";
  if (!row[0]) return { line: "Safety alert: none sent yet" + read };
  if (!lately) return { line: "Safety alert: none in the last 24 hours (the last, " + when(at) + (row[1] === true ? ", a test" : "") + ": " + said + ")" + read };
  return { line: text + read };
}
