// =============================================================================
// FILE: 95_CompetencyRatings.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: 🎓 Competency ratings: the work behind each suggested rating, the teacher's decision on it, and changing or taking back one they made.
//
// A SUGGESTION is a SCRSuggestions row, made weekly by 30 (another project).
// Here it is worked out again from today's evidence by the same rule (00's
// computeSuggestion_), so the pieces of work a card lists are the ones its
// suggestion counts. The page sends back the rating it showed, and a decision
// is refused when the suggestion or the rating has changed since.
//
// A DECISION is a SCRDecisionLog row, never changed or deleted:
//   CONFIRMED   the suggestion, as shown
//   OVERRIDDEN  the teacher's own rating (1 and 5 are never suggested)
//   CHANGED     a new rating in place of one they gave, with a reason from a
//               fixed list
//   WITHDRAWN   no rating: they took it back, and it waits to be rated again
// The newest one counts (00's latestScrDecisions_). It is logged first, then
// the SCRSuggestions row is set to match, in one write.
//
// WHO CAN CALL: the four public functions check _isAuthorizedTeacher_()
// first. A first decision is for a student on this teacher's roster this
// year, on evidence from their own assignments (access policy, rule 3); a
// change is only for a rating they gave. The panel is
// 95b_CompetencyRatingsPanel.html, placed by 07's buildDashboardHtml_.
//
// DASHBOARD_SCRS is 30's SCRS map again: 30 isn't in this project, and
// SCRSuggestions stays out of 00 (its SCRDL note). A test holds them equal.
// =============================================================================

const DASHBOARD_SCRS = {
  STUDENT_EMAIL: 0,
  COMPETENCY_ID: 1,
  SUGGESTED_RATING: 2,
  MET_COUNT: 3,
  NOT_MET_COUNT: 4,
  PARTIAL_COUNT: 5,
  STATUS: 6,
  LAST_COMPUTED_AT: 7,
  CONFIRMED_RATING: 8,
  CONFIRMED_AT: 9,
  CONFIRMED_BY: 10,
};
const SCR_DECIDED = { CONFIRMED: true, OVERRIDDEN: true };
const SCR_CHANGE_REASONS = { LOOKED_AGAIN: "I looked at the work again", NEWER_WORK: "Newer work shows it", MISTAKE: "I picked the wrong one" };
const SCR_GIVEN_LIMIT = 50; // "Ratings you gave", with no student picked

/** Teacher: the ratings waiting on them, each with the work behind it, and the re-ratings ready (D15). */
function getScrReviewQueue() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const roster = _scrRoster_(cfg), texts = getCompetencyTextMap_(ss.getSheetByName(cfg.tabs.competencyRegistry));
  const pairs = _scrPairs_(ss).filter(function (p) { return !SCR_DECIDED[p.status]; });
  if (!pairs.length) return { success: true, suggestions: [], works: [], retries: _scrReadyRetries_(cfg, ss) };
  const ownership = _scrOwnership_(cfg, cfg.teacherEmail); // 00d
  const pieces = _scrPieces_(scrRetryEvidence_(ss, cfg)), works = _scrWorks_(ss, cfg);
  const out = pairs.filter(function (p) {
    return (p.status === "SUGGESTED" || p.status === "INSUFFICIENT_EVIDENCE") && _scrIsMine_(ownership, roster.emails, p.email, p.comp);
  }).map(function (p) {
    const mine = pieces.get(_scrPairKey_(p.email, p.comp));
    return Object.assign({ studentName: roster.names[p.email.toLowerCase()] || p.email, competencyText: texts[p.comp] || "(text not found in registry)",
      work: works.of(mine) }, _scrItem_(p, _scrFresh_(p, mine)));
  }).sort(_scrByName_);
  return { success: true, suggestions: out, works: works.list, retries: _scrReadyRetries_(cfg, ss) };
}

