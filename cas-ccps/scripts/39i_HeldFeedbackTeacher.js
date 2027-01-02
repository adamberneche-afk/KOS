// =============================================================================
// FILE: 39i_HeldFeedbackTeacher.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: Held feedback (7.2) read and released from the Teacher Dashboard.
// While Flow 2's re-grades disagree (39g), or when a result quotes words the
// student's work doesn't have (37c), it waits in FlowInput as HELD and the
// student's row on the dashboard says "Feedback held for you". Its button
// opens 39j's panel: why it waits, the result, its words in a box the
// teacher can change, and Release, which marks it RELEASED so the Ledger's
// next harvest posts it to the student's doc, as releaseHeldFeedback() does
// from the editor.
//
// CHANGING THE WORDS: the box holds only what the student reads (39h's
// resultHalves_). The lines the harvest reads stay here and go back under the
// teacher's words unchanged, so the result, the evidence and the rating are
// still the AI's; "Change result" (94b) changes those once it is posted. A
// changed result starts with HF_CHANGED_NOTE, so the student isn't told the
// AI wrote words the teacher did. Refused: an empty box, a line only the
// system writes (00f), and a result that changed since it was opened.
//
// WHO CAN CALL: both functions check _isAuthorizedTeacher_() first and act
// only on a Ledger row of this teacher's. The dashboard doesn't load 37, so
// FlowInput's columns are found by header name (00g); the rows themselves
// are read and released by 39h, as the Ledger's editor functions do.
// DATA BOUNDARY: the result's words go only to the teacher's page, and a
// change only to the same FlowInput cell; the log holds counts.
// =============================================================================

const HF_FI_HEADERS = { file: "StudentFileID", config: "ConfigID", status: "ReadyStatus", output: "GeminiFullOutput" };
const HF_CHANGED_NOTE = "Your teacher changed the wording of this feedback before you got it.";
const HF_MAX_CHARS = 45000; // a cell holds 50,000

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

/**
 * Teacher: releases one student's held results; the Ledger's next harvest
 * posts them. shown is what the panel showed, { row, was }, was being the words
 * it was given; with { words } too when the teacher changed them. A result the
 * teacher hasn't been shown is never released.
 */
function releaseHeldFeedbackFor(studentConfigId, shown) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const found = _hfHeld_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, studentConfigId);
    if (!found.result.success) return found.result;
    if (!found.rowNums.length) return Object.assign(found.result, { note: "Nothing is held for this work now. If the student has submitted again since, the newer work gets its own feedback." });
    const change = !!shown && typeof shown.words === "string";
    const item = found.result.items.filter(function (x) { return !x.superseded; }).pop();
    if (item ? !shown || item.row !== Number(shown.row) || item.words !== String(shown.was) : change) {
      return { success: false, error: "This feedback changed since you opened it, so nothing was sent. " +
        (change ? "Copy your words, close this, and open it again." : "Refresh the page and open it again.") };
    }
    if (change) {
      const next = _hfChanged_(found, item, shown.words);
      if (next.error) return { success: false, error: next.error };
      found.sheet.getRange(item.row, found.col.output + 1).setValue(next.text);
    }
    const out = releaseHeldIn_(found.sheet, found.col, found.rowNums);
    return { success: true, released: out.released, superseded: out.superseded,
      note: out.released ? "Released" + (change ? " with your changes" : "") + ". It reaches the student's doc at the next harvest, within a few minutes."
        : "The student has submitted again since, so this one won't be posted; the newer work gets its own feedback." };
  } catch (e) {
    Logger.log("[S39i] releaseHeldFeedbackFor failed: " + e.message);
    return { success: false, error: "It could not be released. Try again." };
  } finally {
    lock.releaseLock();
  }
}

// The shown result with the teacher's words: { text }, or { error }.
function _hfChanged_(found, item, typed) {
  let words = typed.replace(/\r\n?/g, "\n").trim();
  if (!words) return { error: "The box is empty. Write something for the student, or undo your changes." };
  if (matchSystemText_(words)) { // not findSystemText_, which counts a student's
    return { error: "Your words have a line only the system can write, such as one starting [SYSTEM:. Take it out, then release." };
  }
  if (words.indexOf(HF_CHANGED_NOTE) !== 0) words = HF_CHANGED_NOTE + "\n\n" + words;
  const text = words + "\n\n" + found.lines[item.row];
  if (text.length > HF_MAX_CHARS) return { error: "That is too long to send. Shorten it, then release." };
  return { text: text };
}

// { result, sheet, col, rowNums, lines }: result is what the panel shows
// ({ success, items: [{ row, words, result, quotes, superseded }], released }), where
// result is "Passed", "Revise" or ""; quotes the ones not found in the work
// ([] when it waits for the re-grades); rowNums the held rows to release; lines
// each one's harvest lines, by row, which stay on the server. Fails closed: a
// ConfigID on no row of this teacher's is "not in your classes".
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
  const lines = {};
  const released = data.some(function (r) { return String(r[col.file]).trim() === fileId && String(r[col.status]).trim() === FI_RELEASED; });
  return {
    sheet: sheet, col: col, lines: lines, rowNums: held.map(function (h) { return h.rowNum; }),
    result: { success: true, released: released, items: held.map(function (h) {
      const half = resultHalves_(data[h.rowNum - 1][col.output]);
      lines[h.rowNum] = half.lines;
      const stamp = /\[SYSTEM: (APPROVED|REVISION_REQUIRED)\]/.exec(half.lines);
      return { row: h.rowNum, words: _fiPassedRevisionsHeading_(half.words, stamp && stamp[1]),
        result: !stamp ? "" : stamp[1] === "APPROVED" ? "Passed" : "Revise", quotes: heldQuotes_(data[h.rowNum - 1][col.output]), superseded: h.superseded };
    }) }
  };
}

// The panel's markup and script (39j_HeldFeedbackPanel.html), for 07's page.
function heldFeedbackPanelHtml_() {
  return renderPageTemplate_("39j_HeldFeedbackPanel", {});
}
