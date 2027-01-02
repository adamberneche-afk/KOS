// =============================================================================
// FILE: 91b_TalkRequestStudent.js
// BOUND TO: Student Dashboard (standalone web app, cas-ccps:student-dashboard)
// TRIGGERS: none.
//
// PURPOSE: "Talk with my teacher about this" on a student's card: what the card shows (talkAttach_), the request itself (requestTeacherTalk), and the card's client half.
//
// The rules are 91's: after the second Revise on the same work, one active
// request at a time, three per marking period, a fixed reason and no text.
// The request puts the student on the teacher's list (91d) to talk in class;
// nothing is typed back. requestTeacherTalk acts only on the caller's own
// Ledger row (13's findOwnLedgerRow_, from the session's account), so it is
// listed in tools/gas-lint/webapp-public-allow.json.
// The client half (91c_TalkRequestCard.html, and TALK_CLIENT_CSS) goes into
// the page with 71b's, through 13's turnInClientJs and TURN_IN_CLIENT_CSS values.
// =============================================================================

// What a card shows, a.talk, or nothing:
//   { state: "ASK", reasons }            the button and the three reasons
//   { state: "ON_LIST" }                 on the teacher's list for this work
//   { state: "TALKED" }                  talked about this attempt
//   { state: "OPEN_ELSEWHERE", lesson }  eligible, but another request is open
//   { state: "USED_UP", cap }            eligible, but this marking period's are used
// Only a card that qualifies (two Revise results, the latest Revise) or one
// with a request on it gets anything. ledgerData: the Ledger as 13 read it.
function talkAttach_(ss, googleId, ledgerData, assignments, now) {
  const who = String(googleId || "").trim().toLowerCase();
  const rows = {};
  for (let i = 1; i < ledgerData.length; i++) {
    const r = ledgerData[i];
    if (String(r[LEDGER.GOOGLE_ID]).trim().toLowerCase() !== who) continue;
    rows[String(r[LEDGER.CONFIG_ID]).trim() + "|" + String(r[LEDGER.FILE_ID]).trim()] = r;
  }
  const requests = talkRequests_(ss);
  const standing = talkStanding_(requests, who, currentTerm_(now));
  const mine = requests.filter(function (q) { return q.email === who; });
  const key = function (a) { return String(a.configId || "").trim() + "|" + String(a.fileId || "").trim(); };
  const candidates = assignments.filter(function (a) {
    const row = rows[key(a)];
    return row && a.statusClass === "NEEDS_ACTION" && talkMayQualify_(row);
  });
  if (!candidates.length && !mine.length) return;
  const revises = candidates.length ? talkReviseCounts_(ss, candidates.map(key)) : {};
  const nameOf = {};
  assignments.forEach(function (a) { nameOf[key(a)] = a.unitName; });
  assignments.forEach(function (a) {
    const row = rows[key(a)];
    if (!row) return;
    const here = mine.filter(function (q) { return q.configId + "|" + q.fileId === key(a); });
    if (here.some(function (q) { return q.status === TALK_OPEN; })) { a.talk = { state: "ON_LIST" }; return; }
    const attempt = Number(row[LEDGER.CHECK_COUNT]) || 0;
    if (here.some(function (q) { return q.status === TALK_TALKED && q.attempt === attempt; })) { a.talk = { state: "TALKED" }; return; }
    if (candidates.indexOf(a) === -1 || (revises[key(a)] || 0) < TALK_MIN_REVISES) return;
    if (standing.open) {
      a.talk = { state: "OPEN_ELSEWHERE", lesson: nameOf[standing.open.configId + "|" + standing.open.fileId] || "another assignment" };
    } else if (standing.used >= TALK_PER_TERM) {
      a.talk = { state: "USED_UP", cap: TALK_PER_TERM };
    } else {
      a.talk = { state: "ASK", reasons: Object.keys(TALK_REASONS).map(function (k) { return { key: k, label: TALK_REASONS[k] }; }) };
    }
  });
}

/** Student: asks to talk with the teacher about this work. Only the caller's own row. */
function requestTeacherTalk(fileId, configId, reason) {
  try {
    return _talkRequest_(String(Session.getActiveUser().getEmail() || "").trim(), fileId, configId, reason, new Date());
  } catch (e) {
    Logger.log("[S91] requestTeacherTalk failed: " + e.message);
    return { ok: false, error: "That didn't go through. Try again, or tell your teacher in class." };
  }
}

