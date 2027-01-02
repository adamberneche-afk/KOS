// =============================================================================
// FILE: 25_WarmUpWriter.js
// BOUND TO: Central Ledger spreadsheet
// PURPOSE: Registers each warm-up doc Flow 3 delivered, and scores the day's warm-up responses each night.
//          Two jobs in one script.
//
//   JOB 1 — Post-generation registration (called by Studio Flow 3 backprop)
//   -------------------------------------------------------------------------
//   After Flow 3 marks a WarmUpQueue row DELIVERED, Script 25 registers the
//   generated warm-up doc in the WarmUpRegistry tab and updates LessonContext
//   warm_up_generated to DELIVERED when all students in a lesson are done.
//   Entry point: registerDeliveredWarmUps()
//   Trigger: time-based every 5 minutes (safety net for Flow 3 backprop)
//
//   JOB 2 — Nightly evaluation cron (3:15am)
//   -------------------------------------------------------------------------
//   Scans WarmUpRegistry for yesterday's docs where total_score is null.
//   For each: opens the warm-up doc once, extracts response text and checks
//   for extra credit reply in the same pass. Counts words deterministically.
//   Computes word count score. If response exists, writes extracted text to
//   WarmUpQueue response_text column and sets status PENDING_EVAL for Flow 4.
//   Flow 4 evaluates grammar and engagement, returns scored JSON.
//   Script 25 receives scores, computes total, writes feedback into the doc,
//   updates WarmUpQueue and WarmUpRegistry.
//   Entry point: runWarmUpEvaluation()
//   Trigger: time-based daily at 3:15am
//
// EXTRA CREDIT DETECTION:
//   Handled in Job 2 during the same doc open used for word count.
//   Text after the FEEDBACK_END_MARKER is checked for a reply of 10+ words.
//   If found: WarmUpQueue extra_credit = 1, total_score += 1.
//   Script 23 reads this flag at 3:00am the following night.
//
// TERM-END GRADE REPORT:
//   generateWarmUpReport() — run manually from Script Editor.
//   Reads WarmUpRegistry for all scored rows this term.
//   Produces per-student summary: warm-ups generated, completed, total points,
//   possible points, percentage. Registers output in ReportRegistry.
//
// TRIGGER SEQUENCE (nightly):
//   3:00am — Script 23: updateAllStudentProfiles()
//   3:15am — Script 25: runWarmUpEvaluation()   ← this file
//   3:30am — Script 24: buildWarmUpQueues()
//   6:00am — Studio Flow 3: warm-up generation
//
// CONFIG KEYS:
//   CENTRAL_LEDGER_SS_ID  — Central Ledger spreadsheet ID
//   TEACHER_EMAIL         — for registry scoping
//   CURRENT_TERM          — for WarmUpRegistry term column
//   M2_ENABLED            — guard
//
// =============================================================================

// ── StudentProfiles column indices needed by S25 (shadow matrix interrupt check)
// Must match Script 23 definitions exactly.
const SP25_STUDENT_EMAIL  = 0;
const SP25_TEACHER_EMAIL  = 3;
const SP25_STUDENT_NAME   = 1;
const SP25_SHADOW_MATRIX  = 12; // JSON — per-student × per-unit confidence

// NOTE: this file used to also declare unprefixed SP_STUDENT_EMAIL /
// SP_TEACHER_EMAIL / SP_STUDENT_NAME / SP_SHADOW_MATRIX as "aliases for
// readability" in checkShadowMatrixInterrupts_ below. Those unprefixed
// names collided with 23_StudentProfileManager.js's real (also
// unprefixed) StudentProfiles column constants — both files are bound to
// the Central Ledger project, so GAS's shared global scope treated that
// as an illegal redeclaration. Removed; checkShadowMatrixInterrupts_ now
// reads the SP25_* names directly (caught by tools/gas-lint/check.js).

// ── WarmUpQueue column indices (0-based) — must match Scripts 23 + 24 ─────────

// WarmUpRegistry's columns (WR_*): 80_WarmUpPoints.js, loaded by every
// project that reads the tab.

// LessonContext columns: 00_SharedConfig.js's LCTX (this file's LC25_* copy was
// folded in 2026-11-21).

// ── ReportRegistry column indices (0-based) — from Script 26 ─────────────────
const RR25_REPORT_ID     = 0;
const RR25_GENERATED_AT  = 1;
const RR25_TERM          = 2;
const RR25_TEACHER_EMAIL = 3;
const RR25_DOC_ID        = 4;
const RR25_DOC_URL       = 5;
const RR25_REPORT_TYPE   = 6;

// ── Document zone delimiters — must match Flow 3 stamp pattern ────────────────
// Flow 3 stamps these into every warm-up doc. Script 25 uses them to
// extract the response zone and detect extra credit replies.
const RESPONSE_ZONE_MARKER  = "── YOUR RESPONSE ──";
const FEEDBACK_START_MARKER = "── FEEDBACK ──";
const FEEDBACK_END_MARKER   = "── END FEEDBACK ──";
// What the feedback opens with: 37's words for an assignment's, pinned equal by a test.
const WARMUP_FEEDBACK_LABEL = "CAS feedback (AI)";

// ── Scoring constants ─────────────────────────────────────────────────────────
const WORD_COUNT_THRESHOLDS = [
  { min: 30, score: 6 },
  { min: 25, score: 5 },
  { min: 15, score: 3 },
  { min:  0, score: 0 }
];
const EXTRA_CREDIT_MIN_WORDS = 10;
// Cap on Flow 4 feedback stored in the queue row, which the Student
// Dashboard shows to a text-box student. It was 500 and cut long feedback
// mid-word (walk-through finding 14); a cut now ends with "…".
const MAX_FEEDBACK_CHARS     = 2000;
// How many days past total_score being finalized _recheckExtraCredit_()
// keeps re-scanning a row for a late extra-credit reply before giving up
// and stamping it done. See that function's own header for why this sweep
// exists at all.
const EXTRA_CREDIT_RECHECK_WINDOW_DAYS = 7;
const WARMUP_LOCK_RETRY_DAYS = 14; // after that window, how long a lock Drive refuses is tried again
// How many Docs older than WARMUP_CATCHUP_DAYS (80) one night opens.
const WARMUP_OLD_DOCS_PER_NIGHT = 20;

// =============================================================================
// JOB 1 — POST-GENERATION REGISTRATION
// =============================================================================

// ---------------------------------------------------------------------------
// registerDeliveredWarmUps
// Scans WarmUpQueue for DELIVERED rows not yet in WarmUpRegistry.
// Registers each delivered doc and checks if all students in a lesson
// have been delivered — if so, marks LessonContext warm_up_generated = DELIVERED.
//
// Runs every 5 minutes as a safety-net time trigger (Flow 3 may deliver
// rows faster or slower depending on Studio concurrency).
// ---------------------------------------------------------------------------
function registerDeliveredWarmUps() {
  // FIXED: this 5-minute safety-net trigger had no lock at all, unlike
  // every comparable job in this codebase (03_QueueBridge.js,
  // 06_StagingPipeline_Turnstile.js, 26_CompetencyAlignmentLog.js) — two overlapping runs (a real risk if
  // doc-processing ever takes longer than 5 minutes) could both read the
  // same pre-write WarmUpRegistry snapshot, see the same DELIVERED rows as
  // unregistered, and double-register them, double-firing the
  // "lesson fully delivered" LessonContext update below. Same two-tier
  // lock pattern as 06_StagingPipeline_Turnstile.js: a short, separate
  // wait for the lock itself (stand down and retry next run rather than
  // block), then the real work under try/finally so the lock always
  // releases.
  const lock = LockService.getDocumentLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    Logger.log("[S25-J1] Parallel block congestion — standing down.");
    return;
  }

  try {
    _registerDeliveredWarmUps_();
  } finally {
    lock.releaseLock();
  }
}

