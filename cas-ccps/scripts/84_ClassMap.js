// =============================================================================
// FILE: 84_ClassMap.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The class map (D12, Thread A): per course, each student against each competency with evidence this school year, from CompetencyEvidence.
//
// Computed on request from the evidence, never stored: no new record about a
// student. Evidence counts as the SCR rule and the fragile three count it:
// one piece per student per assignment, at its best outcome; this school
// year only; DECA and work-based learning left out. A cell is
//   SHOWN      when at least half the student's pieces are MET,
//   PARTLY     when some piece is MET or PARTIALLY_MET but under half MET,
//   NOT_YET    when every piece is NOT_MET,
// with the counts beside it, so a cell resting on one piece reads as thin.
// No cell means no evidence, which is not a gap. The panel's markup and
// script are 84b_ClassMapPanel.html, placed by 07's buildDashboardHtml_.
//
// WHO CAN CALL: getClassMap checks _isAuthorizedTeacher_() first, and maps
// only this teacher's students this school year. Reads only; the log
// carries counts only.
// =============================================================================

const CLASS_MAP_RANK = { MET: 3, PARTIALLY_MET: 2, NOT_MET: 1 };

function getClassMap() {
  try {
    const cfg = getConfig_();
    if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    const out = classMap_(classMapRoster_(ss, cfg), scrRetryEvidence_(ss, cfg),
      getCompetencyTextMap_(ss.getSheetByName(TABS.competencyRegistry)), _currentSchoolYear_(new Date()));
    Logger.log("[S84] Class map: " + out.courses.map(function (c) {
      return c.course + " " + c.students.length + " students x " + c.competencies.length + " competencies";
    }).join("; "));
    return out;
  } catch (e) {
    Logger.log("[S84] getClassMap failed: " + e.message);
    return { success: false, error: "The class map could not be loaded. Try again in a minute." };
  }
}

// This teacher's students this school year: [{ email, name, course, period }],
// one per student and course, from the student's first row that is this
// teacher's and this year's. No practice account (52f). current: only students
// the warm-ups count (24): no ARCHIVED row, nobody unenrolled (52c).
function classMapRoster_(ss, cfg, current) {
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  const seen = {};
  const out = [];
  if (!sheet || sheet.getLastRow() < 2) return out;
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const year = _currentSchoolYear_();
  const unenrolled = current ? unenrolledSet_(ss) : {};
  sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (row) {
    const email = String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    if (!email || String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher || !_isCurrentSchoolYearRow_(row, year)) return;
    const code = ledgerRowCourseCode_(row);
    if (!code || seen[email + "|" + code] || isPracticeAccount_(email)) return;
    if (current && (String(row[LEDGER.STATUS] || "").trim() === "ARCHIVED" || isUnenrolled_(unenrolled, email, code))) return;
    seen[email + "|" + code] = true;
    out.push({ email: email, name: String(row[LEDGER.STUDENT_NAME] || "").trim() || email,
      course: code, period: String(row[LEDGER.PERIOD] || "").trim() });
  });
  return out;
}

// { success, courses: [{ course, competencies: [{ id, text }], students:
// [{ name, period, cells: { id: { state, met, partly, notMet } } }] }] }.
// roster: classMapRoster_'s rows; evidence: scrRetryEvidence_'s rows;
// texts: id → text; schoolYear: "2026-27" (a row with no date counts). Pure.
function classMap_(roster, evidence, texts, schoolYear) {
  const best = {}; // email → comp → assignment key → best outcome
  (evidence || []).forEach(function (e) {
    if (!e.comp || competencyOutsideLessons_(e.comp)) return;
    if (e.at !== "" && e.at != null && schoolYear && _schoolYearForDate_(e.at) !== schoolYear) return;
    const byComp = best[e.email] = best[e.email] || {};
    const pieces = byComp[e.comp] = byComp[e.comp] || {};
    if (!pieces[e.key] || CLASS_MAP_RANK[e.outcome] > CLASS_MAP_RANK[pieces[e.key]]) pieces[e.key] = e.outcome;
  });
  const byCourse = {};
  (roster || []).forEach(function (s) {
    const c = byCourse[s.course] = byCourse[s.course] || { course: s.course, comps: {}, students: [] };
    const cells = {};
    Object.keys(best[s.email] || {}).forEach(function (comp) {
      if (comp.split("-")[0] !== s.course) return;
      const n = { met: 0, partly: 0, notMet: 0 };
      Object.keys(best[s.email][comp]).forEach(function (k) {
        const o = best[s.email][comp][k];
        if (o === "MET") n.met++; else if (o === "PARTIALLY_MET") n.partly++; else n.notMet++;
      });
      const total = n.met + n.partly + n.notMet;
      n.state = n.met * 2 >= total ? "SHOWN" : (n.met + n.partly ? "PARTLY" : "NOT_YET");
      cells[comp] = n;
      c.comps[comp] = true;
    });
    c.students.push({ name: s.name, period: s.period, cells: cells });
  });
  const num = function (id) { return Number(String(id).split("-")[1]) || 0; };
  const courses = Object.keys(byCourse).sort().map(function (code) {
    const c = byCourse[code];
    return {
      course: code,
      competencies: Object.keys(c.comps).sort(function (a, b) { return num(a) - num(b); })
        .map(function (id) { return { id: id, text: (texts && texts[id]) || id }; }),
      students: c.students.sort(function (a, b) { return a.name.localeCompare(b.name); }),
    };
  });
  return { success: true, courses: courses };
}

// The panel's markup and script (84b_ClassMapPanel.html), for 07's page.
function classMapPanelHtml_() {
  return renderPageTemplate_("84b_ClassMapPanel", {});
}
