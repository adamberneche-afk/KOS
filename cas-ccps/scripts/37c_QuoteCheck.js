// =============================================================================
// FILE: 37c_QuoteCheck.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37's harvest calls it, before a result is delivered).
//
// PURPOSE: The quote check: whether the words Flow 2's feedback quotes as the student's are in the student's work, before the student gets it.
//
// GUARDRAIL: quote-check (93b names it; 93 shows it)
// WHAT IT DOES. Each quote in double quotation marks that the feedback credits
// to the student ("you wrote …", "your slogan … is strong") is looked for in
// the work Flow 2 read, then in the prompt it was given (the assignment, the
// reflection and earlier parts). One it can't find sets the feedback aside:
// the AI is asked once more (37's re-arm). If that answer has one too, it
// waits for the teacher as held feedback (39g), with the quotes listed
// (39h's note, 39j's panel). If the second can't be used or doesn't come, the
// first waits instead, so feedback is never lost. Only the teacher releases it.
//
// WHAT COUNTS AS FOUND. Words are compared, not marks: case, punctuation and
// quote style don't matter, a near spelling matches (the AI often fixes a
// typo), and QC_MATCH of the words must be there in order, with every number.
// A quote cut with "…" or [brackets] is checked piece by piece.
//
// WHAT IT LEAVES ALONE. Quotes under QC_MIN_WORDS words (a term, a title),
// words the feedback suggests ("try …", "you could say …") and any quote not
// tied to the student. So it misses some; what it stops is worth reading.
// It says nothing about whether the feedback is right, or about a paraphrase.
//
// A doc that can't be read stops nothing: the feedback goes as it did before.
// QUOTE_CHECK = "off" (a _CONFIG row or a Script Property) turns it off.
//
// DATA BOUNDARY: reads the student's response in memory to compare it, and
// keeps none of it. What is stored is the AI's own quote, in the row's
// GeminiFullOutput cell, which already has it, or its FirstAnswer cell while
// the AI is asked again. The log and the daily tally
// hold counts only.
// =============================================================================

const QC_MIN_WORDS = 4;
const QC_MATCH = 0.75;
const QC_MAX_LISTED = 5;
const QC_TALLY_PROP = "QUOTE_CHECK_COUNTS"; // { "yyyy-MM-dd": n }: feedback set aside, the last 10 days

function quoteCheckOn_() {
  let v = "";
  try { v = _resolveConfigValues_().values.QUOTE_CHECK; } catch (e) { v = ""; }
  return String(v === undefined || v === null ? "" : v).trim().toLowerCase() !== "off";
}

// The quotes credited to the student that are in neither the work nor the
// prompt, as the feedback has them; any at all are counted once for today.
// [] when all are found, the check is off, or the work can't be read.
function unfoundQuotes_(output, promptText, docId, now) {
  try {
    if (!quoteCheckOn_()) return [];
    const prompt = _qcWords_(promptText);
    const left = creditedQuotes_(resultHalves_(output).words).filter(function (q) { return !_qcFound_(q, prompt); });
    if (!left.length) return [];
    const work = _qcWords_(responseTextOf_(docId));
    const unfound = left.filter(function (q) { return !_qcFound_(q, work); }).slice(0, QC_MAX_LISTED);
    if (unfound.length) _qcCount_(now);
    return unfound;
  } catch (e) {
    Logger.log("[S37c] The quote check couldn't run on a result; the feedback goes as it is: " + e.message);
    return [];
  }
}

// ── Asked once more ─────────────────────────────────────────────────────────

// Whether the submission still waits: "OPEN" (in the lane), "HELD", "ENDED" (the
// lane, 06, timed it out in this same cycle, before 03 closed it) or "". Once 03
// has, the student can submit again, and may already have.
function _qcStillWaits_(stagingSheet, row) {
  if (!stagingSheet) return "";
  const at = function (statuses) {
    return _fiStagingRowOpen_(stagingSheet, Number(row[FI.STAGING_ROW_REF]), String(row[FI.STUDENT_FILE_ID]).trim(), String(row[FI.CONFIG_ID]).trim(), statuses, _fiArmedAtMs_(row));
  };
  if (at(["IN_PROCESS"])) return "OPEN";
  if (at([FI_HELD])) return "HELD";
  const timedOut = at(["ERROR_TIMEOUT"]);
  const queue = timedOut ? stagingSheet.getParent().getSheetByName(TABS.reviewQueue) : null;
  const q = queue ? Number(stagingSheet.getRange(timedOut, STG_QUEUE_ROW_REF + 1).getValue()) : 0;
  return q >= 2 && String(queue.getRange(q, RVQ.STATUS + 1).getValue()).trim() === "STAGED" ? "ENDED" : "";
}

