// =============================================================================
// FILE: 13g_StudentDashboardCards.js
// BOUND TO: Student Dashboard (cas-ccps:student-dashboard)
// TRIGGERS: none; getStudentDashboardData (13) calls _dashData_.
//
// PURPOSE: The student page's data: who is asking, their cards for this marking period, and what goes around them.
//
// _dashData_ runs four steps, each its own function (Resilience P3;
// SPRINTS_2027-01 B.7): read what the page needs from the Ledger
// (_dashReadContext_), turn each of the student's Ledger rows into a card
// (_dashBuildCards_, one card in _dashCardFromRow_), add what the cards
// borrow from other tabs (_dashEnrichCards_), and shape the reply
// (_dashShapeResult_). The data boundary is 13's: only the signed-in
// student's own rows are read into cards.
// =============================================================================

function _dashData_(termFilter) {
  const googleId = Session.getActiveUser().getEmail();

  if (!googleId) {
    return {
      error: "Could not identify your Google account.\n" +
             "Make sure you are signed into Google and try again."
    };
  }

  const ctx = _dashReadContext_(googleId);
  const built = _dashBuildCards_(ctx);
  _dashEnrichCards_(ctx, built);
  return _dashShapeResult_(ctx, built);
}

// Everything the cards are built from, read once.
function _dashReadContext_(googleId) {
  const cfg   = getConfig_();
  const now   = new Date();
  const ss    = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  const ctx = {
    googleId: googleId,
    cfg:      cfg,
    now:      now,
    scope:    _dashTermScope_(now),
    ss:       ss,
    data:     sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), LEDGER_COL_COUNT).getValues()
  };
  Object.assign(ctx, _dashPipeline_(ss, cfg));

  ctx.year = _currentSchoolYear_();
  ctx.feedbackAsComment = feedbackAsCommentChecker_();
  ctx.assignmentOf = _dashStudentAssignments_(ss);
  ctx.partsOf = _dashPartsOf_(ss, ctx.assignmentOf);
  const overrideCache = {};
  // Reopened: the teacher opened the assignment past its marking period
  // (an open TurnInOverrides row), or granted this student its turn-in code
  // (grantTurnInCode, "GRANT" in TurnInCodes), which the card must still show.
  ctx.reopened = function (configId) {
    const aid = ctx.assignmentOf[configId] || configId;
    try {
      if (_turnInOpenOverride_(ss, aid, now, overrideCache)) return true;
      const code = _turnInCodeFor_(ss, googleId, aid, overrideCache);
      return !!code && String(code[TCODE.HOW] || "").trim().toUpperCase() === "GRANT";
    } catch (e) {
      Logger.log("[S13] turn-in overrides not read: " + e.message);
      return false;
    }
  };
  // Each row's assignment name, from its teacher's TeacherMatrix (2026-11-14):
  // the Ledger's CourseName column holds the Canvas course name for every row
  // the roster import (52) made, so cards read "Sports Entertainment and
  // Event Management" instead of the assignment.
  ctx.unitNames = _dashUnitNames_(ss, cfg, ctx.data, googleId);
  // A form, deck or sheet copy's snapshot doc, its feedback page (Phase 4b/4c, 00).
  ctx.snapshotDocs = {};
  try { ctx.snapshotDocs = formSnapshotDocIds_(ss); } catch (e) { Logger.log("[Dashboard] FormSnapshots unreadable: " + e.message); }
  ctx.corrections = standingCorrections_(ss); // the work whose AI result the teacher changed (94)
  let usualCheck; // FlowMeasures' Flow 2 median, read only when a card is being checked
  ctx.usualCheck = function () {
    if (usualCheck === undefined) usualCheck = dashUsualCheckMinutes_(ss);
    return usualCheck;
  };
  ctx.retryAt = _dashRetryState_();
  return ctx;
}

