// =============================================================================
// FILE: 39g_HeldFeedback.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37's harvest calls it; the rest are editor functions).
//
// PURPOSE: Flow 2's hold (sprint 7.2): while the consistency test (39e) finds Flow 2 grading the same work differently, new feedback waits for the teacher instead of posting. The quote check (37c) holds a result the same way.
//
// THE RULE (decided 2026-12-07): when 39e's consistencyBelow_ says re-grades
// agree on fewer milestones than the threshold (80% unless
// CONSISTENCY_MIN_AGREEMENT says otherwise), going by the newest version of
// Flow 2 with enough compared, 37's harvest holds each new result: its
// FlowInput row and staging row become HELD (the lane is freed, so the
// turnstile never times it out), and the doc's header and the student's card
// say "your teacher may be reviewing this feedback". Nothing reaches the
// student's doc, the Ledger or the evidence. A held result is never released by the system, even once
// agreement recovers: only the teacher releases it, from the Teacher
// Dashboard's held row (39i), where they read it and can change its words, or
// here (releaseHeldFeedback) after reading FlowInput's GeminiFullOutput cell. A held
// result whose student has submitted again since is superseded, never
// delivered over the newer one, and never keeps the newer one from being checked.
//
// DATA BOUNDARY: reads and writes FlowInput, STAGING_PIPELINE and ReviewQueue rows' statuses and the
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
  const ref = Number(row[FI.STAGING_ROW_REF]), file = String(row[FI.STUDENT_FILE_ID]).trim(), config = String(row[FI.CONFIG_ID]).trim();
  if (stagingSheet && ref >= 2) {
    const named = String(stagingSheet.getRange(ref, STG_STUDENT_FILE_ID + 1).getValue()).trim() === file &&
      String(stagingSheet.getRange(ref, STG_CONFIG_ID + 1).getValue()).trim() === config;
    const open = function (status) { return _fiStagingRowOpen_(stagingSheet, ref, file, config, [status], _fiArmedAtMs_(row)); };
    const at = open("IN_PROCESS") || (named ? ref : open("ERROR_TIMEOUT"));
    if (at) stagingSheet.getRange(at, STG_STATUS + 1).setValue(FI_HELD);
  }
  setDocFeedbackStatus_(feedbackDocId, FI_HELD, {});
}

// What flow2CloseHolds_ would close, from STAGING_PIPELINE's rows (no header)
// and FlowInput's (header first; up to ReadyStatus): { rows: FlowInput row
// numbers newer work replaced, lanes: [{ i, replaced }] of STAGING_PIPELINE }.
// The builder's check (37, for 64) asks it too, so the two can't disagree.
function flow2HoldsPlan_(staging, fiRows) {
  const out = { rows: [], lanes: [] };
  const isHeld = function (r) { return String(r[STG_STATUS]).trim() === FI_HELD; };
  if (!staging.some(isHeld) && !fiRows.some(function (r) { return String(r[FI.READY_STATUS]).trim() === FI_HELD; })) return out;
  const keyOf = function (r, file, config) { return String(r[file]).trim() + "|" + String(r[config]).trim(); };
  const waits = {}, newer = {}, last = {};
  heldRowsIn_(fiRows, fiHeldCols_()).forEach(function (h) {
    if (!h.superseded) return;
    newer[h.fileId + "|" + h.configId] = true;
    out.rows.push(h.rowNum);
  });
  fiRows.slice(1).forEach(function (r) {
    if (!/^(HARVESTED|SUPERSEDED|ERROR_.*)$/.test(String(r[FI.READY_STATUS]).trim())) waits[keyOf(r, FI.STUDENT_FILE_ID, FI.CONFIG_ID)] = true;
  });
  staging.forEach(function (r, i) { last[keyOf(r, STG_STUDENT_FILE_ID, STG_CONFIG_ID)] = i; });
  staging.forEach(function (r, i) {
    const key = keyOf(r, STG_STUDENT_FILE_ID, STG_CONFIG_ID), replaced = last[key] > i;
    if (isHeld(r) && (!waits[key] || (newer[key] && replaced))) out.lanes.push({ i: i, replaced: replaced });
  });
  return out;
}

// Nothing stays shut behind a held row (37's builder calls this each run). A
// held result whose student's newer work went to the checker is SUPERSEDED: its
// FlowInput row, its staging row and its queue row, which would refuse every
// later Submit while open. A held submission with nothing left to post is
// COMPLETE when its result was posted (another row was marked for it), else
// ERROR_EVALUATION: 03 closes either, and tells the teacher of the second.
function flow2CloseHolds_(adminSs, cfg, stagingSheet, stagingData, fiSheet, fiData) {
  // FlowInput as it is now, with the rows this run built; without the AI's answers and the prompts.
  const rows = fiSheet.getRange(1, 1, fiSheet.getLastRow(), FI.READY_STATUS + 1).getValues();
  const staging = stagingData.slice(1), plan = flow2HoldsPlan_(staging, rows);
  plan.rows.forEach(function (n) {
    fiSheet.getRange(n, FI.READY_STATUS + 1).setValue(FI_SUPERSEDED);
    if (fiData[n - 1]) _fiScrubEarlierParts_(fiSheet, n, fiData[n - 1][FI.PROMPT_TEXT]);
  });
  plan.lanes.forEach(function (l) {
    const r = staging[l.i];
    // The newest FlowInput row of the work, asked no earlier than this submission began.
    const mine = fiData.filter(function (f, i) { return i > 0 && String(f[FI.STUDENT_FILE_ID]).trim() === String(r[STG_STUDENT_FILE_ID]).trim() && String(f[FI.CONFIG_ID]).trim() === String(r[STG_CONFIG_ID]).trim(); }).pop();
    const posted = !!mine && String(mine[FI.READY_STATUS]).trim() === "HARVESTED" && !(_fiArmedAtMs_(mine) < sheetTimestampMs_(r[STG_TIMESTAMP]));
    const to = l.replaced ? FI_SUPERSEDED : posted ? "COMPLETE" : "ERROR_EVALUATION";
    stagingSheet.getRange(l.i + 2, STG_STATUS + 1).setValue(to);
    Logger.log("[S39g] Staging row " + (l.i + 2) + " was still HELD with nothing to post: " + to + ".");
    if (!l.replaced) return;
    const queue = adminSs.getSheetByName(cfg.tabs.reviewQueue), ref = Number(r[STG_QUEUE_ROW_REF]);
    const cell = queue && ref >= 2 && ref <= queue.getLastRow() ? queue.getRange(ref, RVQ.STATUS + 1) : null;
    if (cell && String(cell.getValue()).trim() === "STAGED") cell.setValue(FI_SUPERSEDED);
  });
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
  lines.unshift(held.length ? held.length + " Flow 2 result(s) held. Read each, and change its words if you want, from its row on the " +
    "Teacher Dashboard (Read and release). Here, releaseHeldFeedback() posts them all, or releaseHeldFeedback([rows]) only those." : "No Flow 2 feedback is held.");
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