const TALK_REFUSALS = {
  NO_USER: "Sign in with your school account, then try again.",
  NOT_YOURS: "This isn't one of your assignments.",
  NOT_YET: "This opens after your second Revise on this work: read the feedback, revise, and submit again first.",
  TALKED: "You already talked with your teacher about this attempt.",
  OPEN_ELSEWHERE: "You're already on your teacher's list for another assignment. Talk with them about that one first.",
  USED_UP: "You've used your " + TALK_PER_TERM + " talk requests this marking period. Bring this up with your teacher in class.",
  REASON: "Choose why you want to talk about it.",
  BUSY: "Busy: try again in a moment.",
};

function _talkRefuse_(code) {
  return { ok: false, code: code, error: TALK_REFUSALS[code] };
}

function _talkRequest_(googleId, fileId, configId, reason, now) {
  if (!googleId) return _talkRefuse_("NO_USER");
  if (!Object.prototype.hasOwnProperty.call(TALK_REASONS, String(reason || ""))) return _talkRefuse_("REASON");
  const cfg = getConfig_();
  const file = String(fileId || "").trim(), config = String(configId || "").trim();
  const row = findOwnLedgerRow_(cfg, googleId, file, config); // 13
  if (!row) return _talkRefuse_("NOT_YOURS");
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return _talkRefuse_("BUSY");
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const requests = talkRequests_(ss);
    const term = currentTerm_(now);
    const standing = talkStanding_(requests, googleId, term);
    if (standing.open) {
      // A second tap on the same work changes nothing.
      if (standing.open.configId === config && standing.open.fileId === file) return { ok: true, already: true, talk: { state: "ON_LIST" } };
      return _talkRefuse_("OPEN_ELSEWHERE");
    }
    const attempt = Number(row[LEDGER.CHECK_COUNT]) || 0;
    const who = googleId.toLowerCase();
    if (requests.some(function (q) {
      return q.email === who && q.configId === config && q.fileId === file && q.status === TALK_TALKED && q.attempt === attempt;
    })) return _talkRefuse_("TALKED");
    if (!talkMayQualify_(row) || (talkReviseCounts_(ss, [config + "|" + file])[config + "|" + file] || 0) < TALK_MIN_REVISES) {
      return _talkRefuse_("NOT_YET");
    }
    if (standing.used >= TALK_PER_TERM) return _talkRefuse_("USED_UP");
    const sheet = ensureTab_(ss, TALK_REQUESTS_TAB, TALK_HEADERS);
    sheet.appendRow([Utilities.getUuid(), now, term, who, config, file, attempt, reason, TALK_OPEN, "", "", "",
      String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase()]);
    Logger.log("[S91] A talk request was made.");
    return { ok: true, talk: { state: "ON_LIST" } };
  } finally {
    lock.releaseLock();
  }
}

// The card's client half: its script (91c_TalkRequestCard.html, for the
// page's script block, beside 71b's) and its styles (beside 71b's). The file
// keeps its own <script> tags because HtmlService parses a template as HTML
// and refuses bare JS that builds markup ("Malformed HTML content"); they are
// taken off here, since the page's script block is already open.
function talkClientJs_() {
  const html = renderPageTemplate_("91c_TalkRequestCard", {}).trim();
  const open = "<script>", close = "</script>";
  if (!html.startsWith(open) || !html.endsWith(close)) throw new Error("91c must be one <script> block");
  return html.slice(open.length, html.length - close.length) + "\n";
}

const TALK_CLIENT_CSS = `
  /* Talk with my teacher (91b): a sign-up to talk in class, not a message. */
  .tk{margin-top:12px;padding:12px;border:1px solid #ECE8DD;border-radius:8px;background:#fbfaf6}
  .tk-h{font-size:14px;font-weight:600;margin-bottom:6px}
  .tk-p{font-size:14px;line-height:1.45;margin:0 0 8px}
  .tk-reasons{border:0;margin:0 0 8px;padding:0}
  .tk-reasons label{display:block;font-size:14px;line-height:1.4;padding:4px 0;min-height:24px}
  .tk-msg{font-size:13px;margin-top:8px;line-height:1.45}
  .tk-msg.err{color:#c5221f}
`;