// Same staging-pipeline lookup the teacher dashboard already uses —
// without it, a student whose work is actively mid-evaluation looked
// identical to one who hadn't entered the queue at all ("Queued for
// evaluation…" the whole time), even though the teacher's own dashboard
// already shows that difference live. { pipelineStatus, pipelineAt,
// queuedFiles }, each by StudentFileID.
function _dashPipeline_(ss, cfg) {
  const staging        = ss.getSheetByName(cfg.tabs.stagingPipeline);
  const stagingData    = staging ? staging.getDataRange().getValues() : [];
  const pipelineStatus = {};
  const stagingHeaders = stagingData[0] ? stagingData[0].map(h => String(h).trim()) : [];
  const spFileIdx      = stagingHeaders.indexOf("StudentFileID");
  const spStatusIdx    = stagingHeaders.indexOf("Status");
  // When the staging row was last stamped: by the bridge when it went in
  // line, by the turnstile when its check started (06). The card's stage
  // line shows it (2026-11-14).
  const spTsIdx        = stagingHeaders.indexOf("Timestamp");
  const pipelineAt     = {};
  for (let i = 1; i < stagingData.length; i++) {
    const fid = spFileIdx   !== -1 ? String(stagingData[i][spFileIdx]).trim()   : "";
    const st  = spStatusIdx !== -1 ? String(stagingData[i][spStatusIdx]).trim() : "";
    if (fid) {
      pipelineStatus[fid] = st;
      pipelineAt[fid] = spTsIdx !== -1 ? sheetTimestampMs_(stagingData[i][spTsIdx]) || 0 : 0;
    }
  }

  // Work waiting for its evaluation (walk-through finding 2, 2026-10-22).
  // The Ledger stays ACTIVE (or COMPLETE, on a resubmission) until an
  // evaluation lands, so the open ReviewQueue row (PENDING, then STAGED once
  // the bridge takes it) or a staging row waiting for the turnstile is what
  // says the student's work is in line.
  const queuedFiles = dashQueuedFileIds_(cfg);
  Object.keys(pipelineStatus).forEach(fid => {
    if (pipelineStatus[fid] === "PENDING_INFERENCE") queuedFiles[fid] = true;
  });
  return { pipelineStatus: pipelineStatus, pipelineAt: pipelineAt, queuedFiles: queuedFiles };
}

// Where a student's work is, from its newest staging row's status and its
// open ReviewQueue row ("PENDING", "STAGED", or none). Feedback held for the
// teacher (39g) leaves the queue row STAGED until it is released, so HELD is
// asked first: "in line" would be wrong. A PENDING row is a newer Submit.
function dashPipelineOf_(staging, queued) {
  if (staging === "IN_PROCESS" || (staging === "HELD" && queued !== "PENDING")) return staging;
  return queued ? "QUEUED" : staging;
}