/** Teacher: the ratings they gave, newest first: one student's, or the newest SCR_GIVEN_LIMIT. */
function getRatingsGiven(studentEmail) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const only = String(studentEmail || "").trim().toLowerCase();
    const roster = _scrRoster_(cfg), given = _scrPairs_(ss).filter(function (p) { return _scrGaveIt_(cfg, roster, p); });
    const students = {};
    given.forEach(function (p) { students[p.email.toLowerCase()] = roster.names[p.email.toLowerCase()] || p.email; });
    if (roster.names[only]) students[only] = roster.names[only]; // the one asked for, rated or not
    const wanted = given.filter(function (p) { return !only || p.email.toLowerCase() === only; })
      .sort(function (a, b) { return (sheetTimestampMs_(b.row[DASHBOARD_SCRS.CONFIRMED_AT]) || 0) - (sheetTimestampMs_(a.row[DASHBOARD_SCRS.CONFIRMED_AT]) || 0); });
    const shown = only ? wanted : wanted.slice(0, SCR_GIVEN_LIMIT);
    const texts = getCompetencyTextMap_(ss.getSheetByName(cfg.tabs.competencyRegistry));
    const pieces = _scrPieces_(scrRetryEvidence_(ss, cfg, only)), works = _scrWorks_(ss, cfg);
    return { success: true, total: wanted.length, reasons: Object.keys(SCR_CHANGE_REASONS).map(function (k) { return { key: k, label: SCR_CHANGE_REASONS[k] }; }),
      students: Object.keys(students).map(function (e) { return { email: e, name: students[e] }; }).sort(function (a, b) { return a.name.localeCompare(b.name); }),
      ratings: shown.map(function (p) {
        const at = p.row[DASHBOARD_SCRS.CONFIRMED_AT];
        return { studentEmail: p.email, studentName: students[p.email.toLowerCase()], competencyId: p.comp, competencyText: texts[p.comp] || "",
          rating: Number(p.row[DASHBOARD_SCRS.CONFIRMED_RATING]), suggestedRating: _scrNum_(p.row[DASHBOARD_SCRS.SUGGESTED_RATING]),
          decidedAt: at ? formatDate_(at) : "", outside: !!competencyOutsideLessons_(p.comp), work: works.of(pieces.get(_scrPairKey_(p.email, p.comp))) };
      }), works: works.list };
  } catch (e) {
    Logger.log("[S95] getRatingsGiven failed: " + e.message);
    return { success: false, error: "Your ratings could not be read. Try again." };
  }
}

/** Teacher: confirms the suggestion the page showed. */
function teacherConfirmScrRating(studentEmail, competencyId, shownRating) {
  return _scrDecide_(studentEmail, competencyId, { type: "CONFIRMED", shown: shownRating });
}

/** Teacher: gives a rating of their own, 1 to 5. */
function teacherOverrideScrRating(studentEmail, competencyId, rating) {
  return _scrDecide_(studentEmail, competencyId, { type: "OVERRIDDEN", rating: rating });
}

/** Teacher: changes a rating they gave to another, with a reason, or takes it back (toRating null). */
function teacherChangeScrRating(studentEmail, competencyId, fromRating, toRating, reason) {
  const back = toRating === null || toRating === undefined || toRating === "";
  return _scrDecide_(studentEmail, competencyId, { type: back ? "WITHDRAWN" : "CHANGED", rating: toRating, shown: fromRating, reason: String(reason || "") });
}

// ── Reading ──────────────────────────────────────────────────────────────────

function _scrNum_(v) { return v === "" || v === null || v === undefined ? null : Number(v); }

function _scrRoster_(cfg) {
  const out = { emails: new Set(), names: {} };
  _getRosterForEmail_(cfg, cfg.teacherEmail).forEach(function (s) {
    out.emails.add(s.email.toLowerCase());
    out.names[s.email.toLowerCase()] = s.name;
  });
  return out;
}

function _scrByName_(a, b) {
  return a.studentName.localeCompare(b.studentName) || a.competencyId.localeCompare(b.competencyId);
}