// Whether the submission's time in the lane is up, so a second answer that hasn't
// come is no longer waited for. staging: its rows' values.
function quoteLaneEnds_(row, staging, nowMs) {
  let started = NaN;
  staging.forEach(function (r) {
    if (String(r[STG_STUDENT_FILE_ID]).trim() !== String(row[FI.STUDENT_FILE_ID]).trim() || String(r[STG_CONFIG_ID]).trim() !== String(row[FI.CONFIG_ID]).trim()) return;
    const at = sheetTimestampMs_(r[STG_TIMESTAMP]);
    if (!isNaN(at) && !(at < started)) started = at;
  });
  return nowMs - started > FI_REARM_AFTER_MS; // the lane's own 12 minutes (06)
}

// Before an answer is cleared to ask again: keeps it, its quotes noted, while the
// submission waits. false when it can't be kept, or there is no time left to ask:
// the harvest then holds it now.
function quoteKeepFirst_(ledgerSs, cfg, fiSheet, rowNum, row, noted, stagingSheet) {
  try {
    const waits = _qcStillWaits_(stagingSheet, row);
    if (waits !== "OPEN") return !waits;
    _fiEnsureTab_(ledgerSs, cfg); // a tab made before the column was added
    fiSheet.getRange(rowNum, FI.FIRST_ANSWER + 1).setValue(noted);
    return true;
  } catch (e) {
    Logger.log("[S37c] Row " + rowNum + "'s first answer couldn't be kept, so it is held now: " + e.message);
    return false;
  }
}

// Puts the first answer back and holds it for the teacher (39g); false when there
// is nothing to hold, or no one waiting for it. It stays in FirstAnswer too, in
// case the second comes late and can't be used.
function quoteHoldFirst_(fiSheet, rowNum, row, stagingSheet) {
  if (String(row[FI.FIRST_ANSWER]).indexOf(FI_RELEASED_MARK) === 0 || !_qcStillWaits_(stagingSheet, row)) return false;
  fiSheet.getRange(rowNum, FI.GEMINI_FULL_OUTPUT + 1).setValue(row[FI.FIRST_ANSWER]);
  flow2HoldRow_(fiSheet, rowNum, row, stagingSheet, workDocIdOf_(row));
  Logger.log("[S37c] Row " + rowNum + ": no usable second answer, so the first is held for the teacher.");
  return true;
}

// A second answer that lands after the teacher released the first (39h kept what
// they released): theirs goes to the student, so it is put back. true when it was.
function quoteReleased_(fiSheet, rowNum, row) {
  const kept = String(row[FI.FIRST_ANSWER] || "");
  if (kept.indexOf(FI_RELEASED_MARK) !== 0 || String(row[FI.READY_STATUS]).trim() !== "EVALUATED") return false;
  row[FI.GEMINI_FULL_OUTPUT] = kept.slice(FI_RELEASED_MARK.length);
  fiSheet.getRange(rowNum, FI.GEMINI_FULL_OUTPUT + 1).setValue(row[FI.GEMINI_FULL_OUTPUT]);
  return true;
}

// One more piece of feedback set aside today, for the guardrails' daily count (93c).
function _qcCount_(now) {
  try {
    const props = PropertiesService.getScriptProperties();
    const all = quoteCheckCounts_();
    const day = ymd_(now, Session.getScriptTimeZone());
    all[day] = (Number(all[day]) || 0) + 1;
    const keep = {};
    Object.keys(all).sort().slice(-10).forEach(function (d) { keep[d] = all[d]; });
    props.setProperty(QC_TALLY_PROP, JSON.stringify(keep));
  } catch (e) {
    Logger.log("[S37c] The quote check's count wasn't kept: " + e.message);
  }
}