// The student's cards from the Ledger, with what the reply counts on the way:
// { assignments, locked, closedTermRows, ownRows, firstRegistered, courseNames }.
function _dashBuildCards_(ctx) {
  const googleId = ctx.googleId, data = ctx.data, partsOf = ctx.partsOf, unitNames = ctx.unitNames;
  const built = {
    assignments:     [],
    locked:          [], // parts made but not open yet (68)
    closedTermRows:  0,  // left out: another marking period, not reopened
    ownRows:         0,  // this school year, shown to the student (not SCHEDULED or ARCHIVED): "nothing this term" vs "nothing yet"
    // Walk-through finding 11: every lesson's doc is a new Ledger row with a
    // fresh Timestamp, so "just registered" fired for each new assignment.
    // A class counts as new only when its earliest row is (any term, any
    // status, this school year).
    firstRegistered: {}, // class + teacher -> { className, teacherName, at }
    courseNames:     {}  // course code -> a class name, for the competency counter
  };
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[LEDGER.GOOGLE_ID]).toLowerCase() !== googleId.toLowerCase()) continue;
    // Access policy: only this school year's work is visible, whatever term
    // the page asks for.
    if (!_isCurrentSchoolYearRow_(row, ctx.year)) continue;

    const regAt = row[LEDGER.TIMESTAMP] ? new Date(row[LEDGER.TIMESTAMP]) : null;
    if (regAt && !isNaN(regAt.getTime())) {
      const cls = String(row[LEDGER.CLASS_NAME]).trim();
      const tch = String(row[LEDGER.TEACHER_NAME]).trim();
      const key = (cls + "|" + tch).toLowerCase();
      if (!built.firstRegistered[key] || regAt < built.firstRegistered[key].at) {
        built.firstRegistered[key] = { className: cls, teacherName: tch, at: regAt };
      }
    }

    const courseCode = ledgerRowCourseCode_(row);
    if (courseCode && !built.courseNames[courseCode]) built.courseNames[courseCode] = String(row[LEDGER.CLASS_NAME]).trim();

    const rowTerm = String(row[LEDGER.ACADEMIC_YEAR] || "").trim();

    // Skip ARCHIVED rows, and SCHEDULED ones: a doc made ahead of its lesson
    // (58's nightly rollout) isn't shared with the student until the night
    // before, so its card would open a doc they can't reach.
    const rowStatus = String(row[LEDGER.STATUS]).trim();
    const part = partsOf[String(row[LEDGER.CONFIG_ID]).trim()];
    if (rowStatus === "SCHEDULED") {
      // A locked part still shows, as a line under the parts already open.
      // Its title from the TeacherMatrix name, as an open part's card (the
      // roster import's rows hold the course name in CourseName, which has
      // no part title, so a locked part read blank; 2026-11-15).
      const lockedName = unitNames[String(row[LEDGER.CONFIG_ID]).trim()] || row[LEDGER.COURSE_NAME];
      if (part) built.locked.push(Object.assign({ title: _dashPartNames_(lockedName).title }, part));
      continue;
    }
    if (rowStatus === "ARCHIVED") continue;
    // Counted only once the student can see it: a student whose rows are all
    // made ahead (SCHEDULED) has nothing from an earlier marking period.
    built.ownRows++;

    // The current marking period only (see above).
    const inTerm = _dashTermDecision_(rowTerm, ctx.scope, function () { return ctx.reopened(String(row[LEDGER.CONFIG_ID]).trim()); });
    if (inTerm === "closed") { built.closedTermRows++; continue; }

    built.assignments.push(_dashCardFromRow_(ctx, row, rowTerm, inTerm, part));
  }
  return built;
}

const DASH_CORRECTED_NOTE = "Your teacher reviewed this work and changed the AI’s result.";

