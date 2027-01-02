// =============================================================================
// FILE: 94b_ResultCorrectionTeacher.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The teacher changes an AI result they disagree with: Passed or Revise, and what the check found for each goal.
//
// WHAT A SAVE CHANGES, all in place:
//   the Ledger row      LastResult, and FirstPassedAt when this check's pass
//                       is what changed. Passed to Revise on work the teacher
//                       had marked Done (Status COMPLIANT) takes that mark off
//                       (_rcStatusAfter_), or the student couldn't submit again
//   CompetencyEvidence  the latest check's outcomes. An earlier check's better
//                       outcome for the same goal would still count as the
//                       best, so it is marked SET_ASIDE in archive_status,
//                       which every reader skips
//   SCRSuggestions      the student's suggested ratings built on those rows,
//                       now rather than at the weekly run (30). A rating the
//                       teacher already confirmed is theirs and stays
//   the doc's header    the feedback line, so it agrees with the dashboard
// The AI's written feedback and EvaluationLog are left as they were.
//
// NEVER APPENDED TO CompetencyEvidence: 37's harvest appends there from the
// Ledger's project, whose script lock this one doesn't share, so a row
// appended here could be written over, or write over a student's.
// THE LOG COMES FIRST: ResultCorrections (94) gets its row before anything
// changes, with the AI's own value for every row touched, so nothing changes
// unrecorded and "Put back the AI's result" always can.
//
// A PASS AND ITS GOALS AGREE: Passed needs the first goal shown and none
// "not shown yet" (the least any passing rule asks: 37's _fiTierRulePasses_).
// WHO CAN CALL: both functions check _isAuthorizedTeacher_() first and act
// only on this teacher's Ledger rows of this school year. The panel is
// 94c_ResultCorrectionPanel.html, placed by 07's buildDashboardHtml_.
// =============================================================================

const RC_SET_ASIDE = "SET_ASIDE";
const RC_RESULTS = { PASSED: true, NEEDS_REVISION: true };
const RC_REASONS = { MISSED: "The AI missed something in the work", GENEROUS: "The AI gave credit the work doesn't earn",
  ANOTHER_WAY: "The student showed me another way", OTHER: "Another reason" };
const RC_PUT_BACK = "PUT_BACK";
const RC_STATUS_KEY = "LEDGER_STATUS"; // in EvidenceChanges, beside the evidence IDs, for work marked Done: the Ledger's Status, before and after

/** Teacher: one piece of work's latest AI result, as the panel shows it. */
function getResultToCorrect(studentConfigId) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const w = _rcWork_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, studentConfigId);
    return w.error ? { success: false, error: w.error } : _rcView_(w);
  } catch (e) {
    Logger.log("[S94] getResultToCorrect failed: " + e.message);
    return { success: false, error: "The result could not be read. Try again." };
  }
}

/** Teacher: saves a change. change: { attempt, result, goals: [outcome per goal, in the panel's order], reason }. */
function saveResultCorrection(studentConfigId, change) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const w = _rcWork_(ss, cfg, studentConfigId);
    if (w.error) return { success: false, error: w.error };
    const plan = _rcPlan_(w, change || {});
    if (plan.error) return { success: false, error: plan.error };
    return _rcSave_(ss, cfg, w, plan);
  } catch (e) {
    Logger.log("[S94] saveResultCorrection failed: " + e.message);
    return { success: false, error: "It could not be saved in full. Press ↻ Refresh, check the result, and try again." };
  } finally {
    lock.releaseLock();
  }
}

// ── Reading ──────────────────────────────────────────────────────────────────

