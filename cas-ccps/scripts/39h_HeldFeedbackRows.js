// =============================================================================
// FILE: 39h_HeldFeedbackRows.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger) AND the
//   Teacher Dashboard (cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: Flow 2's held results (sprint 7.2, 39g) as both projects read and
// release them: which FlowInput rows are HELD, and the release itself. The
// Ledger's editor functions (39g) pass FlowInput's column positions; the
// Teacher Dashboard (39i), which doesn't load 37, passes the columns it
// found by header name. A released row is posted by the Ledger's next
// harvest (37); a held row whose student has submitted again since is
// marked SUPERSEDED, never delivered over the newer one.
//
// Also a result's two halves: the words a student reads, and the lines the
// harvest reads (the stamp, the rating, the outcomes). The teacher can change
// the words of a held result (39i) and never sees or touches the lines, so an
// edit can't break the result. 37 cleans a comment with the same function.
//
// DATA BOUNDARY: reads FlowInput and writes its status cell, and FirstAnswer
// with what was released (39i writes a teacher's change); logs row numbers and counts, no student name, email or
// text.
// =============================================================================

const FI_HELD = "HELD";

// Why a result waits, when it is 37c's quote check: a first line in the held
// row's GeminiFullOutput naming the quotes it couldn't find in the work. The
// panel shows them; the harvest and the words a teacher edits leave it out.
const FI_QUOTES_NOTE_RE = /^\[QUOTES_NOT_FOUND: (\[.*\])\]\n?/;

function withHeldQuotes_(output, quotes) { return "[QUOTES_NOT_FOUND: " + JSON.stringify(quotes) + "]\n" + output; }
function withoutHeldQuotes_(output) { return String(output || "").replace(FI_QUOTES_NOTE_RE, ""); }

function heldQuotes_(output) {
  const m = FI_QUOTES_NOTE_RE.exec(String(output || ""));
  try { return m ? JSON.parse(m[1]).map(String) : []; } catch (e) { return []; }
}

const FI_RELEASED = "RELEASED"; // released by the teacher: the next harvest delivers it, held or not
const FI_SUPERSEDED = "SUPERSEDED";
const FI_RELEASED_MARK = "[RELEASED]\n"; // what the teacher released, in FirstAnswer

// The held rows of FlowInput's values (header row first): [{ rowNum,
// configId, fileId, superseded }], oldest first. col: { file, config,
// status }, 0-based. superseded: the same student file and assignment has a
// later FlowInput row.
function heldRowsIn_(data, col) {
  const out = [];
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][col.status]).trim() !== FI_HELD) continue;
    const file = String(data[i][col.file]).trim(), config = String(data[i][col.config]).trim();
    let superseded = false;
    for (let j = i + 1; j < data.length && !superseded; j++) {
      superseded = String(data[j][col.file]).trim() === file && String(data[j][col.config]).trim() === config;
    }
    out.push({ rowNum: i + 1, configId: config, fileId: file, superseded: superseded });
  }
  return out;
}

// Whether row i of the same values (0-based, header 0) has newer work after it:
// a later row for the same student file and assignment that didn't fail.
function heldNewerWork_(data, i, col) {
  const at = function (r, c) { return String(r[c]).trim(); };
  return data.slice(i + 1).some(function (r) {
    return at(r, col.file) === at(data[i], col.file) && at(r, col.config) === at(data[i], col.config) && at(r, col.status).indexOf("ERROR_") !== 0;
  });
}

