// =============================================================================
// FILE: 24_WarmUpBridge.js
// BOUND TO: Central Ledger spreadsheet
// PURPOSE: Stage 3 of the 3am cron — builds WarmUpQueue rows for all
//          students in classes meeting tomorrow. Runs at 3:30am, after
//          Script 23 (3:00am) has updated StudentProfiles.
//
// ENTRY POINT:
//   buildWarmUpQueues() — called by 3:30am time trigger
//
// WHAT IT DOES:
//   1. Determines tomorrow's date and day type (ODD / EVEN)
//   2. Reads ClassSchedule for periods meeting tomorrow (day_type match +
//      DAILY + DAILY_HALF; a DAILY_HALF period skips the second day of a pair)
//   3. For each matching period:
//      a. Finds LessonContext row for teacher + period + tomorrow's date
//      b. Reads full competency texts from CompetencyRegistry
//      c. Reads enrolled students from Ledger for this teacher + period
//      d. Calls getStudentProfileSnapshot_() per student (from Script 23)
//         — computes competency_gaps against today's lesson at snapshot time
//      e. Builds all queue rows in memory
//      f. Writes in a single setValues() batch (not appendRow())
//      g. Updates LessonContext warm_up_generated to "QUEUED"
//   4. Deduplication: skips lesson_id + student_email pairs already in queue
//
// TRIGGER:
//   Time-based · every day at 3:30am · installed by installWarmUpTriggers_() (this file)
//   in Script 23. Must run AFTER Script 23 (3:00am) completes.
//
// CONFIG KEYS:
//   CENTRAL_LEDGER_SS_ID  — Central Ledger spreadsheet ID
//   TEACHER_EMAIL         — filters to this teacher's classes
//   CURRENT_TERM          — for Ledger filtering
//   M2_ENABLED            — guard; skips if "false"
//
// TAB NAMES (via cfg.tabs):
//   cfg.tabs.classSchedule        — "ClassSchedule"
//   cfg.tabs.lessonContext        — "LessonContext"
//   cfg.tabs.competencyRegistry   — "CompetencyRegistry"
//   cfg.tabs.ledger               — "Ledger"
//   cfg.tabs.studentProfiles      — "StudentProfiles"
//   cfg.tabs.warmUpQueue          — "WarmUpQueue"
//
// PERFORMANCE NOTES:
//   All WarmUpQueue rows for a period are written in a single setValues() call.
//   At 40 students per period × 4 periods = 160 rows total, written in 4 batches.
//   No appendRow() calls — batch writes keep execution time under 60 seconds.
//
// =============================================================================

// ── WarmUpQueue column indices (0-based) — canonical order ───────────────────
// Must match createWarmUpTabs_() header definition in Script 23
// and WR_ constants in Script 25.

// Total column count for WarmUpQueue — update if schema changes

// LessonContext columns: 00_SharedConfig.js's LCTX (this file's LC24_* copy was
// folded in 2026-11-21).

// ── ClassSchedule columns, by header name (00g's hdrMap_; B.6) ───────────────
// The teacher edits this tab, so a column moved or added must not shift what
// is read. A blank or missing "active" means active.
function classScheduleCols_(headerRow) {
  return hdrMap_(headerRow, { teacher: "teacher_email", period: "period", dayType: "day_type", course: "course_name" },
    "ClassSchedule", { active: "active" });
}

// Ledger columns: 00_SharedConfig.js's LEDGER (this file's copy was folded in
// 2026-11-21, structure audit 3.1).

// ---------------------------------------------------------------------------
// buildWarmUpQueues — primary entry point
// Called by 3:30am time trigger. Processes all periods meeting tomorrow.
// ---------------------------------------------------------------------------
function buildWarmUpQueues() {
  buildWarmUpQueuesFor_(getTomorrow_());
}

