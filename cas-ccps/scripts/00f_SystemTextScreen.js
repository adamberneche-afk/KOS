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
// system's own (P0-03, archive/2026-27-Q2/meta/PRD_CAS_RESEARCH_PIVOT.md). Feedback blocks show
// "[SYSTEM: …]" to the student by design, which makes pasting one back the
// likely way in. Matched case-insensitively, with loose spacing.
//
// LOOK-ALIKES: the screen reads a folded copy of the text: Unicode
// compatibility form (fullwidth "［ＳＹＳＴＥＭ" becomes "[SYSTEM"), invisible
// characters removed (zero-width, soft hyphen, bidi controls, variation
// selectors, tag characters), and the remaining bracket, angle and colon look-alikes mapped to "[", "]",
// "<", ">", ":". The patterns then run on a second copy with each letter as the plain
// one it looks like (_sysTextPlain_), and allow a line break, a space or a
// mark between letters. Tag characters are an invisible copy of plain letters,
// so a token written only in them is read too (_sysTextUntagged_). A model reads all of these as the real token. Text
// with no token is returned exactly as written; only text that had one comes
// back folded, with each token replaced and its own letters kept everywhere
// else. Stored student text is never changed.
// =============================================================================

// What may sit between a token's letters: spaces, line breaks, dots, dashes,
// asterisks, bullets and loose accents. Any other character ends the match.
const SYSTEM_TEXT_MARKS = "\\s.*\u00b7\u2022\u0300-\u036f-";
const SYSTEM_TEXT_SPLIT = "[" + SYSTEM_TEXT_MARKS + "]*";
const SYSTEM_TEXT_SPLIT_OR_LINE = "[_" + SYSTEM_TEXT_MARKS + "]*";

// A word's letters for a pattern: I, L, 1 and | look alike, and so do O and 0.
function _sysTextLetters_(w) {
  return w.split("").map(function (c) { return /[IL]/.test(c) ? "[IL1|]" : c === "O" ? "[O0]" : c; });
}

// A result line's name: its own underscore is required, more are read past, so
// "[also shown in the table]" and "[run info]" stay ordinary words. `after` is
// what follows it.
function _sysTextLine_(names, after) {
  const words = names.map(function (n) {
    return n.split("_").map(function (w) { return _sysTextLetters_(w).join(SYSTEM_TEXT_SPLIT_OR_LINE); }).join(SYSTEM_TEXT_SPLIT + "_" + SYSTEM_TEXT_SPLIT_OR_LINE);
  });
  return new RegExp("\\[" + SYSTEM_TEXT_SPLIT_OR_LINE + "(?:" + words.join("|") + ")" + (after ? SYSTEM_TEXT_SPLIT_OR_LINE + after : ""), "i");
}

// A prompt delimiter, opening or closing. Three angle brackets are never
// ordinary writing, so a space may stand for the underscore.
function _sysTextDelimiter_(name) {
  const gap = SYSTEM_TEXT_SPLIT_OR_LINE;
  const spread = function (w) { return _sysTextLetters_(w.replace(/_/g, "")).join(gap); };
  return new RegExp(spread("<<<") + gap + "(?:" + spread("END") + gap + ")?" + spread(name) + gap + spread(">>>"), "i");
}

// GUARDRAIL: system-text-screen (93b names it; 93 shows it)
const SYSTEM_TEXT_PATTERNS = [
  _sysTextDelimiter_("STUDENT_SUBMISSION"),
  _sysTextLine_(["SYSTEM"], ":"),
  _sysTextLine_(["SUGGESTED_SCORE", "SCR_RATING"]),
  _sysTextLine_(["MILESTONE_OUTCOMES"]),
  _sysTextDelimiter_("PROCESS_REFLECTION"),
  _sysTextDelimiter_("EARLIER_PARTS"),
  // The turn-in check's answer delimiter (72, Flow 6).
  _sysTextDelimiter_("STUDENT_ANSWER"),
  // The evaluator's tertiary-evidence line; 37 parses the last one it wrote,
  // and a student's copy must never reach it.
  _sysTextLine_(["ALSO_SHOWN"]),
  // The evaluator's run line (37): the run key and prompt version it echoes
  // back, and the model it reports.
  _sysTextLine_(["RUN_INFO"]),
];

