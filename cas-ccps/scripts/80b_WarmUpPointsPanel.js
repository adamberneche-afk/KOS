// =============================================================================
// FILE: 80b_WarmUpPointsPanel.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The Teacher Dashboard's "Warm-up points" panel: each student's points by term, from 80's tally.
//
// The panel's markup and client code are 80c_WarmUpPointsPanel.html, placed
// in the page by 07's buildDashboardHtml_ (warmUpPointsPanel); More ▾ opens
// it. One row per student and course this school year (80: a student in two
// courses has a total for each): their period from the Ledger, and per term the points earned out of the possible (80's
// rule), the warm-ups scored out of those delivered, extra credit, and the
// grade toward the term's goal, which the teacher sets here (80's
// WarmUpGoals tab, one row per change). A student's name opens their warm-ups
// one by one, where a score can be changed (80d, 80e). Above the table: the
// students with a warm-up the AI couldn't check, which only the teacher (or a
// new check) can give a score.
//
// WHO CAN CALL: getWarmUpPoints and setWarmUpGoal check
// _isAuthorizedTeacher_() first and answer { success: false, error: "Not
// authorized." } to anyone else. setWarmUpGoal writes only the teacher's own
// goal row; logs counts only: no student name or email.
// =============================================================================

function getWarmUpPoints() {
  try {
    const cfg = getConfig_();
    if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    return warmUpPointsPayload_(ss, cfg, new Date());
  } catch (e) {
    Logger.log("[S80b] getWarmUpPoints failed: " + e.message);
    return { success: false, error: "Warm-up points could not be loaded. Try again in a minute." };
  }
}

// { success, currentTerm, terms: [{ term, label }], students: [{ name, course,
// ref (80), courses, periods, offRoster, terms: { term: 80's
// warmUpTermSummary_ } }] }, by name: a student in two courses has an entry
// for each, and only then is course set. A student no longer on this year's
// Ledger, or in that course, keeps their points (offRoster).
function warmUpPointsPayload_(ss, cfg, now) {
  const current = currentTerm_(now);
  const year = _schoolYearOfTerm_(current) || _currentSchoolYear_(now);
  const tally = warmUpPointsTally_(readWarmUpRegistryRows_(ss, cfg), {
    today: ymd_(now, "America/New_York"), teacherEmail: cfg.teacherEmail, schoolYear: year, termOf: warmUpTermOf_(),
    notChecked: warmUpsNotChecked_(ss, cfg) });
  const roster = warmUpRoster_(ss, cfg);
  const goals = readWarmUpGoals_(ss);
  const terms = tally.terms.slice();
  if (current && terms.indexOf(current) < 0) terms.push(current);
  terms.sort();
  const goalOf = {};
  terms.forEach(function (t) { goalOf[t] = warmUpGoalFor_(goals, cfg.teacherEmail, t); });
  const students = tally.totals.map(function (st) {
    const r = roster[st.email] || { courses: [], periods: [], byCourse: {} }, here = r.byCourse[st.course];
    const one = st.split || (here && r.courses.length > 1); // this course alone, not all of theirs
    const out = { name: st.name, course: st.split ? st.course || "course not recorded" : "", ref: st.ref,
      courses: one ? (st.course ? [st.course] : []) : r.courses, periods: one ? here || [] : r.periods,
      offRoster: st.split ? !here : !r.courses.length, terms: {} };
    Object.keys(st.terms).forEach(function (t) { out.terms[t] = warmUpTermSummary_(st.terms[t], goalOf[t].goal); });
    return out;
  }).sort(function (a, b) { return a.name.localeCompare(b.name) || a.course.localeCompare(b.course); });
  Logger.log("[S80b] Warm-up points: " + students.length + " totals, " + terms.length + " terms.");
  return { success: true, currentTerm: current, max: WUP_MAX,
    terms: terms.map(function (t) {
      return { term: t, label: t ? termLabel_(t) : "No term", goal: goalOf[t].goal, goalSet: goalOf[t].set };
    }), students: students };
}

// Sets this teacher's goal for one term: a whole number of points, 1 to
// WUP_GOAL_MAX. Answers the panel's payload, so the table redraws with it.
function setWarmUpGoal(term, goal) {
  try {
    const cfg = getConfig_();
    if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
    const problem = warmUpGoalProblem_(term, goal);
    if (problem) return { success: false, error: problem };
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    ensureTab_(ss, WARMUP_GOALS_TAB, WUG_HEADERS)
      .appendRow([cfg.teacherEmail, String(term).trim().toUpperCase(), Number(goal), new Date()]);
    Logger.log("[S80b] Warm-up goal set for one term.");
    return warmUpPointsPayload_(ss, cfg, new Date());
  } catch (e) {
    Logger.log("[S80b] setWarmUpGoal failed: " + e.message);
    return { success: false, error: "The goal could not be saved. Try again in a minute." };
  }
}

// What's wrong with a goal as typed, or "".
function warmUpGoalProblem_(term, goal) {
  if (!/^\d{4}_MP\d$/i.test(String(term || "").trim())) return "Choose one marking period to set its goal.";
  const n = Number(goal);
  if (!(n >= 1 && n <= WUP_GOAL_MAX) || Math.round(n) !== n) return "The goal is a whole number of points, 1 to " + WUP_GOAL_MAX + ".";
  return "";
}

// The panel's markup and client code, and the one-student view's (80e), for 07's page.
function warmUpPointsPanelHtml_() {
  return renderPageTemplate_("80c_WarmUpPointsPanel", {}) + renderPageTemplate_("80e_WarmUpScoresPanel", {});
}
