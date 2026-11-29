// =============================================================================
// FILE: 60b_FamilyMailFold.js
// BOUND TO: Family Mail Sentinel (cas-ccps:family-sentinel)
// TRIGGERS: none.
//
// PURPOSE: The sentinel's helpers: accent folding, its Spanish safety terms, who counts as a student sender, and the contacts the teacher logged.
//
// 60's matchers compare lower-case a-z words. Without folding, an accented
// letter was dropped: "José Peña" read as "jos", "pe", "a", so the redactor
// and the leak check missed "Jose" (or "José") in a message, and "Inés" or
// "Noé" left only short words that are never redacted. Every comparison in
// 60 folds both sides with _fmsFold_: the roster's names, the sender's, the
// message's words, the keyword lists.
//
// DATA: the terms are fixed words; _fmsContactsLogged_ reads the Ledger's
// FamilyContactLog and keeps only a hash of each student's account and a time.
// =============================================================================

// Letters that don't decompose into a base letter and a mark.
const FMS_FOLD_SPECIAL = { "ß": "ss", "ø": "o", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

// Lower case, accents removed: "José Peña" → "jose pena", "Øyvind" → "oyvind".
function _fmsFold_(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[ßøæœłđðþı]/g, function (c) { return FMS_FOLD_SPECIAL[c]; });
}

// Spanish safety terms, stored folded (60's _fmsHasAny_ folds the text the
// same way), so "dañarme" in a message matches "danarme" here. Checked with
// FMS_SAFETY_TERMS on the raw text, before redaction and before Gemini.
const FMS_SAFETY_TERMS_ES = [
  "suicidio", "suicida", "suicidarme", "matarme", "quiero morir", "me quiero morir",
  "quitarme la vida", "hacerme dano", "danarme", "autolesion", "cortarme",
  "abuso", "abusado", "abusada", "abusan de", "me pega", "le pega", "nos pega",
  "no esta seguro", "no esta segura", "no estoy seguro", "no estoy segura",
  "amenazado", "amenazada", "lo amenazan", "la amenazan", "un arma", "una pistola",
  "un cuchillo", "acoso", "acosado", "acosada", "lo molestan", "la molestan",
  "sobredosis", "se escapo", "huyo de casa",
];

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