// The build for one day (midnight, script time zone). 86's morning check
// passes today with { morning: true }: no Stage 2 check and no Stage 3 stamp,
// since 34c's stamp means the 3:30 run. Rows already queued for a lesson and
// student are skipped, so a second build for a day adds only what's missing.
// Returns the number of rows queued.
function buildWarmUpQueuesFor_(tomorrow, opts) {
  opts = opts || {};
  const cfg = getConfig_();

  // ── M2 guard ──────────────────────────────────────────────────────────────
  // FIXED: unified to strict opt-in (`=== "true"`) — see
  // 22_LessonContextHandler.js's onLessonContextSubmit_() for the full
  // rationale (matches 07_TeacherDashboard.js's gate instead of silently
  // running when M2_ENABLED was never set).
  const m2Enabled = PropertiesService.getScriptProperties()
    .getProperty("M2_ENABLED");
  if (m2Enabled !== "true") {
    Logger.log("[S24] M2_ENABLED is not \"true\" — skipping queue build.");
    return 0;
  }

  const ss           = SpreadsheetApp.openById(cfg.ledgerSsId);
  const teacherEmail = cfg.teacherEmail;
  const currentTerm  = currentTerm_();

  // ── The day being built ("tomorrow" at 3:30; today for 86) ──────────────
  const tomorrowStr = localYmd_(tomorrow);
  const dayType     = getDayType_(tomorrow);

  Logger.log("[S24] Building warm-up queues for " + tomorrowStr +
             " (" + dayType + " day) | Teacher: " + teacherEmail);

  // ── Cron health check — verify Stage 2 (Script 25) ran recently ─────────
  // Stage 2 runs at 3:15am, Stage 3 (this script) at 3:30am.
  // If Stage 2 stamp is older than 45 minutes, evaluations may be incomplete.
  if (!opts.morning) {
    _checkCronHealth_("M2_STAGE2_LAST_RUN", "Script 25 (runWarmUpEvaluation)",
                      45, cfg.adminNotifyEmail || cfg.teacherEmail);
  }

  // ── Load all required tabs in bulk ────────────────────────────────────────
  const scheduleSheet = ss.getSheetByName(cfg.tabs.classSchedule);
  const lcSheet       = ss.getSheetByName(cfg.tabs.lessonContext);
  const regSheet      = ss.getSheetByName(cfg.tabs.competencyRegistry);
  const ledgerSheet   = ss.getSheetByName(cfg.tabs.ledger);
  const wqSheet       = ss.getSheetByName(cfg.tabs.warmUpQueue);

  if (!scheduleSheet) { Logger.log("[S24] ClassSchedule tab not found — aborting."); return 0; }
  if (!lcSheet)       { Logger.log("[S24] LessonContext tab not found — aborting.");  return 0; }
  if (!ledgerSheet)   { Logger.log("[S24] Ledger tab not found — aborting.");          return 0; }
  if (!wqSheet)       { Logger.log("[S24] WarmUpQueue tab not found — aborting.");     return 0; }

  const scheduleData = scheduleSheet.getDataRange().getValues();
  const lcData       = lcSheet.getDataRange().getValues();
  const ledgerData   = ledgerSheet.getDataRange().getValues();
  const unenrolled   = unenrolledSet_(ss); // 52c: a student unenrolled from the course gets no warm-up
  const wqData       = wqSheet.getDataRange().getValues();

  // ── Build competency lookup map ───────────────────────────────────────────
  // { competency_id: { text, strand, subject } }
  const compMap = buildCompetencyLookup_(regSheet);

  // ── Build existing queue dedup set ────────────────────────────────────────
  // Key: lesson_id + "|" + student_email
  const existingQueueKeys = buildExistingQueueKeys_(wqData);

  // ── Find periods meeting tomorrow ─────────────────────────────────────────
  const meetingPeriods = getPeriodsForDay_(scheduleData, teacherEmail, dayType);

  if (meetingPeriods.length === 0) {
    Logger.log("[S24] No periods meet tomorrow (" + dayType + "). Nothing to queue.");
    // A quiet night is still a run: 34c reads the stamp each morning.
    if (!opts.morning) {
      PropertiesService.getScriptProperties().setProperties({
        "M2_STAGE3_LAST_RUN": new Date().toISOString(),
        "M2_STAGE3_STATUS":   "OK_NONE"
      });
    }
    return 0;
  }

  Logger.log("[S24] Periods meeting tomorrow: " + meetingPeriods.map(p => p.period).join(", "));

  let totalQueued = 0;
  let totalSkipped = 0;

  // ── Process each period ───────────────────────────────────────────────────
  // A period where two courses meet (8175 and 8177 in the same room,
  // different students) has one lesson per course, keyed "1 (8175)".
  const shared = sharedPeriods_(meetingPeriods);

  for (const periodInfo of meetingPeriods) {
    const { period, courseName } = periodInfo;
    if (periodInfo.dayType === "DAILY_HALF" &&
        isHalfPeriodRestDay_(tomorrowStr, tomorrow, courseCodeFromName_(courseName))) {
      Logger.log("[S24] Period " + period + " (" + courseName + ") is DAILY_HALF and " + tomorrowStr +
                 " is the second day of its warm-up: no new one (the card shows yesterday's reply box).");
      continue;
    }
    const isShared   = shared.has(period);
    const courseCode = isShared ? courseCodeFromName_(courseName) : "";
    const slotKey    = lessonPeriodKey_(period, courseName, isShared);

    // ── Find LessonContext for this teacher + period + tomorrow ──────────
    // In a shared period, the course's own lesson or one the teacher entered
    // for the whole period, whichever was submitted last.
    const lesson = findLesson_(lcData, teacherEmail,
      isShared ? [slotKey, period] : period, tomorrowStr);
    if (!lesson) {
      Logger.log("[S24] No LessonContext found for period " + slotKey +
                 " on " + tomorrowStr + " — skipping.");
      continue;
    }

    Logger.log("[S24] Period " + slotKey + " | LessonID: " + lesson.lessonId +
               " | Objective: " + lesson.objective.substring(0, 60) + "…");

    // ── Build lesson context snapshot ────────────────────────────────────
    // Resolve competency IDs to full texts for Flow 3
    const compIds    = lesson.competencyIds
      .split(",").map(id => id.trim()).filter(Boolean);
    const compTexts  = compIds.map(id => ({
      id:     id,
      text:   compMap[id] ? compMap[id].text   : "[not found]",
      strand: compMap[id] ? compMap[id].strand : ""
    }));

    // ── Resolve pacing guide unit + warmup anchor for this lesson ────────
    // Script 31 (PacingGuideManager) resolves by lesson date.
    // warmup_anchor is the teacher-authored seed prompt for this unit.
    // Flow 3 personalizes the anchor rather than generating from scratch.
    const anchorData = getWarmUpAnchor_(tomorrowStr, courseName); // Script 31
    // Say/Do Ledger cas-ccps Extension 1 (SCR-to-warmup bridge): today's
    // resolved pacing-unit's own competency IDs (a different signal from
    // compIds above, which is what the TEACHER checked off for this lesson —
    // see getWarmUpAnchor_()'s own comment on this distinction). Used below,
    // per student, to look up SCR standing via Script 30 (same
    // central-ledger project — see the cross-project note on
    // getStudentScrStandingForCompetencies_() in 30_SCRSuggestionEngine.js).
    const pacingCompIds = (anchorData && anchorData.pacing_competency_ids) || [];

    // ── Build lesson context snapshot object ──────────────────────────────
    // Rubric data added by addRubricsToSnapshot_() from Script 32.
    // competency_rubrics replaces the simpler competency_texts array —
    // each entry includes skill_questions and archetype_question_map
    // so Flow 3 can select the best question per archetype without
    // needing to index into a flat array.
    const snapshotObj = {
      lesson_id:            lesson.lessonId,
      lesson_date:          tomorrowStr,
      objective:            lesson.objective,
      activity:             lesson.activity,
      vocabulary:           lesson.vocabulary,
      prior_connection:     lesson.priorConnection,
      competency_ids:       compIds,
      course_name:          courseName,
      period:               period,
      // ── Drive config — sourced from Script Properties via getConfig_() ──
      admin_root_folder_id: cfg.adminRootFolderId,
      teacher_name:         cfg.teacherName,
      teacher_email:        cfg.teacherEmail,
      // ── Pacing guide — sourced from Script 31 ─────────────────────────
      pacing_unit_id:          anchorData ? anchorData.unit_id          : null,
      pacing_unit_name:        anchorData ? anchorData.unit_name        : null,
      pacing_stage:            anchorData ? anchorData.stage            : null,
      warmup_anchor:           anchorData ? anchorData.anchor           : null,
      pacing_prior_connection: anchorData ? anchorData.prior_connection : null,
      pacing_key_vocabulary:   anchorData ? anchorData.key_vocabulary   : null,
      course_objective:        anchorData ? anchorData.course_objective : null,
      // ── Flow 5 bridge data ──────────────────────────────────────────────
      // flow5_prior_response: the student's most recent warm-up response.
      // Embedded here so Flow 5 can read it from the snapshot without
      // opening a separate doc or making additional Sheets reads.
      // null when student has no prior warm-up history.
      flow5_prior_response:    null  // populated per-student below in queue row
    };

    // ── Add competency rubrics — Script 32 ───────────────────────────────
    // Mutates snapshotObj in place. Adds competency_rubrics array and
    // keeps competency_texts for backward compatibility.
    // If CompetencyRubrics tab is empty (import not yet run), falls back
    // to the simple competency_texts array already built above.
    try {
      addRubricsToSnapshot_(snapshotObj, compIds); // Script 32
    } catch (rubricErr) {
      Logger.log("[S24] Rubric lookup failed — using basic competency texts: " +
                 rubricErr.message);
      snapshotObj.competency_texts = compTexts; // fallback
    }

    // snapshotObj is serialized per-student below as JSON.stringify(studentSnapshot)
    // studentSnapshot = snapshotObj (no prior response) or Object.assign clone (with bridge)

    // ── Get enrolled students for this period ────────────────────────────
    const students = getEnrolledStudents_(
      ledgerData, teacherEmail, period, currentTerm, courseCode, unenrolled
    );

    if (students.length === 0) {
      Logger.log("[S24] No students enrolled in period " + slotKey + " — skipping.");
      continue;
    }

    Logger.log("[S24] Period " + slotKey + ": " + students.length + " students.");

    // ── Build queue rows in memory ────────────────────────────────────────
    const rowsToWrite = [];

    for (const student of students) {
      // Deduplication check
      const key = lesson.lessonId + "|" + student.email.toLowerCase();
      if (existingQueueKeys.has(key)) {
        totalSkipped++;
        Logger.log("[S24] Skipping duplicate: " + key);
        continue;
      }

      // Say/Do Ledger cas-ccps Extension 1: this student's current SCR
      // standing on today's pacing-unit competencies, computed fresh per
      // student (Script 30, same central-ledger project) — a soft
      // signal/tie-breaker only, folded into the profile snapshot below,
      // never overriding the evaluation-signals/shadow-archetype logic
      // getStudentProfileSnapshot_() already does.
      const scrStanding = getStudentScrStandingForCompetencies_(
        student.email, pacingCompIds
      );

      // Get student profile snapshot (computes gaps for today's lesson)
      const profileSnapshot = getStudentProfileSnapshot_(
        ss, cfg, student.email, compIds, scrStanding
      );

      const queueId = generateQueueId_();

      // ── Look up prior warm-up response for Flow 5 bridging ────────────────
      // Flow 5 takes the student's most recent scored response and the
      // current lesson's pacing_prior_connection to generate a bridge
      // paragraph. The bridge is written to WQ.BRIDGE_OUTPUT by Flow 5
      // and can be prepended to the student's warm-up doc by Flow 3.
      const priorResponse = getPriorWarmUpResponse_(
        wqData, student.email, lesson.lessonId
      );

      const row     = new Array(WQ_BASE_WIDTH).fill("");

      row[WQ.QUEUE_ID]             = queueId;
      row[WQ.LESSON_ID]            = lesson.lessonId;
      row[WQ.STUDENT_EMAIL]        = student.email;
      row[WQ.STUDENT_NAME]         = student.name;
      row[WQ.GOOGLE_ID]            = student.email; // same in this system
      row[WQ.LESSON_DATE]          = tomorrowStr;
      // Per-student snapshot: embed prior warm-up response for Flow 5
      let studentSnapshot = snapshotObj;
      if (priorResponse) {
        studentSnapshot = Object.assign({}, snapshotObj, {
          flow5_prior_response: priorResponse.responseText,
          flow5_prior_date:     priorResponse.lessonDate,
          flow5_prior_score:    priorResponse.totalScore
        });
      }

      row[WQ.LESSON_CTX_SNAP]      = JSON.stringify(studentSnapshot);
      row[WQ.STUDENT_PROFILE_SNAP] = JSON.stringify(profileSnapshot || {});
      // Every row starts at PENDING (2026-11-01). Until then a row with a
      // prior response started at PENDING_BRIDGE for Flow 5's bridge, and
      // Flow 5 moved it to PENDING. Flow 5 is merged into Flow 3, which
      // writes the lead-in from flow5_prior_response in the snapshot (41).
      // A PENDING_BRIDGE row made before then is built for Flow 3 too.
      row[WQ.STATUS]               = "PENDING";
      // Scoring columns default to "" — written by S25 and Flow 4

      rowsToWrite.push(row);

      // Track in dedup set to prevent intra-batch duplicates
      existingQueueKeys.add(key);
    }

    if (rowsToWrite.length === 0) {
      Logger.log("[S24] No new rows to write for period " + period + ".");
      continue;
    }

    // ── Batch write all rows for this period ──────────────────────────────
    const startRow = wqSheet.getLastRow() + 1;
    wqSheet.getRange(startRow, 1, rowsToWrite.length, WQ_BASE_WIDTH)
      .setValues(rowsToWrite.map(sheetSafeRow_));

    totalQueued += rowsToWrite.length;
    Logger.log("[S24] Written " + rowsToWrite.length + " queue rows for period " + period);

    // ── Mark LessonContext as QUEUED ──────────────────────────────────────
    markLessonQueued_(lcSheet, lcData, lesson.lessonId);
  }

  Logger.log("[S24] Queue build complete. Queued: " + totalQueued +
             " | Skipped (dupes): " + totalSkipped);

  // ── Cron health stamp ────────────────────────────────────────────────────
  if (!opts.morning) {
    PropertiesService.getScriptProperties().setProperties({
      "M2_STAGE3_LAST_RUN": new Date().toISOString(),
      "M2_STAGE3_STATUS":   totalQueued > 0 ? "OK_" + totalQueued : "OK_NONE"
    });
  }
  return totalQueued;
}

