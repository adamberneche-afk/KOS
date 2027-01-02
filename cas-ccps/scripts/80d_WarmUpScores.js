// =============================================================================
// FILE: 80d_WarmUpScores.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: One student's warm-ups in one course with the score of each, and the teacher's change to a score.
//
// WHERE A SCORE LIVES: WarmUpRegistry's total is what counts toward the grade
// (80's tally); WarmUpQueue's is what the student's card shows (13). A change
// sets both. Points here are without extra credit, which stays on top.
// NOTHING WRITES OVER THE TEACHER: a changed warm-up's queue status is SCORED,
// which the nightly scoring (25) and the Flow 4 harvest (41) leave alone, a
// late answer included. Extra credit found later adds its point to the
// teacher's score (25's _recheckExtraCredit_). The AI's parts and feedback
// stay as they were, which is how 13 knows the points are the teacher's.
// THE LOG COMES FIRST: WarmUpScoreChanges gets its row before either score
// changes, with the AI's points and the status they had, so "Put back" always
// can. Stands is NO on a save that put the AI's score back.
// ONE NOTHING WILL SCORE is the teacher's to score too: the AI couldn't check
// it or its Doc couldn't be read (EVAL_ERROR), or it is still DELIVERED after
// the days the nightly run goes back (80's WARMUP_CATCHUP_DAYS).
//
// WHO CAN CALL: both public functions check _isAuthorizedTeacher_() first and
// act only on this teacher's warm-ups of this school year whose day has
// passed. The view is 80e_WarmUpScoresPanel.html, in 80b's panel.
// DATA BOUNDARY: the log holds the student's email, the warm-up's ID and
// numbers; the reason is from a fixed list. No typed text, no answer.
// =============================================================================

const WARMUP_SCORE_CHANGES_TAB = "WarmUpScoreChanges";
const WARMUP_SCORE_CHANGES_HEADERS = ["ChangedAt", "TeacherEmail", "StudentEmail", "QueueID", "LessonDate",
  "AIPoints", "AIStatus", "PointsFrom", "PointsTo", "Reason", "Stands"];
const WSC = { AT: 0, TEACHER: 1, STUDENT: 2, QUEUE_ID: 3, LESSON_DATE: 4, AI_POINTS: 5, AI_STATUS: 6, FROM: 7, TO: 8, REASON: 9, STANDS: 10 };
const WSC_REASONS = { MISSED: "The AI missed something in the answer", GENEROUS: "The AI gave credit the answer doesn't earn",
  NO_CHANCE: "The student had no chance to answer it", ANOTHER_WAY: "The student showed me another way", OTHER: "Another reason" };
const WSC_PUT_BACK = "PUT_BACK";
// The statuses with a score, or no chance of one: the rest are still to be
// scored, except one DELIVERED too long ago (_wscItem_).
const WSC_CHANGEABLE = { SCORED: true, INCOMPLETE: true, EVAL_ERROR: true };

/** Teacher: one student's warm-ups in one course this school year, newest first. ref: any one of their queue IDs (80's tally). */
function getWarmUpScores(ref) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const mine = _wscRegistry_(ss, cfg, new Date());
    const one = mine.filter(function (r) { return r.id && r.id === String(ref || "").trim(); })[0];
    if (!one) return { success: false, error: "This student has no warm-ups in your classes this year." };
    const all = mine.filter(function (r) { return r.email === one.email; });
    const courses = warmUpRowCourses_(all.map(function (r) { return r.row; })), course = courses[all.indexOf(one)];
    const theirs = all.filter(function (r, i) { return r.id && courses[i] === course; });
    const queue = _wscQueue_(ss, cfg, theirs.map(function (r) { return r.id; }));
    const text = readWarmUpTextBox_(ss), standing = _wscStanding_(ss);
    theirs.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : 0; });
    return { success: true, max: WUP_MAX, reasons: Object.keys(WSC_REASONS).map(function (k) { return { key: k, label: WSC_REASONS[k] }; }),
      warmUps: theirs.map(function (r) { return _wscView_(r, queue[r.id], text[r.id], standing[r.id]); }) };
  } catch (e) {
    Logger.log("[S80d] getWarmUpScores failed: " + e.message);
    return { success: false, error: "The warm-ups could not be read. Try again in a minute." };
  }
}

/**
 * Teacher: changes one warm-up's points. change: { was: the points the page
 * showed, to: 0 to 10, reason }. Changing to the AI's own points puts its
 * score back, and needs no reason; to is null when the AI never gave one.
 * Answers the warm-up as it is now, on a refusal too.
 */