// SCRSuggestions, one entry per student and competency: { email, comp, status,
// row, rowNumber }. Sheets keeps "8175-5" written into a plain cell as a date,
// so the ID is read back as text (32), and a pair can have a second row the
// weekly run added when it didn't recognize the first. A decided row wins,
// then the last.
function _scrPairs_(ss) {
  const sheet = ss.getSheetByName(TABS.scrSuggestions);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const byKey = new Map();
  sheet.getDataRange().getValues().forEach(function (row, i) {
    const email = String(row[DASHBOARD_SCRS.STUDENT_EMAIL] || "").trim(), comp = competencyIdText_(row[DASHBOARD_SCRS.COMPETENCY_ID]);
    if (!i || !email || !comp) return;
    const key = _scrPairKey_(email, comp), prior = byKey.get(key);
    const p = { email: email, comp: comp, status: String(row[DASHBOARD_SCRS.STATUS]).trim(), row: row, rowNumber: i + 1 };
    if (!prior || !SCR_DECIDED[prior.status] || SCR_DECIDED[p.status]) byKey.set(key, p);
  });
  return Array.from(byKey.values());
}

function _scrPair_(ss, key) {
  return _scrPairs_(ss).filter(function (p) { return _scrPairKey_(p.email, p.comp) === key; })[0];
}

function _scrGaveIt_(cfg, roster, p) {
  return !!SCR_DECIDED[p.status] && roster.emails.has(p.email.toLowerCase()) &&
    String(p.row[DASHBOARD_SCRS.CONFIRMED_BY] || "").trim().toLowerCase() === String(cfg.teacherEmail || "").trim().toLowerCase();
}

// The pieces of evidence behind each pair, each assignment once at its best
// outcome, as the rule counts them: Map(pairKey -> Map(assignmentKey ->
// outcome)), from scrRetryEvidence_ rows (00).
function _scrPieces_(evidence) {
  const out = new Map();
  evidence.forEach(function (e) {
    const key = _scrPairKey_(e.email, competencyIdText_(e.comp));
    if (!out.has(key)) out.set(key, new Map());
    keepBestOutcome_(out.get(key), e.key, e.outcome);
  });
  return out;
}

// What the evidence suggests now: { rating (null: too little), metCount,
// notMetCount, partialCount, status }. A pair with no evidence on file (none
// to trace, or archived) keeps what its row says.
function _scrFresh_(p, pieces) {
  if (pieces && pieces.size) {
    const n = countOutcomes_(pieces), s = computeSuggestion_(n);
    return Object.assign({ rating: s.suggestedRating, status: s.status }, n);
  }
  const r = p.row, rating = _scrNum_(r[DASHBOARD_SCRS.SUGGESTED_RATING]);
  return { rating: rating, status: rating === null ? "INSUFFICIENT_EVIDENCE" : "SUGGESTED", metCount: Number(r[DASHBOARD_SCRS.MET_COUNT]) || 0,
    notMetCount: Number(r[DASHBOARD_SCRS.NOT_MET_COUNT]) || 0, partialCount: Number(r[DASHBOARD_SCRS.PARTIAL_COUNT]) || 0 };
}

function _scrItem_(p, fresh) {
  return { studentEmail: p.email, competencyId: p.comp, suggestedRating: fresh.rating, metCount: fresh.metCount,
    notMetCount: fresh.notMetCount, partialCount: fresh.partialCount, status: fresh.status };
}