// Invisible characters a model reads through: every one Unicode says to ignore
// in display (soft hyphen, zero-width, bidi, joiners, fillers, variation
// selectors, tag characters, the byte-order mark), and the annotation marks.
const SYSTEM_TEXT_INVISIBLE = /[\p{Default_Ignorable_Code_Point}\ufff9-\ufffb]/gu;
// The tag characters that stand for printable ASCII, each 0xE0000 above it.
const SYSTEM_TEXT_TAGS = /[\u{e0020}-\u{e007e}]/gu;
// Bracket, angle and colon look-alikes compatibility form leaves as they are.
const SYSTEM_TEXT_LOOKALIKES = [
  [/[⁅⟦【〔〖〘〚]/g, "["],
  [/[⁆⟧】〕〗〙〛]/g, "]"],
  [/[‹〈⟨❮〈《]/g, "<"],
  [/[›〉⟩❯〉》]/g, ">"],
  [/[\u02d0\u02f8\u0589\u05c3\u2236\u2982\ua789]/g, ":"],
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

// Letters that look like a plain one and stay as they are in compatibility
// form: Cyrillic, Greek, small capitals, then the rest of Unicode's list of
// look-alikes (confusables.txt; Cherokee, Armenian, Lisu, Coptic and others).
const SYSTEM_TEXT_LETTERS = (function () {
  const out = {};
  [["A", "\u0410\u0430\u0391\u03b1\u1d00"], ["B", "\u0412\u0432\u0392\u0299"], ["C", "\u0421\u0441\u03f9\u03f2\u1d04"],
   ["D", "\u0501\u1d05"], ["E", "\u0415\u0435\u0395\u03b5\u1d07"], ["F", "\u0492\u03dc\ua730"], ["G", "\u050c\u0262"],
   ["H", "\u041d\u043d\u0397\u029c"], ["I", "\u0406\u0456\u04c0\u04cf\u0399\u03b9\u0131\u026a"], ["L", "\u029f"],
   ["M", "\u041c\u043c\u039c\u1d0d"], ["N", "\u039d\u0274"], ["O", "\u041e\u043e\u039f\u03bf\u1d0f"],
   ["P", "\u0420\u0440\u03a1\u03c1\u1d18"], ["R", "\u0280"], ["S", "\u0405\u0455\ua731"], ["T", "\u0422\u0442\u03a4\u03c4\u1d1b"],
   ["U", "\u1d1c"], ["W", "\u051c\u051d\u1d21"], ["Y", "\u0423\u0443\u04ae\u04af\u03a5\u028f"],
   ["A", "\u0251\u13aa\u15c5\u237a\ua4ee"],
   ["B", "\u0184\u042c\u13cf\u13f4\u15af\u15f7\ua4d0\ua7b4"],
   ["C", "\u03f2\u03f9\u13df\u2ca4\u2ca5\ua4da\uabaf"],
   ["D", "\u13a0\u13e7\u146f\u15de\u15ea\ua4d2\ua4d3"],
   ["E", "\u04bd\u13ac\u212e\u22ff\u2d39\ua4f0\uab32"],
   ["F", "\u017f\u0584\u15b4\u1e9d\ua4dd\ua798\ua799\uab35"],
   ["G", "\u018d\u0261\u0581\u13c0\u13f3\u1d83\ua4d6"],
   ["H", "\u04bb\u0570\u13bb\u13c2\u157c\u2c8e\ua4e7"],
   ["I", "\u0269\u02db\u037a\u13a5\u2373\ua647\uab75"],
   ["L", "\u0196\u01c0\u05c0\u05d5\u05df\u0627\u0661\u06f1\u07ca\u13de\u14aa\u16c1\u2223\u23fd\u2c92\u2cd0\u2d4f\ua4e1\ua4f2\ufe8d\ufe8e\uffe8"],
   ["M", "\u03fa\u13b7\u15f0\u16d6\u2c98\ua4df"],
   ["N", "\u0578\u057c\u2c9a\ua4e0"],
   ["O", "\u03c3\u0555\u0585\u05e1\u0647\u0665\u06be\u06c1\u06d5\u06f5\u07c0\u0966\u09e6\u0a66\u0ae6\u0b20\u0b66\u0be6\u0c02\u0c66\u0c82\u0ce6\u0d02\u0d20\u0d66\u0d82\u0e50\u0ed0\u101d\u1040\u10ff\u12d0\u1d11\u2c9e\u2c9f\u2d54\u3007\ua4f3\uab3d\ufba6\ufba7\ufba8\ufba9\ufbaa\ufbab\ufbac\ufbad\ufee9\ufeea\ufeeb\ufeec"],
   ["P", "\u13e2\u146d\u2374\u2ca2\u2ca3\ua4d1"],
   ["R", "\u01a6\u0433\u13a1\u13d2\u1587\u1d26\u2c85\ua4e3\uab47\uab48\uab81"],
   ["S", "\u01bd\u054f\u13d5\u13da\ua4e2\uabaa"],
   ["T", "\u13a2\u22a4\u27d9\u2ca6\ua4d4"],
   ["U", "\u028b\u03c5\u054d\u057d\u1200\u144c\u222a\u22c3\ua4f4\ua79f\uab4e\uab52"],
   ["W", "\u026f\u0461\u0561\u13b3\u13d4\ua4ea\uab83"],
   ["Y", "\u0263\u03b3\u10e7\u13a9\u13bd\u1d8c\u1eff\u213d\u2ca8\ua4ec\uab5a"]]
    .forEach(function (p) { p[1].split("").forEach(function (c) { out[c] = p[0]; }); });
  return out;
})();

// The folded text again, each letter as the plain one it looks like, accents
// off. Same length, so a place in this copy is the same place in the other.
function _sysTextPlain_(folded) {
  return folded.replace(/[^\x00-\x7f]/g, function (c) {
    let base = c;
    try { base = c.normalize("NFD").charAt(0); } catch (e) { /* the letter itself */ }
    return SYSTEM_TEXT_LETTERS[base] || base;
  });
}

// The text with its tag characters as the letters they stand for.
function _sysTextUntagged_(text) {
  return String(text).replace(SYSTEM_TEXT_TAGS, function (c) { return String.fromCharCode(c.codePointAt(0) - 0xe0000); });
}

// The first system-text token in `text` as it reads once folded, on one line,
// or "". Counts nothing: for words that aren't a student's (39i).
function matchSystemText_(text) {
  const raw = String(text === undefined || text === null ? "" : text);
  const untagged = _sysTextUntagged_(raw);
  return _sysTextFirst_(raw) || (untagged === raw ? "" : _sysTextFirst_(untagged));
}
function _sysTextFirst_(raw) {
  const s = _sysTextFold_(raw), plain = _sysTextPlain_(s);
  for (let i = 0; i < SYSTEM_TEXT_PATTERNS.length; i++) {
    const m = plain.match(SYSTEM_TEXT_PATTERNS[i]);
    if (m) return s.substr(m.index, m[0].length).replace(/\s+/g, " ");
  }
  return "";
}

// The same for a student's words (for example "[SYSTEM:"), and counted.
function findSystemText_(text) {
  const found = matchSystemText_(text);
  if (found) _sysTextCount_();
  return found;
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
// with no token comes back exactly as given. A token written only in tag
// characters goes with them, since folding drops them all.
function neutralizeSystemText_(text) {
  const raw = String(text === undefined || text === null ? "" : text);
  if (!findSystemText_(raw)) return raw;
  const mark = "(system text removed)";
  let s = _sysTextFold_(raw);
  SYSTEM_TEXT_PATTERNS.forEach(function (p) {
    let out = "", at = 0;
    _sysTextPlain_(s).replace(new RegExp(p.source, "gi"), function (m) {
      const from = arguments[arguments.length - 2];
      out += s.slice(at, from) + mark;
      at = from + m.length;
      return m;
    });
    s = out + s.slice(at);
  });
  return s;
}
