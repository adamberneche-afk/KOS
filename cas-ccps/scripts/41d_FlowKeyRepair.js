// =============================================================================
// FILE: 41d_FlowKeyRepair.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. Run previewFlowKeyRepair(), then repairFlowKeyReturns(), from the editor.
//
// PURPOSE: Puts back through the harvest the warm-up returns that failed only because Studio wrote their QueueID with extra characters.
//
// WHICH RETURNS: a WarmUpFlowReturn row (Flow 3 or 4) the harvest marked
// FAILED with "No WarmUpQueue row", whose QueueID, cleaned by 00c's
// flowKey_, names a WarmUpQueue row that still waits for that flow: Flow 3's
// PENDING with a lesson date today or later (a past day's warm-up isn't made
// late), Flow 4's PENDING_EVAL. One return per job, the newest; its QueueID
// cell is rewritten clean and its HarvestStatus, Attempts and Error cleared,
// so the next harvest (41, in the Ledger cycle) applies it as it would have.
// The rest are left as they are and counted.
//
// DATA: counts only in the log; no student, queue ID or answer text.
// =============================================================================

const FKR_NO_ROW = "No WarmUpQueue row for Queue_ID";

function previewFlowKeyRepair() { return runRecorded_("previewFlowKeyRepair", previewFlowKeyRepairRecorded_, this, arguments); }
function previewFlowKeyRepairRecorded_() { return flowKeyRepair_(true); }
function repairFlowKeyReturns() { return flowKeyRepair_(false); }

function flowKeyRepair_(dryRun) {
  const ctx = wfbLedger_();
  const out = { dryRun: dryRun, failedOnKey: 0, requeued: 0, alreadyDone: 0, pastDay: 0, noQueueRow: 0, olderCopies: 0 };
  const ret = ctx.ss.getSheetByName(TABS.warmUpFlowReturn);
  const wqSheet = ctx.ss.getSheetByName(ctx.cfg.tabs.warmUpQueue);
  if (!ret || !wqSheet || ret.getLastRow() < 2) return _fkrLog_(out);
  const lock = LockService.getDocumentLock(); // the harvest's lock (41)
  if (!dryRun && !lock.tryLock(30000)) throw new Error("The warm-up harvest is running; try again in a minute.");
  try {
    const queue = {};
    if (wqSheet.getLastRow() > 1) {
      wqSheet.getRange(2, 1, wqSheet.getLastRow() - 1, WQ_BASE_WIDTH).getValues().forEach(function (r) {
        queue[String(r[WQ.QUEUE_ID]).trim()] = { status: String(r[WQ.STATUS]).trim(), date: wfbNormalizeDateIso_(r[WQ.LESSON_DATE]) };
      });
    }
    const today = localYmd_(new Date());
    const rows = ret.getRange(2, 1, ret.getLastRow() - 1, WFB_RETURN_HEADERS.length).getValues();
    const seen = {};
    for (let i = rows.length - 1; i >= 0; i--) { // newest first
      const r = rows[i];
      const flow = Number(r[WFB_RET.FLOW]);
      const raw = String(r[WFB_RET.QUEUE_ID]).trim();
      const key = flowKey_(raw);
      if ([3, 4].indexOf(flow) === -1 || String(r[WFB_RET.HARVEST_STATUS]).trim() !== "FAILED" ||
          String(r[WFB_RET.ERROR]).indexOf(FKR_NO_ROW) !== 0 || key === raw) continue;
      out.failedOnKey++;
      const q = queue[key];
      if (!q) { out.noQueueRow++; continue; }
      if (seen[flow + "|" + key]) { out.olderCopies++; continue; }
      seen[flow + "|" + key] = true;
      const waiting = flow === 3 ? q.status === "PENDING" : q.status === "PENDING_EVAL";
      if (!waiting) { out.alreadyDone++; continue; }
      if (flow === 3 && q.date < today) { out.pastDay++; continue; }
      out.requeued++;
      if (dryRun) continue;
      ret.getRange(i + 2, WFB_RET.QUEUE_ID + 1).setValue(key);
      wfbMarkReturn_(ret, i + 2, "", "", 0);
    }
  } finally {
    if (!dryRun) lock.releaseLock();
  }
  return _fkrLog_(out);
}

function _fkrLog_(out) {
  Logger.log("[S41d] " + (out.dryRun ? "Preview (nothing changed): " : "Repaired: ") + JSON.stringify(out) +
    (out.dryRun && out.requeued ? " Run repairFlowKeyReturns() to send these " + out.requeued + " back through the harvest." : ""));
  return out;
}
