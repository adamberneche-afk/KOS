// =============================================================================
// FILE: 60d_SafetyAlert.js
// BOUND TO: the teacher's Family Mail Sentinel sheet (cas-ccps:family-sentinel)
// TRIGGERS: none of its own. 60's runFamilySentinel calls sendFamilySafetyAlerts after each scan and harvest.
//
// PURPOSE: The one urgent alert: a student or family message that may mean a student is in danger reaches the teacher's inbox, and a failure is never silent.
//
// Each message is alerted once, a later one in a thread already alerted
// included: the second may be the worse one. One that only quotes the words
// already alerted is not (60b's _fmsTripwireNote_), unless Gemini flags it.
// One email a run, however many messages, to the teacher's own address
// through the Gmail scope the project already holds. A message is marked
// alerted only when its email goes, so a failed send, or one held by the
// day's cap, is tried again every run. The sentinel skips
// mail from the teacher's own address, so it never triages its own alert.
// The last result is kept (FAMILY_ALERT_LAST) and familyAlertStatus() says it;
// 60's runFamilySentinel copies it to the Central Ledger every run
// (publishSafetyAlertRecord_, for 60e's line in the overnight email).
//
// The path is tried once by itself (testSafetyAlertOnce_): the first run
// after setup, or after a push that raises FMS_ALERT_TEST_NO, sends one email
// marked TEST.
//
// DATA BOUNDARY: fixed wording and a count, never a student, sender, course
// or message detail. No ID is logged.
// =============================================================================

const FMS_ALERT_EMAILED_KEY = "FAMILY_ALERT_EMAILED";   // { messageId: time } for the last 48 hours
const FMS_ALERT_LAST_KEY = "FAMILY_ALERT_LAST";
const FMS_ALERT_EMAIL_SUBJECT = "KOS: a family message needs you now";
const FMS_ALERT_RECORD_KEY = "SAFETY_ALERT_RECORD_PUBLISHED";   // what was last copied to the Ledger, and when
const FMS_ALERT_RECORD_EVERY_MS = 60 * 60 * 1000;
const FMS_ALERT_TEST_NO = 1;   // raise it when a change here should be tried: the next run sends one TEST email
const FMS_ALERT_TEST_KEY = "FAMILY_ALERT_TEST";   // { no, tries, ok }
const FMS_ALERT_TEST_TRIES = 3;

// Alerts every message that needs the teacher now and arrived within
// FMS_ALERT_LOOKBACK_HOURS: one email with a count of their threads.
function sendFamilySafetyAlerts(now) {
  now = now ? new Date(now) : new Date();
  const props = PropertiesService.getScriptProperties();
  const logSheet = ensureTab_(_fmsSpreadsheet_(), FMS_LOG_TAB, FMS_LOG_HEADERS);
  const rows = _fmsRows_(logSheet);
  const since = now.getTime() - FMS_ALERT_LOOKBACK_HOURS * 3600 * 1000;
  const alertedThreads = {};
  rows.forEach(function (r) { if (r[FMS_LOG.ALERTED_AT]) alertedThreads[String(r[FMS_LOG.THREAD_ID])] = true; });
  // A message already emailed (its row not yet marked) is not emailed again.
  const emailed = _fmsAlertEmailed_(props, now);

  const due = [];
  const fresh = [];
  const threads = {};
  let firstAlert = false; // a thread that has had no alert yet
  rows.forEach(function (r, i) {
    const thread = String(r[FMS_LOG.THREAD_ID] || "");
    const st = String(r[FMS_LOG.STATUS]);
    if (!thread || !_fmsTrue_(r[FMS_LOG.SAFETY]) || r[FMS_LOG.ALERTED_AT]) return;
    if (st === FMS_STATUS.NOT_FAMILY || st === FMS_STATUS.FIXTURE) return;
    if (new Date(r[FMS_LOG.RECEIVED_AT]).getTime() < since) return;
    if (alertedThreads[thread] && String(r[FMS_LOG.NOTE]).indexOf(FMS_QUOTED_NOTE) !== -1) return;
    due.push(i);
    const id = String(r[FMS_LOG.MESSAGE_ID]);
    if (emailed[id]) return;
    fresh.push(id);
    if (!alertedThreads[thread]) firstAlert = true;
    if (threads[thread] !== "real") threads[thread] = st === FMS_STATUS.SAFETY_FIXTURE ? "fixture" : "real";
  });
  if (!fresh.length) { _fmsMarkAlerted_(logSheet, rows, due, now); return { sent: 0 }; }

  const ids = Object.keys(threads);
  const n = ids.length;
  // Only fixture rows due: it says it's a test. Any real row: a real alert.
  const onlyFixture = ids.every(function (t) { return threads[t] === "fixture"; });
  const last = function (email) {
    props.setProperty(FMS_ALERT_LAST_KEY, JSON.stringify({ at: now.toISOString(), test: onlyFixture, threads: n, email: email }));
  };

  // Past the cap, a thread already alerted waits, so one long exchange
  // can't use up the day's emails before another family's first message.
  const dayKey = "FAMILY_ALERT_COUNT_" + Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyyMMdd");
  const today = Number(props.getProperty(dayKey)) || 0;
  if (today >= (firstAlert ? FMS_ALERT_DAILY_MAX : FMS_ALERT_DAILY_CAP)) {
    last("failed: the day's cap of alert emails is reached, " + n + " waiting"); // the overnight email says so
    return { sent: 0, reason: "daily cap reached", waiting: n };
  }

  const email = _fmsAlertEmail_((onlyFixture ? "Test: " : "") + _fmsAlertText_(n), onlyFixture);
  last(email.ok ? "sent" : "failed: " + email.error);
  if (!email.ok) return { sent: 0, error: email.error, waiting: n, test: onlyFixture };

  fresh.forEach(function (id) { emailed[id] = now.getTime(); });
  props.setProperty(FMS_ALERT_EMAILED_KEY, JSON.stringify(emailed));
  props.setProperty(dayKey, String(today + 1));
  _fmsMarkAlerted_(logSheet, rows, due, now);
  return { sent: 1, threads: n, test: onlyFixture };
}

