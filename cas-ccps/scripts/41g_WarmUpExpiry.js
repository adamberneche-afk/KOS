// =============================================================================
// FILE: 41g_WarmUpExpiry.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. Called from 41: buildWarmUpFlowInputs (before a
// Flow 3 input is written) and wfbApplyFlow3_ (before a doc or text box is made).
//
// PURPOSE: A warm-up not delivered by the end of its lesson day is EXPIRED and never sent, so a backlog that clears late never reaches students with old dates.
//
// A warm-up is answered on its lesson day. An EXPIRED one has no doc, no
// text box and no WarmUpRegistry row, so 25 never scores it, 80's points
// leave it out (no 0, no points possible), 13 doesn't show it and 34's
// watchdog counts it as final. The anchor fallback (41), the repair of
// failed warm-ups (41) and the morning check (86) already deliver only a
// warm-up whose day hasn't passed; this holds Studio's own returns to the
// same rule. A paused Flow 3 (00k) leaves its rows alone: they expire once
// it runs again. A row with no readable lesson date is never expired.
//
// DATA: writes one status cell per row in WarmUpQueue; nothing about a
// student leaves the sheet.
// =============================================================================

const WQ_EXPIRED = "EXPIRED";

// True when the row is EXPIRED, or a warm-up past its lesson day, which it
// then marks EXPIRED. With ss, the row's Flow 3 input rows are finished too,
// so no retry or fallback sends Studio the job again.
function wfbExpireIfPast_(ss, wqSheet, row, sheetRow, queueId) {
  const status = String(row[WQ.STATUS] || "").trim();
  if (status === WQ_EXPIRED) return true;
  if (status !== WFB_TRIGGER_STATUS[3] && status !== WFB_TRIGGER_STATUS[5]) return false;
  const day = wfbNormalizeDateIso_(row[WQ.LESSON_DATE]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= localYmd_(new Date())) return false;
  wqSheet.getRange(sheetRow, WQ.STATUS + 1).setValue(WQ_EXPIRED);
  row[WQ.STATUS] = WQ_EXPIRED;
  if (ss) wfbConsumeInputRow_(ss, 3, queueId);
  return true;
}

// The note on a harvested return: a fallback is delivered but noted so 34c
// can count it; an expired warm-up is noted as not sent.
function wfbHarvestNote_(outcome) {
  if (outcome.expired) return WQ_EXPIRED + ": lesson day passed, not sent";
  return outcome.fallback ? WFB_ANCHOR_FALLBACK + ": " + outcome.fallback : "";
}
