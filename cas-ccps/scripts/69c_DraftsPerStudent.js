// =============================================================================
// FILE: 69c_DraftsPerStudent.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 69's evaluationHealth_() calls draftsPerStudent_()
//           and, when it writes, rewrites the DraftsPerStudent tab;
//           reportEvaluationHealth() logs the lines.
//
// PURPOSE: How many drafts a student submits on a lesson, over the whole lesson, per course and marking period.
//
// The number a claim about revision needs ("students submit more drafts"),
// measured rather than estimated (sprint 5.6). 69's Measures tab counts drafts
// within each week, so a lesson worked across two weeks counts twice, short;
// this counts each student's lesson from its first check to its last.
//
// A draft is a Flow 2 result the student got (EvaluationLog: PASSED or
// NEEDS_REVISION); an error or a check that never returned is not one. A
// student's lesson is one ConfigID and student file. It belongs to the
// marking period of its first draft (MARKING_PERIOD_ENDS, as currentTerm_
// reads it), and to its course by the Ledger. Per course and marking period:
//   StudentLessons  student lessons with at least one draft
//   MeanDrafts, MedianDrafts, MostDrafts
//   Revised         the share with two drafts or more (revised after feedback)
// The baseline to compare with is the operator's (sprint 5.3): the prior
// year's drafts on matched assignments.
//
// DATA BOUNDARY: counts and shares only: no names, emails, file IDs,
// ConfigIDs or student text, in the tab or the log.
// =============================================================================
const DPS_TAB = "DraftsPerStudent";
const DPS_HEADERS = ["Course", "Term", "StudentLessons", "MeanDrafts", "MedianDrafts", "MostDrafts", "Revised", "UpdatedAt"];
const DPS_DRAFT_RESULTS = ["PASSED", "NEEDS_REVISION"];
// EvaluationLog's columns (37's EVAL_LOG_HEADERS): when, ConfigID, student file, result.
const DPS_LOG = { AT: 0, CONFIG: 1, FILE: 2, RESULT: 4 };

// { rows: [tab rows, newest term first], lines: ["8175, 2627_MP2: …"] }.
// courseOf maps a ConfigID to its course (69's _ehCourseByConfig_).
function draftsPerStudent_(ss, courseOf, now) {
  const log = ss.getSheetByName(TABS.evaluationLog);
  const lessons = {};
  if (log && log.getLastRow() > 1) {
    log.getRange(2, 1, log.getLastRow() - 1, DPS_LOG.RESULT + 1).getValues().forEach(function (r) {
      if (DPS_DRAFT_RESULTS.indexOf(String(r[DPS_LOG.RESULT] || "").trim()) === -1) return;
      const at = sheetTimestampMs_(r[DPS_LOG.AT]);
      const config = String(r[DPS_LOG.CONFIG] || "").trim();
      const file = String(r[DPS_LOG.FILE] || "").trim();
      if (isNaN(at) || !config || !file || courseOf[config] === PRACTICE_COURSE) return; // 52f
      const key = config + "|" + file;
      const l = lessons[key] || (lessons[key] = { config: config, first: at, drafts: 0 });
      l.drafts++;
      if (at < l.first) l.first = at;
    });
  }
  const table = _dpsTermTable_();
  const cells = {};
  Object.keys(lessons).forEach(function (k) {
    const l = lessons[k];
    const course = courseOf[l.config] || "(unknown)";
    const term = _termForDate_(table, ymd_(new Date(l.first), "America/New_York")) || "(no term)";
    const c = cells[course + "|" + term] || (cells[course + "|" + term] = { course: course, term: term, counts: [] });
    c.counts.push(l.drafts);
  });
  const stamp = now || new Date();
  const rows = Object.keys(cells).map(function (k) {
    const c = cells[k];
    const n = c.counts.length;
    const sorted = c.counts.slice().sort(function (a, b) { return a - b; });
    const mean = sorted.reduce(function (a, b) { return a + b; }, 0) / n;
    const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const revised = sorted.filter(function (d) { return d >= 2; }).length / n;
    return [c.course, c.term, n, Math.round(mean * 100) / 100, median, sorted[n - 1], Math.round(revised * 1000) / 1000, stamp];
  }).sort(function (a, b) { return a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : String(a[0]).localeCompare(String(b[0])); });
  const lines = rows.map(function (r) {
    return r[0] + ", " + r[1] + ": " + r[2] + " student lesson" + (r[2] === 1 ? "" : "s") + ", " + r[3] +
      " drafts on average (median " + r[4] + ", most " + r[5] + "); " + Math.round(r[6] * 100) + "% revised at least once.";
  });
  return { rows: rows, lines: lines };
}

// The marking periods' last days, as currentTerm_ (00) reads them.
function _dpsTermTable_() {
  let raw = PropertiesService.getScriptProperties().getProperty("MARKING_PERIOD_ENDS");
  if (!raw) {
    try { raw = _resolveConfigValues_().values.MARKING_PERIOD_ENDS; } catch (e) { raw = ""; }
  }
  const table = _markingPeriodEnds_(raw);
  return table.length ? table : _markingPeriodEnds_(DEFAULT_MARKING_PERIOD_ENDS);
}

function _dpsWriteTab_(ss, rows) {
  let sheet = ss.getSheetByName(DPS_TAB);
  if (!sheet) sheet = ss.insertSheet(DPS_TAB);
  sheet.clear();
  sheet.getRange(1, 1, 1, DPS_HEADERS.length).setValues([DPS_HEADERS]);
  if (rows.length) sheet.getRange(2, 1, rows.length, DPS_HEADERS.length).setValues(rows);
}
