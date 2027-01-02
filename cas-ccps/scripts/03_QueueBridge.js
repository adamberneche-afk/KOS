// =============================================================================
// FILE: 03_QueueBridge.js
// BOUND TO: Central Ledger spreadsheet
// PURPOSE: Moves PENDING ReviewQueue rows into the staging pipeline, and closes out finished evaluations on the queue and the Ledger.
// TRIGGERS: both run inside the Ledger cycle (64, installLedgerCycle()):
//   bridgeQueue              — every 1 minute
//   backPropagateCompletions — every 1 minute (every 2 before 2026-11-14,
//                              a cadence only the cycle could give)
// =============================================================================

// Ledger columns: 00_SharedConfig.js's LEDGER (this file's copy was folded in
// 2026-11-21, structure audit 3.1).

// ReviewQueue columns: 00_SharedConfig.js's RVQ (folded in 2026-11-21).

// STAGING_PIPELINE column indices (0-based)
// Schema: Timestamp | QueueRowRef | StudentFileID | ConfigID | TeacherEmail | Status
// Prefixed STG_ (not SP_) — SP_ is 23_StudentProfileManager.js's prefix for
// the unrelated StudentProfiles sheet, and both files share the Central
// Ledger project's global scope. SP_TEACHER_EMAIL=4 here vs. SP_TEACHER_EMAIL=3
// there was a real duplicate-declaration crash, caught by
// tools/gas-lint/check.js, not just a naming coincidence.
const STG_TIMESTAMP       = 0;
const STG_QUEUE_ROW_REF   = 1;
const STG_STUDENT_FILE_ID = 2;
const STG_CONFIG_ID       = 3;
const STG_TEACHER_EMAIL   = 4;  // Added for per-teacher lane routing in Script 06
const STG_STATUS          = 5;  // Shifted from 4 → 5 with TeacherEmail insertion