// ---------------------------------------------------------------------------
// getTomorrow_
// Returns a Date object representing tomorrow at midnight in script timezone.
// ---------------------------------------------------------------------------
function getTomorrow_() {
  const tz       = Session.getScriptTimeZone();
  const now      = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  // Normalize to midnight to avoid time-of-day issues in date comparisons
  return new Date(
    tomorrow.getFullYear(),
    tomorrow.getMonth(),
    tomorrow.getDate(),
    0, 0, 0, 0
  );
}

// ---------------------------------------------------------------------------
// getDayType_
// Returns "ODD", "EVEN", or "DAILY" based on the calendar day of the month.
// ODD  = date is an odd number (1, 3, 5...)
// EVEN = date is an even number (2, 4, 6...)
// First period always meets regardless — handled by ClassSchedule DAILY tag.
// ---------------------------------------------------------------------------
function getDayType_(date) {
  const dayOfMonth = date.getDate();
  return dayOfMonth % 2 === 1 ? "ODD" : "EVEN";
}

// ---------------------------------------------------------------------------
// formatDateYMD_
// Returns "YYYY-MM-DD" string for a Date object.
// Used for LessonContext lesson_date comparison.
// ---------------------------------------------------------------------------
// localYmd_(date) is defined in 23_StudentProfileManager.js — both
// files are bound to the Central Ledger project, so it's already in
// scope here. A second copy used to live in this file (and a third in
// 25_WarmUpWriter.js) — same behavior, just duplicated; removed as a
// duplicate-declaration fix (tools/gas-lint/check.js), not a behavior change.

