// =============================================================================
// FILE: 60d_SafetyAlert.js
// BOUND TO: the teacher's Family Mail Sentinel sheet (cas-ccps:family-sentinel)
// TRIGGERS: none of its own. 60's runFamilySentinel calls sendFamilySafetyAlerts after each scan and harvest.
//
// PURPOSE: The one urgent alert: a student or family message that may mean a student is in danger reaches the teacher's phone and inbox, and a failure is never silent.
//
// Two channels, so one failing never leaves the teacher untold:
//   - a push through ntfy.sh at its top priority, on a private random topic
//     (FAMILY_ALERT_NTFY_TOPIC). ntfy is a public service that limits by
//     sender address, and Apps Script shares Google's addresses, so it can
//     answer 429; a push is tried up to three times in a run, waiting what
//     ntfy asks (at most 10 s). With an ntfy.sh access token
//     (FAMILY_ALERT_NTFY_TOKEN, a Script Property, never logged) ntfy limits
//     by the account instead; a token ntfy refuses (401 or 403) is dropped
//     for that push, which goes anonymously, and the status says so. A
//     thread is marked alerted only when the push goes, so a failed push is
//     tried again every run.
//   - one email to the teacher's own address through the Gmail scope the
//     project already holds, once per thread, saying whether the phone push
//     went. The sentinel skips mail from the teacher's own address, so it
//     never triages its own alert.
// The last result is kept (FAMILY_ALERT_LAST) and familyAlertStatus() says it;
// 60's runFamilySentinel copies it to the Central Ledger every run
// (publishSafetyAlertRecord_, for 60e's line in the overnight email).
//
// DATA BOUNDARY: both carry the same fixed wording and a count, never a
// student, sender, course or message detail. No ID is logged.
// =============================================================================

const FMS_ALERT_TRIES = 3;
const FMS_ALERT_WAIT_MS = [2000, 5000];   // before the 2nd and 3rd try, unless ntfy says how long
const FMS_ALERT_WAIT_MAX_MS = 10000;
const FMS_ALERT_EMAILED_KEY = "FAMILY_ALERT_EMAILED";   // { threadId: time } for the last 48 hours
const FMS_ALERT_LAST_KEY = "FAMILY_ALERT_LAST";
const FMS_ALERT_TOKEN_KEY = "FAMILY_ALERT_NTFY_TOKEN";   // an ntfy.sh access token (tk_…); optional
const FMS_ALERT_EMAIL_SUBJECT = "KOS: a family message needs you now";
const FMS_ALERT_RECORD_KEY = "SAFETY_ALERT_RECORD_PUBLISHED";   // what was last copied to the Ledger, and when
const FMS_ALERT_RECORD_EVERY_MS = 60 * 60 * 1000;

