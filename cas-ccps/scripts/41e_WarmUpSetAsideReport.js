// =============================================================================
// FILE: 41e_WarmUpSetAsideReport.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. reportWarmUpSetAsides() from the editor.
//
// PURPOSE: Why warm-up returns were set aside: each reason with its count, over the returns WarmUpFlowReturn keeps (14 days), so a rising failure rate points at its cause.
//
// 69b's Flow 3 line counts set-asides (62.5% the week of 11-30) but not why.
// The reason is already written on each return (41's harvest, the Error
// column): a fallback to the teacher's anchor reads "ANCHOR_FALLBACK: <why>"
// (the shape gate: "asks no question", "is a list", "longer than 900
// characters", Flow 3's own prompt echoed; or SUSPECT_FABRICATION); a return
// that failed or needs attention carries its code (Empty model output,
// DOC_CREATE_FAILED, a full list of QueueIDs). This file only reads and
// tallies them, per flow, with the jobs answered more than once.
// A fallback the morning check made because Studio never answered is
// counted apart: it is a missing return, not a bad one.
//
// DATA BOUNDARY: reasons and counts only. A reason's detail in parentheses
// (a marker word, a lesson word list, a doc ID) is dropped before counting,
// and no output, queue ID or student appears.
// =============================================================================
const WSA_DAYS = 14;
const WSA_TOP = 12;

// Editor: logs and returns the tally.
function reportWarmUpSetAsides() { return runRecorded_("reportWarmUpSetAsides", reportWarmUpSetAsidesRecorded_, this, arguments); }
function reportWarmUpSetAsidesRecorded_() {
  requireScriptOwner_();
  const r = warmUpSetAsides_(SpreadsheetApp.openById(getConfig_().ledgerSsId), new Date(), WSA_DAYS);
  r.lines.forEach(function (l) { Logger.log("[WSA] " + l); });
  return r;
}

// { flows: { "3": { returns, applied, setAside, missing, jobs, retried, reasons: { reason: n } } }, lines }
function warmUpSetAsides_(ss, now, days) {
  const sheet = ss.getSheetByName(TABS.warmUpFlowReturn);
  const since = now.getTime() - days * 86400000;
  const flows = {};
  const jobs = {};
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, WFB_RETURN_HEADERS.length).getValues().forEach(function (r) {
      const at = sheetTimestampMs_(r[WFB_RET.TIMESTAMP]);
      const flow = String(r[WFB_RET.FLOW] || "").trim();
      if (isNaN(at) || at < since || (flow !== "3" && flow !== "4")) return;
      const f = flows[flow] || (flows[flow] = { returns: 0, applied: 0, setAside: 0, missing: 0, jobs: 0, retried: 0, reasons: {} });
      const id = String(r[WFB_RET.QUEUE_ID] || "").trim();
      const key = flow + "|" + id;
      jobs[key] = (jobs[key] || 0) + 1;
      const status = String(r[WFB_RET.HARVEST_STATUS] || "").trim();
      const error = String(r[WFB_RET.ERROR] || "").trim();
      const fallback = error.indexOf(WFB_ANCHOR_FALLBACK) === 0;
      const raw = String(r[WFB_RET.RAW_OUTPUT] || "").trim();
      f.returns++;
      if (fallback && !raw) { f.missing++; return; } // the morning check's anchor: Studio never answered
      if (status === "HARVESTED" && !fallback) { f.applied++; return; }
      if (status !== "HARVESTED" && status !== "FAILED" && status !== "NEEDS_ATTENTION") return; // not harvested yet
      f.setAside++;
      const reason = wsaReason_(fallback ? error.slice(WFB_ANCHOR_FALLBACK.length).replace(/^:\s*/, "") : error) +
        (fallback ? " (the teacher's anchor went out)" : "");
      f.reasons[reason] = (f.reasons[reason] || 0) + 1;
    });
  }
  Object.keys(jobs).forEach(function (k) {
    const f = flows[k.split("|")[0]];
    f.jobs++;
    if (jobs[k] > 1) f.retried++;
  });
  const lines = [];
  ["3", "4"].forEach(function (flow) {
    const f = flows[flow];
    if (!f) { lines.push("Flow " + flow + ": no returns in the last " + days + " days."); return; }
    const pct = function (n) { return f.returns ? Math.round(100 * n / f.returns) + "%" : "-"; };
    lines.push("Flow " + flow + ", last " + days + " days: " + f.returns + " returns for " + f.jobs + " jobs (" + f.retried +
      " answered more than once); applied " + f.applied + ", set aside " + f.setAside + " (" + pct(f.setAside) + "), " +
      "no answer by the morning check " + f.missing + ".");
    Object.keys(f.reasons).sort(function (a, b) { return f.reasons[b] - f.reasons[a] || (a < b ? -1 : 1); })
      .slice(0, WSA_TOP).forEach(function (reason) {
        lines.push("  " + f.reasons[reason] + " (" + pct(f.reasons[reason]) + "): " + reason);
      });
  });
  return { flows: flows, lines: lines };
}

// A reason without its particulars: parenthesized detail and quoted words
// dropped, a code's free text after its colon dropped unless the code is
// SUSPECT_FABRICATION or NOT_A_WARMUP (whose text is the reason).
function wsaReason_(error) {
  let s = String(error || "").replace(/\s*\([^)]*\)/g, "").replace(/\s*"[^"]*"/g, "").trim();
  const m = /^([A-Z][A-Z0-9_]+):\s*(.*)$/.exec(s);
  if (m && m[1] !== "SUSPECT_FABRICATION" && m[1] !== "NOT_A_WARMUP") s = m[1];
  s = s.replace(/\s*—.*$/, "").trim();
  return s.length > 120 ? s.slice(0, 117) + "..." : (s || "(no reason recorded)");
}
