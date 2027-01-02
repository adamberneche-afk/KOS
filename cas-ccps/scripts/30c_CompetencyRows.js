// =============================================================================
// FILE: 30c_CompetencyRows.js
// INCLUDE IN: cas-ccps:central-ledger, cas-ccps:teacher-dashboard
// TRIGGERS: none.
//
// PURPOSE: The two things every file that touches a rating's row does the
// same way: append a row that holds a competency ID, and pick the
// SCRSuggestions row that stands for a student and competency.
//
//   appendCompetencyRow_(sheet, row, idCol)   appendRow, with the ID as text
//   scrStandingRows_(data, cols)              one SCRSuggestions row per pair
//
// Reading an ID back is competencyIdText_ (00). 37b repairs the cells stored
// before every writer came through here.
//
// DATA: moves student rows inside the Ledger; logs nothing.
// =============================================================================

// The IDs Sheets reads as a month: "8175-1" to "8175-12".
const COMPETENCY_ID_READS_AS_DATE = /^\d{4}-(0?[1-9]|1[0-2])$/;

// Appends `row` (idCol 0-based), then writes an ID Sheets would read as a
// date again as text. appendRow stays the write: it is the one that can't
// land on a row another project is adding. When another project's row got in
// between, the last row isn't this one and is left alone; this one then holds
// a date, which competencyIdText_ reads back.
function appendCompetencyRow_(sheet, row, idCol) {
  sheet.appendRow(row);
  const id = String(row[idCol]);
  if (!COMPETENCY_ID_READS_AS_DATE.test(id)) return;
  const at = sheet.getLastRow(), last = sheet.getRange(at, 1, 1, row.length).getValues()[0];
  if (String(last[0]) !== String(row[0]) || competencyIdText_(last[idCol]) !== id) return;
  sheet.getRange(at, idCol + 1).setNumberFormat("@").setValue(id);
}

// The SCRSuggestions row that stands for each student and competency:
// [{ email, comp, status, decided, at, row, rowNumber }]. data is the whole
// tab, header first; cols is the caller's column map (30's SCRS, 95's
// DASHBOARD_SCRS). A pair can hold extra rows, added by weekly runs that
// didn't recognize an ID stored as a date: a decided row stands over one that
// isn't, then the newest decision, then the lowest row.
function scrStandingRows_(data, cols) {
  const byPair = new Map();
  data.forEach(function (row, i) {
    const email = String(row[cols.STUDENT_EMAIL] || "").trim(), comp = competencyIdText_(row[cols.COMPETENCY_ID]);
    if (!i || !email || !comp) return;
    const status = String(row[cols.STATUS]).trim(), decided = status === "CONFIRMED" || status === "OVERRIDDEN";
    const p = { email: email, comp: comp, status: status, decided: decided, at: decided ? sheetTimestampMs_(row[cols.CONFIRMED_AT]) || 0 : 0,
      row: row, rowNumber: i + 1 };
    const key = email.toLowerCase() + "|" + comp, prior = byPair.get(key);
    if (!prior || (p.decided === prior.decided ? p.at >= prior.at : p.decided)) byPair.set(key, p);
  });
  return Array.from(byPair.values());
}