// The work each piece came from. of(pieces) gives [[index in list, outcome]],
// so a doc counted toward four competencies is sent once; list holds { name,
// url, type, changed }. Work in another teacher's class is named only that.
function _scrWorks_(ss, cfg) {
  const list = [], index = {}, rows = {};
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const ledger = ss.getSheetByName(cfg.tabs.ledger), lessons = _tdLessonContext_(ss), corrections = standingCorrections_(ss); // 07, 94
  (ledger && ledger.getLastRow() > 1 ? ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER_COL_COUNT).getValues() : []).forEach(function (r) {
    const type = workFileTypeOfUrl_(r[LEDGER.ADMIN_FILE_URL]), fileId = String(r[LEDGER.FILE_ID]).trim(), id = String(r[LEDGER.CONFIG_ID]).trim();
    const work = String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher ? { name: "Work in another teacher’s class", url: "", type: "", changed: false }
      : { name: _scrWorkName_(lessons, id, r), url: workFileUrl_(fileId, type) || "", type: type, changed: isCorrectedRow_(corrections, r) };
    if (id) rows["config:" + id] = work;
    if (fileId) rows["file:" + fileId] = work;
  });
  return { list: list, of: function (pieces) {
    const out = [];
    (pieces || new Map()).forEach(function (outcome, key) {
      if (index[key] === undefined) index[key] = list.push(rows[key] || { name: "Earlier work", url: "", type: "", changed: false }) - 1;
      out.push([index[key], outcome]);
    });
    return out;
  } };
}

// "The Sales Contest, Part 2": the lesson's name in 📅 Lessons, else the
// lesson data's, else the class.
function _scrWorkName_(lessons, configId, row) {
  const assignment = lessons.assignmentOf[configId], part = partOfConfigId_(assignment); // 68
  const lesson = lessons.lessons[part ? part.lessonConfigId : assignment];
  return (lesson ? lesson.name : part ? String(part.part.a.unitName).split(" — Part ")[0] : assignment || String(row[LEDGER.COURSE_NAME] || "").trim() || "An assignment") +
    (part ? ", Part " + part.n : "");
}

// Re-ratings ready to confirm (the SCR retry, D15): eligible, and the
// evidence gives a better rating. Fails alone; the queue still shows.
function _scrReadyRetries_(cfg, ss) {
  try {
    return _tdRetryRows_(cfg, ss).filter(function (r) { return r.eligible && r.improved; }); // 07
  } catch (e) {
    Logger.log("[S95] Re-ratings not read: " + e.message);
    return [];
  }
}

// ── Deciding ─────────────────────────────────────────────────────────────────

// One decision, under the script lock. want: { type, rating, shown, reason }.
// Returns { success, finalRating, decisionType }, and for one taken back
// `item`, the pair as the list shows it again (null for a competency no
// lesson measures, which is rated on the student's page).
function _scrDecide_(studentEmail, competencyId, want) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: false, error: "Another rating is being saved. Try again in a moment." };
  try {
    return _scrDecideLocked_(cfg, String(studentEmail || "").trim(), String(competencyId || "").trim(), want);
  } catch (e) {
    Logger.log("[S95] A rating was not saved: " + e.message);
    return { success: false, error: "It could not be saved. Close this, open Competency ratings again and check the rating." };
  } finally {
    lock.releaseLock();
  }
}