function quoteCheckCounts_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty(QC_TALLY_PROP) || "{}") || {};
}

// ── Which quotes are the student's words ────────────────────────────────────

// "you wrote", "you also clearly said": the words after it are the student's.
const QC_YOU_WROTE_RE = /\byou(?:['’]ve)?\s+(?:(?:also|even|already|then|first|later|only|just|again|actually|have|had|\w+ly)\s+){0,2}(?:wrote|said|stated|explained|described|mentioned|noted|listed|named|gave|used|included|claimed|argued|answered|called|started|ended|opened|closed|pointed|identified|showed|told|added|defined|quoted|chose|picked|compared|connected|made|supported|suggested|proposed|recommended|meant|concluded|shared|finished|began)\b/gi;
// "your answer says": the same, of the work.
const QC_YOUR_WORK_SAYS_RE = /\byour\s+(?:[\w-]+\s+){1,3}?(?:says|said|shows|gives|gave|explains|states|names|includes|uses|describes|mentions|lists|claims|reads|starts|ends|opens|tells|has)\b/gi;
// Right before the quote: 'your slogan "…"', 'replace "…"', 'what you mean by "…"'.
const QC_NAMED_RE = /\b(?:your\s+(?:[\w-]+\s+){0,3}(?:sentence|line|phrase|statement|words|slogan|tagline|claim|title|heading|quote|opening|ending|conclusion|hook|answer|reason|idea|example)|(?:replace|revise|rewrite|rephrase|change|fix|improve|strengthen|expand(?:\s+on)?|build\s+on|delete|remove|cut|instead\s+of|rather\s+than|mean(?:t)?\s+by)(?:\s+(?:the|your)(?:\s+[\w-]+){0,3})?)\s*[,:(]?\s*$/i;
// After any of those, these turn it into the feedback's own suggestion.
const QC_SUGGESTS_RE = /\b(?:could|should|would|might|must|needs?\s+to|have\s+to|want\s+to|try|trying|consider|make\s+sure|be\s+sure|next\s+time|imagine|suppose|if\s+you|by\s+(?:adding|saying|writing|using|including|starting|ending|giving|naming|explaining)|asks?|asked|asking|(?:question|prompt|goal|directions|instructions|assignment|task|rubric|lesson)s?)\b/gi;
// With no such credit, these are enough to leave a quote alone.
const QC_EXAMPLE_RE = /\b(?:for\s+example|for\s+instance|such\s+as|like\s+this|something\s+like|instead)\b/i;
const QC_IMPERATIVE_RE = /^(?:(?:next|first|second|third|then|also|finally|now|so|and|to\s+do\s+this)\b[,\s]*)*(?:add|write|say|include|explain|describe|use|give|tell|show|name|list|make|start|begin|end|finish|connect|compare|think|turn|choose|pick|state|support|define|answer|go|look|check|put|be|clarify|move|combine|open|close|keep|read|see)\b/i;
// Words the AI gives the student, or says the work doesn't have: only when the whole
// sentence is one of these and nothing else. Any other wording goes to the rules above,
// so a new phrasing is checked, never skipped: a false alarm costs one more ask (the
// first answer is kept), a miss tells a student they wrote something they didn't.
const QC_NEW_WORDS_RE = (function () {
  const part = "(?:(?:first|second|third|last|current|next|opening|closing|final|main) )?(?:slogan|tagline|title|headline|heading|hook|opening|introduction|ending|conclusion|claim|sentence|line)";
  const it = "(?:it|(?:your|the|this|that) " + part + ")";
  const ask = "(?:(?:then|next|now|also|so|please|first|second|finally|instead|for example|to (?:fix|do|meet) this),? )*(?:you (?:could|should|can|might|need to) (?:also )?)?";
  const kind = "(?:stronger|clearer|better|sharper|shorter|simpler|sample|possible|new)";
  return new RegExp("^(?:" + [
    ask + "(?:change|revise|rewrite|rework|rephrase|reword|update|edit|shorten|tighten|sharpen|fix) " + it + " (?:to(?: say| read)?|as|into|so (?:that )?it (?:says|reads))",
    ask + "(?:swap " + it + " for|(?:replace|improve|strengthen) " + it + " with)",
    "you can (?:also )?(?:say|write|add a (?:line|sentence) (?:like|that says))", "you need a (?:line|sentence) that says",
    "your next (?:line|sentence) can (?:be|say|start(?: with)?)", "how about", "what if your " + part + " (?:was|were|said)",
    "(?:here is (?:a|an|one|another)(?: " + kind + ")?|(?:a|one|another) " + kind + ") (?:(?:version|rewrite) of|(?:version|idea|option|" + part + ") for) (?:it|your [\\w-]+)(?: (?:is|(?:might|could) be))?",
    "(?:here is )?(?:a|one|another) (?:" + kind + " )?way to (?:fix|start|open|end|write) (?:it|your [\\w-]+)(?: (?:is|(?:might|could) be))?",
    "(?:your|a|the) (?:reader|sponsor|customer|buyer|audience) (?:will|may|might) (?:ask|wonder)",
    "your [\\w-]+ (?:(?:still )?needs|is (?:still )?missing)",
    "(?:you|your [\\w-]+) (?:(?:do|does|did|have|has)(?: not|n['’]t)(?: yet)? (?:include|mention|say|contain|included|mentioned|said|contained)|never (?:includes|mentions|says|contains))",
  ].join("|") + ")$", "i");
})();
// 'does not explain "how price changes demand"': a topic, not the student's words.
const QC_TOPIC_RE = /^(?:you|your [\w-]+) (?:do|does|did|have|has)(?: not|n['’]t)(?: yet)? (?:explain|show|describe|explained|shown|described)$/i;
const QC_NEW_WORDS_END_RE = /^[\s,]*(?:instead|yet|in your own words|as your [\w-]+|or any(?:thing|where)?\b.*)?\s*$/i;

// "COMPETENCY 2 -- PARTIALLY MET:", which starts a line and isn't its first word.
const QC_LABEL_RE = /^(?:(?:competency|task\s+requirement|part)\s+\d+\s*(?::|--?|–|—)\s*)?(?:(?:PARTIALLY |NOT )?MET\s*[:.–—-]*\s*)?/i;

// The quotes in the feedback's words that it credits to the student, in order.
function creditedQuotes_(words) {
  const out = [];
  String(words || "").split("\n").forEach(function (raw) {
    // Straight marks that don't pair up on a line can't be told apart (6'2"): left out.
    const line = (raw.match(/"/g) || []).length % 2 ? raw.replace(/"/g, " ") : raw;
    const found = [];
    const re = /“([^“”"]{1,600})”|"([^"“”]{1,600})"/g;
    let m;
    while ((m = re.exec(line)) !== null) found.push({ text: (m[1] || m[2]).replace(/\s+/g, " ").trim(), at: m.index, end: re.lastIndex });
    // The line with each quote blanked, so a full stop inside one ends no sentence.
    let plain = line;
    found.forEach(function (q) { plain = plain.slice(0, q.at) + "\u0001".repeat(q.end - q.at) + plain.slice(q.end); });
    found.forEach(function (q, i) {
      const from = Math.max.apply(null, [". ", "! ", "? "].map(function (s) { return plain.lastIndexOf(s, q.at - 1); }));
      const before = plain.slice(from === -1 ? 0 : from + 2, q.at).replace(/^[\s\d.)*•–—-]+/, "").replace(QC_LABEL_RE, "");
      const after = plain.slice(q.end).split(/[.!?](?:\s|$)/)[0];
      const gap = before.slice(before.lastIndexOf("\u0001") + 1);
      const chained = gap !== before && i > 0;
      q.credited = chained && /^[\s,;]*(?:to|with|into|→|->)\s*$/i.test(gap) ? false
        : chained && /^[\s,;]*(?:and|or|but|then|plus)?[\s,]*(?:that|also|then|later)?\s*$/i.test(gap) ? found[i - 1].credited
          : _qcCredited_(before.replace(/\u0001+/g, " "), after.replace(/\u0001+/g, " "), q.text);
      // Asked of each quote alone: a suggestion says nothing about the quote after it.
      if (q.credited && _qcWords_(q.text).length >= QC_MIN_WORDS && !_qcNewWords_(before, after, q.text)) out.push(q.text);
    });
  });
  return out;
}

function _qcLast_(re, text) {
  let at = -1, m;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) at = m.index + m[0].length;
  return at;
}

// before, after: the rest of the quote's own sentence.
function _qcCredited_(before, after, quote) {
  if (QC_NAMED_RE.test(before)) return true;
  if (/^[\s,]*(?:would|could|might|may)\b/i.test(after)) return false;
  const wrote = Math.max(_qcLast_(QC_YOU_WROTE_RE, before), _qcLast_(QC_YOUR_WORK_SAYS_RE, before));
  const suggests = _qcLast_(QC_SUGGESTS_RE, before);
  if (wrote !== -1) return wrote > suggests;
  if (suggests !== -1 || QC_EXAMPLE_RE.test(before) || QC_IMPERATIVE_RE.test(before) || /\?$/.test(quote)) return false;
  return /\byou(?:r|['’]\w+)?\b/i.test(before + " " + after) ||
    /^[\s,]*(?:which\s+)?(?:shows|showed|tells|gives|explains|names|is|was|does|helps|makes|connects|proves|supports|says|describes)\b/i.test(after);
}

// Whether the whole sentence only gives the student the quote's words, or says the work doesn't have them.
function _qcNewWords_(before, after, quote) {
  const lead = before.replace(/\s+/g, " ").replace(/[\s,:(]+$/, "");
  if (!QC_NEW_WORDS_END_RE.test(after) && !(/[.!?]$/.test(quote) && /^\s+[A-Z\d]/.test(after))) return false;
  return QC_NEW_WORDS_RE.test(lead) || (QC_TOPIC_RE.test(lead) && /^(?:how|why)\b/i.test(quote));
}

// ── Whether a quote is in a text ────────────────────────────────────────────

// Letters and numbers as lower-case words; "don't" is one, "1,000" is 1000, "7pm" is "7 pm".
function _qcWords_(text) {
  return String(text || "").normalize("NFKC").toLowerCase().replace(/(\d)[.,](?=\d)/g, "$1").replace(/(\d)(?=\p{L})/gu, "$1 ")
    .replace(/['’‘`´]/g, "").match(/[\p{L}\p{N}]+/gu) || [];
}

function _qcFound_(quote, source) {
  const pieces = quote.split(/…|\.{3,}|\[[^\]]*\]/).map(_qcWords_);
  const long = pieces.filter(function (p) { return p.length > 1; });
  return (long.length ? long : pieces).every(function (p) {
    if (p.some(function (w) { return /\d/.test(w) && source.indexOf(w) === -1; })) return false;
    return !p.length || _qcEdits_(p, source) <= Math.floor(p.length * (1 - QC_MATCH));
  });
}

// The fewest words to change, drop or add for `words` to be a run of `source`.
function _qcEdits_(words, source) {
  const near = {};
  let row = words.map(function (_, i) { return i + 1; });
  let best = row[row.length - 1];
  for (let s = 0; s < source.length && best > 0; s++) {
    let diagonal = 0, left = 0; // a run may start at any word
    const next = [];
    for (let i = 0; i < words.length; i++) {
      const key = words[i] + " " + source[s];
      if (near[key] === undefined) near[key] = _qcSameWord_(words[i], source[s]);
      left = Math.min(diagonal + (near[key] ? 0 : 1), row[i] + 1, left + 1);
      diagonal = row[i];
      next.push(left);
    }
    row = next;
    best = Math.min(best, left);
  }
  return best;
}

// The same word, or one letter apart (two for a long word). Numbers match exactly.
function _qcSameWord_(a, b) {
  if (a === b) return true;
  const longest = Math.max(a.length, b.length);
  const allowed = longest >= 8 ? 2 : longest >= 4 ? 1 : 0;
  if (!allowed || Math.abs(a.length - b.length) > allowed || /\d/.test(a + b)) return false;
  let row = [];
  for (let j = 0; j <= b.length; j++) row.push(j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), row[j] + 1, next[j - 1] + 1));
    }
    row = next;
  }
  return row[b.length] <= allowed;
}
