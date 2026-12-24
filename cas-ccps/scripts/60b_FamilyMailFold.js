// =============================================================================
// FILE: 60b_FamilyMailFold.js
// BOUND TO: Family Mail Sentinel (cas-ccps:family-sentinel)
// TRIGGERS: none.
//
// PURPOSE: The sentinel's helpers: what a safety match means for a message, who counts as a student sender, and the contacts the teacher logged.
//
// The words themselves, the accent folding (_fmsFold_) and the matching are
// 00s_SafetyWords.js, which the check on student writing (96b) also uses.
//
// DATA: _fmsContactsLogged_ reads the Ledger's
// FamilyContactLog and keeps only a hash of each student's account and a time.
// =============================================================================

// A tripped message's log note. FMS_QUOTED_NOTE when every match is in the
// history quoted under a reply ("> " lines, or a "Re:" subject): in a thread
// already alerted, 60d doesn't alert the same words twice. Quoting without
// "> " (Outlook) reads as the sender's own words, so it alerts again.
const FMS_TRIPWIRE_NOTE = "safety tripwire";
const FMS_QUOTED_NOTE = "safety words only in quoted text";
function _fmsTripwireNote_(msg) {
  const own = String(msg.body || "").split("\n").filter(function (l) { return !/^\s*>/.test(l); }).join("\n");
  const subject = /^\s*re\s*:/i.test(msg.subject || "") ? "" : msg.subject;
  return _fmsSafetyTripwire_(subject + "\n" + own) ? FMS_TRIPWIRE_NOTE : FMS_QUOTED_NOTE;
}

// ── Crisis words from a sender the sentinel doesn't recognize ───────────────
// A parent whose address isn't listed and who names no one, or a colleague
// who writes "one of your students". Not family mail by 60's rules, so
// without this it would pass unread. Its row says "unlisted"; the message
// never goes to Gemini. Newsletters and lists (isBulk) are skipped, Canvas's
// notices are not. In a thread already flagged this way, any safety word counts.
const FMS_UNLISTED = "unlisted";
function _fmsUnlistedCrisis_(msg, prior, operator) {
  const from = msg.fromEmail;
  if (!from || from === operator || _fmsIsSystemSender_(from)) return false;
  const text = msg.subject + "\n" + msg.body;
  if (prior) return _fmsSafetyTripwire_(text);
  if (msg.isBulk && !_fmsIsCanvasSender_(from)) return false;
  return _fmsMatches_(text, FMS_CRISIS_PATTERNS);
}

function _fmsUnlistedRow_(msg) {
  const row = _fmsBlankLogRow_();
  row[FMS_LOG.MESSAGE_ID] = msg.id;
  row[FMS_LOG.THREAD_ID] = msg.threadId;
  row[FMS_LOG.RECEIVED_AT] = new Date(msg.receivedAt);
  row[FMS_LOG.SOURCE] = FMS_UNLISTED;
  row[FMS_LOG.FAMILY_KEY] = _fmsFamilyKey_(msg.fromEmail);
  row[FMS_LOG.STATUS] = FMS_STATUS.UNCLASSIFIED;
  row[FMS_LOG.SAFETY] = true;
  row[FMS_LOG.SENSITIVE] = true;
  row[FMS_LOG.NOTE] = _fmsTripwireNote_(msg) + "; sender not recognized, not sent to Gemini";
  return row;
}

function _fmsIsCanvasSender_(from) {
  return _fmsEndsWith_(from, "." + FMS_CANVAS_DOMAIN) || _fmsEndsWith_(from, "@" + FMS_CANVAS_DOMAIN);
}


// Whether mail is from a student: a student account (STUDENT_ID_PATTERN at
// STUDENT_EMAIL_DOMAIN, "1234567@ccpsnet.net"), or the student mail domain
// when one is set (STUDENT_MAIL_DOMAIN). Checked before the staff domain,
// which a student account shares.
function _fmsIsStudentSender_(from) {
  const p = schoolProfile_();
  const f = String(from || "").trim().toLowerCase();
  const at = f.lastIndexOf("@");
  if (at < 1) return false;
  const domain = f.slice(at + 1);
  if (p.studentMailDomain && domain === p.studentMailDomain) return true;
  return domain === p.studentEmailDomain && new RegExp("^(?:" + p.studentIdPattern + ")$").test(f.slice(0, at));
}

// How far back a thread waiting on the teacher stays listed (the operator,
// 2026-11-28): the same 30 days FamilyMailLog keeps. The week's counts
// (repeat contact, replies, filed) stay on FMS_SIGNAL_DAYS.
const FMS_WAITING_DAYS = 30;

// The latest contact the teacher logged with each family, from the Central
// Ledger's FamilyContactLog (the Teacher Dashboard's 83, read by header: 83
// is in another project). { familyKey: loggedAtMs }, keyed like the log's
// FAMILY_KEY (_fmsFamilyKey_ of the student's account). Only the teacher's
// own rows (the sentinel runs as the teacher). {} when there is no tab.
function _fmsContactsLogged_(teacher) {
  const out = {};
  try {
    const cfg = getConfig_();
    const sheet = cfg.ledgerSsId && SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName("FamilyContactLog");
    if (!sheet || sheet.getLastRow() < 2) return out;
    const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const si = head.indexOf("StudentEmail"), li = head.indexOf("LoggedAt"), ti = head.indexOf("TeacherEmail");
    if (si === -1 || li === -1 || ti === -1) return out;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues().forEach(function (r) {
      const email = String(r[si] || "").trim().toLowerCase();
      const at = new Date(r[li]).getTime();
      if (!email || isNaN(at) || String(r[ti] || "").trim().toLowerCase() !== teacher) return;
      const k = _fmsFamilyKey_(email);
      if (!(out[k] >= at)) out[k] = at;
    });
  } catch (e) {
    Logger.log("[S60] FamilyContactLog not read: " + e.message);
  }
  return out;
}