// Alerts once for every thread that turned "needs you now" in the last
// FMS_ALERT_LOOKBACK_HOURS: one push with a count until it goes, and one
// email per thread. Without FAMILY_ALERT_NTFY_TOPIC there is no push, and the
// email still goes.
function sendFamilySafetyAlerts(now) {
  now = now ? new Date(now) : new Date();
  const props = PropertiesService.getScriptProperties();
  const topic = String(props.getProperty("FAMILY_ALERT_NTFY_TOPIC") || "").trim();

  const logSheet = ensureTab_(_fmsSpreadsheet_(), FMS_LOG_TAB, FMS_LOG_HEADERS);
  const rows = _fmsRows_(logSheet);
  const since = now.getTime() - FMS_ALERT_LOOKBACK_HOURS * 3600 * 1000;
  const alertedThreads = {};
  rows.forEach(function (r) { if (r[FMS_LOG.ALERTED_AT]) alertedThreads[String(r[FMS_LOG.THREAD_ID])] = true; });

  const due = [];
  const threads = {};
  rows.forEach(function (r, i) {
    const thread = String(r[FMS_LOG.THREAD_ID] || "");
    const st = String(r[FMS_LOG.STATUS]);
    if (!thread || !_fmsTrue_(r[FMS_LOG.SAFETY]) || r[FMS_LOG.ALERTED_AT]) return;
    if (st === FMS_STATUS.NOT_FAMILY || st === FMS_STATUS.FIXTURE) return;
    if (new Date(r[FMS_LOG.RECEIVED_AT]).getTime() < since) return;
    due.push(i);
    if (!alertedThreads[thread]) threads[thread] = st === FMS_STATUS.SAFETY_FIXTURE ? "fixture" : "real";
  });
  if (!due.length) return topic ? { sent: 0 } : { sent: 0, reason: "FAMILY_ALERT_NTFY_TOPIC not set" };

  const ids = Object.keys(threads);
  const n = ids.length;
  // Only fixture rows due: it says it's a test. Any real row: a real alert.
  const onlyFixture = n > 0 && ids.every(function (t) { return threads[t] === "fixture"; });
  if (!n) { _fmsMarkAlerted_(logSheet, rows, due, now); return { sent: 0 }; }

  const day = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyyMMdd");
  const dayKey = "FAMILY_ALERT_COUNT_" + day;
  const today = Number(props.getProperty(dayKey)) || 0;
  if (today >= FMS_ALERT_DAILY_CAP) return { sent: 0, reason: "daily cap reached", waiting: n };

  const text = (onlyFixture ? "Test: " : "") + _fmsAlertText_(n);
  const push = topic
    ? _fmsPush_(topic, text, "urgent", FMS_ALERT_TITLE + (onlyFixture ? " TEST" : ""))
    : { ok: false, error: "FAMILY_ALERT_NTFY_TOPIC not set" };

  // The email: once per thread, whatever the push did.
  const emailed = _fmsAlertEmailed_(props, now);
  const fresh = ids.filter(function (t) { return !emailed[t]; });
  let email = { ok: true, skipped: true };
  if (fresh.length) {
    email = _fmsAlertEmail_(text, onlyFixture, push);
    if (email.ok) {
      fresh.forEach(function (t) { emailed[t] = now.getTime(); });
      props.setProperty(FMS_ALERT_EMAILED_KEY, JSON.stringify(emailed));
    }
  }

  props.setProperty(FMS_ALERT_LAST_KEY, JSON.stringify({ at: now.toISOString(), test: onlyFixture, threads: n,
    push: (push.ok ? "sent" + (push.tries > 1 ? " on try " + push.tries : "") : "failed: " + push.error) +
      (push.token === "used" ? " (with the ntfy token)" : push.token === "refused" ? " (ntfy refused the token; sent without it)" : ""),
    email: email.skipped ? "already sent" : email.ok ? "sent" : "failed: " + email.error }));

  if (!push.ok) {
    if (!email.skipped && email.ok) props.setProperty(dayKey, String(today + 1));
    return { sent: 0, error: push.error, waiting: n, emailed: email.ok && !email.skipped ? 1 : 0, test: onlyFixture };
  }
  props.setProperty(dayKey, String(today + 1));
  _fmsMarkAlerted_(logSheet, rows, due, now);
  return { sent: 1, threads: n, test: onlyFixture, tries: push.tries, emailed: email.ok && !email.skipped ? 1 : 0 };
}

// Every due row is marked, including a second message in a thread already
// pushed: one push per thread, not per message.
function _fmsMarkAlerted_(logSheet, rows, due, now) {
  due.forEach(function (i) {
    rows[i][FMS_LOG.ALERTED_AT] = now;
    logSheet.getRange(i + 2, 1, 1, FMS_LOG_HEADERS.length).setValues([rows[i]]);
  });
}

function _fmsAlertText_(n) {
  return FMS_ALERT_TEXT.replace("{n}", n === 1 ? "A family message needs you" : n + " family messages need you");
}

// The threads already emailed in the last 48 hours.
function _fmsAlertEmailed_(props, now) {
  let kept = {};
  try { kept = JSON.parse(props.getProperty(FMS_ALERT_EMAILED_KEY) || "{}") || {}; } catch (e) { kept = {}; }
  const cutoff = now.getTime() - 48 * 3600 * 1000;
  Object.keys(kept).forEach(function (t) { if (!(Number(kept[t]) >= cutoff)) delete kept[t]; });
  return kept;
}