// ---------------------------------------------------------------------------
// bridgeQueue — moves PENDING ReviewQueue rows to STAGING_PIPELINE
// Deduplication: checks both already-staged refs AND recent queue rows
// for the same fileId to prevent duplicate evaluations from rapid clicks
//
// LOCKED: this runs on a 1-minute time trigger, same as
// 06_StagingPipeline_Turnstile.js's runStagingTurnstile — which already
// takes a lock for exactly this reason, but this function didn't. Apps
// Script does not serialize overlapping trigger firings on its own; if
// one run takes longer than 60 seconds (plausible as ReviewQueue/
// STAGING_PIPELINE grow), a second fires on the same stale
// pre-write snapshot, sees the same PENDING row as not-yet-staged, and
// stages it twice — one student submission gets evaluated twice. Fixed
// by taking the same document lock the Turnstile already uses; a
// congested run stands down instead of racing.
// ---------------------------------------------------------------------------
function bridgeQueue() {
  const lock = LockService.getDocumentLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    Logger.log("[BRIDGE] Parallel run congestion — standing down.");
    return;
  }

  try {
    const cfg          = getConfig_();
    const ss           = SpreadsheetApp.openById(cfg.adminSsId);
    const queueSheet   = ss.getSheetByName(cfg.tabs.reviewQueue);
    const stagingSheet = ss.getSheetByName(cfg.tabs.stagingPipeline);

    if (!queueSheet || !stagingSheet) {
      Logger.log("[BRIDGE] Missing required tabs.");
      return;
    }

    const queueData   = queueSheet.getDataRange().getValues();
    const stagingData = stagingSheet.getDataRange().getValues();

    // Student writing never stays in ReviewQueue: nothing reads it (Flow 2
    // reads the student's Doc). The Student Dashboard no longer stores it,
    // but docs made before the 01 change still append it here directly
    // from their own menu, so empty the column whenever any row has some.
    if (queueData.slice(1).some(r => String(r[RVQ.STUDENT_TEXT]).trim() !== "")) {
      queueSheet.getRange(2, RVQ.STUDENT_TEXT + 1, queueData.length - 1, 1)
        .setValues(queueData.slice(1).map(() => [""]));
      Logger.log("[BRIDGE] Emptied student text from ReviewQueue.");
    }

    // Build set of already-staged QueueRowRefs
    const alreadyStaged = new Set();
    for (let i = 1; i < stagingData.length; i++) {
      alreadyStaged.add(stagingData[i][STG_QUEUE_ROW_REF].toString());
    }

    // Build set of fileIds currently IN_PROCESS or PENDING_INFERENCE in staging
    // This is the deduplication gate — if a doc is already being evaluated,
    // don't stage another request for the same doc
    const inFlight = new Set();
    for (let i = 1; i < stagingData.length; i++) {
      const st = String(stagingData[i][STG_STATUS]).trim();
      // Also treat ERROR_TIMEOUT as in-flight for deduplication purposes
      if (st === "IN_PROCESS" || st === "PENDING_INFERENCE") {
        inFlight.add(stagingData[i][STG_STUDENT_FILE_ID].toString().trim());
      }
    }

    for (let i = 1; i < queueData.length; i++) {
      const row    = queueData[i];
      const status = String(row[RVQ.STATUS]).trim();
      if (status !== "PENDING") continue;

      const queueRowRef   = (i + 1).toString();
      const studentFileId = String(row[RVQ.FILE_ID]).trim();
      const configId      = String(row[RVQ.CONFIG_ID]).trim();
      const googleId      = String(row[RVQ.GOOGLE_ID]).trim();

      if (alreadyStaged.has(queueRowRef)) continue;

      // Deduplication: if this doc is already in the evaluation pipeline,
      // mark this queue row as DUPLICATE and skip it
      if (inFlight.has(studentFileId)) {
        markQueueRow_(queueSheet, i + 1, "DUPLICATE");
        Logger.log("[BRIDGE] Duplicate skipped — FileID: " + studentFileId);
        continue;
      }

      if (!studentFileId || !configId || !googleId) {
        markQueueRow_(queueSheet, i + 1, "ERROR: Missing required fields");
        continue;
      }

      // Look up teacher email for per-teacher lane routing in Script 06
      // Read from Ledger using configId as the key
      const teacherEmail = lookupTeacherEmail_(cfg, configId);

      stagingSheet.appendRow([
        new Date(),    // Timestamp
        queueRowRef,   // QueueRowRef
        studentFileId, // StudentFileID
        configId,      // ConfigID
        teacherEmail,  // TeacherEmail — used by Script 06 per-teacher lane routing
        "PENDING_INFERENCE" // Status
      ]);

      // Add to in-flight set immediately so subsequent rows in this same
      // batch don't also get staged for the same doc
      inFlight.add(studentFileId);

      markQueueRow_(queueSheet, i + 1, "STAGED");

      Logger.log("[BRIDGE] Staged — QueueRow: " + queueRowRef +
                 " | FileID: " + studentFileId);
    }
  } catch (err) {
    Logger.log("[BRIDGE] Critical failure: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// backPropagateCompletions — closes out queue/ledger rows and runs
// post-evaluation doc processing (placeholder removal + next-steps)
// This is a backup pass — Studio handles the primary feedback formatting.
//
// LOCKED: same 2-minute-trigger overlap risk as bridgeQueue() above. This
// function already re-reads the queue row's LIVE status right before
// acting (currentQStatus/currentStatus below) rather than trusting the
// stale stagingData snapshot, which narrows the race window — but two
// overlapping runs could still both read "STAGED" before either writes
// "COMPLETE", double-running updateLedgerEvalTimestamp_/
// processCompletedEvaluation_ for the same row. The lock closes that
// window fully instead of narrowing it.
// ---------------------------------------------------------------------------
function backPropagateCompletions() {
  const lock = LockService.getDocumentLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    Logger.log("[BACKPROP] Parallel run congestion — standing down.");
    return;
  }

  try {
    const cfg          = getConfig_();
    const ss           = SpreadsheetApp.openById(cfg.adminSsId);
    const stagingSheet = ss.getSheetByName(cfg.tabs.stagingPipeline);
    const queueSheet   = ss.getSheetByName(cfg.tabs.reviewQueue);
    const ledgerSs     = SpreadsheetApp.openById(cfg.ledgerSsId);
    const ledgerSheet  = ledgerSs.getSheetByName(cfg.tabs.ledger);

    if (!stagingSheet || !queueSheet || !ledgerSheet) return;

    const stagingData = stagingSheet.getDataRange().getValues();
    const newest = _newestStagingRows_(stagingData);

    for (let i = 1; i < stagingData.length; i++) {
      const stagingStatus = String(stagingData[i][STG_STATUS]).trim();
      const queueRowRef   = stagingData[i][STG_QUEUE_ROW_REF].toString();
      const fileId        = stagingData[i][STG_STUDENT_FILE_ID].toString().trim();
      const configId      = stagingData[i][STG_CONFIG_ID].toString().trim();
      const teacherEmail  = String(stagingData[i][STG_TEACHER_EMAIL] || "").trim();

      // Handle ERROR_TIMEOUT rows (the lane timed out, 06) and
      // ERROR_EVALUATION rows (the check ran but its result couldn't be
      // used, 37): close the queue row, tell the teacher why, and set the
      // doc's header so the student isn't told "waiting for feedback" for
      // good (2026-10-22, UX audit fix-first 4).
      if (stagingStatus === "ERROR_TIMEOUT" || stagingStatus === "ERROR_EVALUATION") {
        const rowNum = parseInt(queueRowRef, 10);
        if (!isNaN(rowNum) && rowNum >= 2) {
          const currentQStatus = String(
            queueSheet.getRange(rowNum, RVQ.STATUS + 1).getValue()
          ).trim();
          // Timed out, then came back unusable (tried again, or held and never
          // posted): closed again, and told again while the Ledger still says so.
          const after = stagingStatus === "ERROR_EVALUATION" && currentQStatus === "ERROR_TIMEOUT" && newest[fileId] === i;
          if (currentQStatus === "STAGED" || after) {
            markQueueRow_(queueSheet, rowNum, stagingStatus);
            const written = updateLedgerStatus_(ledgerSheet, fileId, configId, stagingStatus, after ? "ERROR_TIMEOUT" : "");
            if (after && !written) continue;
            if (stagingStatus === "ERROR_TIMEOUT") {
              notifyTimeoutToTeacher_(cfg, teacherEmail, fileId, configId, ledgerSheet);
              flow2NoteTimeout_(cfg);
            } else {
              notifyFailedCheckToTeacher_(cfg, teacherEmail, fileId, configId, ledgerSheet);
            }
            // A form part's header line is on its snapshot doc (Phase 4b, 00).
            setDocFeedbackStatus_(workFeedbackDocId_(ledgerSs, fileId),
              stagingStatus === "ERROR_TIMEOUT" ? "TIMED_OUT" : "NOT_CHECKED", {});
            Logger.log("[BACKPROP] " + stagingStatus + " closed — row " + rowNum +
                       " | Teacher: " + teacherEmail);
          }
        }
        continue;
      }

      if (stagingStatus !== "COMPLETE") continue;

      const rowNum = parseInt(queueRowRef, 10);
      if (isNaN(rowNum) || rowNum < 2) continue;

      const currentStatus = String(
        queueSheet.getRange(rowNum, RVQ.STATUS + 1).getValue()
      ).trim();

      // A result can land after the timeout branch above already closed the
      // queue row (a slow Studio run, or one started by hand). The harvest
      // then marks staging COMPLETE, so finish the queue and Ledger rows
      // too; otherwise they stay at ERROR_TIMEOUT for good.
      // The same after a failed check (ERROR_EVALUATION), unless newer work followed.
      const late = currentStatus === "ERROR_TIMEOUT" || (currentStatus === "ERROR_EVALUATION" && newest[fileId] === i);
      if (currentStatus !== "STAGED" && !late) continue;

      markQueueRow_(queueSheet, rowNum, "COMPLETE");
      updateLedgerEvalTimestamp_(ledgerSheet, fileId, configId);
      markLedgerEvaluated_(ledgerSheet, fileId, configId);

      // Post-processing: backup placeholder removal + next-steps block
      // Studio should have handled these already in Flow 2 Steps 4-5,
      // but this catches any cases where Studio's doc connector step failed
      // A form part's feedback is in its snapshot doc (Phase 4b, 00).
      processCompletedEvaluation_(workFeedbackDocId_(ledgerSs, fileId), configId);

      Logger.log("[BACKPROP] Processed row " + rowNum + (late ? " (arrived after its timeout)" : "") +
                 " | FileID: " + fileId);
    }
  } catch (err) {
    Logger.log("[BACKPROP] Critical failure: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// The Ledger cycle's checks (64's LC_GATES, 2026-11-15): does the job have
// work? Each reads only the columns its job decides on, through the
// cycle's shared reads (ctx: one open per cycle, each read kept until a job
// runs), and says false only when the job would do nothing. Keep each in
// step with its job above.
// ---------------------------------------------------------------------------

// bridgeQueue has work when a ReviewQueue row is PENDING or still holds
// student text. Reads ReviewQueue's StudentText and Status columns.
function bridgeQueueHasWork_(ctx) {
  const queue = ctx.rows("admin", ctx.cfg().tabs.reviewQueue, RVQ.STUDENT_TEXT + 1, 2);
  if (queue === null) return true; // no tab: the job logs it
  return queue.some(function (r) {
    return String(r[1]).trim() === "PENDING" || String(r[0]).trim() !== "";
  });
}

// The newest STAGING_PIPELINE row for each file: { fileId: its place in the values }.
function _newestStagingRows_(rows) {
  const out = {};
  rows.forEach(function (r, i) { out[String(r[STG_STUDENT_FILE_ID]).trim()] = i; });
  return out;
}

// backPropagateCompletions has work when a STAGING_PIPELINE row is COMPLETE,
// ERROR_TIMEOUT or ERROR_EVALUATION and its ReviewQueue row is still STAGED
// (or ERROR_TIMEOUT, for a late COMPLETE; for a file's newest row, also when a failed
// check follows its timeout, or a result follows its failed check). Reads STAGING_PIPELINE (six
// columns) and ReviewQueue's Status column, which the checks share.
function backPropagateHasWork_(ctx) {
  const tabs = ctx.cfg().tabs;
  const staging = ctx.rows("admin", tabs.stagingPipeline, 1, 0);
  const queue = ctx.rows("admin", tabs.reviewQueue, RVQ.STUDENT_TEXT + 1, 2);
  if (staging === null || queue === null) return true;
  const newest = _newestStagingRows_(staging);
  return staging.some(function (r, i) {
    const st = String(r[STG_STATUS]).trim();
    if (st !== "COMPLETE" && st !== "ERROR_TIMEOUT" && st !== "ERROR_EVALUATION") return false;
    const rowNum = parseInt(String(r[STG_QUEUE_ROW_REF]), 10);
    if (isNaN(rowNum) || rowNum < 2) return false;
    const q = queue[rowNum - 2];
    const qs = q ? String(q[1]).trim() : "";
    if (qs === "STAGED" || (qs === "ERROR_TIMEOUT" && st === "COMPLETE")) return true;
    return newest[String(r[STG_STUDENT_FILE_ID]).trim()] === i &&
      ((qs === "ERROR_TIMEOUT" && st === "ERROR_EVALUATION") || (qs === "ERROR_EVALUATION" && st === "COMPLETE"));
  });
}

// ---------------------------------------------------------------------------
// processCompletedEvaluation_
// ---------------------------------------------------------------------------
function processCompletedEvaluation_(fileId, configId) {
  try {
    const doc  = DocumentApp.openById(fileId);
    const body = doc.getBody();
    const text = body.getText();

    // Feedback as a comment (FEEDBACK_AS_COMMENT, 00): its next steps ride in
    // the comment and the result is on the Ledger, so nothing is added here.
    // An older doc still has the zone's placeholder, which says feedback
    // appears in the document; clear it.
    if (feedbackAsCommentFor_(configId)) {
      if (text.indexOf("[No feedback yet.") !== -1) {
        removePlaceholder_(body);
        doc.saveAndClose();
      }
      return;
    }

    // Only process if placeholder is still present (Studio may have removed it)
    const needsProcessing = text.indexOf("[No feedback yet.") !== -1;
    if (!needsProcessing) {
      // Also check if next-steps block is missing even without placeholder
      const hasNextSteps = text.indexOf("WHAT TO DO NEXT") !== -1;
      if (hasNextSteps) {
        Logger.log("[09] Already processed — " + configId);
        return;
      }
    }

    removePlaceholder_(body);

    // P0-03: Studio reads the doc when it evaluates, not when the student
    // submits, so text added after the dashboard's check still reaches
    // Flow 2. Flag it for the operator, and judge the result only from text
    // outside the response zone, so a typed "[SYSTEM: APPROVED]" there can't
    // decide which next steps are added.
    const zone = responseZoneBounds_(text);
    const typed = zone ? findSystemText_(text.substring(zone.from, zone.to)) : "";
    if (typed) {
      Logger.log("[09] WARNING — ConfigID " + configId + ": the response zone contains " +
                 "system text (" + typed + "). Check this evaluation by hand.");
    }
    const outsideZone = zone ? text.substring(0, zone.from) + text.substring(zone.to) : text;
    const complianceResult = outsideZone.indexOf("[SYSTEM: APPROVED]") !== -1
      ? "APPROVED" : "REVISION_REQUIRED";

    // Only append next-steps if not already present
    if (text.indexOf("WHAT TO DO NEXT") === -1) {
      appendNextSteps_(body, complianceResult);
    }

    doc.saveAndClose();
    Logger.log("[09] Post-processing complete — " + configId +
               " | " + complianceResult);
  } catch (err) {
    Logger.log("[09] Error — FileID: " + fileId + " | " + err.message);
  }
}

// The student's response zone in a doc's text: from the response marker to
// the first system end marker, the same span 01's extractStudentResponse_()
// and 13's dashExtractResponse_() read. { from, to }, or null with no marker.
const BRIDGE_RESPONSE_MARKER = "── YOUR RESPONSE BEGINS HERE ──"; // 01's RESPONSE_MARKER

function responseZoneBounds_(fullText) {
  const start = fullText.indexOf(BRIDGE_RESPONSE_MARKER);
  if (start === -1) return null;
  const from = start + BRIDGE_RESPONSE_MARKER.length;
  const ends = [fullText.indexOf("[CONFIG_ID:", from), fullText.indexOf("[SYS_LEDGER_SS_ID:", from)]
    .filter(n => n !== -1);
  return { from: from, to: ends.length > 0 ? Math.min.apply(null, ends) : fullText.length };
}

// What the student wrote in a work doc (their own, or the snapshot of a form,
// deck or sheet): its response zone, or the whole doc when it has no marker.
function responseTextOf_(docId) {
  const full = DocumentApp.openById(docId).getBody().getText();
  const zone = responseZoneBounds_(full);
  return zone ? full.substring(zone.from, zone.to) : full;
}

// ---------------------------------------------------------------------------
// removePlaceholder_
// ---------------------------------------------------------------------------
function removePlaceholder_(body) {
  const result = body.findText("\\[No feedback yet\\.");
  if (!result) return;
  try { result.getElement().getParent().removeFromParent(); } catch (e) {}
}

// ---------------------------------------------------------------------------
// appendNextSteps_
// ---------------------------------------------------------------------------
function appendNextSteps_(body, complianceResult) {
  const result = body.findText("── END EVALUATION ──");
  const text   = buildNextStepsText_(complianceResult);
  if (!result) { body.appendParagraph(text); return; }
  const idx = body.getChildIndex(result.getElement().getParent());
  body.insertParagraph(idx + 1, text);
}

// ---------------------------------------------------------------------------
// buildNextStepsText_
// ---------------------------------------------------------------------------
// Students submit from their Student Dashboard (the doc's menu doesn't run
// for student accounts) and turn in on Canvas, which is where grades are
// given. A passing result suggests turning in without requiring it, and
// still offers another check; turning in before it passes is allowed (the
// teacher sees the latest result in the doc).
// 37_FlowInputBuilder.js puts this in every evaluation block it writes, so
// each one carries its own next steps.
// Never quote the response marker line itself (the dashes and all) in this
// text: 37 inserts the block into the feedback zone, above the real marker,
// and 01/13's extractors and responseZoneBounds_() take the first match, so
// a quote here would pull the whole assignment into the "response".
function buildNextStepsText_(complianceResult) {
  const mode = nextStepsTurnInMode_();
  const rule = "──────────────────────────────────────────────────\n";
  if (complianceResult === "APPROVED") {
    return (
      "\n" + rule + "✅  WHAT TO DO NEXT\n" + rule + "\n" +
      "Your work meets the standard.\n\n" +
      NEXT_STEPS_TURN_IN_[mode].doc +
      (mode === "CODE"
        ? "\n  Want to make it stronger? (optional) Revise it, then press Submit for\n" +
          "  Feedback again on your dashboard (the link is near the top of this\n" +
          "  document). Your turn-in code stays the same.\n\n"
        : "  • Want to make it stronger? Revise it, then press Submit for Feedback\n" +
          "    again on your dashboard (the link is near the top of this document)." +
          (mode === "LINK" ? "" : "\n    Your turn-in code stays the same.") + "\n\n") +
      "⚠️  Do not delete or edit the feedback in this document.\n" +
      "    It is part of your record.\n"
    );
  }
  return (
    "\n" + rule + "✏️   WHAT TO DO NEXT\n" + rule + "\n" +
    "Your work needs revision. Here's what to do:\n\n" +
    "  1. Read the REQUIRED REVISIONS list above carefully.\n" +
    "  2. Update your response below the\n" +
    "     \"YOUR RESPONSE BEGINS HERE\" line.\n" +
    "  3. Open your assignment dashboard (the link is near the top of this\n" +
    "     document) and click Submit for Feedback.\n" +
    "  4. Repeat until you see a ✅ passing result.\n\n" +
    (mode === "LINK" ? "" : NEXT_STEPS_TURN_IN_[mode].reviseDoc) +
    "💡  You can check as many times as you need — no penalty for revising.\n"
  );
}

// How a student turns work in, for the next steps (2026-11-15, the
// operator's "update this for clarity of the next steps"). Since 11-09 the
// Canvas assignment takes a turn-in code (71, D17), not the doc's link, and
// the old "Start Assignment → Website URL" step sent students the wrong way.
// TURN_IN_CODE_COURSES decides: "all" → CODE (the steps for the code); off
// everywhere → LINK (the old steps, still right then); a list of courses or
// lessons → EITHER (follow the Canvas assignment's instructions, which say
// which). Read straight from the shared config (00), not through 71's
// parser, so 03 and 37 need nothing else loaded; a value 71 would ignore
// entirely reads as EITHER here, which is never wrong. A config that can't
// be read counts as off, as 71's _turnInSwitchRaw_ treats it (the dashboard
// then shows no code either).
function nextStepsTurnInMode_() {
  let raw;
  try { raw = _resolveConfigValues_().values.TURN_IN_CODE_COURSES; } catch (e) { raw = ""; }
  const v = String(raw === undefined || raw === null ? "" : raw).trim().toLowerCase();
  if (v === "" || v === "off") return "LINK";
  return v === "all" ? "CODE" : "EITHER";
}

// The turn-in lines for each mode: doc (03's boxed block, hard-wrapped) and
// comment (37's comment, one line each, read in a narrow panel).
const NEXT_STEPS_TURN_IN_ = {
  CODE: {
    doc:
      "  1. Get your turn-in code: open your dashboard and answer the one\n" +
      "     question on this assignment's card. The code appears on the card.\n" +
      "  2. Copy the code and paste it into the Canvas assignment. (The Canvas\n" +
      "     button on your dashboard opens Canvas.)\n",
    comment:
      "1. Get your turn-in code: on your dashboard, answer the one question on this assignment's card. The code appears on the card.\n" +
      "2. Copy the code and paste it into the Canvas assignment. The Canvas button on your dashboard opens Canvas.\n",
    // A code turns in this round; it isn't a pass (2026-11-16, the operator).
    reviseDoc:
      "🎟️  Your turn-in code: the card on your dashboard asks what you will\n" +
      "    change. Answer it to get your code for this round, then revise and\n" +
      "    submit for feedback as many times as you need. There's no penalty.\n",
    reviseComment:
      "Your turn-in code: the card on your dashboard asks what you will change. Answer it to get your code for this round, then revise and submit for feedback as many times as you need. There's no penalty for revising.\n",
  },
  EITHER: {
    doc:
      "  • Done? Follow the Canvas assignment's instructions. If it asks for a\n" +
      "    turn-in code, answer the question on this assignment's card on your\n" +
      "    dashboard and paste the code it gives you. If it asks for a link,\n" +
      "    copy this document's link and paste it as a Website URL.\n",
    comment:
      "• Done? Follow the Canvas assignment's instructions. If it asks for a turn-in code, answer the question on this assignment's card on your dashboard and paste the code it gives you. If it asks for a link, copy this document's link and paste it as a Website URL.\n",
    reviseDoc:
      "🎟️  If this Canvas assignment takes a turn-in code, the card on your\n" +
      "    dashboard asks what you will change. Answer it to get your code for\n" +
      "    this round, then revise and submit again as many times as you need.\n",
    reviseComment:
      "If this Canvas assignment takes a turn-in code, the card on your dashboard asks what you will change. Answer it to get your code for this round, then revise and submit for feedback as many times as you need.\n",
  },
  LINK: {
    doc:
      "  • Done with it? Turn it in on Canvas: copy this document's link, open\n" +
      "    the Canvas assignment, choose Start Assignment → Website URL and paste it.\n",
    comment:
      "• Done? Turn it in on Canvas: copy this document's link, open the Canvas assignment, choose Start Assignment, then Website URL, and paste the link.\n",
  },
};

// ---------------------------------------------------------------------------
// lookupTeacherEmail_ — finds teacher email for a given configId in the Ledger
// Used by bridgeQueue to stamp TeacherEmail onto staging rows for lane routing
// ---------------------------------------------------------------------------
function lookupTeacherEmail_(cfg, configId) {
  try {
    const ledgerSs = SpreadsheetApp.openById(cfg.ledgerSsId);
    const sheet    = ledgerSs.getSheetByName(cfg.tabs.ledger);
    const data     = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][LEDGER.CONFIG_ID]).trim() === configId) {
        return String(data[i][8] || "").trim(); // col 8 = TeacherEmail
      }
    }
  } catch (e) {
    Logger.log("[BRIDGE] lookupTeacherEmail_ error: " + e.message);
  }
  return "UNKNOWN";
}

