// =============================================================================
// FILE: 37_SessionHarness.gs
// TRIGGERS: none (ingestion and the primer call it).
//
// PURPOSE: Which harness wrote each session log (the Claude Project, the Gemini skills, another LLM), recorded at intake and counted for the week in the primer (meta/design/RTP_ANY_HARNESS_DESIGN.md, PR 4).
//
// The log's own `Harness:` line says (SESSION_LOG_FORMAT); a log from before
// it, with only a `Source:` line, is read from that. The value goes in
// SESSION_LOG's Harness column on the SENSOR_INTAKE row.
//
// DATA BOUNDARY: reads the log's header lines only; writes the harness name
// (letters, digits and a few marks, at most 40 characters). No session text.
// =============================================================================

const SH_HEADER = 'Harness';
const SH_COL = 7; // SESSION_LOG's 7th column
const SH_MAX = 40;

/**
 * The harness a pasted log names: its `Harness:` line, else one read from
 * its `Source:` line, else "unknown". Read from the last log in the paste
 * (a chat can quote an earlier draft), like 27's _fsSplit_.
 */
function sessionHarness_(rawText) {
  const text = String(rawText || '');
  const at = text.lastIndexOf('KOS SESSION LOG');
  const head = (at === -1 ? '' : text.slice(at)).split('\n').slice(0, 3).join('\n'); // the title and the lines just under it
  const clean = function (s) { return String(s).replace(/[^A-Za-z0-9 ().,_-]/g, '').trim().slice(0, SH_MAX); };
  const h = /^[ \t]*Harness:[ \t]*(.+)$/m.exec(head);
  if (h && clean(h[1])) return clean(h[1]);
  const s = /^[ \t]*Source:[ \t]*(.+)$/m.exec(head);
  if (s) {
    if (/claude/i.test(s[1])) return 'Claude Project';
    if (/gemini/i.test(s[1])) return 'Gemini skills';
    if (clean(s[1])) return clean(s[1]);
  }
  return 'unknown';
}

/** Gives SESSION_LOG its Harness header when an older sheet lacks it. */
function sessionHarnessHeader_(sheet) {
  if (sheet.getLastRow() < 1) return;
  const cell = sheet.getRange(1, SH_COL);
  if (String(cell.getValue()).trim() === '') cell.setValue(SH_HEADER);
}

/**
 * The primer's line: the logs ingested in the last 7 days, by harness.
 * "Session logs this week: 5 (Claude Project 3, Gemini skills 2)."
 */
function harnessWeekLine_(ss, now) {
  const sheet = ss.getSheetByName(CFG.SESSION_LOG_SHEET);
  const since = (now || new Date()).getTime() - 7 * 24 * 3600 * 1000;
  const counts = {};
  let total = 0;
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(SH_COL, sheet.getLastColumn())).getValues().forEach(function (r) {
      if (!_isIntakeSessionLogRow_(r)) return;
      const t = sheetTimestampMs_(r[1]);
      if (!t || t < since) return;
      const h = String(r[SH_COL - 1] || '').trim() || 'unknown';
      counts[h] = (counts[h] || 0) + 1;
      total++;
    });
  }
  if (!total) return 'Session logs this week: none.';
  const parts = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); })
    .map(function (h) { return h + ' ' + counts[h]; });
  return 'Session logs this week: ' + total + ' (' + parts.join(', ') + ').';
}