// ---------------------------------------------------------------------------
// getPeriodsForDay_
// Reads ClassSchedule and returns all periods for this teacher that meet
// on a given day type (ODD, EVEN, or DAILY).
// Returns: [{ period, courseName }]
// ---------------------------------------------------------------------------
function getPeriodsForDay_(scheduleData, teacherEmail, dayType) {
  const periods = [];

  if (!scheduleData.length) return periods;
  const c = classScheduleCols_(scheduleData[0]);
  for (let i = 1; i < scheduleData.length; i++) {
    const row      = scheduleData[i];
    const tEmail   = String(row[c.teacher] || "").trim().toLowerCase();
    const period   = String(row[c.period]  || "").trim();
    const dType    = String(row[c.dayType] || "").trim().toUpperCase();
    const course   = String(row[c.course]  || "").trim();
    // A typed FALSE is stored by Sheets as the boolean false, which `|| "TRUE"`
    // used to turn into active (2026-10-19). Only a blank cell defaults to TRUE.
    const activeCell = c.active === -1 ? "" : row[c.active];
    const active   = String(activeCell === "" || activeCell == null ? "TRUE" : activeCell).trim().toUpperCase();

    if (tEmail !== teacherEmail.toLowerCase()) continue;
    if (active === "FALSE") continue;

    // DAILY and DAILY_HALF always meet; ODD/EVEN match the computed day type
    if (dType === "DAILY" || dType === "DAILY_HALF" || dType === dayType) {
      periods.push({ period, courseName: course, dayType: dType });
    }
  }

  return periods;
}

// ---------------------------------------------------------------------------
// DAILY_HALF periods
// A period that meets every day for half the time, at the same pace as the
// ODD/EVEN periods (2026-10-19: period 1). It gets a new warm-up on the first
// day of each pair and none on the second, when the Student Dashboard shows
// the first day's score and feedback with its extra-credit reply box. The
// pair is the WarmUpPlan row covering the date (55) when there is one, so the
// warm-up matches the ODD and EVEN classes'; otherwise an odd date starts it.
// ---------------------------------------------------------------------------
function isHalfPeriodRestDay_(dateStr, date, courseCode) {
  const row = courseCode ? plannedWarmUpRow_(dateStr, courseCode) : null;
  if (row) return row.date !== dateStr;
  return getDayType_(date) !== "ODD";
}