// One card from one of the student's Ledger rows in this marking period.
function _dashCardFromRow_(ctx, row, rowTerm, inTerm, part) {
  const pipelineStatus = ctx.pipelineStatus, unitNames = ctx.unitNames, assignmentOf = ctx.assignmentOf;
  const fileId      = String(row[LEDGER.FILE_ID]).trim();
  // A form, Slides or Sheets part's copy (Phase 4a/4c/4d): its Ledger URL says so (00).
  const workType    = workFileTypeOfUrl_(row[LEDGER.ADMIN_FILE_URL]);
  const status      = String(row[LEDGER.STATUS]).trim();
  const lastEval    = row[LEDGER.LAST_EVAL] ? formatDate_(row[LEDGER.LAST_EVAL]) : null;
  const submittedAt = row[LEDGER.SUBMISSION_TS] ? formatDate_(row[LEDGER.SUBMISSION_TS]) : null;

  // NEW (Say/Do Ledger cas-ccps finding #7): a student previously had no
  // way to see what's actually on file for them (name, class, period,
  // teacher) or to know a registration just happened at all — the only
  // notice was a one-time email, easy to miss. newRegistrations (below)
  // feeds an in-app "just registered" notice; studentName feeds the
  // persistent "My Info" view.

  const configId = String(row[LEDGER.CONFIG_ID]).trim();
  const feedbackInComments = ctx.feedbackAsComment(configId, ledgerRowCourseCode_(row));
  const pipeline = dashPipelineOf_(pipelineStatus[fileId], ctx.queuedFiles[fileId]);
  const lastResult = String(row[LEDGER.LAST_RESULT] || "").trim();
  // An open queue row: Submit would be refused, held feedback included.
  const inLine = pipeline === "IN_PROCESS" || !!ctx.queuedFiles[fileId];
  const displayStatus = resolveStudentStatus_(status, pipeline, feedbackInComments, lastResult);
  // The result shown is one the teacher changed (94), not the AI's.
  const corrected   = isCorrectedRow_(ctx.corrections, row) && !dashWaiting_(status, pipeline);

  return {
    configId:      configId,
    studentName:   String(row[LEDGER.STUDENT_NAME]).trim(),
    // Same fallback wording as the teacher dashboard's identical gap
    // (blank column 10) — a teacher and student comparing notes about a
    // "missing unit" record should recognize it as the same thing.
    unitName:      unitNames[configId] || String(row[LEDGER.COURSE_NAME]).trim() || "Unassigned unit",
    block:         String(row[LEDGER.BLOCK]).trim(),
    className:     String(row[LEDGER.CLASS_NAME]).trim(),
    teacherName:   String(row[LEDGER.TEACHER_NAME]).trim(),
    teacherEmail:  String(row[LEDGER.TEACHER_EMAIL] || "").trim(),
    period:        String(row[LEDGER.PERIOD]).trim(),
    subject:       String(row[LEDGER.SUBJECT]).trim(),
    term:          rowTerm,
    status:        status,
    displayStatus: displayStatus,
    statusClass:   resolveStudentClass_(status, pipeline, lastResult),
    // The card's short pill and the line under the title (UX audit,
    // "Status pills: short pills"): displayStatus split in two.
    statusPill:    resolveStudentPill_(status, pipeline, lastResult),
    statusNote:    (corrected ? DASH_CORRECTED_NOTE + " " : "") + studentStatusNote_(displayStatus),
    corrected:     corrected,
    // "Not yet: <what the last check didn't find>", filled below for a
    // card that needs revising (_dashNotYet_).
    notYet:        "",
    lastEval:      lastEval     || "",
    // For the page's "Recently checked" sort (F16 item 3).
    lastEvalAt:    sheetTimestampMs_(row[LEDGER.LAST_EVAL]) || 0,
    submittedAt:   submittedAt  || null,
    docUrl:        workFileUrl_(fileId, workType),
    // "doc", "form" or "slides": the card's "Open My Document", "Open
    // your form" or "Open your slides".
    workType:      workType,
    // For the Submit for Feedback button (submitMyWork). The student's
    // own doc, which docUrl already carries.
    fileId:        fileId,
    // A form, Slides or Sheets part's Submit reads the file (Phase 4b/4c, 75/77): on, as a doc's.
    canSubmit:     !!fileId && !DASH_NO_SUBMIT_STATUSES[status] && !inLine,
    // In line, being checked or held: the page checks for news while any
    // card is (getMyWaitingStatus, 2026-11-14).
    waiting:       dashWaiting_(status, pipeline),
    // Where the work is (2026-11-14): Submitted, In line, Being checked,
    // with the times the sheets hold.
    stages:        dashWaiting_(status, pipeline)
      ? dashStages_(row, pipeline, pipelineStatus[fileId], ctx.pipelineAt[fileId], ctx.usualCheck, ctx.now) : null,
    // A timed-out check the student can put back in line (retryMyCheck).
    canRetry:      status === "ERROR_TIMEOUT" && !dashWaiting_(status, pipeline),
    retryWaitMin:  status === "ERROR_TIMEOUT" ? _dashRetryWaitMin_(ctx.retryAt, ctx.googleId, fileId, ctx.now) : 0,
    // A form, Slides or Sheets part's feedback page: its snapshot doc (00), where
    // the check reads the file as submitted and the feedback goes. null
    // for a doc.
    feedbackUrl:   workFileHasSnapshot_(workType) && ctx.snapshotDocs[fileId] ? workFileUrl_(ctx.snapshotDocs[fileId], "doc") : null,
    // A part of a lesson (68): { lesson, n, count, lessonName, title }.
    part:          part ? Object.assign(_dashPartNames_(unitNames[configId] || row[LEDGER.COURSE_NAME]), part) : null,
    // Assigned order (F16): the lesson's key and its place in the course's
    // teaching order (13c), or null for a lesson not in it (a teacher's own
    // task), which goes after the listed ones in the order assigned.
    lessonKey:     _dashLessonKeyOf_(assignmentOf[configId]),
    seq:           _dashLessonSeq_(_dashLessonKeyOf_(assignmentOf[configId])),
    assignedAt:    sheetTimestampMs_(row[LEDGER.TIMESTAMP]) || 0,
    // A closed-term row the teacher reopened: it stays, and says so.
    openPastTerm:  inTerm === "reopened",
    folderLabel:   String(row[LEDGER.BLOCK]).trim() + " - " +
                   String(row[LEDGER.CLASS_NAME]).trim() + " - " +
                   String(row[LEDGER.TEACHER_NAME]).trim(),
    classHeading:  dashClassHeading_(row[LEDGER.BLOCK], row[LEDGER.CLASS_NAME], row[LEDGER.TEACHER_NAME])
  };
}