// ---------------------------------------------------------------------------
// notifyTimeoutToTeacher_ — emails teacher when an evaluation times out
// so they can re-queue the student rather than waiting indefinitely
// ---------------------------------------------------------------------------
function notifyTimeoutToTeacher_(cfg, teacherEmail, fileId, configId, ledgerSheet) {
  if (!teacherEmail || teacherEmail === "UNKNOWN") return;
  // Names the student and lesson and links the doc (2026-10-22): the email
  // used to give only the ConfigID and Document ID.
  let studentName = "", lessonName = "", docUrl = "";
  try {
    const rows = ledgerSheet ? ledgerSheet.getDataRange().getValues() : [];
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][LEDGER.FILE_ID]).trim() !== fileId) continue;
      studentName = String(rows[i][LEDGER.STUDENT_NAME] || "").trim();
      lessonName  = String(rows[i][LEDGER.COURSE_NAME] || "").trim();
      docUrl      = String(rows[i][LEDGER.STUDENT_FILE_URL] || "").trim();
      break;
    }
  } catch (e) {
    Logger.log("[BACKPROP] notifyTimeoutToTeacher_ lookup error: " + e.message);
  }
  if (!docUrl && fileId) docUrl = "https://docs.google.com/document/d/" + fileId + "/edit";
  const who  = studentName || "A student";
  const what = lessonName ? " on " + lessonName : "";
  const dashboardUrl = (cfg && cfg.teacherDashboardUrl) || "";
  try {
    MailApp.sendEmail(casMail_(
      teacherEmail,
      "⚠️ Feedback didn't finish — " + who + (lessonName ? ", " + lessonName : ""),
      who + "'s work" + what + " was sent to be checked, but the check didn't " +
      "finish in time, so it was taken out of line. Your Teacher Dashboard shows it " +
      "as \"Couldn't be checked ⚠\".\n\n" +
      (docUrl ? "Student's doc: " + docUrl + "\n" : "") +
      (dashboardUrl ? "Teacher Dashboard: " + dashboardUrl + "\n" : "") +
      "\n" +
      // The doc's own menu doesn't run for student accounts (2026-10-19).
      // A late result still lands (backprop finishes an ERROR_TIMEOUT row).
      // Since 2026-11-14 the builder (37) restarts an unanswered check by
      // itself, and a resubmission restarts it too, so the old step of
      // retyping READY in the FlowInput tab is gone.
      "What to do: nothing yet (the student doesn't need to do anything either). The\n" +
      "check is restarted by itself, up to twice, about 12 minutes apart. If it comes back,\n" +
      "the feedback lands and the student's status updates by itself, even late.\n" +
      "If there is still no feedback in an hour, ask the student to press Submit for\n" +
      "Feedback again on the Student Dashboard. That starts the check again.\n\n" +
      "If this keeps happening, look at the Feedback checker light on your Teacher Dashboard. Red\n" +
      "means it has stopped: open the feedback flow (Flow 2) in Google Workspace Studio and check\n" +
      "that it is turned on." +
      supportLine_("the code " + configId) + "\n\n" +
      "— Classroom Agency System (automated alert)"
    ));
  } catch (e) {
    Logger.log("[BACKPROP] notifyTimeoutToTeacher_ error: " + e.message);
  }
}

