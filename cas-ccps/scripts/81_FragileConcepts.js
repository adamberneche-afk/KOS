// =============================================================================
// FILE: 81_FragileConcepts.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The Teacher Dashboard's "fragile three": per course, the three competencies the class has met least, this school year.
//
// The card's markup and client code are 81_FragileConceptsCard.html, placed
// in the page by 07's buildDashboardHtml_ (fragileCard), which loads it once
// the page is up.
//
// THE RULE (the Teacher Dashboard audit, 1A; the operator, 2026-11-28: three
// pieces of evidence). Evidence is CompetencyEvidence, counted as the SCR rule
// counts it: one piece per student per assignment, at its best outcome. A
// competency is shown only once it has FRAGILE_MIN_EVIDENCE pieces this
// school year, so one early result can't put it on the card. Among those,
// the least met come first (the share of pieces MET), then the most NOT_MET,
// then the most pieces; a competency every piece of which is MET is never
// fragile. The competencies no lesson measures (DECA, work-based learning)
// are left out, and so is a practice account's work (52f).
//
// WHO CAN CALL: getFragileConcepts checks _isAuthorizedTeacher_() first and
// answers { success: false, error: "Not authorized." } to anyone else. Reads
// only. The card shows counts, never a student; the log carries counts only.
// =============================================================================

const FRAGILE_MIN_EVIDENCE = 3; // the operator, 2026-11-28
const FRAGILE_SHOWN = 3;
const FRAGILE_OUTCOME_RANK = { MET: 3, PARTIALLY_MET: 2, NOT_MET: 1 };

function getFragileConcepts() {
  try {
    const cfg = getConfig_();
    if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const now = new Date();
    const out = fragileConcepts_(scrRetryEvidence_(ss, cfg).filter(function (e) { return !isPracticeAccount_(e.email); }),
      getCompetencyTextMap_(ss.getSheetByName(TABS.competencyRegistry)), _currentSchoolYear_(now));
    Logger.log("[S81] Fragile concepts: " + out.courses.map(function (c) {
      return c.course + " " + c.concepts.length + " shown, " + c.tooFew + " with too little evidence";
    }).join("; "));
    return out;
  } catch (e) {
    Logger.log("[S81] getFragileConcepts failed: " + e.message);
    return { success: false, error: "The fragile concepts could not be loaded. Try again in a minute." };
  }
}

// { success, minEvidence, courses: [{ course, concepts: [{ id, text, pieces,
// met, partly, notMet, students }], tooFew }] }. evidence: scrRetryEvidence_'s
// rows; texts: competency id → text; schoolYear: "2026-27" (a row with no
// date counts). Pure.
function fragileConcepts_(evidence, texts, schoolYear) {
  const best = {}; // comp → "email|key" → best outcome
  (evidence || []).forEach(function (e) {
    if (!e.comp || competencyOutsideLessons_(e.comp)) return;
    if (e.at !== "" && e.at != null && schoolYear && _schoolYearForDate_(e.at) !== schoolYear) return;
    const pieces = best[e.comp] = best[e.comp] || {};
    const k = e.email + "|" + e.key;
    if (!pieces[k] || FRAGILE_OUTCOME_RANK[e.outcome] > FRAGILE_OUTCOME_RANK[pieces[k]]) pieces[k] = e.outcome;
  });
  const byCourse = {};
  Object.keys(best).forEach(function (comp) {
    const course = comp.split("-")[0];
    const c = byCourse[course] = byCourse[course] || { course: course, all: [], tooFew: 0 };
    const keys = Object.keys(best[comp]);
    if (keys.length < FRAGILE_MIN_EVIDENCE) { c.tooFew++; return; }
    const n = { MET: 0, PARTIALLY_MET: 0, NOT_MET: 0 };
    const students = {};
    keys.forEach(function (k) { n[best[comp][k]]++; students[k.split("|")[0]] = true; });
    if (n.MET === keys.length) return;
    c.all.push({ id: comp, text: (texts && texts[comp]) || comp, pieces: keys.length,
      met: n.MET, partly: n.PARTIALLY_MET, notMet: n.NOT_MET, students: Object.keys(students).length });
  });
  const courses = Object.keys(byCourse).sort().map(function (code) {
    const c = byCourse[code];
    c.all.sort(function (a, b) {
      return (a.met / a.pieces - b.met / b.pieces) || (b.notMet - a.notMet) || (b.pieces - a.pieces) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return { course: code, concepts: c.all.slice(0, FRAGILE_SHOWN), tooFew: c.tooFew };
  });
  return { success: true, minEvidence: FRAGILE_MIN_EVIDENCE, courses: courses };
}

// The card's markup and script (81_FragileConceptsCard.html), for 07's page.
function fragileCardHtml_() {
  return renderPageTemplate_("81_FragileConceptsCard", {});
}