function _fmsMarkAlerted_(logSheet, rows, due, now) {
  due.forEach(function (i) {
    rows[i][FMS_LOG.ALERTED_AT] = now;
    logSheet.getRange(i + 2, 1, 1, FMS_LOG_HEADERS.length).setValues([sheetSafeRow_(rows[i])]);
  });
}

function _fmsAlertText_(n) {
  return FMS_ALERT_TEXT.replace("{n}", n === 1 ? "A family message needs you" : n + " family messages need you");
}

// The messages already emailed in the last 48 hours.
function _fmsAlertEmailed_(props, now) {
  let kept = {};
  try { kept = JSON.parse(props.getProperty(FMS_ALERT_EMAILED_KEY) || "{}") || {}; } catch (e) { kept = {}; }
  const cutoff = now.getTime() - 48 * 3600 * 1000;
  Object.keys(kept).forEach(function (t) { if (!(Number(kept[t]) >= cutoff)) delete kept[t]; });
  return kept;
}

// One email to the teacher's own address, through the Gmail API (the
// project's gmail.modify scope covers sending). { ok } or { ok:false, error }.
function _fmsAlertEmail_(text, test) {
  try {
    const to = _fmsOperatorEmail_();
    if (!to) return { ok: false, error: "no account address" };
    const body = text + "\n\nThis email carries no student or message detail.";
    const mime = "To: " + to + "\r\nSubject: " + (test ? "TEST: " : "") + FMS_ALERT_EMAIL_SUBJECT +
      "\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + body;
    Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(mime) }, "me"); // the text is plain ASCII
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 120) };
  }
}

// The overnight email's record (60e): copies FAMILY_ALERT_LAST to the
// Ledger's SafetyAlertRecord tab when it changed, or an hour after the last
// copy (so the Ledger sees the Sentinel is alive), with the last time a scan
// read all the new mail (blank: none has). The header row is written
// too, so a tab made with other columns takes these. Returns { published } or { published:false, reason }.
function publishSafetyAlertRecord_(now) {
  now = now ? new Date(now) : new Date();
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(FMS_ALERT_LAST_KEY) || "";
  let state = {};
  try { state = JSON.parse(props.getProperty(FMS_ALERT_RECORD_KEY) || "{}") || {}; } catch (e) { state = {}; }
  if (state.raw === raw && now.getTime() - Number(state.at || 0) < FMS_ALERT_RECORD_EVERY_MS) return { published: false, reason: "unchanged" };
  const ledgerId = getConfig_().ledgerSsId;
  if (!ledgerId) return { published: false, reason: "no Central Ledger ID" };

  let last = null;
  try { last = JSON.parse(raw || "null"); } catch (e) { last = null; }
  const read = Number(props.getProperty("FAMILY_SENTINEL_LAST_SCAN_AT"));
  const row = (last ? [new Date(last.at), last.test === true, _fmsAlertScrub_(last.email)] : ["", "", ""])
    .concat([now, read ? new Date(read) : ""]);
  const sheet = ensureTab_(SpreadsheetApp.openById(ledgerId), SAR_TAB, SAR_HEADERS);
  sheet.getRange(1, 1, 2, SAR_HEADERS.length).setValues([SAR_HEADERS, row]);
  const extra = sheet.getLastColumn() - SAR_HEADERS.length;
  if (extra > 0) sheet.getRange(1, SAR_HEADERS.length + 1, 2, extra).clearContent();
  props.setProperty(FMS_ALERT_RECORD_KEY, JSON.stringify({ raw: raw, at: now.getTime() }));
  return { published: true };
}