// One email to the teacher's own address, through the Gmail API (the
// project's gmail.modify scope covers sending). { ok } or { ok:false, error }.
function _fmsAlertEmail_(text, test, push) {
  try {
    const to = _fmsOperatorEmail_();
    if (!to) return { ok: false, error: "no account address" };
    const body = text + "\n\n" + (push.ok ? "The phone alert went too." :
      "The phone alert did not go (" + push.error + "); it is tried again every run.") +
      "\n\nThis email carries no student or message detail.";
    const mime = "To: " + to + "\r\nSubject: " + (test ? "TEST: " : "") + FMS_ALERT_EMAIL_SUBJECT +
      "\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + body;
    Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(mime) }, "me"); // the text is plain ASCII
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 120) };
  }
}

// A POST to ntfy, tried up to FMS_ALERT_TRIES times on a 429, a 5xx or a
// network error. "urgent" is ntfy's top priority (5): a long vibration
// burst, and on iPhone a time-sensitive notification, which Focus can let
// through. With FAMILY_ALERT_NTFY_TOKEN set, each try carries it; if ntfy
// refuses it, the push goes on without it at once (not counted as a try).
// Returns { ok, tries, token } or { ok:false, error, tries, token }, where
// token is "used", "refused" or "none".
function _fmsPush_(topic, text, priority, title) {
  let token = String(PropertiesService.getScriptProperties().getProperty(FMS_ALERT_TOKEN_KEY) || "").trim();
  let tokenState = token ? "used" : "none";
  let last = "";
  for (let attempt = 1; attempt <= FMS_ALERT_TRIES; attempt++) {
    let code = 0, wait = FMS_ALERT_WAIT_MS[attempt - 1] || 0;
    try {
      let res = _fmsPost_(topic, text, priority, title, token);
      code = res.getResponseCode();
      if (token && (code === 401 || code === 403)) {
        token = "";
        tokenState = "refused";
        res = _fmsPost_(topic, text, priority, title, "");
        code = res.getResponseCode();
      }
      if (code >= 200 && code < 300) return { ok: true, tries: attempt, token: tokenState };
      last = "ntfy answered " + code;
      const after = _fmsRetryAfterMs_(res);
      if (after) wait = after;
    } catch (e) {
      last = String(e && e.message || e).slice(0, 120);
    }
    const retryable = !code || code === 429 || code >= 500;
    if (!retryable || attempt === FMS_ALERT_TRIES) return { ok: false, error: last, tries: attempt, token: tokenState };
    Utilities.sleep(Math.min(wait, FMS_ALERT_WAIT_MAX_MS));
  }
  return { ok: false, error: last, tries: FMS_ALERT_TRIES, token: tokenState };
}

function _fmsPost_(topic, text, priority, title, token) {
  const headers = { Title: title || FMS_ALERT_TITLE, Priority: priority, Tags: "rotating_light" };
  if (token) headers.Authorization = "Bearer " + token;
  return UrlFetchApp.fetch(FMS_NTFY_SERVER + "/" + encodeURIComponent(topic), {
    method: "post",
    payload: text,
    headers: headers,
    muteHttpExceptions: true,
  });
}

// ntfy's Retry-After, in ms (seconds in the header), or 0.
function _fmsRetryAfterMs_(res) {
  try {
    const h = res.getHeaders ? res.getHeaders() : {};
    const s = Number(h["Retry-After"] || h["retry-after"]);
    return s > 0 ? s * 1000 : 0;
  } catch (e) {
    return 0;
  }
}

// The overnight email's record (60e): copies FAMILY_ALERT_LAST to the
// Ledger's SafetyAlertRecord tab when it changed, or an hour after the last
// copy (so the Ledger sees the Sentinel is alive). Returns { published } or { published:false, reason }.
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
  const topic = String(props.getProperty("FAMILY_ALERT_NTFY_TOPIC") || "").trim();
  const row = last
    ? [new Date(last.at), last.test === true, _fmsAlertScrub_(last.push, topic), _fmsAlertScrub_(last.email, topic), now]
    : ["", "", "", "", now];
  const sheet = ensureTab_(SpreadsheetApp.openById(ledgerId), SAR_TAB, SAR_HEADERS);
  sheet.getRange(2, 1, 1, SAR_HEADERS.length).setValues([row]);
  props.setProperty(FMS_ALERT_RECORD_KEY, JSON.stringify({ raw: raw, at: now.getTime() }));
  return { published: true };
}