// A class's heading on the student page, from its period, course and
// teacher: "Period 3, odd days · 8177 Sports & Entertainment Management ·
// <teacher>". A block that names no period ("Lab") is shown as written.
// folderLabel stays the cards' grouping and sort key.
function dashClassHeading_(block, className, teacherName) {
  const raw = String(block || "").trim().replace(/^(block|period)\s*/i, "");
  const m = /^(\d+)\s*-?\s*(o|odd|e|even)?$/i.exec(raw);
  const half = m && m[2] ? (/^o/i.test(m[2]) ? ", odd days" : ", even days") : "";
  const period = m ? "Period " + m[1] + half : raw ? "Block " + raw : "";
  return [period, String(className || "").trim(), String(teacherName || "").trim()]
    .filter(function (s) { return s; }).join(" · ");
}

// What the cards borrow from other tabs, added in place: order, due dates,
// the next-step line, milestone marks, the turn-in code, part counts; and
// built.lockedParts, the locked parts of the lessons with a part open.
function _dashEnrichCards_(ctx, built) {
  const ss = ctx.ss, cfg = ctx.cfg, assignments = built.assignments, locked = built.locked;
  // Assigned order within each class (F16); "Do next" on the page still
  // lists what needs the student first.
  _dashAddLessonInfo_(assignments);
  try { _dashAddDueDates_(assignments, lessonScheduleRows_(ss, Session.getScriptTimeZone()), ctx.now); }
  catch (e) { Logger.log("[S13] Due dates not read: " + e.message); }
  _dashSortCards_(assignments);

  // CompetencyEvidence, already in this Ledger, read once (no other
  // spreadsheet): the next-step line on a card to revise (F3) and every
  // card's milestone marks (F16 item 5).
  let evidenceRows = null;
  try {
    evidenceRows = _dashEvidenceRows_(ss, cfg);
  } catch (e) {
    Logger.log("[S13] CompetencyEvidence not read: " + e.message);
  }
  const toRevise = assignments.filter(function (a) { return a.statusClass === "NEEDS_ACTION" && a.fileId; });
  if (toRevise.length && evidenceRows) {
    try {
      const notYet = _dashNotYet_(ss, cfg, toRevise.map(function (a) { return a.fileId; }), evidenceRows);
      toRevise.forEach(function (a) { a.notYet = notYet[a.fileId] || ""; });
    } catch (e) {
      Logger.log("[S13] next-step line not read: " + e.message);
    }
  }
  _dashAddMilestoneMarks_(assignments, _dashBestOutcomes_(evidenceRows, assignments));

  // The turn-in code (71): a.turnIn on cards whose course or lesson
  // TURN_IN_CODE_COURSES covers. Off (the default), nothing is added.
  try {
    turnInAttach_(ss, cfg, ctx.googleId, ctx.data, assignments);
  } catch (e) {
    Logger.log("[S13] turn-in code not read: " + e.message);
  }
  // Talk with my teacher (91b): a.talk on a card revised twice and still
  // Revise, or one with a request on it.
  try {
    talkAttach_(ss, ctx.googleId, ctx.data, assignments, ctx.now);
  } catch (e) {
    Logger.log("[S13] talk requests not read: " + e.message);
  }

  // Each lesson's part count (the student has every part, open or not),
  // and the locked parts of the lessons with a part open.
  const partCount = {};
  assignments.concat(locked).forEach(function (a) {
    const p = a.part || a;
    if (p.lesson) partCount[p.lesson] = Math.max(partCount[p.lesson] || 0, p.n);
  });
  assignments.forEach(function (a) { if (a.part) a.part.count = partCount[a.part.lesson]; });
  built.lockedParts = locked.filter(function (l) {
    return assignments.some(function (a) { return a.part && a.part.lesson === l.lesson; });
  });
}

