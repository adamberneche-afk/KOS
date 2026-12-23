// =============================================================================
// FILE: 39g_HeldFeedback.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37's harvest calls it; the rest are editor functions).
//
// PURPOSE: Flow 2's hold (sprint 7.2): while the consistency test (39e) finds Flow 2 grading the same work differently, new feedback waits for the teacher instead of posting.
//
// THE RULE (decided 2026-12-07): when 39e's consistencyBelow_ says re-grades
// agree on fewer milestones than the threshold (80% unless
// CONSISTENCY_MIN_AGREEMENT says otherwise), going by the newest version of
// Flow 2 with enough compared, 37's harvest holds each new result: its
// FlowInput row and staging row become HELD (the lane is freed, so the
// turnstile never times it out), and the doc's header and the student's card
// say "your teacher may be reviewing this feedback". Nothing reaches the
// student's doc, the Ledger or the evidence. A held result is never released by the system, even once
// agreement recovers: only the teacher releases it (releaseHeldFeedback),
// after reading it in FlowInput's GeminiFullOutput cell and, if they choose,
// editing it there, or from the Teacher Dashboard's held row (39i). A held
// result whose student has submitted again since is superseded on release,
// never delivered over the newer one.
//
// DATA BOUNDARY: reads and writes FlowInput and STAGING_PIPELINE rows and the
// doc's header line; logs row numbers and counts only, no student name,
// email or text.
// =============================================================================

// FI_HELD, FI_RELEASED and FI_SUPERSEDED, and the rows' reader and release,
// are in 39h, which the Teacher Dashboard loads too (39i's held-feedback panel).
function fiHeldCols_() { return { file: FI.STUDENT_FILE_ID, config: FI.CONFIG_ID, status: FI.READY_STATUS }; }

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

// The held rows: [{ rowNum, configId, fileId, superseded }], oldest first (39h).
function heldFeedbackRows_(fiSheet) {
  return heldRowsIn_(fiSheet.getDataRange().getValues(), fiHeldCols_());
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

// { released, superseded } (39h).
function releaseHeldRows_(fiSheet, rowNums) {
  return releaseHeldIn_(fiSheet, fiHeldCols_(), rowNums);
}