// Releases held rows (every one, or the listed row numbers): { released,
// superseded }. A superseded row is marked SUPERSEDED, never delivered: the
// student's later submission gets its own feedback.
function releaseHeldIn_(fiSheet, col, rowNums) {
  const only = Array.isArray(rowNums) && rowNums.length ? rowNums.map(Number) : null;
  const out = { released: 0, superseded: 0 };
  const data = fiSheet.getDataRange().getValues();
  const first = data[0].indexOf("FirstAnswer"), output = data[0].indexOf("GeminiFullOutput");
  heldRowsIn_(data, col).forEach(function (h) {
    if (only && only.indexOf(h.rowNum) === -1) return;
    // Asked again after this answer (37c): the second can still land in the row, over what is released here.
    if (!h.superseded && first !== -1 && output !== -1 && data[h.rowNum - 1][first]) {
      fiSheet.getRange(h.rowNum, first + 1).setValue(FI_RELEASED_MARK + data[h.rowNum - 1][output]);
    }
    fiSheet.getRange(h.rowNum, col.status + 1).setValue(h.superseded ? FI_SUPERSEDED : FI_RELEASED);
    out[h.superseded ? "superseded" : "released"]++;
  });
  Logger.log("[Held] Released " + out.released + " (posted at the next harvest); superseded " + out.superseded + ".");
  return out;
}

// A student is never told a mark: the report without its [SCR_RATING: …] (or
// older [SUGGESTED_SCORE: …]) line, the explanation the model may copy after it
// or under it from the prompt's scale, and that section's heading. The harvest
// reads the rating from Flow 2's own output (37b) before this. Both the comment
// and the feedback inside a doc go through it (37's _fiStripMilestoneOutcomesLine_).
const FI_RATING_RE = /(?:(?<![ \t])[ \t]+)?(?:(?<![*_`])[*_`]+)?\[\s*(?:SCR[_ ]RATING|SUGGESTED[_ ]SCORE)\s*:[^\]\n]*\]?[*_`]*/gi;
const FI_RATING_HEADING_RE = /^[\s*_#`•-]*(?:\d+[a-z]?\.\s*)?[*_]*(?:SCR[_ ]RATING|SUGGESTED[_ ]SCORE)\b/i;
// One sentence of the scale (15b): "Limited supervision.", "Fully meets the Definition of Done …".
const FI_SCALE_SENTENCE_RE = /^[\s*_.,:;=(–—→•-]*(?:(?:without|limited|with)\s+supervision(?=\s*(?:[^\w\s]|$))|(?:fully\s+)?(?:meets|exceeds)\s+the\s+(?:Definition\s+of\s+Done|goal)|demonstrates\s+clear\s+mastery\s+beyond)\b[^.!?)\n]*[.!?)]*[*_]*/i;

// A line made only of the scale's words: the end of one of those sentences.
const FI_SCALE_WORDS_RE = /^(?:[\s,–—-]*\b(?:without|limited|with|supervision|exceeds|fully|meets|the|definition|of|done|demonstrates|shows|clear|mastery|beyond|minimum|requirements|good|quality|throughout|at|a|basic|level|goal)\b)+\s*(?:[.!?]+\s*|$)/i;

// `text`, which follows the rating, without the sentences that explain it.
// middle: the line before stopped inside one, so the rest of it is the scale's words.
function _fiPastScale_(text, middle) {
  let rest = middle ? text.replace(FI_SCALE_WORDS_RE, "") : text;
  while (FI_SCALE_SENTENCE_RE.test(rest)) rest = rest.replace(FI_SCALE_SENTENCE_RE, "");
  return rest;
}

