// =============================================================================
// FILE: 39h_HeldFeedbackRows.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger) AND the
//   Teacher Dashboard (cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: Flow 2's held results (sprint 7.2, 39g) as both projects read and
// release them: which FlowInput rows are HELD, and the release itself. The
// Ledger's editor functions (39g) pass FlowInput's column positions; the
// Teacher Dashboard (39i), which doesn't load 37, passes the columns it
// found by header name. A released row is posted by the Ledger's next
// harvest (37); a held row whose student has submitted again since is
// marked SUPERSEDED, never delivered over the newer one.
//
// DATA BOUNDARY: reads and writes FlowInput's status cell only; logs row
// numbers and counts, no student name, email or text.
// =============================================================================

const FI_HELD = "HELD";
const FI_RELEASED = "RELEASED"; // released by the teacher: the next harvest delivers it, held or not
const FI_SUPERSEDED = "SUPERSEDED";

// The held rows of FlowInput's values (header row first): [{ rowNum,
// configId, fileId, superseded }], oldest first. col: { file, config,
// status }, 0-based. superseded: the same student file and assignment has a
// later FlowInput row.
function heldRowsIn_(data, col) {
  const out = [];
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][col.status]).trim() !== FI_HELD) continue;
    const file = String(data[i][col.file]).trim(), config = String(data[i][col.config]).trim();
    let superseded = false;
    for (let j = i + 1; j < data.length && !superseded; j++) {
      superseded = String(data[j][col.file]).trim() === file && String(data[j][col.config]).trim() === config;
    }
    out.push({ rowNum: i + 1, configId: config, fileId: file, superseded: superseded });
  }
  return out;
}

// Releases held rows (every one, or the listed row numbers): { released,
// superseded }. A superseded row is marked SUPERSEDED, never delivered: the
// student's later submission gets its own feedback.
function releaseHeldIn_(fiSheet, col, rowNums) {
  const only = Array.isArray(rowNums) && rowNums.length ? rowNums.map(Number) : null;
  const out = { released: 0, superseded: 0 };
  heldRowsIn_(fiSheet.getDataRange().getValues(), col).forEach(function (h) {
    if (only && only.indexOf(h.rowNum) === -1) return;
    fiSheet.getRange(h.rowNum, col.status + 1).setValue(h.superseded ? FI_SUPERSEDED : FI_RELEASED);
    out[h.superseded ? "superseded" : "released"]++;
  });
  Logger.log("[Held] Released " + out.released + " (posted at the next harvest); superseded " + out.superseded + ".");
  return out;
}