// The student and lesson for a doc, from the Ledger: { studentName,
// lessonName, docUrl }, blanks when the row isn't found.
function _bridgeDocContext_(ledgerSheet, fileId) {
  const out = { studentName: "", lessonName: "", docUrl: "" };
  try {
    const rows = ledgerSheet ? ledgerSheet.getDataRange().getValues() : [];
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][LEDGER.FILE_ID]).trim() !== fileId) continue;
      out.studentName = String(rows[i][LEDGER.STUDENT_NAME] || "").trim();
      out.lessonName  = String(rows[i][LEDGER.COURSE_NAME] || "").trim();
      out.docUrl      = String(rows[i][LEDGER.STUDENT_FILE_URL] || "").trim();
      break;
    }
  } catch (e) {
    Logger.log("[BACKPROP] doc context lookup error: " + e.message);
  }
  if (!out.docUrl && fileId) out.docUrl = "https://docs.google.com/document/d/" + fileId + "/edit";
  return out;
}

// notifyFailedCheckToTeacher_ — the check ran, but its result couldn't be
// used (37: empty output, a result that didn't fit the assignment, or a
// failed harvest). A resubmission gets a fresh check (37's
// buildFlowInputRows), so the fix is the student's Submit (2026-10-22).
function notifyFailedCheckToTeacher_(cfg, teacherEmail, fileId, configId, ledgerSheet) {
  if (!teacherEmail || teacherEmail === "UNKNOWN") return;
  const c = _bridgeDocContext_(ledgerSheet, fileId);
  const who = c.studentName || "A student";
  const dashboardUrl = (cfg && cfg.teacherDashboardUrl) || "";
  try {
    MailApp.sendEmail(casMail_(
      teacherEmail,
      "⚠️ Feedback couldn't be made — " + who + (c.lessonName ? ", " + c.lessonName : ""),
      who + "'s work" + (c.lessonName ? " on " + c.lessonName : "") + " was checked, but the " +
      "result couldn't be used (it was empty, or didn't match the assignment) or couldn't be put in " +
      "the student's work, so no feedback was sent. Your Teacher Dashboard shows it as \"Couldn't be checked ⚠\", and the " +
      "student's doc says it couldn't be checked this time.\n\n" +
      (c.docUrl ? "Student's doc: " + c.docUrl + "\n" : "") +
      (dashboardUrl ? "Teacher Dashboard: " + dashboardUrl + "\n" : "") +
      "\nWhat to do: ask the student to press Submit for Feedback again on the Student " +
      "Dashboard. That starts a fresh check.\n\n" +
      "If it happens again for the same work, read and grade that one yourself." +
      supportLine_("the code " + configId) + "\n\n" +
      "— Classroom Agency System (automated alert)"
    ));
  } catch (e) {
    Logger.log("[BACKPROP] notifyFailedCheckToTeacher_ error: " + e.message);
  }
}