// ---------------------------------------------------------------------------
// Shared periods
// Two courses can meet in one period (8175 and 8177 taught in the same room,
// no student in both). Such a period gets one LessonContext row per course,
// period_or_class "1 (8175)" and "1 (8177)", and its warm-ups go to that course's
// students only. A single-course period keeps its plain period key.
// ---------------------------------------------------------------------------

/** A configured course's code, or "", from a course name (00's schoolCourseOf_). */
function courseCodeFromName_(courseName) {
  return schoolCourseOf_(courseName);
}

/** The periods in getPeriodsForDay_()'s list where more than one course meets. */
function sharedPeriods_(meetingPeriods) {
  const courses = {};
  meetingPeriods.forEach(p => {
    const c = courseCodeFromName_(p.courseName) || String(p.courseName || "").trim().toLowerCase();
    (courses[p.period] = courses[p.period] || new Set()).add(c);
  });
  return new Set(Object.keys(courses).filter(k => courses[k].size > 1));
}

/**
 * LessonContext period_or_class for one course's lesson: "1 (8175)" in a
 * shared period, else "1". Not "1-8175": Sheets stores that as a date.
 */
function lessonPeriodKey_(period, courseName, shared) {
  const code = shared ? courseCodeFromName_(courseName) : "";
  return code ? String(period) + " (" + code + ")" : String(period);
}