function _registerDeliveredWarmUps_() {
  const cfg = getConfig_();

  // FIXED: unified to strict opt-in (`=== "true"`) — see
  // 22_LessonContextHandler.js's onLessonContextSubmit_() for the full
  // rationale.
  const m2Enabled = PropertiesService.getScriptProperties()
    .getProperty("M2_ENABLED");
  if (m2Enabled !== "true") return;

  const ss           = SpreadsheetApp.openById(cfg.ledgerSsId);
  const teacherEmail = cfg.teacherEmail;
  const currentTerm  = currentTerm_();

  const wqSheet  = ss.getSheetByName(cfg.tabs.warmUpQueue);
  const wrSheet  = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  const lcSheet  = ss.getSheetByName(cfg.tabs.lessonContext);

  if (!wqSheet || !wrSheet) {
    Logger.log("[S25-J1] WarmUpQueue or WarmUpRegistry tab not found — aborting.");
    return;
  }

  const wqData = wqSheet.getDataRange().getValues();
  const wrData = wrSheet.getDataRange().getValues();
  // Warm-ups delivered to the dashboard (WARMUP_TEXT_BOX) have no doc.
  const textBox = readWarmUpTextBox_(ss);

  let read = null; // the Ledger, only when a course is to be recorded
  const roster = function () { return read || (read = warmUpRoster_(ss, cfg)); }; // 80
  _fillWarmUpCourses_(wrSheet, wrData, wqData, roster);

  // Build set of queue_ids already in WarmUpRegistry
  const registeredQueueIds = new Set();
  for (let i = 1; i < wrData.length; i++) {
    const qId = String(wrData[i][WR_QUEUE_ID] || "").trim();
    if (qId) registeredQueueIds.add(qId);
  }

  // Collect new registration rows
  const newRegistrations = [];
  const lessonDeliveryMap = {}; // lessonId → { total, delivered }

  for (let i = 1; i < wqData.length; i++) {
    const row      = wqData[i];
    const status   = String(row[WQ.STATUS]       || "").trim();
    const queueId  = String(row[WQ.QUEUE_ID]     || "").trim();
    const lessonId = String(row[WQ.LESSON_ID]    || "").trim();
    const docId    = String(row[WQ.DOC_ID]       || "").trim();
    const docUrl   = String(row[WQ.DOC_URL]      || "").trim();

    if (!lessonId) continue;

    // Track delivery counts per lesson for LessonContext update
    if (!lessonDeliveryMap[lessonId]) {
      lessonDeliveryMap[lessonId] = { total: 0, delivered: 0 };
    }
    lessonDeliveryMap[lessonId].total++;

    if (status === "DELIVERED" || status === "SCORED" || status === "INCOMPLETE") {
      lessonDeliveryMap[lessonId].delivered++;
    }

    // Register only DELIVERED rows not yet in registry
    if (status !== "DELIVERED") continue;
    if (registeredQueueIds.has(queueId)) continue;
    if (!docId && !textBox[queueId]) continue;

    const regRow = new Array(WR_COL_COUNT).fill("");
    regRow[WR_WARMUP_ID]     = generateWarmUpId_();
    regRow[WR_QUEUE_ID]      = queueId;
    regRow[WR_LESSON_ID]     = lessonId;
    // _normalizeLessonDateCell_ (22_LessonContextHandler.js) — without this,
    // a coerced Date value read from WarmUpQueue would propagate its
    // non-"YYYY-MM-DD" String() form straight into WarmUpRegistry.
    regRow[WR_LESSON_DATE]   = _normalizeLessonDateCell_(row[WQ.LESSON_DATE]);
    regRow[WR_STUDENT_EMAIL] = String(row[WQ.STUDENT_EMAIL] || "").trim();
    regRow[WR_STUDENT_NAME]  = String(row[WQ.STUDENT_NAME]  || "").trim();
    regRow[WR_TEACHER_EMAIL] = teacherEmail;
    regRow[WR_DOC_ID]        = docId;
    regRow[WR_DOC_URL]       = docUrl;
    regRow[WR_GENERATED_AT]  = new Date();
    regRow[WR_TOTAL_SCORE]   = ""; // scored later by Job 2
    regRow[WR_EXTRA_CREDIT]  = ""; // set by Job 2
    regRow[WR_TERM]          = currentTerm;
    regRow[WR_COURSE]        = warmUpCourseOf_(roster(), regRow[WR_STUDENT_EMAIL], warmUpCourseName_(row));

    newRegistrations.push(regRow);
    registeredQueueIds.add(queueId);
  }

  // Batch write new registrations
  if (newRegistrations.length > 0) {
    _ensureWarmUpRegistryHeaders_(wrSheet);
    const startRow = wrSheet.getLastRow() + 1;
    wrSheet.getRange(startRow, 1, newRegistrations.length, WR_COL_COUNT)
      .setValues(newRegistrations.map(sheetSafeRow_));
    Logger.log("[S25-J1] Registered " + newRegistrations.length + " new warm-up doc(s).");
  }

  // Update LessonContext warm_up_generated = DELIVERED for fully-delivered lessons
  if (lcSheet) {
    const lcData = lcSheet.getDataRange().getValues();
    for (const [lessonId, counts] of Object.entries(lessonDeliveryMap)) {
      if (counts.delivered < counts.total) continue; // not all delivered yet
      markLessonContextDelivered_(lcSheet, lcData, lessonId);
    }
  }
}

// ---------------------------------------------------------------------------
// _fillWarmUpCourses_
// The course of each WarmUpRegistry row that has none (registered before the
// course was recorded): 80's warmUpCourseOf_, from its queue row's lesson
// snapshot, or that alone for another school year's row. Writes only when a
// row gains one. Job 1's lock is held: no row is added while the column is
// written. roster: gives 80's warmUpRoster_.
// ---------------------------------------------------------------------------
function _fillWarmUpCourses_(wrSheet, wrData, wqData, roster) {
  const has = function (row) { return String(row[WR_COURSE] || "").trim() !== ""; };
  const missing = wrData.slice(1).some(function (row) { return !has(row) && String(row[WR_QUEUE_ID] || "").trim(); });
  if (!missing) return;
  const queueRow = {};
  wqData.slice(1).forEach(function (row) { queueRow[String(row[WQ.QUEUE_ID] || "").trim()] = row; });
  let filled = 0;
  const year = _currentSchoolYear_();
  const column = wrData.slice(1).map(function (row) {
    if (has(row)) return [row[WR_COURSE]];
    const q = queueRow[String(row[WR_QUEUE_ID] || "").trim()], course = q ? warmUpCourseName_(q) : "";
    if (!course) return [""];
    filled++;
    const term = String(row[WR_TERM] || "").trim();
    return [term && _schoolYearOfTerm_(term) !== year ? course : warmUpCourseOf_(roster(), row[WR_STUDENT_EMAIL], course)];
  });
  if (!filled) return;
  _ensureWarmUpRegistryHeaders_(wrSheet);
  wrSheet.getRange(2, WR_COURSE + 1, column.length, 1).setValues(column.map(sheetSafeRow_));
  Logger.log("[S25-J1] Course recorded on " + filled + " warm-up(s) that had none.");
}

// ---------------------------------------------------------------------------
// markLessonContextDelivered_
// Updates warm_up_generated to DELIVERED on the matching LessonContext row.
// ---------------------------------------------------------------------------
function markLessonContextDelivered_(lcSheet, lcData, lessonId) {
  for (let i = 1; i < lcData.length; i++) {
    if (String(lcData[i][LCTX.LESSON_ID]).trim() !== lessonId) continue;
    const currentVal = String(lcData[i][LCTX.WARM_UP_GENERATED] || "").trim();
    if (currentVal === "DELIVERED") return; // already marked
    lcSheet.getRange(i + 1, LCTX.WARM_UP_GENERATED + 1).setValue("DELIVERED");
    Logger.log("[S25-J1] LessonContext DELIVERED: " + lessonId);
    return;
  }
}

// =============================================================================
// JOB 2 — NIGHTLY EVALUATION CRON (3:15am)
// =============================================================================