function _scrDecideLocked_(cfg, email, comp, want) {
  const refuse = function (error) { return { success: false, error: error }; };
  const roster = _scrRoster_(cfg), first = want.type === "CONFIRMED" || want.type === "OVERRIDDEN";
  if (!roster.emails.has(email.toLowerCase())) return refuse("This student is not on your roster.");
  // Rule 3: only the teacher whose assignments produced this competency's
  // evidence rates it, not every teacher who has the student.
  if (first && !_scrIsMine_(_scrOwnership_(cfg, cfg.teacherEmail), roster.emails, email, comp)) {
    return refuse("This competency's evidence comes from another teacher's assignments.");
  }
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(TABS.scrSuggestions), log = ss.getSheetByName(TABS.scrDecisionLog);
  if (!sheet || !log) return refuse("SCRSuggestions or SCRDecisionLog tab not found.");
  const key = _scrPairKey_(email, comp), p = _scrPair_(ss, key);
  if (!p) return refuse("No suggestion row found for this student and " + comp + ".");
  const was = _scrNum_(p.row[DASHBOARD_SCRS.CONFIRMED_RATING]), rating = Number(want.rating);

  if (first && SCR_DECIDED[p.status]) return refuse("This competency has already been decided (" + p.status + "). You can change it in Ratings you gave.");
  if (!first && !_scrGaveIt_(cfg, roster, p)) return refuse("You have no rating on file for this student and competency.");
  if (!first && was !== _scrNum_(want.shown)) return refuse("This rating changed since you opened it. Close this and open it again.");
  if ((want.type === "OVERRIDDEN" || want.type === "CHANGED") && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    return refuse("Rating must be an integer from 1 to 5.");
  }
  if (want.type === "CHANGED" && rating === was) return refuse("That is the rating it has now.");
  if (want.type === "CHANGED" && !Object.prototype.hasOwnProperty.call(SCR_CHANGE_REASONS, want.reason)) return refuse("Choose a reason.");
  const fresh = _scrFresh_(p, _scrPieces_(scrRetryEvidence_(ss, cfg, email)).get(key));
  if (want.type === "CONFIRMED") {
    if (fresh.rating === null) return refuse("There is no suggestion to confirm: too little evidence. Enter a rating of your own instead.");
    if (fresh.rating !== _scrNum_(want.shown)) return refuse("The suggestion is now SCR " + fresh.rating + ": the evidence changed since you opened this. Close this and open it again.");
  }

  const now = new Date(), back = want.type === "WITHDRAWN";
  const final = back ? "" : want.type === "CONFIRMED" ? fresh.rating : rating;
  _scrLogDecision_(log, [_generateScrDecisionId_(), p.email, comp, fresh.rating === null ? "" : fresh.rating, final, want.type, now, cfg.teacherEmail,
    "MET:" + fresh.metCount + " NOT_MET:" + fresh.notMetCount + " PARTIALLY_MET:" + fresh.partialCount +
      (first ? "" : " (previous rating: " + was + (back ? ")" : "; reason: " + want.reason + ")")), ""]);
  // The row again, right before writing: another project writes this tab too.
  const row = _scrPair_(ss, key);
  if (!row) throw new Error("logged, but its SCRSuggestions row is gone");
  // One taken back waits to be rated again. A competency no lesson measures
  // has no evidence to wait on: blank, so only the student's page lists it.
  const outside = !!competencyOutsideLessons_(comp);
  const status = back ? (outside ? "" : fresh.status) : first ? want.type : final === fresh.rating ? "CONFIRMED" : "OVERRIDDEN";
  sheet.getRange(row.rowNumber, DASHBOARD_SCRS.SUGGESTED_RATING + 1, 1, 9).setValues([[fresh.rating === null ? "" : fresh.rating,
    fresh.metCount, fresh.notMetCount, fresh.partialCount, status, now, final, back ? "" : now, back ? "" : cfg.teacherEmail]]);
  SpreadsheetApp.flush();
  Logger.log("[S95] A competency rating was saved: " + want.type + ".");
  const out = { success: true, finalRating: back ? null : final, decisionType: want.type };
  return back ? Object.assign(out, { item: outside ? null : _scrItem_(p, fresh) }) : out;
}

// Appends one decision, then writes its competency ID again as text: in a
// plain cell Sheets keeps "8175-5" as May of the year 8175 (32).
function _scrLogDecision_(log, row) {
  log.appendRow(row);
  log.getRange(log.getLastRow(), SCRDL.COMPETENCY_ID + 1).setNumberFormat("@").setValue(row[SCRDL.COMPETENCY_ID]);
  SpreadsheetApp.flush();
}

// "SCD-" + yyyyMMdd + "-" + four hex characters.
function _generateScrDecisionId_() {
  return "SCD-" + localYmd_(new Date()).replace(/-/g, "") + "-" + Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

// The panel's markup and script (95b_CompetencyRatingsPanel.html), for 07's page.
function competencyRatingsPanelHtml_() {
  return renderPageTemplate_("95b_CompetencyRatingsPanel", {});
}