// ---------------------------------------------------------------------------
// Flow 2 not answering: one email to the admin (2026-11-14). On 11-13
// Studio's Flow 2 stopped answering for a day, and the only sign was one
// timeout email per submission, to teachers.
//
// Precisely: each submission the lane times out (06's ERROR_TIMEOUT, counted
// here once, when backprop closes its queue row) adds one to a streak. Any
// Flow 2 answer the harvest sees (37: a row EVALUATED with output, whatever
// its result; fixture and canary rows aside) sets the streak back to 0.
// When the streak reaches FLOW2_ALERT_AFTER_TIMEOUTS, ADMIN_NOTIFY_EMAIL gets
// one email; the latch (alertedAt) stops any more until Flow 2 has answered
// again. One isolated timeout sends nothing. State in the Script Property
// FLOW2_ALERT_STATE: counts and times only. The CAS attention signal (34b)
// shows the streak too.
// ---------------------------------------------------------------------------
const FLOW2_ALERT_KEY = "FLOW2_ALERT_STATE";
const FLOW2_ALERT_AFTER_TIMEOUTS = 2;
const FLOW2_ALERT_SYNTHETIC_RE = /(^|-)(FIXTURE|CANARY)(-|$)/i;

// { streak, since, lastAnswerAt, alertedAt }: times as ms, 0 when none.
function flow2AlertState_() {
  let st = {};
  try {
    st = JSON.parse(PropertiesService.getScriptProperties().getProperty(FLOW2_ALERT_KEY) || "{}") || {};
  } catch (e) {
    st = {};
  }
  return {
    streak: Number(st.streak) || 0,
    since: Number(st.since) || 0,
    lastAnswerAt: Number(st.lastAnswerAt) || 0,
    alertedAt: Number(st.alertedAt) || 0,
  };
}

