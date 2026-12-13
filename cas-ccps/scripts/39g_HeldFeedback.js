// =============================================================================
// FILE: 39g_HeldFeedback.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37's harvest calls it; the rest are editor functions).
//
// PURPOSE: Flow 2's hold (sprint 7.2): while the consistency test (39e) finds Flow 2 grading the same work differently, new feedback waits for the teacher instead of posting.
//
// THE RULE (decided 2026-12-07): when 39e's consistencyBelow_ says re-grades
// agree on fewer milestones than the threshold (80% unless
// CONSISTENCY_MIN_AGREEMENT says otherwise), with enough compared, 37's
// harvest holds each new result: its FlowInput row and staging row become
// HELD (the lane is freed, so the turnstile never times it out), and the
// doc's header and the student's card say "your teacher may be reviewing
// this feedback". Nothing reaches the student's doc, the Ledger or the
// evidence. A held result is never released by the system, even once
// agreement recovers: only the teacher releases it (releaseHeldFeedback),
// after reading it in FlowInput's GeminiFullOutput cell and, if they choose,
// editing it there. A held result whose student has submitted again since
// is superseded on release, never delivered over the newer one.
//
// DATA BOUNDARY: reads and writes FlowInput and STAGING_PIPELINE rows and the
// doc's header line; logs row numbers and counts only, no student name,
// email or text.
// =============================================================================

const FI_HELD = "HELD";
const FI_RELEASED = "RELEASED"; // released by the teacher: the next harvest delivers it, held or not
const FI_SUPERSEDED = "SUPERSEDED";

// GUARDRAIL: low-agreement-hold (93b names it; 93 shows it)
// Whether new Flow 2 results are held now. A test that can't be read holds
// nothing (the overnight check reports an unreadable test on its own).
function flow2HoldActive_(ss) {
  try {
    return !!consistencyBelow_(ss);
  } catch (e) {
    Logger.log("[S39g] Consistency unreadable; nothing held: " + e.message);
    return false;
  }
}

// Holds one FlowInput row (37's harvest): the row and its staging row HELD,
// the doc's header line says the teacher may be reviewing it.
function flow2HoldRow_(fiSheet, rowNum, row, stagingSheet, feedbackDocId) {
  fiSheet.getRange(rowNum, FI.READY_STATUS + 1).setValue(FI_HELD);
  const ref = Number(row[FI.STAGING_ROW_REF]);
  if (stagingSheet && ref >= 2 &&
      String(stagingSheet.getRange(ref, STG_STUDENT_FILE_ID + 1).getValue()).trim() === String(row[FI.STUDENT_FILE_ID]).trim() &&
      String(stagingSheet.getRange(ref, STG_CONFIG_ID + 1).getValue()).trim() === String(row[FI.CONFIG_ID]).trim()) {
    stagingSheet.getRange(ref, STG_STATUS + 1).setValue(FI_HELD);
  }
  setDocFeedbackStatus_(feedbackDocId, FI_HELD, {});
}

// The held rows: [{ rowNum, configId, superseded }], oldest first.
// superseded: the same student file and assignment has a later FlowInput row.
function heldFeedbackRows_(fiSheet) {
  const data = fiSheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][FI.READY_STATUS]).trim() !== FI_HELD) continue;
    const file = String(data[i][FI.STUDENT_FILE_ID]).trim(), config = String(data[i][FI.CONFIG_ID]).trim();
    let superseded = false;
    for (let j = i + 1; j < data.length && !superseded; j++) {
      superseded = String(data[j][FI.STUDENT_FILE_ID]).trim() === file && String(data[j][FI.CONFIG_ID]).trim() === config;
    }
    out.push({ rowNum: i + 1, configId: config, superseded: superseded });
  }
  return out;
}

// For the notices: how many results wait for the teacher (superseded ones
// are counted apart: they will never be delivered).
function heldFeedbackCount_(ss) {
  const fi = ss.getSheetByName(TABS.flowInput);
  if (!fi || fi.getLastRow() < 2) return 0;
  return heldFeedbackRows_(fi).filter(function (h) { return !h.superseded; }).length;
}

// The notice's line: "" when nothing is held.
function heldFeedbackLine_(ss) {
  const n = heldFeedbackCount_(ss);
  return n ? "Flow 2 feedback held for your review: " + n + ". reviewHeldFeedback() lists them; releaseHeldFeedback() posts them" : "";
}

/** Editor: what is held, by assignment, with the FlowInput rows to read. */
function reviewHeldFeedback() {
  requireScriptOwner_();
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const held = heldFeedbackRows_(ss.getSheetByName(TABS.flowInput));
  const lines = [];
  const by = {};
  held.forEach(function (h) { (by[h.configId] = by[h.configId] || []).push(h); });
  Object.keys(by).sort().forEach(function (c) {
    lines.push(c + ": FlowInput rows " + by[c].map(function (h) { return h.rowNum + (h.superseded ? " (resubmitted since)" : ""); }).join(", "));
  });
  lines.unshift(held.length ? held.length + " Flow 2 result(s) held. Read each in FlowInput's GeminiFullOutput cell (edit it there " +
    "if you want), then releaseHeldFeedback() posts them all, or releaseHeldFeedback([rows]) only those." : "No Flow 2 feedback is held.");
  if (flow2HoldActive_(ss)) lines.push("The hold is on: new results are still being held (reportFlow2Consistency() says why).");
  lines.forEach(function (l) { Logger.log("[Held] " + l); });
  return lines;
}

/** Editor: releases held results (every one, or the listed FlowInput rows); the next harvest posts them. */
function releaseHeldFeedback(rowNums) {
  requireScriptOwner_();
  const fi = SpreadsheetApp.openById(getConfig_().ledgerSsId).getSheetByName(TABS.flowInput);
  return releaseHeldRows_(fi, rowNums);
}

// { released, superseded }. A superseded row is marked SUPERSEDED, never
// delivered: the student's later submission gets its own feedback.
function releaseHeldRows_(fiSheet, rowNums) {
  const only = Array.isArray(rowNums) && rowNums.length ? rowNums.map(Number) : null;
  const out = { released: 0, superseded: 0 };
  heldFeedbackRows_(fiSheet).forEach(function (h) {
    if (only && only.indexOf(h.rowNum) === -1) return;
    fiSheet.getRange(h.rowNum, FI.READY_STATUS + 1).setValue(h.superseded ? FI_SUPERSEDED : FI_RELEASED);
    out[h.superseded ? "superseded" : "released"]++;
  });
  Logger.log("[Held] Released " + out.released + " (posted at the next harvest); superseded " + out.superseded + ".");
  return out;
}
