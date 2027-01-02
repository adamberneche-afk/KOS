// =============================================================================
// FILE: 93c_GuardrailCounts.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 34b's runQueueWatchdog() calls
// recordGuardrailCountsDaily_() every run; it writes once a day, the first
// run after midnight, the row for the day just ended.
//
// PURPOSE: What the guardrails did, one GuardrailCounts row per day: counts only, for the Guardrails view (93) and the report an administrator can be shown (93d).
//
// Each day's row, and where each number comes from:
//   ScreenFound     the times the system-text screen (00f) found system text
//                   in a student's words that day: one GuardrailScreen row
//                   each, written by 00f in all three projects. A retry or a
//                   re-read of the same text counts again.
//   WarmUpsRefused  generated warm-ups refused that day by the shape or
//                   plausibility check (41), the teacher's own sent instead:
//                   WarmUpFlowReturn rows noted ANCHOR_FALLBACK, not counting
//                   the ones Studio never answered (41's and 86's no-return
//                   fallbacks). Those rows are pruned after 14 days, so the
//                   count is taken daily.
//   HeldWaiting     Flow 2 results held for the teacher (39g) and not yet
//                   released, when the row is written.
//   Superseded      held results never delivered because the student
//                   submitted again (39h), all to date.
//   AgreedPct,      the re-grade agreement (39e) of the Flow 2 version the
//   Compared        hold goes by, in percent, over the milestones compared;
//                   the newest version's until one has enough, blank until any.
//   HoldOn          yes when that agreement, over enough milestones, is under
//                   the threshold, so new feedback is held.
//   FlowsPaused     the flows paused (00k) when the row is written: "2 3".
//   QuotesCaught    feedback set aside that day for quoting words that aren't
//                   in the work (37c): asked again, or held. One submission
//                   caught twice counts twice.
// A number that can't be read is left blank and the rest are written. A day
// the watchdog didn't run at all gets no row. GuardrailScreen rows older than
// 30 days are deleted once counted.
//
// DATA BOUNDARY: reads statuses, times and notes; writes dates and counts.
// No student name, address, file or text.
// =============================================================================

const GC_TAB = "GuardrailCounts";
const GC_HEADERS = ["Date", "Term", "ScreenFound", "WarmUpsRefused", "HeldWaiting", "Superseded",
  "AgreedPct", "Compared", "HoldOn", "FlowsPaused", "WrittenAt", "QuotesCaught"];
const GC_PAUSE_FLOWS = [2, 3, 4, 6];
const GC_SCREEN_KEEP_DAYS = 30;

// Writes the row for the day before `now` unless it is there. True when written.
function recordGuardrailCountsDaily_(now, tz) {
  now = now ? new Date(now) : new Date();
  tz = tz || Session.getScriptTimeZone();
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const day = _gcDayBefore_(now, tz);
  const tab = ensureTab_(ss, GC_TAB, GC_HEADERS);
  const last = tab.getLastRow();
  if (last > 1 && cellYmd_(tab.getRange(last, 1).getValue(), tz) === day) return false;
  tab.appendRow(guardrailCountsFor_(ss, day, now, tz));
  _gcPruneScreen_(ss, now);
  return true;
}

// "YYYY-MM-DD" of the day before now, in tz.
function _gcDayBefore_(now, tz) {
  const p = ymd_(now, tz).split("-").map(Number);
  return ymd_(new Date(p[0], p[1] - 1, p[2] - 1, 12), tz);
}

// The row for `day`, in GC_HEADERS order.
function guardrailCountsFor_(ss, day, now, tz) {
  const read = function (fn) {
    try { return fn(); } catch (e) { console.error("[GuardrailCounts] " + e.message); return ""; }
  };
  const p = day.split("-").map(Number);
  const agreement = read(function () {
    const reports = _cpReports_(ss);
    return consistencyJudged_(reports) || reports[reports.length - 1] || null;
  });
  const fiStatuses = read(function () { return _gcColumn_(ss.getSheetByName(TABS.flowInput), FI.READY_STATUS); });
  return [
    day,
    read(function () { return currentTerm_(new Date(p[0], p[1] - 1, p[2], 12)); }),
    read(function () { return _gcScreenFound_(ss, day, tz); }),
    read(function () { return _gcWarmUpsRefused_(ss, day, tz); }),
    read(function () { return heldFeedbackCount_(ss); }),
    fiStatuses === "" ? "" : fiStatuses.filter(function (s) { return s === FI_SUPERSEDED; }).length,
    agreement && agreement.compared ? Math.round(100 * agreement.agreed / agreement.compared) : "",
    agreement ? agreement.compared : "",
    read(function () { return consistencyBelow_(ss) ? "yes" : "no"; }),
    read(function () { return GC_PAUSE_FLOWS.filter(function (n) { return flowPaused_(n); }).join(" "); }),
    now,
    read(function () { return Number(quoteCheckCounts_()[day]) || 0; }),
  ];
}

// One column's values below the header, trimmed; [] for a missing or empty tab.
function _gcColumn_(sheet, col) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, col + 1, sheet.getLastRow() - 1, 1).getValues()
    .map(function (r) { return String(r[0]).trim(); });
}