// ---------------------------------------------------------------------------
// runWarmUpEvaluation
// Entry point for the 3:15am trigger.
// Finds yesterday's WarmUpRegistry rows where total_score is empty, any
// warm-up from the WARMUP_CATCHUP_DAYS before that which a missed night left
// unscored (_selectWarmUpsToScore_), and any
// warm-up stamped INCOMPLETE that the student has since answered late in
// the text box (the Student Dashboard takes a late answer until the end of
// their next class day, 2026-10-24): it is scored the same way, and the
// dashboard hides its feedback and gives it no extra credit.
// A warm-up it can't read, or that is older than that and still unscored, is
// the teacher's to score (EVAL_ERROR; _settleUncheckedWarmUps_).
// For each: opens the doc once, extracts response text and checks for
// extra credit reply in the same pass. Writes response_text to WarmUpQueue.
// Zero-response docs are stamped INCOMPLETE immediately, skipping Flow 4.
// Non-zero responses are queued as PENDING_EVAL for Flow 4, which
// 41_WarmUpFlowBridge.js runs and scores.
// ---------------------------------------------------------------------------
function runWarmUpEvaluation() {
  const cfg = getConfig_();

  // FIXED: unified to strict opt-in (`=== "true"`) — see
  // 22_LessonContextHandler.js's onLessonContextSubmit_() for the full
  // rationale.
  const m2Enabled = PropertiesService.getScriptProperties()
    .getProperty("M2_ENABLED");
  if (m2Enabled !== "true") return;

  const ss           = SpreadsheetApp.openById(cfg.ledgerSsId);
  const teacherEmail = cfg.teacherEmail;

  const wqSheet = ss.getSheetByName(cfg.tabs.warmUpQueue);
  const wrSheet = ss.getSheetByName(cfg.tabs.warmUpRegistry);

  if (!wqSheet || !wrSheet) {
    Logger.log("[S25-J2] WarmUpQueue or WarmUpRegistry tab not found — aborting.");
    return;
  }

  // ── Cron health check — verify Stage 1 (Script 23) ran recently ─────────
  // Stage 1 runs at 3:00am, Stage 2 (this script) at 3:15am.
  // If Stage 1 stamp is older than 45 minutes, profiles may be stale.
  _checkCronHealth_("M2_STAGE1_LAST_RUN", "Script 23 (updateAllStudentProfiles)",
                    45, cfg.adminNotifyEmail || cfg.teacherEmail);

  // ── Cron health check — verify Stage 1B (Script 33) ran recently ────────
  // FIXED: syncArtifactCompetencies() (33_ArtifactCompetencyBridge.js,
  // 3:05am, between Stage 1 and this script) already stamped
  // M2_STAGE1B_LAST_RUN on every run — nothing ever checked it. If that
  // trigger silently stopped firing, every student profile would quietly
  // revert to Script 23's class-level-only coverage (the merge Script 33
  // performs is the only thing that ever narrows/personalizes it) with no
  // signal anywhere. Tighter window than Stage 1's 45 minutes — the real
  // gap between Stage 1B (3:05) and this script (3:15) is only 10 minutes.
  _checkCronHealth_("M2_STAGE1B_LAST_RUN", "Script 33 (syncArtifactCompetencies)",
                    15, cfg.adminNotifyEmail || cfg.teacherEmail);

  const wrData = wrSheet.getDataRange().getValues();
  const wqData = wqSheet.getDataRange().getValues();
  const textBox = readWarmUpTextBox_(ss);

  const picked = _selectWarmUpsToScore_(wrData, wqData, textBox, teacherEmail, new Date());
  const queueRowByQueueId = picked.queueRowByQueueId;
  const toEvaluate = picked.toEvaluate;
  const yesterdayStr = picked.yesterdayStr;

  try {
    _settleUncheckedWarmUps_(wqSheet, wrSheet, wrData, wqData, textBox, teacherEmail, new Date());
  } catch (e) {
    Logger.log("[S25-J2] Never-checked warm-ups not settled tonight, tried again tomorrow: " + e.message);
  }

  // ── Extra credit re-check sweep ──────────────────────────────────────────
  // Runs regardless of whether there's anything new in toEvaluate below —
  // this sweep is independent nightly work over already-finalized older
  // rows, not conditional on tonight having a fresh lesson to score. It
  // used to sit after the early return just below, which meant it silently
  // never ran on any night with nothing new to evaluate — exactly the kind
  // of gap this sweep itself exists to close for extra credit. See
  // _recheckExtraCredit_()'s own header for the full story.
  _recheckExtraCredit_(wrSheet, wqSheet, teacherEmail, queueRowByQueueId, textBox);

  if (toEvaluate.length === 0) {
    Logger.log("[S25-J2] No warm-ups to evaluate for " + yesterdayStr + " or earlier.");
    // A quiet night is still a run: 34c reads the stamp each morning.
    PropertiesService.getScriptProperties().setProperties({
      "M2_STAGE2_LAST_RUN": new Date().toISOString(),
      "M2_STAGE2_STATUS":   "OK_NONE"
    });
    return;
  }

  Logger.log("[S25-J2] Evaluating " + toEvaluate.length + " warm-up(s): " +
             JSON.stringify(_countBy_(toEvaluate, "reason")));

  let parked      = 0;
  let incomplete  = 0;
  let errors      = 0;

  for (const item of toEvaluate) {
    try {
      const result = item.docId
        ? evaluateWarmUpDoc_(item.docId, item.queueId)
        : evaluateWarmUpText_(textBox[item.queueId]);

      if (result.error) {
        // The teacher can see and score it from now on; each night still tries
        // it again, for WARMUP_CATCHUP_DAYS. One already read, and blank, stays so.
        Logger.log("[S25-J2] Error evaluating doc " + item.docId + ": " + result.error);
        if (!item.hadScore) wqSheet.getRange(item.queueRowNum, WQ.STATUS + 1).setValue("EVAL_ERROR");
        errors++;
        continue;
      }

      if (result.wordCount === 0) {
        // No response — stamp INCOMPLETE, score 0, skip Flow 4
        writeIncomplete_(wqSheet, item.queueRowNum, wrSheet, item.wrRowNum);
        incomplete++;
        continue;
      }

      _stampWarmUpAnswered_(wqSheet, item, textBox[item.queueId]);

      // Write response text and word count score to WarmUpQueue and park
      // the row at PENDING_EVAL. 41_WarmUpFlowBridge.js builds the Flow 4
      // input from it and harvestWarmUpFlowReturns() writes the scores,
      // registry row and doc feedback. This used to call callFlow4_(), a
      // stub that always returned null, ahead of a scoring path that could
      // therefore never run; both are gone.
      // A late answer's 0, for the blank it was, goes first: it has no score
      // until the AI or the teacher gives it one.
      if (item.hadScore) wrSheet.getRange(item.wrRowNum, WR_TOTAL_SCORE + 1).setValue("");
      writePreEvalScores_(
        wqSheet, item.queueRowNum,
        result.wordCount, result.wordCountScore, result.responseText,
        result.extraCredit
      );
      Logger.log("[S25-J2] Queue " + item.queueId +
                 " parked at PENDING_EVAL for the Flow 4 bridge.");
      parked++;

    } catch (err) {
      Logger.log("[S25-J2] Unexpected error for doc " + item.docId +
                 ": " + err.message);
      errors++;
    }
  }

  Logger.log("[S25-J2] Evaluation complete. Parked for Flow 4: " + parked +
             " | Incomplete: " + incomplete +
             " | Errors: " + errors);

  // ── Cron health stamp ─────────────────────────────────────────────────
  PropertiesService.getScriptProperties().setProperties({
    "M2_STAGE2_LAST_RUN": new Date().toISOString(),
    "M2_STAGE2_STATUS":   errors > 0 ? "ERRORS_" + errors : "OK"
  });

  // ── Shadow matrix interrupt check ────────────────────────────────────────
  // After evaluation, check whether any student × unit confidence crossed
  // the 0.75 threshold since last night. If so, send the teacher one digest
  // email — not one per student.
  checkShadowMatrixInterrupts_(ss, cfg);
}