function saveWarmUpScore(queueId, change) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const id = String(queueId || "").trim();
    const reg = _wscRegistry_(ss, cfg, new Date()).filter(function (r) { return id && r.id === id; })[0];
    if (!reg) return { success: false, error: "This warm-up is not in your classes." };
    const q = _wscQueue_(ss, cfg, [id])[id], text = readWarmUpTextBox_(ss)[id], stood = _wscStanding_(ss)[id];
    const now = _wscItem_(reg, q, stood);
    const problem = _wscProblem_(now, change || {});
    if (problem) return { success: false, error: problem, warmUp: _wscView_(reg, q, text, stood) };
    const to = _wscNum_(change.to);
    const logged = _wscSave_(ss, cfg, reg, q, now, to, to === now.ai.points ? WSC_PUT_BACK : change.reason);
    return { success: true, warmUp: _wscView_(reg, q, text, logged) };
  } catch (e) {
    Logger.log("[S80d] saveWarmUpScore failed: " + e.message);
    return { success: false, error: "It could not be saved in full. Go back to all students, open this one again, and check the score." };
  } finally {
    lock.releaseLock();
  }
}

// ── Reading ──────────────────────────────────────────────────────────────────

function _wscNum_(v) { return v === null || v === undefined || String(v).trim() === "" ? null : Number(v); }

// This teacher's WarmUpRegistry rows that count (80's rule: this school year,
// the day has passed): [{ id, email, day, term, old, row, rowNumber, sheet }].
// old: too long ago for the nightly run to score.
function _wscRegistry_(ss, cfg, now) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpRegistry), today = ymd_(now, "America/New_York");
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase(), rows = [];
  const year = _schoolYearOfTerm_(currentTerm_(now)) || _currentSchoolYear_(now);
  const termOf = warmUpTermOf_(), from = ymd_(new Date(now.getTime() - WARMUP_CATCHUP_DAYS * 86400000), "America/New_York");
  readWarmUpRegistryRows_(ss, cfg).forEach(function (row, i) {
    const email = String(row[WR_STUDENT_EMAIL] || "").trim().toLowerCase(), day = cellYmd_(row[WR_LESSON_DATE], "America/New_York");
    if (!email || !teacher || String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    if (!day || day >= today) return;
    const term = String(row[WR_TERM] || "").trim().toUpperCase() || termOf(day);
    if (term && _schoolYearOfTerm_(term) !== year) return;
    rows.push({ id: String(row[WR_QUEUE_ID] || "").trim(), email: email, day: day, term: term, old: day < from, row: row, rowNumber: i + 2, sheet: sheet });
  });
  return rows;
}

// The queue rows for these IDs: { id: { row, rowNumber, sheet } }.
// The two snapshot columns are left blank: they are long, and not needed here.
function _wscQueue_(ss, cfg, ids) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue), want = {}, at = [], rows = {};
  if (!sheet || sheet.getLastRow() < 2) return rows;
  ids.forEach(function (id) { want[id] = true; });
  sheet.getRange(2, WQ.QUEUE_ID + 1, sheet.getLastRow() - 1, 1).getValues().forEach(function (r, i) {
    if (want[String(r[0] || "").trim()]) at.push(i + 2);
  });
  if (!at.length) return rows;
  const first = at[0], blank = new Array(WQ.STATUS).fill("");
  const ofSheet = sheet.getRange(first, 1, at[at.length - 1] - first + 1, 1).getValues();
  const block = sheet.getRange(first, WQ.STATUS + 1, ofSheet.length, WQ.RESPONSE_TEXT - WQ.STATUS + 1).getValues();
  at.forEach(function (n) {
    rows[String(ofSheet[n - first][0]).trim()] = { row: blank.concat(block[n - first]), rowNumber: n, sheet: sheet };
  });
  return rows;
}

// { queue ID: its latest log row }, only where that change stands.
function _wscStanding_(ss) {
  const out = {}, sheet = ss.getSheetByName(WARMUP_SCORE_CHANGES_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, WARMUP_SCORE_CHANGES_HEADERS.length).getValues().forEach(function (r) {
    const id = String(r[WSC.QUEUE_ID]).trim();
    if (String(r[WSC.STANDS]).trim() === "YES") out[id] = r;
    else delete out[id];
  });
  return out;
}

// One warm-up as it stands: { status, points, extra, shown, ai: { points,
// status }, canChange, changed }. points is what counts (null: no score);
// shown is the queue's copy; ai is what the AI gave, and the status it left.
function _wscItem_(reg, q, stood) {
  const status = q ? String(q.row[WQ.STATUS] || "").trim() : "";
  const counts = warmUpRowScore_(reg.row[WR_TOTAL_SCORE], reg.row[WR_EXTRA_CREDIT]);
  const canChange = !!WSC_CHANGEABLE[status] || (status === "DELIVERED" && reg.old);
  let ai = { points: null, status: status };
  if (stood && status === "SCORED") {
    ai = { points: _wscNum_(stood[WSC.AI_POINTS]), status: String(stood[WSC.AI_STATUS]).trim() };
  } else if (status === "SCORED") {
    const parts = warmUpAiPoints_(q.row);
    ai.points = parts === null ? counts.points : parts;
  } else if (status === "INCOMPLETE") {
    ai.points = 0;
  }
  return { status: status, points: counts.points, extra: counts.extra, canChange: canChange,
    shown: canChange ? warmUpRowScore_(q.row[WQ.TOTAL_SCORE], q.row[WQ.EXTRA_CREDIT]).points : counts.points,
    ai: ai, changed: canChange && counts.points !== ai.points };
}