function _gcOnDay_(value, day, tz) {
  const ms = sheetTimestampMs_(value);
  return !isNaN(ms) && ymd_(new Date(ms), tz) === day;
}

function _gcScreenFound_(ss, day, tz) {
  const sheet = ss.getSheetByName(GR_SCREEN_TAB);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues()
    .filter(function (r) { return _gcOnDay_(r[0], day, tz); }).length;
}

function _gcWarmUpsRefused_(ss, day, tz) {
  const sheet = ss.getSheetByName(TABS.warmUpFlowReturn);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const prefix = WFB_ANCHOR_FALLBACK + ": ";
  const notRefused = [prefix + WFB_NO_RETURN_REASON, prefix + MC_NO_RETURN_REASON];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, WFB_RETURN_HEADERS.length).getValues()
    .filter(function (r) {
      const note = String(r[WFB_RET.ERROR] || "").trim();
      return note.indexOf(prefix) === 0 && notRefused.indexOf(note) === -1 && _gcOnDay_(r[WFB_RET.TIMESTAMP], day, tz);
    }).length;
}

// Deletes GuardrailScreen rows older than GC_SCREEN_KEEP_DAYS (they are in
// order, oldest first). Rows with no readable time are kept.
function _gcPruneScreen_(ss, now) {
  const sheet = ss.getSheetByName(GR_SCREEN_TAB);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const cutoff = now.getTime() - GC_SCREEN_KEEP_DAYS * 24 * 60 * 60 * 1000;
  const when = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  let old = 0;
  while (old < when.length && sheetTimestampMs_(when[old][0]) < cutoff) old++;
  if (old) sheet.deleteRows(2, old);
  return old;
}

// ── The summary the Guardrails view (93) shows ──────────────────────────────
// Over the last 7 and 30 days before today and the current term: the sums
// of the daily counts, the days the hold was on and each flow was paused,
// and how many days have a row (a day the watchdog didn't run has none);
// "now" holds the newest row's held, superseded and agreement numbers.
const GC_WINDOWS = [{ key: "week", days: 7 }, { key: "month", days: 30 }];

// The daily rows up to yesterday, oldest first: { col: { header: index },
// dated: [{ day: "YYYY-MM-DD", r: the row }] }.
function guardrailCountRows_(ss, now, tz) {
  const sheet = ss.getSheetByName(GC_TAB);
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, GC_HEADERS.length).getValues() : [];
  const col = {};
  GC_HEADERS.forEach(function (h, i) { col[h] = i; });
  const today = ymd_(now, tz);
  return { col: col, dated: rows.map(function (r) { return { day: cellYmd_(r[col.Date], tz), r: r }; })
    .filter(function (x) { return x.day && x.day < today; }) };
}

function guardrailCountsSummary_(ss, now, tz) {
  now = now ? new Date(now) : new Date();
  tz = tz || Session.getScriptTimeZone();
  const counts = guardrailCountRows_(ss, now, tz);
  const col = counts.col;
  const dated = counts.dated;
  const p = ymd_(now, tz).split("-").map(Number);
  const daysAgo = function (n) { return ymd_(new Date(p[0], p[1] - 1, p[2] - n, 12), tz); };
  const term = String(currentTerm_(now) || "");
  const sets = {};
  GC_WINDOWS.forEach(function (w) {
    const from = daysAgo(w.days);
    sets[w.key] = dated.filter(function (x) { return x.day >= from; });
  });
  sets.term = dated.filter(function (x) { return term && String(x.r[col.Term]) === term; });
  const num = function (v) { const n = Number(v); return v === "" || isNaN(n) ? 0 : n; };
  const totals = {};
  Object.keys(sets).forEach(function (k) {
    const s = sets[k];
    const paused = {};
    GC_PAUSE_FLOWS.forEach(function (n) {
      paused[n] = s.filter(function (x) { return String(x.r[col.FlowsPaused]).split(/\s+/).indexOf(String(n)) !== -1; }).length;
    });
    totals[k] = {
      daysRecorded: s.length,
      since: s.length ? s[0].day : "",
      screenFound: s.reduce(function (a, x) { return a + num(x.r[col.ScreenFound]); }, 0),
      warmUpsRefused: s.reduce(function (a, x) { return a + num(x.r[col.WarmUpsRefused]); }, 0),
      quotesCaught: s.reduce(function (a, x) { return a + num(x.r[col.QuotesCaught]); }, 0),
      holdOnDays: s.filter(function (x) { return String(x.r[col.HoldOn]) === "yes"; }).length,
      pausedDays: paused,
    };
  });
  const latest = dated.length ? dated[dated.length - 1] : null;
  return {
    term: term,
    totals: totals,
    now: latest ? {
      day: latest.day,
      heldWaiting: latest.r[col.HeldWaiting],
      superseded: latest.r[col.Superseded],
      agreedPct: latest.r[col.AgreedPct],
      compared: latest.r[col.Compared],
      holdOn: latest.r[col.HoldOn],
      flowsPaused: latest.r[col.FlowsPaused],
    } : null,
  };
}
