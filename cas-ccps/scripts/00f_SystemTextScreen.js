// =============================================================================
// FILE: 00f_SystemTextScreen.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger), Teacher Dashboard
//           (cas-ccps:teacher-dashboard), Student Dashboard
//           (cas-ccps:student-dashboard): each project that screens a student's words.
// TRIGGERS: none.
//
// PURPOSE: The screen that keeps system text (a feedback stamp, a prompt delimiter) out of a student's words before they reach a model.
//
// WHY: Studio's Flow 2 pastes the doc's response zone straight into its
// prompt with no escaping step (15b's security note), so a pasted feedback
// stamp or a submission delimiter would reach Gemini as if it were the
// system's own (P0-03, meta/PRD_CAS_RESEARCH_PIVOT.md). Feedback blocks show
// "[SYSTEM: …]" to the student by design, which makes pasting one back the
// likely way in. Matched case-insensitively, with loose spacing.
//
// LOOK-ALIKES: the screen reads a folded copy of the text: Unicode
// compatibility form (fullwidth "［ＳＹＳＴＥＭ" becomes "[SYSTEM"), invisible
// characters removed (zero-width, soft hyphen, bidi controls, word joiner),
// and the remaining bracket and angle look-alikes mapped to "[", "]", "<",
// ">". A model reads all of these as the real token, and the plain patterns
// missed 13 of 18 such spellings (SPRINTS_2027-01, 5.11). Text with no
// token is returned exactly as written; only text that had one comes back
// folded, with each token replaced. Stored student text is never changed.
// =============================================================================

// GUARDRAIL: system-text-screen (93b names it; 93 shows it)
const SYSTEM_TEXT_PATTERNS = [
  /<<<\s*(END_)?STUDENT_SUBMISSION\s*>>>/i,
  /\[\s*SYSTEM\s*:/i,
  /\[\s*(SUGGESTED_SCORE|SCR_RATING)/i,
  /\[\s*MILESTONE_OUTCOMES/i,
  /<<<\s*(END_)?PROCESS_REFLECTION\s*>>>/i,
  /<<<\s*(END_)?EARLIER_PARTS\s*>>>/i,
  // The turn-in check's answer delimiter (72, Flow 6, 2026-11-08).
  /<<<\s*(END_)?STUDENT_ANSWER\s*>>>/i,
  // The evaluator's tertiary-evidence line (#216); 37 parses the last one
  // it wrote, and a student's copy must never reach it (Docket IV).
  /\[\s*ALSO_SHOWN/i,
  // The evaluator's run line (37, 2026-11-16): the run key and prompt
  // version it echoes back, and the model it reports.
  /\[\s*RUN_INFO/i,
];

// Invisible characters a model reads through: soft hyphen, zero-width
// space/joiners/marks, bidi embeddings and isolates, word joiner and the
// invisible operators, the byte-order mark.
const SYSTEM_TEXT_INVISIBLE = /[­᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
// Bracket and angle look-alikes compatibility form leaves as they are.
const SYSTEM_TEXT_LOOKALIKES = [
  [/[⁅⟦【〔〖〘〚]/g, "["],
  [/[⁆⟧】〕〗〙〛]/g, "]"],
  [/[‹〈⟨❮〈《]/g, "<"],
  [/[›〉⟩❯〉》]/g, ">"],
];

// The copy the screen reads. normalize() is part of Apps Script's V8; if it
// ever throws, the rest of the folding still runs.
function _sysTextFold_(text) {
  let s = String(text === undefined || text === null ? "" : text);
  try { s = s.normalize("NFKC"); } catch (e) { /* the invisible and look-alike steps still apply */ }
  s = s.replace(SYSTEM_TEXT_INVISIBLE, "");
  SYSTEM_TEXT_LOOKALIKES.forEach(function (m) { s = s.replace(m[0], m[1]); });
  return s;
}

// The first system-text token in `text` (for example "[SYSTEM:"), as it
// reads once folded, or "".
function findSystemText_(text) {
  const s = _sysTextFold_(text);
  for (let i = 0; i < SYSTEM_TEXT_PATTERNS.length; i++) {
    const m = s.match(SYSTEM_TEXT_PATTERNS[i]);
    if (m) {
      _sysTextCount_();
      return m[0];
    }
  }
  return "";
}

// COUNTS: each find adds one row to the Ledger's GuardrailScreen tab, the
// time and nothing else (no student, no text, no token); 93c totals them per
// day. All three projects run as the deployer, who can write the Ledger. A
// write that fails never stops the screen.
const GR_SCREEN_TAB = "GuardrailScreen";
function _sysTextCount_() {
  try {
    const id = getConfig_().ledgerSsId;
    if (!id) return;
    const ss = SpreadsheetApp.openById(id);
    let tab = ss.getSheetByName(GR_SCREEN_TAB);
    if (!tab) {
      tab = ss.insertSheet(GR_SCREEN_TAB);
      tab.appendRow(["When"]);
    }
    tab.appendRow([new Date()]);
  } catch (e) {
    console.error("[Screen] not counted: " + e.message);
  }
}

// The same text with every system-text token replaced, for a student's
// words that reach a model prompt after the submit-time check has run: a
// warm-up answer (Flow 4), an earlier part re-read from a doc the student
// can still edit (Flow 2). Checking only at submit left those paths open
// (KOS Audit Docket IV, 2026-10-31). Words around a token are kept; text
// with no token comes back exactly as given.
function neutralizeSystemText_(text) {
  const raw = String(text === undefined || text === null ? "" : text);
  if (!findSystemText_(raw)) return raw;
  let s = _sysTextFold_(raw);
  for (let i = 0; i < SYSTEM_TEXT_PATTERNS.length; i++) {
    s = s.replace(new RegExp(SYSTEM_TEXT_PATTERNS[i].source, "gi"), "(system text removed)");
  }
  return s;
}