function _flow2SaveAlertState_(st) {
  PropertiesService.getScriptProperties().setProperty(FLOW2_ALERT_KEY, JSON.stringify(st));
}

// A lane timeout. Never throws: backprop's own work comes first.
function flow2NoteTimeout_(cfg, now) {
  try {
    now = now ? new Date(now) : new Date();
    const st = flow2AlertState_();
    if (!st.streak) st.since = now.getTime();
    st.streak++;
    if (st.streak >= FLOW2_ALERT_AFTER_TIMEOUTS && !st.alertedAt) {
      const to = cfg && cfg.adminNotifyEmail;
      if (to) {
        MailApp.sendEmail(casMail_(to, "Flow 2 isn't answering — Studio may be down", _flow2AlertBody_(st)));
        st.alertedAt = now.getTime();
        Logger.log("[BACKPROP] Flow 2 not answering: " + st.streak + " timeouts in a row; the admin was emailed.");
      } else {
        Logger.log("[BACKPROP] Flow 2 not answering: " + st.streak + " timeouts in a row; " +
                   "no ADMIN_NOTIFY_EMAIL, so no email.");
      }
    }
    _flow2SaveAlertState_(st);
  } catch (e) {
    Logger.log("[BACKPROP] Flow 2 alert error: " + e.message);
  }
}