// The warm-ups tonight's run scores, each with why:
//   yesterday     yesterday's, not scored yet (the usual case);
//   missed_night  from the WARMUP_CATCHUP_DAYS before that, never scored:
//                 its own night's run didn't happen or stopped (M2 off, an
//                 error), so it was still DELIVERED (2026-10-24; it used to
//                 wait at "Waiting to be checked" for good);
//   unread_doc    from the same days: its Doc couldn't be read, and nobody
//                 has scored it since;
//   late_answer   stamped INCOMPLETE, then answered on the Student Dashboard
//                 (_answeredLate_).
// A score, 0 included, is never sent again: it is the AI's or the teacher's.
// (A blank's 0 is neither, so a run by hand reads yesterday's blanks again.)
// Nor is one the AI already failed to check (rescoreEvalErrorWarmUps(), 41).
// NOT_MEETING rows, rows with neither a doc nor a text box, and other
// teachers' rows are skipped, as before.
function _selectWarmUpsToScore_(wrData, wqData, textBox, teacherEmail, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayStr = localYmd_(today);
  const yesterdayStr = localYmd_(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
  const fromStr = localYmd_(new Date(today.getFullYear(), today.getMonth(), today.getDate() - WARMUP_CATCHUP_DAYS));

  // queue_id → WarmUpQueue sheet row (1-based)
  const queueRowByQueueId = {};
  const notMeeting = {}; // set NOT_MEETING by 24's retireOffDayWarmUps(): never scored
  for (let i = 1; i < wqData.length; i++) {
    const qId = String(wqData[i][WQ.QUEUE_ID] || "").trim();
    if (qId) queueRowByQueueId[qId] = i + 1;
    if (qId && String(wqData[i][WQ.STATUS] || "").trim() === "NOT_MEETING") notMeeting[qId] = true;
  }

  const toEvaluate = []; // { wrRowNum, queueId, docId, queueRowNum, lessonDate, reason }
  for (let i = 1; i < wrData.length; i++) {
    const row        = wrData[i];
    // _normalizeLessonDateCell_ (22_LessonContextHandler.js): a lesson_date
    // cell Sheets turned into a Date would otherwise never match a
    // "YYYY-MM-DD" string, and nothing would ever be scored.
    const lessonDate = _normalizeLessonDateCell_(row[WR_LESSON_DATE]);
    const tEmail     = String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase();
    const totalScore = _warmUpTotalText_(row);
    const docId      = String(row[WR_DOC_ID]        || "").trim();
    const queueId    = String(row[WR_QUEUE_ID]      || "").trim();

    if (tEmail !== teacherEmail.toLowerCase()) continue;
    if (!queueId)                              continue;
    if (notMeeting[queueId])                   continue;
    if (!docId && !textBox[queueId])           continue; // neither a doc nor a text box
    const queueRowNum = queueRowByQueueId[queueId];
    if (!queueRowNum) continue;
    const wqRow = wqData[queueRowNum - 1];
    const status = String(wqRow[WQ.STATUS] || "").trim();
    const failed = status === "EVAL_ERROR" && !_neverRead_(wqRow);
    const recent = totalScore === "" && lessonDate >= fromStr && lessonDate < yesterdayStr;

    let reason = "";
    if (lessonDate === yesterdayStr && ((totalScore === "" && !failed) || (status === "INCOMPLETE" && !textBox[queueId]))) {
      reason = "yesterday";
    } else if (recent && status === "DELIVERED") {
      reason = "missed_night";
    } else if (recent && docId && status === "EVAL_ERROR" && _neverRead_(wqRow)) {
      reason = "unread_doc";
    } else if (_answeredLate_(wqRow, textBox[queueId])) {
      reason = "late_answer";
    }
    if (!reason) continue;
    if (lessonDate >= todayStr) continue; // never today's or a later day's

    toEvaluate.push({
      wrRowNum:    i + 1, // 1-based
      queueId:     queueId,
      docId:       docId,
      queueRowNum: queueRowNum,
      lessonDate:  lessonDate,
      reason:      reason,
      hadScore:    totalScore !== "" // the 0 of the blank it was
    });
  }
  return { toEvaluate: toEvaluate, queueRowByQueueId: queueRowByQueueId, yesterdayStr: yesterdayStr };
}

// A registry row's total as text: "" for no score, "0" for a 0.
function _warmUpTotalText_(row) {
  const v = row[WR_TOTAL_SCORE];
  return v === null || v === undefined ? "" : String(v).trim();
}

// True for a queue row whose answer has never been read (every read writes a word count).
function _neverRead_(wqRow) { return String(wqRow[WQ.WORD_COUNT] === undefined ? "" : wqRow[WQ.WORD_COUNT]).trim() === ""; }

// ---------------------------------------------------------------------------
// _settleUncheckedWarmUps_
// What no other run would finish, this school year's, newest first:
//   - one still DELIVERED after WARMUP_CATCHUP_DAYS (80), so no night will
//     score it: with an answer, or a Doc that can't be read, it becomes
//     EVAL_ERROR, for the teacher to score (80d). A blank one is left out of
//     the points as it was, with no 0: nobody checked it on its night. A Doc
//     found blank gets a word count of 0, so it is opened once.
//   - one waiting for the AI, or that it couldn't check, that still has the 0
//     of the blank it was before a late answer: the 0 goes. Only that blank's
//     row has a 0 for grammar and engagement too (writeIncomplete_), so a 0
//     the teacher gave stays.
// Each row is read again before it is written: a score can have come since.
// ---------------------------------------------------------------------------
function _settleUncheckedWarmUps_(wqSheet, wrSheet, wrData, wqData, textBox, teacherEmail, now) {
  const from = localYmd_(new Date(now.getFullYear(), now.getMonth(), now.getDate() - WARMUP_CATCHUP_DAYS));
  const year = _currentSchoolYear_(now), termOf = warmUpTermOf_(), rowNumOf = {};
  wqData.forEach(function (row, i) { if (i) rowNumOf[String(row[WQ.QUEUE_ID] || "").trim()] = i + 1; });
  const out = { toTeacher: 0, zerosRemoved: 0, opened: 0 };
  for (let i = wrData.length - 1; i >= 1; i--) {
    const row = wrData[i], queueId = String(row[WR_QUEUE_ID] || "").trim(), queueRowNum = rowNumOf[queueId];
    if (!queueId || !queueRowNum || String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail.toLowerCase()) continue;
    const wqRow = wqData[queueRowNum - 1], status = String(wqRow[WQ.STATUS] || "").trim(), total = _warmUpTotalText_(row);
    const unchanged = function () {
      const live = wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).getValues()[0];
      return String(live[WQ.QUEUE_ID]).trim() === queueId && String(live[WQ.STATUS]).trim() === status;
    };
    if (status === "EVAL_ERROR" || status === "PENDING_EVAL") {
      const blanks = [wqRow[WQ.GRAMMAR_SCORE], wqRow[WQ.ENGAGEMENT_SCORE], wqRow[WQ.TOTAL_SCORE], total].every(function (v) { return String(v).trim() === "0"; });
      if (!blanks || !String(wqRow[WQ.RESPONSE_TEXT] || "").trim() || !unchanged()) continue;
      wrSheet.getRange(i + 1, WR_TOTAL_SCORE + 1).setValue("");
      [WQ.GRAMMAR_SCORE, WQ.ENGAGEMENT_SCORE, WQ.TOTAL_SCORE].forEach(function (c) { wqSheet.getRange(queueRowNum, c + 1).setValue(""); });
      out.zerosRemoved++;
      continue;
    }
    const day = _normalizeLessonDateCell_(row[WR_LESSON_DATE]);
    if (status !== "DELIVERED" || total !== "" || !_neverRead_(wqRow) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= from) continue;
    if (_schoolYearOfTerm_(String(row[WR_TERM] || "").trim() || termOf(day)) !== year) continue;
    const docId = String(row[WR_DOC_ID] || "").trim();
    if (docId ? out.opened >= WARMUP_OLD_DOCS_PER_NIGHT : !textBox[queueId]) continue;
    try {
      if (docId) out.opened++;
      const read = docId ? evaluateWarmUpDoc_(docId, queueId) : evaluateWarmUpText_(textBox[queueId]);
      if (!unchanged()) continue;
      if (read.error) {
        wqSheet.getRange(queueRowNum, WQ.STATUS + 1).setValue("EVAL_ERROR");
      } else if (read.wordCount) {
        _stampWarmUpAnswered_(wqSheet, { docId: docId, queueId: queueId, queueRowNum: queueRowNum }, textBox[queueId]);
        writePreEvalScores_(wqSheet, queueRowNum, read.wordCount, read.wordCountScore, read.responseText, 0, "EVAL_ERROR");
      } else {
        if (docId) wqSheet.getRange(queueRowNum, WQ.WORD_COUNT + 1).setValue(0);
        continue;
      }
      out.toTeacher++;
    } catch (err) {
      Logger.log("[S25-J2] Queue " + queueId + " not settled: " + err.message);
    }
  }
  if (out.toTeacher || out.zerosRemoved) Logger.log("[S25-J2] Never checked: " + JSON.stringify(out));
  return out;
}

function _countBy_(items, key) {
  const out = {};
  items.forEach(function (it) { out[it[key]] = (out[it[key]] || 0) + 1; });
  return out;
}

// ---------------------------------------------------------------------------
// previewMissedWarmUpScoring — read-only. What tonight's 3:15am run would
// score, counted by reason and lesson date. No names, no text. Run it after
// a push, or after a night the run didn't happen, before the next run.
// ---------------------------------------------------------------------------
function previewMissedWarmUpScoring() { return runRecorded_("previewMissedWarmUpScoring", previewMissedWarmUpScoringRecorded_, this, arguments); }
function previewMissedWarmUpScoringRecorded_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const wqSheet = ss.getSheetByName(cfg.tabs.warmUpQueue);
  const wrSheet = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  if (!wqSheet || !wrSheet) {
    Logger.log("[S25-preview] WarmUpQueue or WarmUpRegistry tab not found.");
    return null;
  }
  const picked = _selectWarmUpsToScore_(wrSheet.getDataRange().getValues(),
    wqSheet.getDataRange().getValues(), readWarmUpTextBox_(ss), cfg.teacherEmail, new Date());
  const byDate = {};
  picked.toEvaluate.forEach(function (it) {
    const k = it.lessonDate + " " + it.reason;
    byDate[k] = (byDate[k] || 0) + 1;
  });
  const result = { total: picked.toEvaluate.length, byReason: _countBy_(picked.toEvaluate, "reason"), byDateAndReason: byDate };
  Logger.log("[S25-preview] The next 3:15am run would score: " + JSON.stringify(result));
  return result;
}

// A text-box warm-up stamped INCOMPLETE (blank on its night) whose answer
// the student has since written on the Student Dashboard.
function _answeredLate_(wqRow, tbEntry) {
  if (!wqRow || !tbEntry) return false;
  if (String(wqRow[WQ.STATUS] || "").trim() !== "INCOMPLETE") return false;
  return String(tbEntry.row[WTB.RESPONSE] || "").trim() !== "";
}

// When the student last answered (2026-10-23): the text box's save time, or
// the doc's last edit, read before anything writes the feedback into it.
// Only for a warm-up with an answer. Never stops the scoring.
function _stampWarmUpAnswered_(wqSheet, item, tbEntry) {
  try {
    const when = item.docId
      ? DriveApp.getFileById(item.docId).getLastUpdated()
      : (tbEntry && tbEntry.row[WTB.SUBMITTED_AT]) || "";
    if (when) stampWarmUpTiming_(wqSheet, item.queueRowNum, WQ.ANSWERED_AT, when);
  } catch (e) {
    Logger.log("[S25-J2] answered_at not recorded for queue " + item.queueId + ": " + e.message);
  }
}

// ---------------------------------------------------------------------------
// _ensureWarmUpRegistryHeaders_
// Idempotent header add for extra_credit_checked and course (self-healing,
// same pattern as _ensureScrDecisionLogArchiveColumn_() in
// 30_SCRSuggestionEngine.js), so a WarmUpRegistry tab made before either
// existed gets them on first use.
// ---------------------------------------------------------------------------
function _ensureWarmUpRegistryHeaders_(wrSheet) {
  [WR_EXTRA_CREDIT_CHECKED, WR_COURSE].forEach(function (c) {
    const cell = wrSheet.getRange(1, c + 1);
    if (String(cell.getValue()).trim() !== WR_HEADERS[c]) cell.setValue(WR_HEADERS[c]);
  });
}