// A result with no web address and no topic in it: an Apps Script fetch
// error can quote the address, and the topic is its last part.
function _fmsAlertScrub_(text, topic) {
  let s = String(text || "");
  if (topic) s = s.split(topic).join("<topic>");
  return s.replace(/https?:\/\/[^\s)"']+/g, "<address>").slice(0, 160);
}

/** Editor: the last safety alert's result, push and email. Changes nothing. */
function familyAlertStatus() {
  let last = null;
  try { last = JSON.parse(PropertiesService.getScriptProperties().getProperty(FMS_ALERT_LAST_KEY) || "null"); } catch (e) { last = null; }
  const line = last
    ? "Last safety alert " + last.at + (last.test ? " (a test)" : "") + ": phone push " + last.push + "; email " + last.email + "."
    : "No safety alert has been sent yet.";
  const token = PropertiesService.getScriptProperties().getProperty(FMS_ALERT_TOKEN_KEY);
  Logger.log(line + " ntfy token: " + (token ? "set" : "not set (pushes are limited by Google's shared addresses)") + ".");
  return last;
}

// One-time: makes a private, unguessable topic name, stores it, and logs it
// so the operator can subscribe to it in the ntfy app. Won't replace an
// existing topic unless asked, since the phone is subscribed to that one.
function makeFamilyAlertTopic(replace) {
  const props = PropertiesService.getScriptProperties();
  const existing = props.getProperty("FAMILY_ALERT_NTFY_TOPIC");
  if (existing && replace !== true) {
    Logger.log("Topic already set: " + existing + " (makeFamilyAlertTopic(true) makes a new one).");
    return { topic: existing, created: false };
  }
  const topic = "kos-" + Utilities.getUuid().replace(/-/g, "");
  props.setProperty("FAMILY_ALERT_NTFY_TOPIC", topic);
  Logger.log("In the ntfy app: + → Subscribe to topic → " + topic + " (server ntfy.sh). Then run sendFamilyAlertTest().");
  return { topic: topic, created: true };
}

// The notification fixture: runs the real alert path end to end. It adds a
// synthetic safety row to FamilyMailLog (no mail, no student), runs
// sendFamilySafetyAlerts() exactly as the trigger does (topic, daily cap,
// urgent push and the email, Alerted_At), checks the row was marked, then
// deletes it. The push and the email both say TEST. It counts toward the
// daily cap.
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
  const emailed = !!(result && result.emailed);
  Logger.log(ok
    ? "Notification fixture: PASS. A \"KOS TEST\" push went out" + (result.tries > 1 ? " on try " + result.tries : "") +
      " through the real alert path" + (emailed ? ", and the test email" : "") + "; check the phone and the inbox."
    : "Notification fixture: FAIL — " + JSON.stringify(result) + (marked ? "" : "; the fixture row was not marked alerted") +
      (emailed ? ". The test email did go, so a real alert would still reach the inbox." : ""));
  return { ok: ok, result: result, marked: marked, emailed: emailed };
}

// Sends one test push at normal priority, so the operator can confirm the
// phone gets it.
function sendFamilyAlertTest() {
  const topic = String(PropertiesService.getScriptProperties().getProperty("FAMILY_ALERT_NTFY_TOPIC") || "").trim();
  if (!topic) throw new Error("Run makeFamilyAlertTopic() first and subscribe to its topic in the ntfy app.");
  const push = _fmsPush_(topic, "Test. Family Mail Sentinel alerts will look like this.", "default");
  if (!push.ok) throw new Error("The test push failed: " + push.error);
  Logger.log("Test push sent to " + topic + (push.token === "used" ? " with the ntfy token" : push.token === "refused" ? "; ntfy refused the token, so it went without it" : "") + ". If the phone didn't show it, check the ntfy app's subscription and notification settings.");
  return { sent: true };
}