// Flow 2 answered: the streak and the latch are cleared. Never throws.
function flow2NoteAnswered_(now) {
  try {
    now = now ? new Date(now) : new Date();
    const st = flow2AlertState_();
    if (st.alertedAt) Logger.log("[FlowInputBuilder] Flow 2 is answering again; its alert is cleared.");
    _flow2SaveAlertState_({ streak: 0, since: 0, lastAnswerAt: now.getTime(), alertedAt: 0 });
  } catch (e) {
    Logger.log("[FlowInputBuilder] Flow 2 alert error: " + e.message);
  }
}

function _flow2AlertTime_(ms) {
  return ms ? Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm") : "";
}

function _flow2AlertBody_(st) {
  return "Flow 2 (student feedback) has stopped answering: " + st.streak + " submission checks " +
    "in a row timed out since " + _flow2AlertTime_(st.since) + ", with no answer from Studio in between.\n" +
    "Last time Flow 2 answered: " +
    (st.lastAnswerAt ? _flow2AlertTime_(st.lastAnswerAt) : "none recorded since this alert was added (2026-11-14)") + ".\n\n" +
    "What to check:\n" +
    "  1. In Workspace Studio, open Flow 2 (CAS - Student Response Extraction) and look at its\n" +
    "     recent activity. Failed runs, or none at all, mean Studio or its Ask Gemini step\n" +
    "     isn't working; a changed step may need re-saving or re-binding.\n" +
    "  2. Once Flow 2 answers again: a check it left unanswered is restarted by itself, up to\n" +
    "     twice, 12 minutes apart (the FlowInput tab's ReArms column). A submission past that\n" +
    "     (ReadyStatus ERROR_NO_ANSWER) needs a re-queue: in the Central Ledger, Admin Controls\n" +
    "     -> Reset Stuck Pipeline Row (the Admin Recovery Panel), or the student presses Submit\n" +
    "     for Feedback again. A late answer still lands.\n\n" +
    "Teachers got the usual timeout email for each submission. This email is sent once; the next\n" +
    "comes only after Flow 2 has answered again and then stops again.\n\n" +
    "— Classroom Agency System (automated alert)";
}