// ---------------------------------------------------------------------------
// _recheckExtraCredit_
// FIXES A REAL BUG: runWarmUpEvaluation()'s main loop only ever examines a
// WarmUpRegistry row on the one night lesson_date === yesterday, and by the
// time the async Studio Flow (archive/2026-27-Q2/cas-ccps/archived/studio-steps/FinalizeWarmUpScoreStep.gs)
// finishes writing feedback into the doc and total_score into this row,
// that window has already closed — the row is never looked at again, so
// evaluateWarmUpDoc_()'s FEEDBACK_END_MARKER scan can never actually find
// a student's extra-credit reply. extra_credit could never become 1.
//
// This is a second, independent sweep: rows where total_score is already
// set (the async Flow finished) but extra_credit_checked is still blank
// get re-scanned via the same evaluateWarmUpDoc_() marker check. If a
// reply is found, mirrors the +1/flag onto both WarmUpRegistry (via the
// existing writeRegistryScores_()) and the matching WarmUpQueue row.
// Rows are re-checked on each nightly run, up to
// EXTRA_CREDIT_RECHECK_WINDOW_DAYS after lesson_date, giving a student
// several nights to actually reply — extra_credit_checked is stamped only
// once a row is found (crediting it) or ages out of the window (giving up),
// which is what stops the sweep from re-scanning a row forever.
// A 0 counts as a score here only when the warm-up was scored (SCORED): the
// page offers that student the point too. The 0 of a blank one is skipped.
// ---------------------------------------------------------------------------
// A warm-up is final once its extra-credit window closes (the student may
// reply to the feedback until then, see above). From then on the student
// can read it but not edit it: student-data access policy, rule 2.
function _lockWarmUpDoc_(docId, teacherEmail) {
  const res = _lockDocAfterSubmission_(docId, teacherEmail);
  if (res.failed.length) {
    Logger.log("[S25-J2-recheck] Could not lock warm-up doc " + docId + ": " +
      res.failed.map(function (f) { return (f.email ? "an account" : "file") + " (" + f.error + ")"; }).join("; "));
  }
  return !res.failed.length;
}

function _recheckExtraCredit_(wrSheet, wqSheet, teacherEmail, queueRowByQueueId, textBox) {
  textBox = textBox || {};
  _ensureWarmUpRegistryHeaders_(wrSheet);

  const wrData = wrSheet.getDataRange().getValues();
  const statuses = wqSheet.getRange(1, WQ.STATUS + 1, Math.max(1, wqSheet.getLastRow()), 1).getValues();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - EXTRA_CREDIT_RECHECK_WINDOW_DAYS);

  const giveUp = new Date(cutoff.getTime() - WARMUP_LOCK_RETRY_DAYS * 86400000);

  let credited = 0;
  let expired  = 0;
  // Locks the Doc and marks the row, which ends its scans. A row whose lock
  // Drive refused isn't marked, so the next night tries again, until giveUp.
  const settle = function (i, docId, lessonDay, teacher) {
    if (docId && !_lockWarmUpDoc_(docId, teacher) && lessonDay >= giveUp) return;
    wrSheet.getRange(i + 1, WR_EXTRA_CREDIT_CHECKED + 1).setValue(new Date());
  };

  for (let i = 1; i < wrData.length; i++) {
    const row = wrData[i];
    const tEmail  = String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase();
    if (tEmail !== teacherEmail.toLowerCase()) continue;

    const totalScore = _warmUpTotalText_(row);
    if (totalScore === "") continue; // async Flow hasn't finalized this row yet

    const alreadyChecked = String(row[WR_EXTRA_CREDIT_CHECKED] || "").trim();
    if (alreadyChecked) continue; // already credited or expired — never re-scan

    const docId   = String(row[WR_DOC_ID]    || "").trim();
    const queueId = String(row[WR_QUEUE_ID]  || "").trim();
    const tb      = docId ? null : textBox[queueId];
    if (!queueId || (!docId && !tb)) continue;
    if (Number(totalScore) === 0 && String((statuses[queueRowByQueueId[queueId] - 1] || [""])[0]).trim() !== "SCORED") continue;

    const lessonDate = _normalizeLessonDateCell_(row[WR_LESSON_DATE]);
    const lessonDateObj = new Date(lessonDate);
    const pastWindow = !isNaN(lessonDateObj.getTime()) && lessonDateObj < cutoff;

    let result;
    try {
      // A text-box warm-up's reply is saved by the Student Dashboard.
      result = tb
        ? { extraCredit: _warmUpWordCount_(tb.row[WTB.REPLY]) >= EXTRA_CREDIT_MIN_WORDS ? 1 : 0, error: null }
        : evaluateWarmUpDoc_(docId, queueId);
    } catch (err) {
      Logger.log("[S25-J2-recheck] Could not open doc " + docId + ": " + err.message);
      continue;
    }

    if (result.error) {
      Logger.log("[S25-J2-recheck] " + result.error);
      if (pastWindow) {
        settle(i, docId, lessonDateObj, tEmail);
        expired++;
      }
      continue;
    }

    if (result.extraCredit === 1) {
      // A row back only for its lock has the point already.
      const newTotal = Number(totalScore) + (Number(row[WR_EXTRA_CREDIT]) === 1 ? 0 : 1);
      writeRegistryScores_(wrSheet, i + 1, newTotal, 1);
      const queueRowNum = queueRowByQueueId[queueId];
      if (queueRowNum) {
        wqSheet.getRange(queueRowNum, WQ.TOTAL_SCORE  + 1).setValue(newTotal);
        wqSheet.getRange(queueRowNum, WQ.EXTRA_CREDIT + 1).setValue(1);
      }
      settle(i, docId, lessonDateObj, tEmail);
      credited++;
    } else if (pastWindow) {
      // No reply found and the window has closed — stop looking.
      settle(i, docId, lessonDateObj, tEmail);
      expired++;
    }
    // else: still within the window, no reply yet — leave unstamped so a
    // later night's run checks again.
  }

  if (credited > 0 || expired > 0) {
    Logger.log("[S25-J2-recheck] Extra credit re-check: " + credited +
               " credited, " + expired + " expired.");
  }
}

// ---------------------------------------------------------------------------
// checkShadowMatrixInterrupts_
// Reads all StudentProfiles, finds any student × unit combinations where
// cross_confidence >= 0.75 and the teacher has NOT been notified yet
// (tracked via M2_SHADOW_NOTIFIED_* Script Properties).
// Sends one batched email digest, then marks each crossing as notified.
// ---------------------------------------------------------------------------
function checkShadowMatrixInterrupts_(ss, cfg) {
  // P0-02: this digest reports archetype locks, and the lock is off unless
  // PIVOT_ARCHETYPE_LOCK enables it. Course-wide, so it needs "all": while
  // one course trials the lock, the email would name students in the other.
  if (!pivotFlagFor_("PIVOT_ARCHETYPE_LOCK", null)) {
    Logger.log("[S25] Shadow matrix: lock email off (PIVOT_ARCHETYPE_LOCK is not 'all').");
    return;
  }
  const CONFIDENCE_THRESHOLD = SHADOW_MATRIX_CONFIDENCE_THRESHOLD; // 00
  const props       = PropertiesService.getScriptProperties();
  const teacherEmail = cfg.teacherEmail;
  const teacherName  = cfg.teacherName || teacherEmail;

  const spSheet = ss.getSheetByName(cfg.tabs.studentProfiles);
  if (!spSheet || spSheet.getLastRow() < 2) return;

  const data = spSheet.getDataRange().getValues();
  const interrupts = []; // { studentName, email, unitId, unitName, bestArchetype, confidence }

  for (let i = 1; i < data.length; i++) {
    const rowEmail   = String(data[i][SP25_STUDENT_EMAIL]  || "").trim().toLowerCase();
    const rowTeacher = String(data[i][SP25_TEACHER_EMAIL]  || "").trim().toLowerCase();
    const rowName    = String(data[i][SP25_STUDENT_NAME]   || "").trim();

    if (rowEmail === teacherEmail.toLowerCase()) continue; // skip teacher row
    if (rowTeacher !== teacherEmail.toLowerCase()) continue;

    let matrix = {};
    try { matrix = JSON.parse(data[i][SP25_SHADOW_MATRIX] || "{}"); }
    catch(e) { continue; }

    for (const unitId of Object.keys(matrix)) {
      const unitData   = matrix[unitId];
      const confidence = unitData.cross_confidence || 0;
      if (confidence < CONFIDENCE_THRESHOLD) continue;

      // Check if already notified for this student + unit
      const notifyKey = "M2_SHADOW_NOTIFIED_" + rowEmail.replace(/[^a-z0-9]/g, "_") + "_" + unitId;
      const alreadyNotified = props.getProperty(notifyKey);
      if (alreadyNotified) continue;

      interrupts.push({
        studentName:    rowName,
        email:          rowEmail,
        unitId:         unitId,
        bestArchetype:  unitData.best_archetype || "UNKNOWN",
        confidence:     confidence,
        trend:          unitData.trend || "flat",
        historyCount:   (unitData.archetype_history || []).length
      });
    }
  }

  if (interrupts.length === 0) {
    Logger.log("[S25] Shadow matrix: no new interrupt thresholds crossed.");
    return;
  }

  Logger.log("[S25] Shadow matrix: " + interrupts.length + " interrupt(s) to send.");

  // ── Build digest email ────────────────────────────────────────────────────
  // Plain words (2026-10-22), matching the Teacher Dashboard's "ready for
  // fully personalized feedback": the archetype names (PROVOCATION,
  // PARADOX, ...) are the warm-up engine's, so each is described by what the
  // student's warm-ups will look like.
  const WARMUP_STYLE_WORDS = {
    PROVOCATION:       "a bold claim to argue with",
    PARADOX:           "a puzzle where two true things seem to clash",
    CONCRETE_SCENARIO: "a real-life situation to work through"
  };
  const rows = interrupts.map(item =>
    "  " + item.studentName + " — unit " + item.unitId +
    "\n    Works best with: " + (WARMUP_STYLE_WORDS[item.bestArchetype] || "no clear style yet") +
    "\n    Based on " + item.historyCount + " warm-up" + (item.historyCount === 1 ? "" : "s") +
    " (" + Math.round(item.confidence * 100) + "% sure" +
    (item.trend === "rising" ? ", getting stronger" : item.trend === "falling" ? ", getting weaker" : "") + ")"
  ).join("\n\n");

  const subject = "[CAS] Warm-ups: " + interrupts.length +
                  " student" + (interrupts.length > 1 ? "s" : "") + " ready for fully personalized feedback";

  const body =
    "Hello " + teacherName + ",\n\n" +
    "From their warm-up answers so far, CAS has learned which kind of warm-up " +
    "question works best for " + (interrupts.length > 1 ? "these students" : "this student") + ":\n\n" +
    rows + "\n\n" +
    "Their next warm-ups will lean toward that kind of question. On the " +
    "Teacher Dashboard they count as \"ready for fully personalized feedback\".\n\n" +
    // FIXED: this used to invite "Reply OVERRIDE" — nothing in cas-ccps
    // reads Gmail replies (no reply-scanning trigger exists anywhere in
    // this codebase, unlike leader-hub's EmailBridge.gs, which does have
    // one). A teacher following this instruction would get no response and
    // no override, with no indication anything was wrong.
    "You'll get this email once per student per unit, not again for the " +
    "same student and unit.\n\n" +
    "— Classroom Agency System";

  try {
    MailApp.sendEmail(casMail_({
      to:      teacherEmail,
      subject: subject,
      body:    body
    }));
    Logger.log("[S25] Shadow matrix digest sent to " + teacherEmail);
  } catch (mailErr) {
    Logger.log("[S25] Could not send shadow matrix email: " + mailErr.message);
    return; // Don't mark as notified if email failed
  }

  // ── Mark all sent interrupts as notified ──────────────────────────────────
  const toSet = {};
  for (const item of interrupts) {
    const notifyKey = "M2_SHADOW_NOTIFIED_" +
      item.email.replace(/[^a-z0-9]/g, "_") + "_" + item.unitId;
    toSet[notifyKey] = new Date().toISOString();
  }
  try {
    props.setProperties(toSet);
  } catch (propErr) {
    Logger.log("[S25] Could not write notification flags: " + propErr.message);
  }
}