function _fiWithoutRating_(report) {
  let under = false, middle = false; // the last line kept or cut was the rating; its explanation goes on
  const blank = function (l) { return !/[^\s*_`•-]/.test(l); };
  const stopped = function (l) { return blank(l) || /[.!?)][*_`"”\s]*$/.test(l); };
  return String(report || "").split("\n").map(function (l) {
    const at = l.search(FI_RATING_RE);
    if (at === -1) {
      if (FI_RATING_HEADING_RE.test(l)) { under = true; middle = false; return null; }
      if (!under || !l.trim()) { middle = false; return l; }
      const rest = _fiPastScale_(l, middle);
      if (rest === l) { under = middle = false; return l; }
      if (blank(rest)) { middle = !stopped(l); return null; }
      under = middle = false;
      return rest.trim();
    }
    under = true;
    // The rating, then its explanation: all that follows a dash, colon or arrow, else what reads as the scale.
    let tail = "";
    const cut = l.replace(FI_RATING_RE, "\u0001").replace(/\u0001([^\u0001\[]*)/g, function (_, after) {
      const t = /^[ \t]*(?:--?|[–—:=→])/.test(after) ? "" : _fiPastScale_(after, false);
      if (t !== after) tail = after;
      return t;
    });
    middle = tail !== "" && !stopped(tail);
    return FI_RATING_HEADING_RE.test(cut) || blank(cut) ? null : cut;
  }).filter(function (l) { return l !== null; }).join("\n");
}

// The report as a student reads it in a comment: the result line above it
// already says Passed or Revise, and the Ledger keeps the stamp, so the comment
// also drops the [SYSTEM: …] line, the headings of the machine sections
// ("4. COMPLIANCE STAMP", "5b. ALSO-SHOWN LINE"…), and the numbers on the
// section headings, which the model often gets wrong ("1. REQUIRED REVISIONS"
// after "2."). Feedback written into the doc keeps the stamp: 03 and 23 read it.
const FI_COMMENT_SECTIONS_RE = /^(\s*)\d+[a-z]?\.\s*(OVERALL ASSESSMENT|COMPETENCY BREAKDOWN|MILESTONE BREAKDOWN|REQUIRED REVISIONS|YOUR PROCESS|ALSO SHOWN)\b/i;
const FI_MACHINE_HEADING_RE = /^\s*(\d+[a-z]?\.\s*)?(COMPLIANCE STAMP|ALSO-SHOWN LINE|RUN LINE|MACHINE-READABLE OUTCOME LINE)\s*:?\s*$/i;
const FI_MACHINE_LINE_RE = /^\s*\[SYSTEM\s*:[^\]]*\]\s*$/i;

function _fiCleanCommentReport_(report) {
  return _fiWithoutRating_(report).split("\n")
    .filter(function (l) { return !FI_MACHINE_LINE_RE.test(l) && !FI_MACHINE_HEADING_RE.test(l); })
    .map(function (l) { return l.replace(FI_COMMENT_SECTIONS_RE, "$1$2"); })
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// A Passed result's revisions are optional: "REQUIRED REVISIONS" told a student
// who passed that they had to change something. On a pass the heading reads "TO
// MAKE IT STRONGER (optional)", with or without its section number, in the doc,
// in the comment and in the teacher's box. A Revise result keeps its heading.
// Flow 2's stored output (and 39b's reading of it) is unchanged.
const FI_REQUIRED_REVISIONS_RE = /^(\s*(?:\d+[a-z]?\.\s*)?)REQUIRED REVISIONS\b:?/gim;

function _fiPassedRevisionsHeading_(report, complianceStatus) {
  if (complianceStatus !== "APPROVED") return report;
  return String(report || "").replace(FI_REQUIRED_REVISIONS_RE, "$1TO MAKE IT STRONGER (optional)");
}

// The lines the harvest reads, wherever the model put them.
const FI_MACHINE_LINES_RE = /\[\s*(?:MILESTONE_OUTCOMES\s*:\s*\{[\s\S]*?\}\s*|ALSO_SHOWN\s*:\s*\[[^\]]*\]\s*|RUN_INFO\s*:\s*\{[^\n]*?\}\s*|(?:SYSTEM|SCR_RATING|SUGGESTED_SCORE)\s*:[^\]]*)\]/gi;

// A result's two halves: { words, lines }. words is what the student reads;
// lines are the harvest's, as they came and in their order.
function resultHalves_(text) {
  const raw = withoutHeldQuotes_(text).replace(/\r\n?/g, "\n");
  return {
    // The rating first, while its explanation still follows it: the words go back without the lines.
    words: _fiCleanCommentReport_(_fiWithoutRating_(raw).replace(FI_MACHINE_LINES_RE, "")),
    lines: (raw.match(FI_MACHINE_LINES_RE) || []).join("\n"),
  };
}