// ---------------------------------------------------------------------------
// markQueueRow_
// ---------------------------------------------------------------------------
function markQueueRow_(sheet, rowNumber, status) {
  sheet.getRange(rowNumber, RVQ.STATUS + 1).setValue(status);
}

// ---------------------------------------------------------------------------
// updateLedgerEvalTimestamp_
// ---------------------------------------------------------------------------
function updateLedgerEvalTimestamp_(ledgerSheet, fileId, configId) {
  const data = ledgerSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (
      String(data[i][LEDGER.FILE_ID]).trim()   === fileId &&
      String(data[i][LEDGER.CONFIG_ID]).trim() === configId
    ) {
      ledgerSheet.getRange(i + 1, LEDGER.LAST_EVAL + 1).setValue(new Date());
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// markLedgerEvaluated_ — an evaluation came back, so the Ledger row moves to
// COMPLETE ("Feedback is ready" on the Student Dashboard). Nothing
// set it before, so a student's card still read "Not started yet" after
// feedback arrived. Only from a not-yet-evaluated state: a turned-in or
// archived row keeps its status.
// ---------------------------------------------------------------------------
function markLedgerEvaluated_(ledgerSheet, fileId, configId) {
  const data = ledgerSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][LEDGER.FILE_ID]).trim() === fileId &&
        String(data[i][LEDGER.CONFIG_ID]).trim() === configId) {
      const status = String(data[i][LEDGER.STATUS]).trim();
      if (status === "ACTIVE" || status === "PENDING" || status === "STAGED" ||
          status === "ERROR_TIMEOUT" || status === "ERROR_EVALUATION" || status === "") {
        ledgerSheet.getRange(i + 1, LEDGER.STATUS + 1).setValue("COMPLETE");
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// updateLedgerStatus_ (external UX audit)
// ---------------------------------------------------------------------------
// The ERROR_TIMEOUT branch above used to update only STAGING_PIPELINE and
// ReviewQueue, never the Ledger — so the student's own fetchStatus_()/
// buildStatusMessage_() (01_StudentDoc_ContainerScript.js) kept reading
// whatever pre-timeout status (STAGED/PENDING) was last written there,
// showing "Being Evaluated Right Now... within the next 1-3 minutes"
// indefinitely, and the Teacher Dashboard's resolveDisplay_() (keyed off
// this same column) never flagged the row either. Writing the status here
// lights up both of those already-built, already-tested consumers with
// no changes needed on their end. A turned-in or archived row keeps its
// status: held feedback (39g) can wait days, and the teacher may have closed
// the work since. from, when given: only a row that still says it. Returns
// whether it was written.
function updateLedgerStatus_(ledgerSheet, fileId, configId, status, from) {
  const data = ledgerSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (
      String(data[i][LEDGER.FILE_ID]).trim()   === fileId &&
      String(data[i][LEDGER.CONFIG_ID]).trim() === configId
    ) {
      const now = String(data[i][LEDGER.STATUS]).trim();
      if (now === "COMPLIANT" || now === "ARCHIVED" || (from && now !== from)) return false;
      ledgerSheet.getRange(i + 1, LEDGER.STATUS + 1).setValue(status);
      return true;
    }
  }
  return false;
}