// ---------------------------------------------------------------------------
// findLesson_
// Searches LessonContext for a row matching teacher + period + date.
// `period` may be a list of keys (a shared period: ["1 (8175)", "1"]); the most
// recent row matching any of them wins.
// Returns a structured lesson object or null if not found.
// Skips SUPERSEDED rows — only uses the most recent RECEIVED or ALIGNMENT_LOGGED row.
// ---------------------------------------------------------------------------
function findLesson_(lcData, teacherEmail, period, dateStr) {
  const periods = [].concat(period).map(String);
  // Scan in reverse — most recent submission wins if multiple exist
  for (let i = lcData.length - 1; i >= 1; i--) {
    const row = lcData[i];
    const tEmail  = String(row[LCTX.TEACHER_EMAIL]   || "").trim().toLowerCase();
    // _normalizeLessonDateCell_ (22_LessonContextHandler.js) — the
    // lesson_date column can silently hold a real Date object (Sheets
    // auto-coerces ISO date strings on write) instead of the plain
    // "YYYY-MM-DD" string this was written as, which used to make this
    // comparison fail for every such row and silently stop the nightly
    // warm-up queue from ever finding tomorrow's lesson.
    const lDate   = _normalizeLessonDateCell_(row[LCTX.LESSON_DATE]);
    const lPeriod = _lessonPeriodText_(row[LCTX.PERIOD_OR_CLASS]); // 22: Sheets can store a Date
    const status  = String(row[LCTX.STATUS]          || "").trim();

    if (tEmail  !== teacherEmail.toLowerCase()) continue;
    if (lDate   !== dateStr)                    continue;
    if (periods.indexOf(lPeriod) === -1)        continue;
    if (status  === "SUPERSEDED")               continue;

    return {
      lessonId:        String(row[LCTX.LESSON_ID]        || "").trim(),
      objective:       String(row[LCTX.LEARNING_OBJECTIVE]     || "").trim(),
      activity:        String(row[LCTX.ACTIVITY_DESCRIPTION]    || "").trim(),
      vocabulary:      String(row[LCTX.KEY_VOCABULARY]        || "").trim(),
      priorConnection: String(row[LCTX.PRIOR_LESSON_CONNECTION] || "").trim(),
      competencyIds:   String(row[LCTX.COMPETENCY_IDS]   || "").trim(),
      rowIndex:        i + 1  // 1-based for range writes
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// getEnrolledStudents_
// Returns all active students for this teacher + period from the Ledger.
// Deduplicates by email — a student with multiple assignments in the same
// period appears once. With courseCode ("8175"/"8177", for a shared period),
// only that course's students: their Ledger CourseName decides it. A student
// in unenrolled (52c's unenrolledSet_) for the row's course is left out.
// Returns: [{ email, name }]
// ---------------------------------------------------------------------------
function getEnrolledStudents_(ledgerData, teacherEmail, period, currentTerm, courseCode, unenrolled) {
  const seen     = new Set();
  const students = [];

  for (let i = 1; i < ledgerData.length; i++) {
    const row    = ledgerData[i];
    const tEmail = String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase();
    const lPeriod = String(row[LEDGER.PERIOD]       || "").trim();
    const status = String(row[LEDGER.STATUS]        || "").trim();
    const term   = String(row[LEDGER.ACADEMIC_YEAR]          || "").trim();
    const email  = String(row[LEDGER.GOOGLE_ID]     || "").trim().toLowerCase();

    if (tEmail  !== teacherEmail.toLowerCase()) continue;
    if (lPeriod !== period)                     continue;
    if (status  === "ARCHIVED")                 continue;
    if (!sameSchoolYearTerm_(term, currentTerm)) continue;
    if (courseCode && courseCodeFromName_(row[LEDGER.COURSE_NAME]) !== courseCode) continue;
    if (!email || seen.has(email))              continue;
    if (unenrolled && isUnenrolled_(unenrolled, email, row[LEDGER.COURSE_NAME])) continue;

    seen.add(email);
    students.push({
      email: email,
      name:  String(row[LEDGER.STUDENT_NAME] || "").trim()
    });
  }

  return students;
}

// ---------------------------------------------------------------------------
// buildCompetencyLookup_
// Reads CompetencyRegistry and returns:
//   { competency_id: { text, strand, subject } }
// Only active rows. Used to resolve IDs to full text for lesson snapshots.
// ---------------------------------------------------------------------------
function buildCompetencyLookup_(regSheet) {
  if (!regSheet) return {};

  const data    = regSheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim());
  const iId      = headers.indexOf("competency_id");
  const iText    = headers.indexOf("competency_text");
  const iSubject = headers.indexOf("subject");
  const iStrand  = headers.indexOf("strand");
  const iActive  = headers.indexOf("active");

  if (iId === -1 || iText === -1) return {};

  const map = {};
  for (let i = 1; i < data.length; i++) {
    const row    = data[i];
    const active = iActive === -1 ? true
      : String(row[iActive]).trim().toUpperCase() !== "FALSE";
    if (!active) continue;
    const id = String(row[iId]).trim();
    if (!id) continue;
    map[id] = {
      text:    iText    !== -1 ? String(row[iText]).trim()    : "",
      strand:  iStrand  !== -1 ? String(row[iStrand]).trim()  : "",
      subject: iSubject !== -1 ? String(row[iSubject]).trim() : ""
    };
  }

  return map;
}

// ---------------------------------------------------------------------------
// buildExistingQueueKeys_
// Reads current WarmUpQueue data and returns a Set of
// "lesson_id|student_email" keys for deduplication.
// ---------------------------------------------------------------------------
function buildExistingQueueKeys_(wqData) {
  const keys = new Set();
  if (wqData.length < 2) return keys;

  for (let i = 1; i < wqData.length; i++) {
    const lessonId = String(wqData[i][WQ.LESSON_ID]     || "").trim();
    const email    = String(wqData[i][WQ.STUDENT_EMAIL] || "").trim().toLowerCase();
    if (lessonId && email) keys.add(lessonId + "|" + email);
  }

  return keys;
}

// ---------------------------------------------------------------------------
// markLessonQueued_
// Updates the warm_up_generated column on the LessonContext row to "QUEUED".
// Signals to Script 22 and the dashboard that warm-ups have been queued
// for this lesson. Uses the row index stored in the lesson object.
//
// NOTE: LCTX.WARM_UP_GENERATED (column index 14) is a new column appended
// to LessonContext beyond the original 14 columns (indices 0–13).
// createModule2Tabs_() (22) and the Module 2 wizard (28) write its header.
// ---------------------------------------------------------------------------
function markLessonQueued_(lcSheet, lcData, lessonId) {
  for (let i = 1; i < lcData.length; i++) {
    if (String(lcData[i][LCTX.LESSON_ID]).trim() === lessonId) {
      const sheetRow = i + 1;
      // Column 15 (1-based) = index 14 (0-based) = warm_up_generated
      lcSheet.getRange(sheetRow, LCTX.WARM_UP_GENERATED + 1).setValue("QUEUED");
      Logger.log("[S24] Marked LessonContext QUEUED: " + lessonId);
      return;
    }
  }
  Logger.log("[S24] Could not find LessonContext row for " + lessonId + " to mark QUEUED.");
}

// ---------------------------------------------------------------------------
// getPriorWarmUpResponse_
// Finds the most recent SCORED warm-up response for a student, excluding
// the current lesson. Used to populate flow5_prior_response in the snapshot
// so Flow 5 can generate a bridge paragraph without additional Sheets reads.
//
// Parameters:
//   wqData       — full WarmUpQueue data array (pre-loaded)
//   studentEmail — student's email address
//   currentLessonId — exclude rows from today's lesson
//
// Returns:
//   { responseText, lessonDate, totalScore, queueId } or null
// ---------------------------------------------------------------------------
function getPriorWarmUpResponse_(wqData, studentEmail, currentLessonId) {
  if (!wqData || wqData.length < 2) return null;

  const emailLower = studentEmail.toLowerCase();
  let best = null;

  for (let i = 1; i < wqData.length; i++) {
    const row = wqData[i];
    const rowEmail    = String(row[WQ.STUDENT_EMAIL] || "").trim().toLowerCase();
    const rowStatus   = String(row[WQ.STATUS]        || "").trim();
    const rowLessonId = String(row[WQ.LESSON_ID]     || "").trim();
    // _normalizeLessonDateCell_ — see 22_LessonContextHandler.js. The
    // "most recent" comparison below (`rowDate > best.lessonDate`) relies
    // on lexicographic YYYY-MM-DD ordering also being chronological
    // ordering, which breaks if this cell got silently coerced to a Date.
    const rowDate     = _normalizeLessonDateCell_(row[WQ.LESSON_DATE]);
    const rowResponse = String(row[WQ.RESPONSE_TEXT] || "").trim();

    if (rowEmail    !== emailLower)    continue;
    if (rowLessonId === currentLessonId) continue; // skip today's lesson
    if (rowStatus   !== "SCORED")      continue; // only use scored responses
    if (!rowResponse || rowResponse.length < 10) continue; // skip empty

    // Keep most recent (latest lesson date)
    if (!best || rowDate > best.lessonDate) {
      best = {
        responseText: rowResponse.substring(0, 800), // cap at 800 chars for snapshot
        lessonDate:   rowDate,
        totalScore:   Number(row[WQ.TOTAL_SCORE] || 0),
        queueId:      String(row[WQ.QUEUE_ID]    || "").trim()
      };
    }
  }

  return best;
}

// ---------------------------------------------------------------------------
// generateQueueId_
// Format: WUQ-YYYYMMDD-XXXXXX (6 hex chars, getUuid()-derived)
//
// FIXED: used to be Math.floor(Math.random() * 0xffff) — only 65,536
// possible values/day with no uniqueness check, and 25_WarmUpWriter.js
// uses this ID as a lookup-map key (queueRowByQueueId), so a collision
// would silently misattribute one student's scores to another's row. Now
// matches the Utilities.getUuid()-derived pattern
// 37b_Flow2Evidence.js's _generateEvidenceId_() already
// established for exactly this reason.
// ---------------------------------------------------------------------------
function generateQueueId_() {
  const now  = new Date();
  const yyyy = now.getFullYear();
  const mm   = String(now.getMonth() + 1).padStart(2, "0");
  const dd   = String(now.getDate()).padStart(2, "0");
  // 12 hex characters (2026-11-01; 6 before): at 6, a day's few hundred IDs
  // had about a 1-in-1,500 chance of a repeat, and a repeat misattributes a
  // row. At 12 it is negligible. Older 6-character IDs stay valid: nothing
  // parses the suffix.
  const hex  = Utilities.getUuid().replace(/-/g, "").substring(0, 12).toUpperCase();
  return "WUQ-" + yyyy + mm + dd + "-" + hex;
}

// ---------------------------------------------------------------------------
// validateQueueBuild — run manually to verify last queue build
// Summarizes WarmUpQueue rows written in the last 24 hours.
// ---------------------------------------------------------------------------
function validateQueueBuild() {
  const cfg     = getConfig_();
  const ss      = SpreadsheetApp.openById(cfg.ledgerSsId);
  const wqSheet = ss.getSheetByName(cfg.tabs.warmUpQueue);

  if (!wqSheet) {
    Logger.log("[VALIDATE] WarmUpQueue tab not found.");
    return;
  }

  const data    = wqSheet.getDataRange().getValues();
  const now     = new Date();
  const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);
  const teacherEmail = getConfig_().teacherEmail.toLowerCase();

  let recent  = 0;
  let pending = 0;
  let pendingBridge = 0;
  const periodCounts = {};

  for (let i = 1; i < data.length; i++) {
    const row         = data[i];
    const studentEmail = String(row[WQ.STUDENT_EMAIL] || "").trim();
    const status       = String(row[WQ.STATUS]        || "").trim();
    // _normalizeLessonDateCell_ — see 22_LessonContextHandler.js.
    const lessonDate   = _normalizeLessonDateCell_(row[WQ.LESSON_DATE]);

    // Check if this row's lesson_date is tomorrow
    const tomorrow = localYmd_(getTomorrow_());
    if (lessonDate !== tomorrow) continue;
    recent++;
    if (status === "PENDING") pending++;
    if (status === "PENDING_BRIDGE") pendingBridge++;

    // Count by period — extract from lesson context snapshot
    try {
      const snap = JSON.parse(String(row[WQ.LESSON_CTX_SNAP] || "{}"));
      const p = snap.period || "unknown";
      periodCounts[p] = (periodCounts[p] || 0) + 1;
    } catch (e) {}
  }

  Logger.log("[VALIDATE] WarmUpQueue build summary for " + localYmd_(getTomorrow_()) + ":");
  Logger.log("[VALIDATE]   Total rows queued: " + recent);
  Logger.log("[VALIDATE]   Status PENDING:        " + pending + " (Flow 3)");
  if (pendingBridge) Logger.log("[VALIDATE]   Status PENDING_BRIDGE: " + pendingBridge + " (made before Flow 5 was merged into Flow 3; Flow 3 takes them)");
  Logger.log("[VALIDATE]   By period:");
  Object.entries(periodCounts).sort().forEach(([p, n]) =>
    Logger.log("[VALIDATE]     Period " + p + ": " + n + " students")
  );

  if (recent === 0) {
    Logger.log("[VALIDATE] ⚠ No rows queued for tomorrow. Check LessonContext submissions and ClassSchedule.");
  } else {
    Logger.log("[VALIDATE] ✓ Queue build verified.");
  }
}

// ---------------------------------------------------------------------------
// Off-day warm-ups
// ---------------------------------------------------------------------------
// A warm-up queued for a student whose period doesn't meet that day: the
// split of period 3 into "3-Odd" and "3-Even" (2026-10-19) came after both
// groups had been queued every day as one DAILY period 3. Such a row is set
// NOT_MEETING: no flow picks it up, the 3:15 scoring (25) never marks it
// INCOMPLETE, the Student Dashboard (13) doesn't show it and 34c doesn't
// count it. A row the student already answered is kept and scored. The
// student's period is read from the Ledger, so run applyPeriodRelabel()
// (52) and fix ClassSchedule first. Logs counts only.
const WQ_NOT_MEETING = "NOT_MEETING";

function previewOffDayWarmUps() { return runRecorded_("previewOffDayWarmUps", previewOffDayWarmUpsRecorded_, this, arguments); }
function previewOffDayWarmUpsRecorded_() {
  return retireOffDayWarmUps_({ apply: false });
}

function retireOffDayWarmUps() {
  return retireOffDayWarmUps_({ apply: true });
}

function retireOffDayWarmUps_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const teacherEmail = String(cfg.teacherEmail || "").trim().toLowerCase();
  const currentTerm = currentTerm_();
  const result = { apply: apply, checked: 0, retired: 0, answeredKept: 0, unknownPeriod: 0, message: "" };

  // period → day types it meets on (ODD, EVEN, DAILY).
  const meets = {};
  const schedule = ss.getSheetByName(cfg.tabs.classSchedule);
  if (schedule && schedule.getLastRow() > 1) {
    const rows = schedule.getDataRange().getValues();
    const c = classScheduleCols_(rows[0]);
    rows.slice(1).forEach(r => {
      if (String(r[c.teacher] || "").trim().toLowerCase() !== teacherEmail) return;
      if (c.active !== -1 && String(r[c.active]).trim().toUpperCase() === "FALSE") return;
      const p = String(r[c.period] || "").trim();
      if (p) (meets[p] = meets[p] || {})[String(r[c.dayType] || "").trim().toUpperCase()] = true;
    });
  }
  // account → current Ledger period.
  const periodOf = {};
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getDataRange().getValues().slice(1).forEach(r => {
      if (String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacherEmail) return;
      if (String(r[LEDGER.STATUS] || "").trim() === "ARCHIVED") return;
      const term = String(r[LEDGER.ACADEMIC_YEAR] || "").trim();
      if (!sameSchoolYearTerm_(term, currentTerm)) return;
      const account = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
      if (account) periodOf[account] = String(r[LEDGER.PERIOD] || "").trim();
    });
  }

  const wq = ss.getSheetByName(cfg.tabs.warmUpQueue);
  if (wq && wq.getLastRow() > 1) {
    const textBox = readWarmUpTextBox_(ss);
    const rows = wq.getRange(2, 1, wq.getLastRow() - 1, WQ_BASE_WIDTH).getValues();
    rows.forEach((r, i) => {
      const status = String(r[WQ.STATUS] || "").trim();
      if (["PENDING_BRIDGE", "PENDING", "DELIVERED"].indexOf(status) === -1) return;
      if (String(r[WQ.TOTAL_SCORE] || "").trim() !== "") return;
      const dateStr = _normalizeLessonDateCell_(r[WQ.LESSON_DATE]);
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
      if (!m) return;
      result.checked++;
      const types = meets[periodOf[String(r[WQ.GOOGLE_ID] || "").trim().toLowerCase()] || ""];
      if (!types) { result.unknownPeriod++; return; }
      if (types.DAILY || types.DAILY_HALF || types[getDayType_(new Date(+m[1], +m[2] - 1, +m[3]))]) return;
      const tb = textBox[String(r[WQ.QUEUE_ID] || "").trim()];
      if (tb && String(tb.row[WTB.RESPONSE] || "").trim()) { result.answeredKept++; return; }
      result.retired++;
      if (apply) wq.getRange(i + 2, WQ.STATUS + 1).setValue(WQ_NOT_MEETING);
    });
  }
  result.message = (apply ? "Set " : "DRY RUN: would set ") + result.retired + " warm-up(s) to " +
    WQ_NOT_MEETING + " (their period doesn't meet that day) of " + result.checked + " checked; " +
    result.answeredKept + " already answered, kept; " + result.unknownPeriod +
    " whose period isn't in ClassSchedule, left alone.";
  Logger.log("[S24] " + result.message);
  return result;
}