// One piece of work, or { error }: { row, rowNumber, configId, fileId, attempt,
// result, status, doneTakenOff, doneBefore, checkerResult, evidence, goals, corrected }.
// evidence is _rcEvidence_'s; goals is [{ rows, comps, text, also, now, checker }].
function _rcWork_(ss, cfg, studentConfigId) {
  const id = String(studentConfigId || "").trim();
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const data = ledger && ledger.getLastRow() > 1 ? ledger.getRange(1, 1, ledger.getLastRow(), LEDGER_COL_COUNT).getValues() : [];
  const year = _currentSchoolYear_();
  let at = -1;
  for (let i = 1; i < data.length && at === -1; i++) {
    if (id && teacher && String(data[i][LEDGER.CONFIG_ID]).trim() === id && _isCurrentSchoolYearRow_(data[i], year) &&
        String(data[i][LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() === teacher) at = i;
  }
  if (at === -1) return { error: "This work is not in your classes." };
  const row = data[at];
  const w = { ledger: ledger, row: row, rowNumber: at + 1, configId: id, fileId: String(row[LEDGER.FILE_ID]).trim(),
    attempt: Number(row[LEDGER.CHECK_COUNT]) || 0, result: String(row[LEDGER.LAST_RESULT] || "").trim(),
    status: String(row[LEDGER.STATUS] || "").trim(), doneTakenOff: false, doneBefore: false };
  if (!RC_RESULTS[w.result]) return { error: "The AI hasn't checked this work yet, so there is no result to change." };
  if (filesInLine_(ss, cfg)[w.fileId]) {
    return { error: "This work is in line, being checked, or its feedback is held for you. Change the result once the new feedback is out." };
  }
  // What the AI said, before any save on this same check: { result, states }.
  const checker = { result: w.result, states: {} };
  const key = resultCorrectionKey_(id, w.fileId, w.attempt);
  resultCorrectionRows_(ss).filter(function (r) {
    return resultCorrectionKey_(r[RC.CONFIG_ID], r[RC.FILE_ID], r[RC.ATTEMPT]) === key;
  }).forEach(function (r) {
    checker.result = String(r[RC.CHECKER_RESULT]).trim();
    let changes = {};
    try { changes = JSON.parse(String(r[RC.CHANGES] || "{}")); } catch (e) { changes = {}; }
    Object.keys(changes).forEach(function (eid) {
      if (eid === RC_STATUS_KEY) {
        if (changes[eid][1] === "COMPLETE") w.doneTakenOff = true;
        if (changes[eid][0] === "COMPLIANT" && String(r[RC.RESULT_FROM]).trim() === checker.result) w.doneBefore = true;
      } else if (!Object.prototype.hasOwnProperty.call(checker.states, eid)) checker.states[eid] = changes[eid][0];
    });
  });
  w.checkerResult = checker.result;
  w.evidence = _rcEvidence_(ss, w, checker.states);
  w.goals = _rcGoals_(ss, w);
  w.corrected = w.result !== w.checkerResult || w.evidence.rows.some(function (e) { return e.now !== e.checker; });
  return w;
}

// This work's CompetencyEvidence rows that count, and those a save on this
// check set aside: { sheet, col, rows: [{ id, rowNumber, comp, text, at, also,
// latest, now, checker }], checkedAt }. now and checker are an outcome or SET_ASIDE.
// The goals' time is the check's (checkedAt): an older check's extra row was
// written a moment after its goals (71's lastCheckRows_ reads it the same way).
function _rcEvidence_(ss, w, checkerStates) {
  const out = { sheet: ss.getSheetByName(TABS.competencyEvidence), col: null, rows: [], checkedAt: 0 };
  if (!out.sheet || out.sheet.getLastRow() < 2) return out;
  const data = out.sheet.getDataRange().getValues();
  const col = out.col = hdrMap_(data[0], { id: "evidence_id", comp: "competency_id", text: "milestone_text", outcome: "outcome",
    config: "config_id", at: "evaluated_at", file: "student_file_id", archive: "archive_status" }, TABS.competencyEvidence);
  for (let i = 1; i < data.length; i++) {
    const r = data[i], id = String(r[col.id] || "").trim(), outcome = String(r[col.outcome]).trim();
    if (!id || (String(r[col.file]).trim() !== w.fileId && String(r[col.config]).trim() !== w.configId)) continue;
    const archive = String(r[col.archive] || "").trim();
    const mine = Object.prototype.hasOwnProperty.call(checkerStates, id);
    if ((archive && !(archive === RC_SET_ASIDE && mine)) || VALID_OUTCOMES.indexOf(outcome) === -1) continue;
    const now = archive ? RC_SET_ASIDE : outcome;
    out.rows.push({ id: id, rowNumber: i + 1, comp: competencyIdText_(r[col.comp]), text: String(r[col.text] || "").trim(),
      at: sheetTimestampMs_(r[col.at]) || 0, also: String(r[col.text] || "").trim() === EVIDENCE_ALSO_SHOWN_TEXT,
      now: now, checker: mine ? checkerStates[id] : now });
  }
  const newest = function (rows) { return rows.reduce(function (m, e) { return Math.max(m, e.at); }, 0); };
  const graded = out.rows.filter(function (e) { return !e.also; });
  out.checkedAt = newest(graded.length ? graded : out.rows);
  out.rows.forEach(function (e) { e.latest = e.also ? e.at >= out.checkedAt : e.at === out.checkedAt; });
  return out;
}

// The latest check's goals, in its own order: a goal with several competencies
// is one line, and each extra competency it also found is one.
function _rcGoals_(ss, w) {
  const byKey = {}, goals = [];
  let names = null;
  w.evidence.rows.filter(function (e) { return e.latest; }).forEach(function (e) {
    const key = e.also || !e.text ? "c:" + e.comp : "t:" + e.text;
    if (!byKey[key]) {
      let text = e.also ? "" : reflectionCriterionText_(e.text);
      if (!text) {
        names = names || getCompetencyTextMap_(ss.getSheetByName(TABS.competencyRegistry));
        text = names[e.comp] || "";
      }
      goals.push(byKey[key] = { rows: [], comps: [], text: text, also: e.also, now: e.now, checker: e.checker });
    }
    byKey[key].rows.push(e);
    byKey[key].comps.push(e.comp);
  });
  return goals.sort(function (a, b) { return Number(a.also) - Number(b.also); });
}

function _rcView_(w) {
  return { success: true, attempt: w.attempt, result: w.result, checkerResult: w.checkerResult, corrected: w.corrected,
    goals: w.goals.map(function (g) { return { text: g.text, comps: g.comps, also: g.also, now: g.now, checker: g.checker }; }),
    reasons: Object.keys(RC_REASONS).map(function (k) { return { key: k, label: RC_REASONS[k] }; }),
    docUrl: workFileUrl_(w.fileId, workFileTypeOfUrl_(w.row[LEDGER.ADMIN_FILE_URL])) || "" };
}

// ── Saving ───────────────────────────────────────────────────────────────────

// What the change comes to, or { error }: { result, moves: [{ e, to }],
// status, reopens, reason, stands }. status is the Ledger's Status after it;
// reopens is true when a Done mark comes off so the student can work on it.
function _rcPlan_(w, change) {
  if (Number(change.attempt) !== w.attempt) return { error: "A newer check came back while this was open. Close it, press ↻ Refresh, and look at the new result." };
  const result = String(change.result || "");
  const goals = Array.isArray(change.goals) ? change.goals.map(String) : [];
  if (!RC_RESULTS[result]) return { error: "Choose Passed or Revise." };
  if (goals.length !== w.goals.length || goals.some(function (to, i) {
    return w.goals[i].also ? to !== "MET" && to !== RC_SET_ASIDE : VALID_OUTCOMES.indexOf(to) === -1;
  })) return { error: "Choose what the work shows for each goal." };
  const graded = goals.filter(function (to, i) { return !w.goals[i].also; });
  if (result === "PASSED" && graded.length && (graded[0] !== "MET" || graded.indexOf("NOT_MET") !== -1)) {
    return { error: "To pass, the first goal must be shown and no other goal can be “not shown yet”." };
  }
  // Each row's new state. A goal the teacher lowers also sets aside the
  // earlier checks' better outcomes for it; one raised or put back leaves
  // them, or brings them back.
  const target = {};
  w.goals.forEach(function (g, i) {
    const to = goals[i], lowered = to === RC_SET_ASIDE ? g.checker !== to : OUTCOME_SCR_SCORE[to] > OUTCOME_SCR_SCORE[g.checker];
    g.rows.forEach(function (e) { target[e.id] = to; });
    w.evidence.rows.forEach(function (e) {
      if (e.latest || e.also !== g.also || g.comps.indexOf(e.comp) === -1) return;
      const beats = to === RC_SET_ASIDE || OUTCOME_SCR_SCORE[e.checker] < OUTCOME_SCR_SCORE[to];
      // Two goals can share a competency: the one lowered decides.
      if (lowered && beats) target[e.id] = RC_SET_ASIDE;
      else if (target[e.id] !== RC_SET_ASIDE) target[e.id] = e.checker;
    });
  });
  const moves = w.evidence.rows.filter(function (e) { return target[e.id] !== undefined && target[e.id] !== e.now; })
    .map(function (e) { return { e: e, to: target[e.id] }; });
  if (!moves.length && result === w.result) return { error: "Nothing was changed." };
  const stands = result !== w.checkerResult || w.evidence.rows.some(function (e) {
    return (target[e.id] === undefined ? e.now : target[e.id]) !== e.checker;
  });
  const reason = String(change.reason || "");
  if (stands && !Object.prototype.hasOwnProperty.call(RC_REASONS, reason)) return { error: "Choose a reason." };
  const status = _rcStatusAfter_(w, result, stands);
  return { result: result, moves: moves, status: status, reason: stands ? reason : RC_PUT_BACK, stands: stands,
    reopens: status === "COMPLETE" && result === "NEEDS_REVISION" && result !== w.result && (w.status === "COMPLIANT" || w.doneTakenOff) };
}

// The Ledger's Status after a change. Only a Done mark (COMPLIANT) is touched:
// Revise takes it off, Passed on the same check puts it back, and so does
// putting back an AI's Revise the teacher had marked Done. doneTakenOff is
// read from the log, so a save cut off part way can be pressed again.
function _rcStatusAfter_(w, result, stands) {
  if (w.status !== "COMPLIANT" && !(w.status === "COMPLETE" && w.doneTakenOff)) return w.status;
  if (result === "PASSED" || (!stands && w.doneBefore)) return "COMPLIANT";
  return result === w.result ? w.status : "COMPLETE";
}

function _rcSave_(ss, cfg, w, plan) {
  const now = new Date();
  // The rows again, by ID, right before writing: another project can delete rows.
  if (String(w.ledger.getRange(w.rowNumber, LEDGER.CONFIG_ID + 1).getValue()).trim() !== w.configId) throw new Error("the Ledger moved");
  if (plan.moves.length) {
    const ids = w.evidence.sheet.getRange(1, w.evidence.col.id + 1, w.evidence.sheet.getLastRow(), 1).getValues();
    plan.moves.forEach(function (m) {
      if (String((ids[m.e.rowNumber - 1] || [])[0]).trim() !== m.e.id) throw new Error("CompetencyEvidence moved");
    });
  }
  const changes = {};
  plan.moves.forEach(function (m) { changes[m.e.id] = [m.e.now, m.to]; });
  if (w.status === "COMPLIANT" || plan.status !== w.status) changes[RC_STATUS_KEY] = [w.status, plan.status];
  ensureTab_(ss, RESULT_CORRECTIONS_TAB, RESULT_CORRECTIONS_HEADERS).appendRow([now, cfg.teacherEmail,
    String(w.row[LEDGER.GOOGLE_ID]).trim(), w.fileId, w.configId, w.attempt, w.checkerResult, w.result, plan.result,
    JSON.stringify(changes), plan.reason, plan.stands ? "YES" : "NO"].map(function (v) { return typeof v === "string" ? sheetSafeText_(v) : v; }));
  SpreadsheetApp.flush();

  plan.moves.forEach(function (m) {
    const sheet = w.evidence.sheet, col = w.evidence.col;
    if (m.to !== RC_SET_ASIDE) sheet.getRange(m.e.rowNumber, col.outcome + 1).setValue(m.to);
    if (m.to === RC_SET_ASIDE || m.e.now === RC_SET_ASIDE) {
      sheet.getRange(m.e.rowNumber, col.archive + 1).setValue(m.to === RC_SET_ASIDE ? RC_SET_ASIDE : "");
    }
  });
  // In this order, so a save cut off part way can be pressed again. Marking work
  // Done (10) stamps SubmissionTS; later than the check, it reads as turned in again (36).
  const checked = w.row[LEDGER.LAST_EVAL];
  if (plan.reopens && checked && (sheetTimestampMs_(w.row[LEDGER.SUBMISSION_TS]) || 0) > (sheetTimestampMs_(checked) || 0)) {
    w.ledger.getRange(w.rowNumber, LEDGER.SUBMISSION_TS + 1).setValue(checked);
  }
  if (plan.status !== w.status) w.ledger.getRange(w.rowNumber, LEDGER.STATUS + 1).setValue(plan.status);
  if (plan.result !== w.result) {
    w.ledger.getRange(w.rowNumber, LEDGER.LAST_RESULT + 1, 1, 2).setValues([[plan.result, _rcFirstPassed_(w, plan.result, now)]]);
  }
  SpreadsheetApp.flush();
  Logger.log("[S94] A result was corrected: " + plan.moves.length + " evidence row(s)" +
    (plan.result !== w.result ? " and the result" : "") + (plan.stands ? "." : " (put back as the AI had it)."));

  // Saved. What follows is help: a failure is logged, never the save's.
  let decided = [];
  try {
    decided = _rcRefreshSuggestions_(ss, cfg, String(w.row[LEDGER.GOOGLE_ID]).trim(), plan.moves.map(function (m) { return m.e.comp; }), now);
  } catch (e) {
    Logger.log("[S94] Suggested ratings not recalculated; the weekly run will: " + e.message);
  }
  if (plan.result !== w.result) _rcDocHeader_(ss, w, plan.result);
  const editable = !plan.reopens || _rcGiveBackEditing_(w);
  return { success: true, corrected: plan.stands, note: _rcNote_(ss, w, plan, decided, editable) };
}

// Work marked Done can be view-only for its student (50). Back to editing, when
// that is all they have. False when it couldn't be done.
function _rcGiveBackEditing_(w) {
  try {
    const who = String(w.row[LEDGER.GOOGLE_ID]).trim(), file = DriveApp.getFileById(w.fileId);
    const has = function (users) { return users.some(function (u) { return String(u.getEmail() || "").toLowerCase() === who.toLowerCase(); }); };
    if (!has(file.getEditors()) && has(file.getViewers())) shareWorkWithStudent_(file, who); // 68
    return true;
  } catch (e) {
    Logger.log("[S94] Editing not given back on reopened work: " + e.message);
    return false;
  }
}

// FirstPassedAt after the change. A pass the teacher takes back is cleared
// only when it was this check's: an earlier check's pass stays, and the row
// reads "passed before".
function _rcFirstPassed_(w, result, now) {
  const had = w.row[LEDGER.FIRST_PASSED_AT], at = had ? sheetTimestampMs_(had) || 0 : 0;
  if (result === "PASSED") return had || (w.checkerResult === "PASSED" && w.evidence.checkedAt ? new Date(w.evidence.checkedAt) : now);
  return w.attempt <= 1 || (w.evidence.checkedAt && at >= w.evidence.checkedAt) ? "" : had;
}

// The student's suggested ratings for these competencies, by 30's rule over
// all the evidence that counts now. Returns the competencies already decided,
// which are left as the teacher set them. No row yet: the weekly run makes it.
function _rcRefreshSuggestions_(ss, cfg, studentEmail, comps, now) {
  const sheet = ss.getSheetByName(TABS.scrSuggestions);
  if (!comps.length || !sheet || sheet.getLastRow() < 2) return [];
  const pieces = _scrPieces_(scrRetryEvidence_(ss, cfg, studentEmail)); // 95
  const decided = [];
  sheet.getDataRange().getValues().forEach(function (r, i) {
    const comp = competencyIdText_(r[DASHBOARD_SCRS.COMPETENCY_ID]);
    if (!i || comps.indexOf(comp) === -1 || String(r[DASHBOARD_SCRS.STUDENT_EMAIL]).trim().toLowerCase() !== studentEmail.toLowerCase()) return;
    const status = String(r[DASHBOARD_SCRS.STATUS]).trim();
    if (status === "CONFIRMED" || status === "OVERRIDDEN") { decided.push(comp); return; }
    const n = countOutcomes_(pieces.get(_scrPairKey_(studentEmail, comp)) || new Map()), s = computeSuggestion_(n);
    sheet.getRange(i + 1, DASHBOARD_SCRS.SUGGESTED_RATING + 1, 1, 6).setValues([[s.suggestedRating === null ? "" : s.suggestedRating,
      n.metCount, n.notMetCount, n.partialCount, s.status, now]]);
  });
  SpreadsheetApp.flush();
  return decided;
}

// The feedback line in the doc's header (63), on the doc the feedback is on.
// Best effort, and the link to the feedback comment is kept.
function _rcDocHeader_(ss, w, result) {
  try {
    const type = workFileTypeOfUrl_(w.row[LEDGER.ADMIN_FILE_URL]);
    const snapshot = workFileHasSnapshot_(type) ? formSnapshotFor_(ss, w.fileId) : null;
    const docId = snapshot ? snapshot.snapshotDocId : type === "doc" ? w.fileId : "";
    if (!docId) return;
    const url = docFeedbackCommentUrl_(docId);
    const back = result === w.checkerResult;
    setDocFeedbackStatus_(docId, (back ? "" : "TEACHER_") + (result === "PASSED" ? "PASSED" : "REVISE"),
      { commentUrl: url, inComments: !!url || feedbackAsCommentFor_(w.configId, w.row[LEDGER.COURSE_NAME]), onSlides: /\/presentation\//.test(url) });
  } catch (e) {
    Logger.log("[S94] The doc's feedback line was not changed: " + e.message);
  }
}

function _rcNote_(ss, w, plan, decided, editable) {
  const parts = [plan.stands ? "Saved. The student's card says you changed the AI's result." : "Saved. The AI's result is back."];
  if (plan.reopens) parts.push("You had marked this work Done. That mark is off, so the student can submit again.");
  if (!editable) parts.push("Ask them to check that they can still edit it.");
  if (plan.status === "COMPLIANT" && w.status !== "COMPLIANT") parts.push("It's marked Done again.");
  const first = w.goals[0], opens = first && !first.also && plan.moves.some(function (m) { return first.rows.indexOf(m.e) !== -1 && m.to === "MET"; });
  let info = null;
  try { info = opens ? partOfConfigId_(_lpAssignmentOf_(ss)[w.configId]) : null; } catch (e) { Logger.log("[S94] Lesson parts not read: " + e.message); } // 68
  if (info && info.next) parts.push("If Part " + (info.n + 1) + " is still locked, it opens within about 15 minutes.");
  if (decided.length) {
    parts.push("You already decided the rating for " + decided.filter(function (c, i) { return decided.indexOf(c) === i; }).join(", ") +
      ", which this work counted toward. It stays as you set it; change it in 🎓 Competency ratings, Ratings you gave.");
  }
  return parts.join(" ");
}

// The panel's markup and script (94c_ResultCorrectionPanel.html), for 07's page.
function resultCorrectionPanelHtml_() {
  return renderPageTemplate_("94c_ResultCorrectionPanel", {});
}