// ---------------------------------------------------------------------------
// evaluateWarmUpDoc_
// Opens a warm-up doc ONCE and extracts everything Script 25 needs:
//   - response text (student's writing below RESPONSE_ZONE_MARKER)
//   - word count and word count score
//   - extra credit flag (text after FEEDBACK_END_MARKER, if any)
//   - prompt text (for Flow 4 context)
//
// Returns: {
//   responseText, wordCount, wordCountScore,
//   promptText, extraCredit (0 or 1), error?
// }
// ---------------------------------------------------------------------------
function evaluateWarmUpDoc_(fileId, queueId) {
  let doc, text;

  try {
    doc  = DocumentApp.openById(fileId);
    text = doc.getBody().getText();
  } catch (err) {
    return { error: "Could not open doc " + fileId + ": " + err.message };
  }

  // ── Extract prompt text (between PROMPT zone markers) ─────────────────────
  const promptStart = text.indexOf("── WARM-UP PROMPT ──");
  const promptEnd   = text.indexOf("── END PROMPT ──");
  const promptText  = (promptStart !== -1 && promptEnd !== -1)
    ? text.substring(promptStart + "── WARM-UP PROMPT ──".length, promptEnd).trim()
    : "";

  // ── Extract response text (below RESPONSE_ZONE_MARKER) ───────────────────
  // A student can type over that line: then it is what follows the question,
  // without what is left of the line.
  const typedOver = text.indexOf(RESPONSE_ZONE_MARKER) === -1;
  const responseIdx = typedOver ? promptEnd : text.indexOf(RESPONSE_ZONE_MARKER);
  const markerLength = (typedOver ? "── END PROMPT ──" : RESPONSE_ZONE_MARKER).length;
  const feedbackEndIdx = text.indexOf(FEEDBACK_END_MARKER);
  // The student's own words in the doc, with any reply after the feedback (96b).
  writingCheck_(null, { kind: "WARM_UP_DOC", ref: queueId, fileId: fileId, text: function () {
    if (responseIdx === -1) return text;
    const answerEnd = text.indexOf(FEEDBACK_START_MARKER);
    return text.substring(responseIdx, answerEnd === -1 ? text.length : answerEnd) + "\n" +
      (feedbackEndIdx === -1 ? "" : text.substring(feedbackEndIdx));
  } });
  if (responseIdx === -1) {
    return { error: "Neither the response line nor the end of the question found in doc " + fileId };
  }

  // Response zone is everything after the marker, up to the FEEDBACK marker
  // (if feedback has already been written — shouldn't be, but defensive)
  const feedbackIdx = text.indexOf(FEEDBACK_START_MARKER);
  const responseRaw = feedbackIdx !== -1
    ? text.substring(responseIdx + markerLength, feedbackIdx)
    : text.substring(responseIdx + markerLength);

  const responseText   = (!typedOver ? responseRaw
    : responseRaw.replace(/^[\s─]*(?:Y?OUR\s+RESPONS?E?\b)?[\s─]*/, "").replace(/[\s─]+$/, "")).trim();
  const wordCount      = _warmUpWordCount_(responseText);
  const wordCountScore = _warmUpWordCountScore_(wordCount);

  // ── Check for extra credit reply (text after FEEDBACK_END_MARKER) ─────────
  // On the night runWarmUpEvaluation()'s main loop calls this (the one
  // night lesson_date === yesterday), FEEDBACK_END_MARKER never exists yet:
  // feedback is written into the doc later, by the async Studio Flow
  // (archive/2026-27-Q2/cas-ccps/archived/studio-steps/FinalizeWarmUpScoreStep.gs's appendWarmUpFeedbackToDoc_(),
  // which mirrors this exact marker text), not by this run. This same
  // function is also called again later by _recheckExtraCredit_() — a
  // second sweep over already-scored rows — which is the pass that
  // actually can find the marker and the student's reply after it. See
  // that function's own header for the full story; a FIXED note used to
  // sit here claiming "detected on the subsequent night's run" when no
  // subsequent-run mechanism existed at all.
  let extraCredit = 0;
  if (feedbackEndIdx !== -1) {
    const afterFeedback = text
      .substring(feedbackEndIdx + FEEDBACK_END_MARKER.length)
      .trim();
    const replyWordCount = afterFeedback.split(/\s+/).filter(Boolean).length;
    if (replyWordCount >= EXTRA_CREDIT_MIN_WORDS) {
      extraCredit = 1;
    }
  }

  return { responseText, wordCount, wordCountScore, promptText, extraCredit, error: null };
}

// The same result for a warm-up answered on the Student Dashboard
// (WARMUP_TEXT_BOX): the answer is in its WarmUpTextBox row, and extra credit
// is found later by _recheckExtraCredit_ from the reply saved there.
function evaluateWarmUpText_(tb) {
  const responseText = String((tb && tb.row[WTB.RESPONSE]) || "").trim();
  const wordCount = _warmUpWordCount_(responseText);
  return {
    responseText: responseText,
    wordCount: wordCount,
    wordCountScore: _warmUpWordCountScore_(wordCount),
    promptText: String((tb && tb.row[WTB.WARMUP]) || ""),
    extraCredit: 0,
    error: null
  };
}

function _warmUpWordCount_(text) {
  const t = String(text || "").trim();
  return t ? t.split(/\s+/).filter(Boolean).length : 0;
}

function _warmUpWordCountScore_(wordCount) {
  for (const threshold of WORD_COUNT_THRESHOLDS) {
    if (wordCount >= threshold.min) return threshold.score;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// writeIncomplete_
// Stamps a WarmUpQueue row and WarmUpRegistry row as INCOMPLETE with score 0.
// Called when word count = 0 (no response written).
// ---------------------------------------------------------------------------
function writeIncomplete_(wqSheet, queueRowNum, wrSheet, wrRowNum) {
  // Update WarmUpQueue row
  const wqUpdates = wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).getValues()[0];
  wqUpdates[WQ.STATUS]           = "INCOMPLETE";
  wqUpdates[WQ.WORD_COUNT]       = 0;
  wqUpdates[WQ.WORD_COUNT_SCORE] = 0;
  wqUpdates[WQ.GRAMMAR_SCORE]    = 0;
  wqUpdates[WQ.ENGAGEMENT_SCORE] = 0;
  wqUpdates[WQ.EXTRA_CREDIT]     = 0;
  wqUpdates[WQ.TOTAL_SCORE]      = 0;
  wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).setValues([sheetSafeRow_(wqUpdates)]);

  // Update WarmUpRegistry
  wrSheet.getRange(wrRowNum, WR_TOTAL_SCORE + 1).setValue(0);
  wrSheet.getRange(wrRowNum, WR_EXTRA_CREDIT + 1).setValue(0);
}

