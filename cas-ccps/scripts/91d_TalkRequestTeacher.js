// =============================================================================
// FILE: 91d_TalkRequestTeacher.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The teacher's "Talk to" list: students who asked to talk about their feedback (91), oldest first, and marking each one Talked with an outcome.
//
// A request is a sign-up for a face-to-face conversation in class (6.1, the
// operator, 2026-12-12), so the list is for glancing at during class: who,
// which period, which work and attempt, the reason they picked, and a button
// that opens the work. After the conversation the teacher marks it Talked
// with an outcome (the feedback stands, was wrong, or reteach) and, if
// wanted, a concern for their own follow-up. Nothing is sent and nothing is typed
// back to the student; their card says they talked. After "the feedback was
// wrong" the list offers Change the result (94b).
// WHO CAN CALL: both functions check _isAuthorizedTeacher_() first and act
// only on requests made to this teacher. The panel is 91e_TalkListPanel.html,
// placed by 07's buildDashboardHtml_.
// =============================================================================

/** Teacher: the open talk requests, oldest first. */
function getTalkList() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    return _talkList_(SpreadsheetApp.openById(cfg.ledgerSsId), cfg, new Date());
  } catch (e) {
    Logger.log("[S91] getTalkList failed: " + e.message);
    return { success: false, error: "The talk list could not be read." };
  }
}

/** Teacher: marks one request Talked. outcome: a TALK_OUTCOMES key; concern: true to flag it for follow-up. */
function markTalked(requestId, outcome, concern) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  if (!Object.prototype.hasOwnProperty.call(TALK_OUTCOMES, String(outcome || ""))) return { success: false, error: "Choose how the conversation came out." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Busy: try again in a moment." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
    const q = talkRequests_(ss).filter(function (x) { return x.id === String(requestId || "").trim() && x.teacher === teacher; })[0];
    if (!q) return { success: false, error: "That request wasn't found." };
    if (q.status !== TALK_OPEN) return Object.assign(_talkList_(ss, cfg, new Date()), { note: "That one was already marked." });
    ss.getSheetByName(TALK_REQUESTS_TAB).getRange(q.rowNumber, TK.STATUS + 1, 1, 4)
      .setValues([[TALK_TALKED, new Date(), outcome, concern === true ? "YES" : ""]]);
    Logger.log("[S91] A talk request was marked talked.");
    return _talkList_(ss, cfg, new Date());
  } catch (e) {
    Logger.log("[S91] markTalked failed: " + e.message);
    return { success: false, error: "It could not be saved. Try again." };
  } finally {
    lock.releaseLock();
  }
}

// { success, open: [...], talkedThisTerm, outcomes }: this teacher's open
// requests, oldest first, each with what the list shows.
function _talkList_(ss, cfg, now) {
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const term = currentTerm_(now);
  const requests = talkRequests_(ss).filter(function (q) { return q.teacher === teacher; });
  const open = requests.filter(function (q) { return q.status === TALK_OPEN; });
  const out = { success: true, open: [], cap: TALK_PER_TERM, outcomes: Object.keys(TALK_OUTCOMES).map(function (k) { return { key: k, label: TALK_OUTCOMES[k] }; }),
    talkedThisTerm: requests.filter(function (q) { return q.status === TALK_TALKED && q.term === term; }).length };
  if (!open.length) return out;
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const rows = {};
  (ledger && ledger.getLastRow() > 1 ? ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues() : [])
    .forEach(function (r) { rows[String(r[LEDGER.CONFIG_ID]).trim() + "|" + String(r[LEDGER.FILE_ID]).trim()] = r; });
  const lessons = _tdLessonContext_(ss); // 07
  const tz = Session.getScriptTimeZone();
  open.sort(function (a, b) { return (a.requestedAt instanceof Date ? a.requestedAt.getTime() : 0) - (b.requestedAt instanceof Date ? b.requestedAt.getTime() : 0); });
  open.forEach(function (q) {
    const r = rows[q.configId + "|" + q.fileId] || [];
    const l = lessons.lessons[lessons.assignmentOf[q.configId]];
    const used = talkStanding_(requests, q.email, term).used;
    const type = workFileTypeOfUrl_(r[LEDGER.ADMIN_FILE_URL]);
    out.open.push({ id: q.id, configId: q.configId, studentEmail: q.email, name: String(r[LEDGER.STUDENT_NAME] || "").trim() || q.email,
      period: String(r[LEDGER.PERIOD] || "").trim(), assignment: (l && l.name) || String(r[LEDGER.COURSE_NAME] || "").trim() || q.configId,
      attempt: q.attempt, reason: TALK_REASONS[q.reason] || q.reason,
      requestedAt: q.requestedAt instanceof Date ? Utilities.formatDate(q.requestedAt, tz, "EEE MMM d, h:mm a") : "",
      days: q.requestedAt instanceof Date ? Math.floor((now.getTime() - q.requestedAt.getTime()) / 86400000) : 0,
      workUrl: workFileUrl_(q.fileId, type) || "", workType: type, usedThisTerm: used });
  });
  return out;
}

// The panel's markup and script (91e_TalkListPanel.html), for 07's page.
function talkListPanelHtml_() {
  return renderPageTemplate_("91e_TalkListPanel", {});
}
