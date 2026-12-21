// ================================================================
// 33_ReasonCodes.gs — RTP (kos-personal)
// BOUND TO: kos-personal (main flat-folder project)
// TRIGGERS: none. reportBounceReasons() runs from the editor; getRegistrarStatus() (11) carries the week's tally.
//
// PURPOSE: A code for every reason the Registrar bounces or fails a row, so the reasons can be counted, not only read.
//
// Each bounce wrote free text to the row's Error_Log, and the Studio return
// harvest worded its own, so "why do rows bounce?" had no answer but reading
// every cell (CAS SPRINTS_2027-01, 5.15; Loud Checks C1). An entry is now
// "[yyyy-MM-dd HH:mm:ss] CODE: detail"; countBounceReasons_() tallies the
// codes since a time. `retryable` follows FLOW_DOCTRINE rule 17: a retry can
// fix it (the model may answer differently) or it can't (the row goes
// straight to CRITICAL_FAILURE). Counts and codes only; no item text.
// ================================================================

const REGISTRAR_REASONS = {
  E_STALE:          { text: 'stayed in an active stage past the limit', retryable: true },
  E_EMPTY:          { text: 'the flow returned no output', retryable: true },
  E_PARSE:          { text: 'the output is not valid JSON', retryable: true },
  E_NOT_OBJECT:     { text: 'the output is JSON but not an object', retryable: true },
  E_MISSING_KEY:    { text: 'a required key is missing', retryable: true },
  E_UNGROUNDED:     { text: 'Stage 1 shares no distinguishing words with its draft', retryable: true },
  E_EVIDENCE_MISSING:    { text: 'Stage 1 gave fewer evidence quotes than needed (24, REGISTRAR_EVIDENCE_MODE enforce)', retryable: true },
  E_EVIDENCE_UNVERIFIED: { text: 'a Stage 1 evidence quote is not in its draft word for word', retryable: true },
  E_CURATOR_REJECT: { text: 'the Curator (Stage 2) judged Stage 1 invalid', retryable: true },
  E_TRANSLATE:      { text: 'the translation step could not read the validated JSON', retryable: true },
  E_UNREADABLE:     { text: 'the source could not be read (no retry can fix it)', retryable: false },
  E_RETRY_LIMIT:    { text: 'the retry limit was exceeded; human review', retryable: false },
};
// Entries written before 2026-12-05 carry no code.
const REGISTRAR_REASON_UNCODED = 'UNCODED';

// "CODE: detail" for an Error_Log entry; an unknown code is written as given
// and counted under its own name, never dropped.
function registrarReason_(code, detail) {
  return String(code || REGISTRAR_REASON_UNCODED) + ': ' + String(detail || '');
}

// { code: n } over Error_Log cells: each line "[yyyy-MM-dd HH:mm:ss] …" whose
// time is at or after sinceYmdHms (the same format, so strings compare).
// The retry-limit suffix counts once more under E_RETRY_LIMIT.
function countBounceReasons_(errorLogCells, sinceYmdHms) {
  const tally = {};
  (errorLogCells || []).forEach(function (cell) {
    String(cell || '').split('\n').forEach(function (line) {
      const m = /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] (?:(E_[A-Z_]+): )?/.exec(line);
      if (!m || m[1] < sinceYmdHms) return;
      const code = m[2] || REGISTRAR_REASON_UNCODED;
      tally[code] = (tally[code] || 0) + 1;
      if (/retry limit exceeded/.test(line)) tally.E_RETRY_LIMIT = (tally.E_RETRY_LIMIT || 0) + 1;
    });
  });
  return tally;
}

// The last seven days' tally from the Registrar ledger.
function registrarBounceWeek_(ledger) {
  const RC = CFG.REGISTRAR_COLS;
  const last = ledger.getLastRow();
  if (last <= 1) return {};
  const since = Utilities.formatDate(new Date(Date.now() - 7 * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return countBounceReasons_(ledger.getRange(2, RC.ERROR_LOG + 1, last - 1, 1).getValues().map(function (r) { return r[0]; }), since);
}

// The editor's entry point: the week's bounces by code, with what each means.
function reportBounceReasons() { return runRecorded_("reportBounceReasons", reportBounceReasonsRecorded_, this, arguments); }
function reportBounceReasonsRecorded_() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const tally = registrarBounceWeek_(_getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET));
  const codes = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; });
  console.log('[Reasons] Registrar bounces and failures, last 7 days: ' + (codes.length ? '' : 'none'));
  codes.forEach(function (c) {
    const r = REGISTRAR_REASONS[c];
    console.log('[Reasons]   ' + c + ' ×' + tally[c] + (r ? ' — ' + r.text + (r.retryable ? '' : ' (not retried)') : ''));
  });
  const ev = registrarEvidenceLine_(); // 24: evidence quotes, what report mode would bounce
  if (ev) console.log('[Reasons] ' + ev);
  return tally;
}