// ---------------------------------------------------------------------------
// writePreEvalScores_
// Writes word count, word count score, response text to WarmUpQueue row.
// Sets status to PENDING_EVAL so Studio Flow 4 picks it up, or to the status
// given. The parts Flow 4 scores, and the total, are blank until it does: a
// late answer's row had 0s for the blank it was.
// ---------------------------------------------------------------------------
function writePreEvalScores_(wqSheet, queueRowNum,
                              wordCount, wordCountScore, responseText,
                              extraCredit, status) {
  const row = wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).getValues()[0];
  row[WQ.STATUS]           = status || "PENDING_EVAL";
  row[WQ.GRAMMAR_SCORE]    = "";
  row[WQ.ENGAGEMENT_SCORE] = "";
  row[WQ.TOTAL_SCORE]      = "";
  row[WQ.WORD_COUNT]       = wordCount;
  row[WQ.WORD_COUNT_SCORE] = wordCountScore;
  row[WQ.EXTRA_CREDIT]     = extraCredit;
  row[WQ.RESPONSE_TEXT]    = responseText.substring(0, 5000); // cap at 5000 chars
  wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).setValues([sheetSafeRow_(row)]);
}

// ---------------------------------------------------------------------------
// writeFinalScores_
// Writes Flow 4's grammar, engagement scores and feedback to WarmUpQueue.
// Sets status SCORED. Called after Flow 4 returns its result.
// ---------------------------------------------------------------------------
function writeFinalScores_(wqSheet, queueRowNum,
                            grammar, engagement, feedback, total) {
  const row = wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).getValues()[0];
  row[WQ.STATUS]           = "SCORED";
  row[WQ.GRAMMAR_SCORE]    = grammar;
  row[WQ.ENGAGEMENT_SCORE] = engagement;
  row[WQ.TOTAL_SCORE]      = total;
  row[WQ.FLOW4_FEEDBACK]   = _capFeedback_(feedback);
  wqSheet.getRange(queueRowNum, 1, 1, WQ_BASE_WIDTH).setValues([sheetSafeRow_(row)]);
}

function _capFeedback_(feedback) {
  const f = String(feedback || "");
  return f.length > MAX_FEEDBACK_CHARS ? f.substring(0, MAX_FEEDBACK_CHARS - 1) + "…" : f;
}

// ---------------------------------------------------------------------------
// writeRegistryScores_
// Updates total_score and extra_credit on a WarmUpRegistry row.
// This is the one targeted update Script 25 makes to an existing registry row.
// ---------------------------------------------------------------------------
function writeRegistryScores_(wrSheet, wrRowNum, total, extraCredit) {
  wrSheet.getRange(wrRowNum, WR_TOTAL_SCORE  + 1).setValue(total);
  wrSheet.getRange(wrRowNum, WR_EXTRA_CREDIT + 1).setValue(extraCredit);
}

// ---------------------------------------------------------------------------
// writeFeedbackToDoc_
// Stamps Flow 4's feedback into the warm-up doc below the student's response.
// Uses the FEEDBACK zone delimiters so Script 25's next-night run can
// detect extra credit replies written after FEEDBACK_END_MARKER.
//
// Structure written:
//   ── FEEDBACK ──
//   CAS feedback (AI)
//   [feedback text]
//   ── END FEEDBACK ──
//
// The score breakdown is intentionally omitted from the doc — students see
// pedagogical feedback only, not their point total.
// ---------------------------------------------------------------------------
function writeFeedbackToDoc_(fileId, feedbackText, wordCountScore,
                               grammar, engagement, total) {
  try {
    const doc  = DocumentApp.openById(fileId);
    const body = doc.getBody();

    const feedbackBlock =
      "\n" + FEEDBACK_START_MARKER + "\n" + WARMUP_FEEDBACK_LABEL + "\n" +
      (feedbackText || "Your response has been reviewed.") + "\n" +
      "\n" + FEEDBACK_END_MARKER + "\n";

    // Append feedback below student response — never insert before it
    // findText() locates the END PROMPT marker to ensure we're appending
    // in the right zone, but we append to body to avoid index fragility
    body.appendParagraph(feedbackBlock)
      .editAsText()
      .setFontSize(11)
      .setForegroundColor("#444444");

    doc.saveAndClose();
    Logger.log("[S25-J2] Feedback written to doc " + fileId);
  } catch (err) {
    Logger.log("[S25-J2] Could not write feedback to doc " +
               fileId + ": " + err.message);
  }
}

// =============================================================================
// TERM-END GRADE REPORT
// =============================================================================

// ---------------------------------------------------------------------------
// generateWarmUpReport
// Run manually from Script Editor at end of term.
// Reads WarmUpRegistry for all rows this term, filtered to this teacher.
// Produces per-student summary with points earned, possible, percentage.
// Registers output doc in ReportRegistry (type: WARMUP_TERM).
// Also writes Script Properties pointing to the most recent report.
// ---------------------------------------------------------------------------
function generateWarmUpReport() {
  const cfg          = getConfig_();
  const props        = PropertiesService.getScriptProperties();
  const currentTerm  = currentTerm_() || "All Terms";
  const teacherEmail = cfg.teacherEmail;
  const generatedAt  = new Date();

  const ss      = SpreadsheetApp.openById(cfg.ledgerSsId);
  const wrSheet = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  const rrSheet = ss.getSheetByName(cfg.tabs.reportRegistry);

  if (!wrSheet) {
    Logger.log("[S25] WarmUpRegistry tab not found — cannot generate report.");
    return null;
  }

  // Per-student points this term, from 80's tally (the same numbers the
  // dashboards show): each warm-up with a score is out of 10.
  const tally = warmUpPointsTally_(wrSheet.getDataRange().getValues().slice(1), {
    today: ymd_(generatedAt, "America/New_York"), teacherEmail: teacherEmail, termOf: warmUpTermOf_(),
    notChecked: warmUpsNotChecked_(ss, cfg) });
  const goals = readWarmUpGoals_(ss);
  // One per student and course: { email, name, generated, completed, notChecked, totalPoints, possiblePoints, extraCredits, grade, goal }
  const studentSummary = [];
  tally.totals.forEach(function (st) {
    let s = null;
    Object.keys(st.terms).forEach(function (term) {
      if (currentTerm !== "All Terms" && term && term !== currentTerm) return;
      const t = st.terms[term];
      if (!s) {
        s = { email: st.email, name: st.name + (st.split ? " (" + (st.course || "course not recorded") + ")" : ""),
          generated: 0, completed: 0, notChecked: 0, totalPoints: 0, possiblePoints: 0, extraCredits: 0, grade: 0, goal: 0 };
        studentSummary.push(s);
      }
      const g = warmUpGrade_(t.earned, t.extra, warmUpGoalFor_(goals, teacherEmail, term).goal);
      s.generated += t.delivered;
      s.completed += t.scored;
      s.notChecked += t.notChecked;
      s.totalPoints += t.earned;
      s.possiblePoints += warmUpPossible_(t);
      s.extraCredits += t.extra;
      s.grade += g.grade;
      s.goal += g.goal;
    });
  });

  if (studentSummary.length === 0) {
    Logger.log("[S25] No WarmUpRegistry rows found for " + teacherEmail +
               " / " + currentTerm + " — no report generated.");
    return null;
  }

  // ── Build report document ──────────────────────────────────────────────────
  const dateStr = ymd_(generatedAt, Session.getScriptTimeZone());
  const timeStr = Utilities.formatDate(generatedAt, Session.getScriptTimeZone(), "MMM d, yyyy h:mm a");
  const title   = "Warm-Up Grade Report — " + currentTerm +
                  " — " + (cfg.teacherName || teacherEmail) +
                  " — " + dateStr;

  const folder = cfg.teacherFolderId
    ? DriveApp.getFolderById(cfg.teacherFolderId)
    : DriveApp.getRootFolder();

  const doc  = DocumentApp.create(title);
  const body = doc.getBody();
  DriveApp.getFileById(doc.getId()).moveTo(folder);

  body.appendParagraph("WARM-UP GRADE REPORT")
    .setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph("Teacher:   " + (cfg.teacherName || teacherEmail));
  body.appendParagraph("Term:      " + currentTerm);
  body.appendParagraph("Generated: " + timeStr);
  body.appendParagraph("").appendHorizontalRule();

  // Summary line
  const totalStudents   = new Set(studentSummary.map(s => s.email)).size;
  const totalGenerated  = studentSummary.reduce((a, s) => a + s.generated,  0);
  const totalCompleted  = studentSummary.reduce((a, s) => a + s.completed,  0);
  const totalPoints     = studentSummary.reduce((a, s) => a + s.totalPoints, 0);
  const totalPossible   = studentSummary.reduce((a, s) => a + s.possiblePoints, 0);

  body.appendParagraph(
    totalStudents + " students · " +
    totalGenerated + " warm-ups generated · " +
    totalCompleted + " scored · " +
    totalPoints + "/" + totalPossible + " total points"
  ).setBold(true);
  body.appendParagraph("");

  // ── Per-student rows ───────────────────────────────────────────────────────
  body.appendParagraph("STUDENT DETAIL")
    .setHeading(DocumentApp.ParagraphHeading.HEADING2);

  // Sort alphabetically by name
  const sortedStudents = studentSummary
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const s of sortedStudents) {
    const pct          = s.possiblePoints > 0
      ? Math.round((s.totalPoints / s.possiblePoints) * 100) + "%" : "no score yet";
    const waiting      = s.generated - s.completed - s.notChecked;
    const leftOut      = [s.notChecked ? s.notChecked + " the AI couldn't check" : "", waiting ? waiting + " not checked yet" : ""]
      .filter(Boolean).join(", ");
    const completionPct = s.generated > 0
      ? Math.round((s.completed   / s.generated)     * 100) : 0;
    const ecStr        = s.extraCredits > 0 ? " (+" + s.extraCredits + " EC)" : "";

    body.appendParagraph(
      s.name + "   grade " + s.grade + "/" + s.goal + "   " +
      s.totalPoints + "/" + s.possiblePoints + " pts (" + pct + ")" + ecStr + "   " +
      s.completed + "/" + s.generated + " scored (" + completionPct + "%)" +
      (leftOut ? "   left out of the points: " + leftOut : "")
    ).editAsText().setFontSize(11);
  }

  body.appendParagraph("").appendHorizontalRule();
  body.appendParagraph(
    "A warm-up with no answer counts 0. One with no score is left out until it has one: " +
    "give it one on the Teacher Dashboard, More, Warm-up points."
  ).editAsText().setFontSize(9).setForegroundColor("#666666");
  body.appendParagraph(
    "SCORING RUBRIC: Word Count 6pts (30+wds) / 5pts (25-29) / 3pts (15-24) / 0pts (<15)  " +
    "Grammar 1pt  Engagement 3pts  Extra Credit +1pt"
  ).editAsText().setFontSize(9).setForegroundColor("#666666");

  doc.saveAndClose();

  const docId  = doc.getId();
  const docUrl = "https://docs.google.com/document/d/" + docId + "/edit";

  Logger.log("[S25] Warm-up grade report generated: " + docUrl);

  // ── Register in ReportRegistry ─────────────────────────────────────────────
  if (rrSheet) {
    const reportId  = generateReportId25_();
    const rrRow     = new Array(7).fill("");
    rrRow[RR25_REPORT_ID]     = reportId;
    rrRow[RR25_GENERATED_AT]  = generatedAt;
    rrRow[RR25_TERM]          = currentTerm;
    rrRow[RR25_TEACHER_EMAIL] = teacherEmail;
    rrRow[RR25_DOC_ID]        = docId;
    rrRow[RR25_DOC_URL]       = docUrl;
    rrRow[RR25_REPORT_TYPE]   = "WARMUP_TERM";
    rrSheet.appendRow(rrRow);
    Logger.log("[S25] Registered in ReportRegistry: " + reportId);
  }

  // ── Write to Script Properties ─────────────────────────────────────────────
  try {
    props.setProperties({
      "M2_LAST_WARMUP_REPORT_DOC_ID": docId,
      "M2_LAST_WARMUP_REPORT_URL":    docUrl,
      "M2_LAST_WARMUP_REPORT_TERM":   currentTerm,
      "M2_LAST_WARMUP_REPORT_DATE":   dateStr
    });
  } catch (err) {
    Logger.log("[S25] Could not write Script Properties: " + err.message);
  }

  return { docId, docUrl };
}