// A result with no web or email address in it: an error can quote one.
function _fmsAlertScrub_(text) {
  return String(text || "").replace(/https?:\/\/[^\s)"']+/g, "<address>").replace(/[^\s<>()"',:;]+@[^\s<>()"',:;]+/g, "<address>").slice(0, 160);
}

/** Editor: the last safety alert's result. Changes nothing. */
function familyAlertStatus() {
  let last = null;
  try { last = JSON.parse(PropertiesService.getScriptProperties().getProperty(FMS_ALERT_LAST_KEY) || "null"); } catch (e) { last = null; }
  Logger.log(last
    ? "Last safety alert " + last.at + (last.test ? " (a test)" : "") + ": email " + last.email + "."
    : "No safety alert has been sent yet.");
  return last;
}

/**
 * The fixture below, by itself, until it passes or has had its tries. It
 * waits until no alert is waiting, a real one's result has been in an
 * overnight email, and most of the day's emails are left. A try that failed shows in the overnight email (60e), as any alert's does.
 * alert: what sendFamilySafetyAlerts() just returned.
 */
function testSafetyAlertOnce_(alert) {
  const props = PropertiesService.getScriptProperties();
  let state = null;
  try { state = JSON.parse(props.getProperty(FMS_ALERT_TEST_KEY) || "null"); } catch (e) { state = null; }
  if (!state || state.no !== FMS_ALERT_TEST_NO) state = { no: FMS_ALERT_TEST_NO, tries: 0, ok: false };
  if (state.ok || state.tries >= FMS_ALERT_TEST_TRIES) return null;
  const day = "FAMILY_ALERT_COUNT_" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
  let last = null;
  try { last = JSON.parse(props.getProperty(FMS_ALERT_LAST_KEY) || "null"); } catch (e) { last = null; }
  const real = last && !last.test && Date.now() - new Date(last.at).getTime() < 24 * 60 * 60 * 1000;
  if (!alert || alert.error || alert.waiting || real || (Number(props.getProperty(day)) || 0) >= FMS_ALERT_DAILY_CAP / 2) return { waits: true };
  ["FAMILY_ALERT_NTFY_TOPIC", "FAMILY_ALERT_NTFY_TOKEN"].forEach(function (k) { props.deleteProperty(k); }); // nothing reads them
  state.tries++;
  props.setProperty(FMS_ALERT_TEST_KEY, JSON.stringify(state)); // before the test, so one Google stops is counted
  state.ok = runFamilySafetyAlertFixture().ok;
  props.setProperty(FMS_ALERT_TEST_KEY, JSON.stringify(state));
  return { ok: state.ok, tries: state.tries };
}

// The notification fixture: runs the real alert path end to end. It adds a
// synthetic safety row to FamilyMailLog (no mail, no student), runs
// sendFamilySafetyAlerts() exactly as the trigger does (daily cap, the
// email, Alerted_At), checks the row was marked, then deletes it. The email
// says TEST. It counts toward the daily cap.
function runFamilySafetyAlertFixture() {
  const logSheet = ensureTab_(_fmsSpreadsheet_(), FMS_LOG_TAB, FMS_LOG_HEADERS);
  const id = FMS_FIXTURE_PREFIX + "SAFETY-" + Date.now();
  const row = _fmsBlankLogRow_();
  row[FMS_LOG.MESSAGE_ID] = id;
  row[FMS_LOG.THREAD_ID] = id;
  row[FMS_LOG.RECEIVED_AT] = new Date();
  row[FMS_LOG.SOURCE] = "fixture";
  row[FMS_LOG.STATUS] = FMS_STATUS.SAFETY_FIXTURE;
  row[FMS_LOG.SAFETY] = true;
  row[FMS_LOG.SENSITIVE] = true;
  row[FMS_LOG.NOTE] = "notification fixture";
  logSheet.appendRow(row);

  let result, marked = false;
  try {
    result = sendFamilySafetyAlerts();
  } finally {
    const rows = _fmsRows_(logSheet);
    const i = _fmsFindIndex_(rows, FMS_LOG.MESSAGE_ID, id);
    if (i !== -1) {
      marked = !!rows[i][FMS_LOG.ALERTED_AT];
      logSheet.deleteRow(i + 2);
    }
  }
  const ok = !!(result && result.sent === 1 && result.test && marked);
  Logger.log(ok
    ? "Notification fixture: PASS. A TEST alert email went out through the real alert path; check the inbox."
    : "Notification fixture: FAIL — " + JSON.stringify(result) + (marked ? "" : "; the fixture row was not marked alerted"));
  return { ok: ok, result: result, marked: marked };
}
