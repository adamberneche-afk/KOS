// =============================================================================
// FILE: 41g_WarmUpExpiry.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. Called from 41: buildWarmUpFlowInputs (before a
// Flow 3 input is written, when a Flow 4 one can't be, and once its retries are
// done) and wfbApplyFlow3_
// (before a doc or text box is made).
//
// PURPOSE: Ends the warm-up jobs nothing will finish: one not delivered by the end of its lesson day is EXPIRED and never sent, and an answer that can't be sent to Studio, or that Studio never scored, is EVAL_ERROR, for the teacher to score.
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
// An answer waiting on Flow 4 (PENDING_EVAL) that Studio never scored, every
// retry included, or whose Doc can no longer be read, is EVAL_ERROR, as one whose score couldn't be used is (41's
// harvest). Its points are left out (80), 13 says it couldn't be checked, the
// teacher can score it (80d), 34c counts it each night, and
// rescoreEvalErrorWarmUps() (41) can ask again. A score that comes back late is
// still used, unless the teacher gave one first.
//
// DATA: writes one status cell per row in WarmUpQueue, and for an unanswered
// job one WarmUpFlowReturn row (a queue ID and the reason); nothing about a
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

// An answer Flow 4's input couldn't be built from: its Doc can't be opened, or
// its text box is gone. It is tried each cycle through the day after the lesson,
// when the nightly run (25) read it; after that it is EVAL_ERROR.
function wfbCloseUnreadable_(wqSheet, row, sheetRow) {
  const day = wfbNormalizeDateIso_(row[WQ.LESSON_DATE]), now = new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= localYmd_(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return;
  wqSheet.getRange(sheetRow, WQ.STATUS + 1).setValue("EVAL_ERROR");
  Logger.log("[WFB] " + row[WQ.QUEUE_ID] + ": its answer can't be read again: EVAL_ERROR, for the teacher to score.");
}

// Flow 4 inputs that have had every retry and are stale again, with nothing in
// WarmUpFlowReturn: the queue row becomes EVAL_ERROR, a FAILED return row says
// why, and the inputs are finished. Not while Flow 4 is paused (00k). Answers
// { unanswered: n }, or {} when there are none.
function wfbCloseUnanswered_(ss, flow4Tab, wqSheet, now) {
  if (flowPaused_(4) || flow4Tab.getLastRow() <= 1) return {};
  const rows = flow4Tab.getRange(2, 1, flow4Tab.getLastRow() - 1, 3).getValues(), tries = {};
  const id = function (r) { return String(r[1]).trim(); }, status = function (r) { return String(r[2]).trim(); };
  rows.forEach(function (r) { if (status(r) === "RETRIED") tries[id(r)] = (tries[id(r)] || 0) + 1; });
  const stale = rows.filter(function (r) {
    return id(r) && status(r) === "READY" && (tries[id(r)] || 0) >= WFB_MAX_INPUT_RETRIES &&
      !(now.getTime() - sheetTimestampMs_(r[0]) < WFB_INPUT_RETRY_AFTER_MS);
  });
  if (!stale.length) return {};
  const ret = wfbTab_(ss, TABS.warmUpFlowReturn, WFB_RETURN_HEADERS), returned = {};
  if (ret.getLastRow() > 1) {
    ret.getRange(2, 1, ret.getLastRow() - 1, WFB_RETURN_HEADERS.length).getValues().forEach(function (r) {
      if (Number(r[WFB_RET.FLOW]) === 4) returned[flowKey_(r[WFB_RET.QUEUE_ID])] = true;
    });
  }
  let n = 0;
  stale.forEach(function (r) {
    const found = returned[id(r)] ? null : wfbFindQueueRow_(wqSheet, id(r));
    if (!found || String(found.row[WQ.STATUS] || "").trim() !== WFB_TRIGGER_STATUS[4]) return;
    ret.appendRow([now, 4, id(r), "", "FAILED", 0, WFB_NO_RETURN_REASON]);
    wqSheet.getRange(found.sheetRow, WQ.STATUS + 1).setValue("EVAL_ERROR");
    wfbConsumeInputRow_(ss, 4, id(r));
    returned[id(r)] = true;
    n++;
  });
  if (n) Logger.log("[WFB] " + n + " answer(s) Studio never scored: EVAL_ERROR, for the teacher to score.");
  return n ? { unanswered: n } : {};
}

// True for a WarmUpFlowReturn row the system wrote for a job Studio never
// answered: no output, and an anchor sent instead (Flow 3) or the reason (Flow 4).
function wfbNoAnswerRow_(row) {
  const error = String(row[WFB_RET.ERROR] || "").trim();
  return !String(row[WFB_RET.RAW_OUTPUT] || "").trim() &&
    (error.indexOf(WFB_ANCHOR_FALLBACK) === 0 || error === WFB_NO_RETURN_REASON);
}

// The note on a harvested return: a fallback is delivered but noted so 34c
// can count it; an expired warm-up is noted as not sent.
function wfbHarvestNote_(outcome) {
  if (outcome.expired) return WQ_EXPIRED + ": lesson day passed, not sent";
  return outcome.fallback ? WFB_ANCHOR_FALLBACK + ": " + outcome.fallback : "";
}