// =============================================================================
// CRON HEALTH CHECK
// =============================================================================

// ---------------------------------------------------------------------------
// _checkCronHealth_
// Checks whether a prior cron stage ran within the expected window.
// Called at the start of each stage to verify the previous stage completed.
// If the stamp is missing or stale, logs a warning and sends one email alert.
// Non-fatal — the current stage continues regardless.
//
// Parameters:
//   stampKey        — Script Properties key written by the prior stage
//   stageName       — human-readable name for the alert email
//   maxAgeMinutes   — how old the stamp can be before triggering an alert
//   notifyEmail     — email address for the alert (teacher or admin)
// ---------------------------------------------------------------------------
function _checkCronHealth_(stampKey, stageName, maxAgeMinutes, notifyEmail) {
  const props    = PropertiesService.getScriptProperties();
  const stampStr = props.getProperty(stampKey);
  const alertKey = stampKey + "_ALERTED";

  if (!stampStr) {
    // Stage has never run — likely first night
    Logger.log("[CRON-HEALTH] No stamp found for " + stageName +
               " — may be first run.");
    return;
  }

  const stampDate  = new Date(stampStr);
  const now        = new Date();
  const ageMinutes = (now - stampDate) / (1000 * 60);

  if (ageMinutes <= maxAgeMinutes) {
    // Stage ran within the expected window — clear any prior alert flag
    props.deleteProperty(alertKey);
    Logger.log("[CRON-HEALTH] " + stageName + " ran " +
               Math.round(ageMinutes) + " min ago — OK.");
    return;
  }

  // Stage is stale — check if we already sent an alert tonight
  const alreadyAlerted = props.getProperty(alertKey);
  if (alreadyAlerted) {
    Logger.log("[CRON-HEALTH] " + stageName + " stale (" +
               Math.round(ageMinutes) + " min) — alert already sent.");
    return;
  }

  // Send alert and set flag
  Logger.log("[CRON-HEALTH] ⚠ " + stageName + " ran " +
             Math.round(ageMinutes) + " min ago — expected < " +
             maxAgeMinutes + " min. Sending alert.");

  try {
    MailApp.sendEmail(casMail_({
      to:      notifyEmail,
      subject: "[CAS] Cron health warning — " + stageName,
      body:    "The warm-up pipeline cron stage " + stageName + " last ran " +
               Math.round(ageMinutes) + " minutes ago.\n\n" +
               "Expected: within " + maxAgeMinutes + " minutes of the current run.\n\n" +
               "This may mean tonight's warm-up prompts are less personalized " +
               "than usual, or that the evaluation pass did not complete.\n\n" +
               "Check the Apps Script execution log on the Central Ledger " +
               "for details.\n\n" +
               "Last successful run: " + stampStr + "\n\n" +
               "— Classroom Agency System"
    }));
    props.setProperty(alertKey, now.toISOString());
    Logger.log("[CRON-HEALTH] Alert sent to " + notifyEmail);
  } catch(mailErr) {
    Logger.log("[CRON-HEALTH] Could not send alert: " + mailErr.message);
  }
}

// =============================================================================
// HELPERS
// =============================================================================

// localYmd_(date) is defined in 23_StudentProfileManager.js — both
// files are bound to the Central Ledger project, so it's already in
// scope here. A second copy used to live here (and a third in
// 24_WarmUpBridge.js) — same behavior, just duplicated; removed as a
// duplicate-declaration fix (tools/gas-lint/check.js), not a behavior change.

function generateWarmUpId_() {
  const now = new Date();
  return "WUP-" +
    now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0") + "-" +
    Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

function generateReportId25_() {
  const now = new Date();
  return "RPT-" +
    now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0") + "-" +
    Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

// ---------------------------------------------------------------------------
// validateWarmUpEvaluation — run manually to check last evaluation run
// ---------------------------------------------------------------------------
function validateWarmUpEvaluation() {
  const cfg     = getConfig_();
  const ss      = SpreadsheetApp.openById(cfg.ledgerSsId);
  const wrSheet = ss.getSheetByName(cfg.tabs.warmUpRegistry);

  if (!wrSheet) { Logger.log("[VALIDATE] WarmUpRegistry not found."); return; }

  const data         = wrSheet.getDataRange().getValues();
  const teacherEmail = cfg.teacherEmail.toLowerCase();
  let total = 0, scored = 0, incomplete = 0, pending = 0;

  for (let i = 1; i < data.length; i++) {
    const tEmail = String(data[i][WR_TEACHER_EMAIL] || "").trim().toLowerCase();
    if (tEmail !== teacherEmail) continue;
    total++;
    const score = data[i][WR_TOTAL_SCORE];
    if (score === "" || score === null) pending++;
    else if (Number(score) === 0)      incomplete++;
    else                                scored++;
  }

  Logger.log("[VALIDATE] WarmUpRegistry for " + cfg.teacherEmail + ":");
  Logger.log("[VALIDATE]   Total docs registered: " + total);
  Logger.log("[VALIDATE]   Scored:                " + scored);
  Logger.log("[VALIDATE]   Incomplete (0 words):  " + incomplete);
  Logger.log("[VALIDATE]   Pending evaluation:    " + pending);
  if (pending > 0) Logger.log("[VALIDATE] ⚠ " + pending + " doc(s) still awaiting evaluation.");
  else              Logger.log("[VALIDATE] ✓ All registered docs evaluated.");
}