// ---------------------------------------------------------------------------
// installWarmUpTriggers (here since 2026-11-17; it was in 23, which is also
// in the Teacher Dashboard project, where two of its handlers don't exist)
// Run once manually from the Central Ledger's Script Editor. The Run dropdown hides names ending
// in "_", so this is the entry point; installWarmUpTriggers_ does the work.
// ---------------------------------------------------------------------------
function installWarmUpTriggers() {
  requireScriptOwner_();
  installWarmUpTriggers_();
}

// ---------------------------------------------------------------------------
// installWarmUpTriggers_
// Installs the triggers; run it through installWarmUpTriggers().
// Installs all three nightly warm-up cron triggers.
// Sequence: S23 at 3:00am → S25 eval at 3:15am → S24 at 3:30am
// Safe to re-run — checks for existing triggers before installing.
// ---------------------------------------------------------------------------
function installWarmUpTriggers_() {
  const handlers = [
    { fn: "updateAllStudentProfiles", hour: 3, minute: 0,  label: "3:00am — Stage 1: Profile update"    },
    { fn: "runWarmUpEvaluation",      hour: 3, minute: 15, label: "3:15am — Stage 2: Warm-up evaluation" },
    { fn: "buildWarmUpQueues",        hour: 3, minute: 30, label: "3:30am — Stage 3: Queue builder"      }
  ];

  const existing = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());

  for (const h of handlers) {
    if (existing.includes(h.fn)) {
      Logger.log("[S23] Trigger already installed: " + h.fn + " — skipping.");
      continue;
    }
    ScriptApp.newTrigger(h.fn)
      .timeBased()
      .atHour(h.hour)
      .nearMinute(h.minute)
      .everyDays(1)
      .create();
    Logger.log("[S23] Installed: " + h.fn + " (" + h.label + ")");
  }

  // Verify all warm-up tabs exist
  const cfg = getConfig_();
  const ss  = SpreadsheetApp.openById(cfg.ledgerSsId);
  const requiredTabs = [
    cfg.tabs.studentProfiles,
    cfg.tabs.warmUpQueue,
    cfg.tabs.warmUpRegistry,
    cfg.tabs.classSchedule
  ];
  requiredTabs.forEach(tabName => {
    const sheet = ss.getSheetByName(tabName);
    Logger.log("[S23] Tab '" + tabName + "': " +
               (sheet ? "FOUND ✓" : "MISSING — run createWarmUpTabs_()"));
  });

  // ── Stage 1B trigger (Script 33) ─────────────────────────────────────────
  // installArtifactSyncTrigger_() in Script 33 installs the 3:05am trigger.
  // It is a separate entry point because Script 33 is bound to the same
  // project and can install its own trigger.
  // Run installArtifactSyncTrigger() from Script 33 after adding S33 to project.
  Logger.log("[S23] Trigger installation complete.");
  Logger.log("[S23] Also run installArtifactSyncTrigger() from Script 33 " +
             "to install the 3:05am artifact sync trigger.");
}