// The page's reply: the cards and what goes around them.
function _dashShapeResult_(ctx, built) {
  const ss = ctx.ss, cfg = ctx.cfg, googleId = ctx.googleId, now = ctx.now, scope = ctx.scope;
  const courseNames = built.courseNames, firstRegistered = built.firstRegistered;
  // One line per class first registered in the last 3 days.
  const newRegistrations = Object.keys(firstRegistered).map(function (k) { return firstRegistered[k]; })
    .filter(function (r) { return Date.now() - r.at.getTime() < DASH_NEW_REG_MS; })
    .sort(function (a, b) { return a.at - b.at; })
    .map(function (r) { return { className: r.className, teacherName: r.teacherName, registeredAt: formatDate_(r.at) }; });

  // Warm-ups aren't Ledger rows, and they don't follow the term filter: each
  // course's card shows its last warm-up and the current one.
  const warmUps = getStudentWarmUps_(ss, cfg, googleId, now);

  // Competencies done per course (00, 2026-10-27): every teacher's
  // confirmed ratings for this student, 1–3 counting.
  let competencies = [];
  try {
    competencies = competencyCompletionFor_(
      readLatestScrRatings_(ss, cfg, "").get(googleId.toLowerCase()),
      competencyCourseTotals_(ss, cfg), Object.keys(courseNames))
      .map(function (c) { return Object.assign({ className: courseNames[c.course] }, c); });
  } catch (e) {
    Logger.log("[S13] competency counts failed: " + e.message);
  }

  // Empty: the start of a marking period (the student has rows this year,
  // none in this term yet) is a plain message, not the account
  // troubleshooting meant for a student with no rows at all.
  if (built.assignments.length === 0) {
    return {
      googleId:    googleId,
      assignments: [],
      lockedParts: [],
      warmUps:     warmUps,
      competencies: competencies,
      newRegistrations: newRegistrations,
      emptyReason: built.ownRows > 0 && scope
        ? _dashEmptyTermText_(scope)
        : "No assignments found for " + googleId + ".\n\n" +
          "If you expect to see assignments here:\n" +
          "• Make sure you are signed in with the correct Google account\n" +
          "• Check with your teacher that they have registered you\n" +
          "• If you were just added to the class, your first lesson appears the night before it starts",
      term:        scope,
      termLabel:   scope ? termLabel_(scope) : "",
      closedTermRows: built.closedTermRows,
      generatedAt: formatDate_(now)
    };
  }

  return {
    googleId:       googleId,
    assignments:    built.assignments,
    lockedParts:    built.lockedParts,
    warmUps:        warmUps,
    competencies:   competencies,
    newRegistrations: newRegistrations,
    term:           scope,
    termLabel:      scope ? termLabel_(scope) : "",
    closedTermRows: built.closedTermRows,
    tourSeen:       dashTourSeen_(googleId),
    generatedAt:    formatDate_(now)
  };
}