// The same, as the page gets it, with the question, the answer and the feedback.
function _wscView_(reg, q, text, stood) {
  const w = _wscItem_(reg, q, stood), row = q ? q.row : [], tb = text ? text.row : [];
  const at = new Date(reg.day + "T12:00:00"), aiScored = q && warmUpAiPoints_(row) !== null && w.ai.status === "SCORED";
  const docId = String(reg.row[WR_DOC_ID] || "").trim();
  const read = String(row[WQ.WORD_COUNT] === undefined ? "" : row[WQ.WORD_COUNT]).trim() !== ""; // 25 has read the answer
  return { id: reg.id, unread: !!docId && !read && w.canChange, day: Utilities.formatDate(at, Session.getScriptTimeZone(), "EEE, MMM d"), term: reg.term, status: w.status,
    points: w.points, extra: w.extra, shown: w.shown, canChange: w.canChange, changed: w.changed, aiPoints: w.ai.points, aiStatus: w.ai.status,
    parts: aiScored ? [Number(row[WQ.WORD_COUNT_SCORE]), Number(row[WQ.GRAMMAR_SCORE]), Number(row[WQ.ENGAGEMENT_SCORE])] : null,
    question: String(tb[WTB.WARMUP] || ""), answer: String(row[WQ.RESPONSE_TEXT] || tb[WTB.RESPONSE] || ""),
    feedback: String(row[WQ.FLOW4_FEEDBACK] || ""), docUrl: docId ? "https://docs.google.com/document/d/" + docId + "/edit" : "" };
}

// ── Saving ───────────────────────────────────────────────────────────────────

// What is wrong with a change, or "".
function _wscProblem_(now, change) {
  if (!now.canChange) return "The AI hasn't scored this warm-up yet. You can change the score once it has.";
  const to = _wscNum_(change.to);
  if (_wscNum_(change.was) !== now.points) return "This score changed while the page was open. It is up to date now: check it, then try again.";
  if (to !== now.ai.points && !(Number.isInteger(to) && to >= 0 && to <= WUP_MAX)) return "Choose a score from 0 to " + WUP_MAX + ".";
  // A save that stopped before the status was set (_wscSave_) is saved again.
  if (to === now.points && now.shown === now.points && (now.status === "SCORED" || to === now.ai.points)) return "That is already the score.";
  if (to !== now.ai.points && !Object.prototype.hasOwnProperty.call(WSC_REASONS, String(change.reason || ""))) return "Choose a reason.";
  return "";
}

// Logs the change, then sets both scores; reg.row and q.row follow, for the
// answer. Returns the log row when the change stands, or null when the AI's
// score is back.
function _wscSave_(ss, cfg, reg, q, now, to, reason) {
  // The rows again, by ID, right before writing: another project can delete rows.
  if (String(reg.sheet.getRange(reg.rowNumber, WR_QUEUE_ID + 1).getValue()).trim() !== reg.id) throw new Error("WarmUpRegistry moved");
  if (String(q.sheet.getRange(q.rowNumber, WQ.QUEUE_ID + 1).getValue()).trim() !== reg.id) throw new Error("WarmUpQueue moved");
  const back = reason === WSC_PUT_BACK;
  const blank = function (v) { return v === null ? "" : v; };
  const logRow = [new Date(), cfg.teacherEmail, reg.email, reg.id, reg.day, blank(now.ai.points), now.ai.status,
    blank(now.points), blank(to), reason, back ? "NO" : "YES"];
  ensureTab_(ss, WARMUP_SCORE_CHANGES_TAB, WARMUP_SCORE_CHANGES_HEADERS, { textColumns: [WSC.LESSON_DATE + 1] }).appendRow(logRow);
  SpreadsheetApp.flush();

  // Each total carries its own tab's extra-credit point.
  const set = function (at, col, v) { at.sheet.getRange(at.rowNumber, col + 1).setValue(v); at.row[col] = v; };
  const total = function (extraCredit) { return to === null ? "" : to + warmUpRowScore_("", extraCredit).extra; };
  set(reg, WR_TOTAL_SCORE, total(reg.row[WR_EXTRA_CREDIT]));
  set(q, WQ.TOTAL_SCORE, total(q.row[WQ.EXTRA_CREDIT]));
  set(q, WQ.STATUS, back ? now.ai.status : "SCORED");
  SpreadsheetApp.flush();
  Logger.log("[S80d] One warm-up score " + (back ? "put back as the AI had it." : "changed by the teacher."));
  return back ? null : logRow;
}
