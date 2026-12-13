// =============================================================================
// FILE: 39i_HeldFeedbackTeacher.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: Held feedback (7.2) read and released from the Teacher Dashboard.
// While Flow 2's re-grades disagree (39g), a new result waits in FlowInput
// as HELD and the student's row on the dashboard says "Feedback held for
// you". Its button opens 39j's panel: Flow 2's result as it came back (the
// GeminiFullOutput cell), and Release, which marks it RELEASED so the
// Ledger's next harvest posts it to the student's doc, as
// releaseHeldFeedback() does from the editor. To change the wording first,
// the teacher edits that cell in FlowInput; the panel names the row.
//
// WHO CAN CALL: both functions check _isAuthorizedTeacher_() first and act
// only on a Ledger row of this teacher's. The dashboard doesn't load 37, so
// FlowInput's columns are found by header name (00g); the rows themselves
// are read and released by 39h, as the Ledger's editor functions do.
// DATA BOUNDARY: the result's text goes only to the teacher's page; the log
// holds counts.
// =============================================================================

const HF_FI_HEADERS = { file: "StudentFileID", config: "ConfigID", status: "ReadyStatus", output: "GeminiFullOutput" };

/** Teacher: the held results for one student's work (its Ledger ConfigID). */
function getHeldFeedback(studentConfigId) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    return _hfHeld_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, studentConfigId).result;
  } catch (e) {
    Logger.log("[S39i] getHeldFeedback failed: " + e.message);
    return { success: false, error: "The held feedback could not be read." };
  }
}

/** Teacher: releases one student's held results; the Ledger's next harvest posts them. */
function releaseHeldFeedbackFor(studentConfigId) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const found = _hfHeld_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, studentConfigId);
    if (!found.result.success) return found.result;
    if (!found.rowNums.length) return Object.assign(found.result, { note: "Nothing is held for this work now." });
    const out = releaseHeldIn_(found.sheet, found.col, found.rowNums);
    return { success: true, released: out.released, superseded: out.superseded,
      note: out.released ? "Released. It reaches the student's doc at the next harvest, within a few minutes."
        : "The student has submitted again since, so this one won't be posted; the newer work gets its own feedback." };
  } catch (e) {
    Logger.log("[S39i] releaseHeldFeedbackFor failed: " + e.message);
    return { success: false, error: "It could not be released. Try again." };
  } finally {
    lock.releaseLock();
  }
}

// { result, sheet, col, rowNums }: result is what the panel shows ({ success,
// items: [{ row, text, superseded }], released }); rowNums the held rows to
// release. Fails closed: a ConfigID on no row of this teacher's is "not in
// your classes".
function _hfHeld_(ss, cfg, studentConfigId) {
  const id = String(studentConfigId || "").trim();
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const none = function (error) { return { result: { success: false, error: error }, rowNums: [] }; };
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const rows = ledger && ledger.getLastRow() > 1 ? ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues() : [];
  const mine = id && teacher ? rows.filter(function (r) {
    return String(r[LEDGER.CONFIG_ID]).trim() === id && String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() === teacher;
  })[0] : null;
  if (!mine) return none("This work is not in your classes.");
  const fileId = String(mine[LEDGER.FILE_ID]).trim();
  const sheet = ss.getSheetByName(TABS.flowInput);
  if (!sheet || sheet.getLastRow() < 2) return Object.assign(none(""), { result: { success: true, items: [], released: false } });
  const data = sheet.getDataRange().getValues();
  const col = hdrMap_(data[0], HF_FI_HEADERS, TABS.flowInput);
  const held = heldRowsIn_(data, col).filter(function (h) { return fileId && h.fileId === fileId; });
  const released = data.some(function (r) { return String(r[col.file]).trim() === fileId && String(r[col.status]).trim() === FI_RELEASED; });
  return {
    sheet: sheet, col: col, rowNums: held.map(function (h) { return h.rowNum; }),
    result: { success: true, released: released, items: held.map(function (h) {
      return { row: h.rowNum, text: String(data[h.rowNum - 1][col.output] || ""), superseded: h.superseded };
    }) }
  };
}

// The panel's markup and script (39j_HeldFeedbackPanel.html), for 07's page.
function heldFeedbackPanelHtml_() {
  return renderPageTemplate_("39j_HeldFeedbackPanel", {});
}
