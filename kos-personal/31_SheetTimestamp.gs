// ================================================================
// 31_SheetTimestamp.gs — KOS v8.0
// BOUND TO: kos-personal (main flat-folder project)
//
// PURPOSE: Reads a timestamp cell a Studio flow wrote as text ("October 20, 2026 at 3:29 AM EDT").
//
// The Returned_At column of STUDIO_RETURN, REGISTRAR_RETURN,
// VECTOR_ITEM_RETURN and COG_REVIEW_RETURN is written by each flow's own
// "add row" step, which can write "Now." as text that new Date() reads as
// NaN. Shared with cas-ccps, which found the same thing on 2026-10-21.
// ================================================================

// ===== BEGIN sheet timestamp: generated from shared/sheet-timestamp/sheet-timestamp.js by tools/flow-harness-sync/sync-sheet-timestamp.js. Edit there, then run it. =====
// A timestamp cell as milliseconds, or NaN. Apps Script writes a Date; a Studio flow writes "Now." as text ("October 20,
// 2026 at 3:29 AM EDT", or "at 4 AM EDT"), at times with quotes or invisible characters around it: new Date() reads neither.
const SHEET_TS_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SHEET_TS_ZONES = { EDT: -4, EST: -5, CDT: -5, CST: -6, MDT: -6, MST: -7, PDT: -7, PST: -8, UTC: 0, GMT: 0 };
function sheetTimestampMs_(value) {
  const direct = new Date(value).getTime();
  if (!isNaN(direct)) return direct;
  const text = String(value || "").replace(/[^A-Za-z0-9,:.]+/g, " ").trim();
  const m = /^([a-z]+)\.? (\d{1,2}), (\d{4})(?: at)? (\d{1,2})(?::(\d{2}))?(?::(\d{2}))? ?([ap]m) ([a-z]{3})$/i.exec(text);
  if (!m) return NaN;
  const month = SHEET_TS_MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const zone = SHEET_TS_ZONES[m[8].toUpperCase()];
  const hour = Number(m[4]) % 12 + (m[7].toLowerCase() === "pm" ? 12 : 0);
  if (month < 0 || zone === undefined || Number(m[4]) > 12) return NaN;
  return Date.UTC(Number(m[3]), month, Number(m[2]), hour - zone, Number(m[5] || 0), Number(m[6] || 0));
}
// ===== END sheet timestamp =====

// A timestamp cell as milliseconds, or 0 when it can't be read (a blank cell,
// or text in no form sheetTimestampMs_ knows): for "oldest" and "latest" sums.
function sheetTimeMsOrZero_(value) {
  const t = sheetTimestampMs_(value);
  return isNaN(t) ? 0 : t;
}
