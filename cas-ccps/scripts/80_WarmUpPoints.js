// =============================================================================
// FILE: 80_WarmUpPoints.js
// BOUND TO: cas-ccps:central-ledger, cas-ccps:teacher-dashboard,
//           cas-ccps:student-dashboard
// TRIGGERS: none.
//
// PURPOSE: Warm-up points by student and term, from WarmUpRegistry: the one tally behind the term report, the Teacher Dashboard and the Student Dashboard.
//
// THE RULE: every warm-up delivered to a student (its WarmUpRegistry row, 25's
// Job 1) is worth WUP_MAX points once its lesson day has passed; one not
// answered, or answered but not yet scored, counts 0 of its WUP_MAX. Earned is
// the score without extra credit; extra credit (+1, 25's recheck) is counted
// apart and is not part of the percentage. A row's term is the one recorded
// at delivery, or its lesson date's marking period when the row has none.
//
// THE GOAL: warm-ups are practice. Each teacher sets a term's goal (the
// Warm-up points panel, 80b; the WarmUpGoals tab): points earned count up to
// it as one formative grade, and extra credit is added on top, so a student
// need not answer every warm-up and banks extra credit past the goal. A term
// with no goal set keeps the teacher's latest earlier one, else
// WUP_DEFAULT_GOAL.
//
// WHO SEES WHAT: the teacher sees every student's points by term (80b's
// getWarmUpPoints). A student sees only their own total per term, earned
// plus extra credit (studentWarmUpPoints_, through 13's getMyWarmUpHistory);
// one warm-up's score shows only on its card, with its feedback.
//
// WarmUpRegistry's columns live here because every project that reads the tab
// loads this file. Logs counts only: no student name or email.
// =============================================================================

// ── WarmUpRegistry column indices (0-based) ──────────────────────────────────
const WR_WARMUP_ID     = 0;
const WR_QUEUE_ID      = 1;
const WR_LESSON_ID     = 2;
const WR_LESSON_DATE   = 3;
const WR_STUDENT_EMAIL = 4;
const WR_STUDENT_NAME  = 5;
const WR_TEACHER_EMAIL = 6;
const WR_DOC_ID        = 7;
const WR_DOC_URL       = 8;
const WR_GENERATED_AT  = 9;
const WR_TOTAL_SCORE   = 10;
const WR_EXTRA_CREDIT  = 11;
const WR_TERM          = 12;
// extra_credit_checked: self-healing (25's _ensureWarmUpRegistryExtraCreditColumn_);
// _recheckExtraCredit_()'s header says why it exists.
const WR_EXTRA_CREDIT_CHECKED = 13;
const WR_COL_COUNT     = 14;

const WUP_MAX = 10; // points a warm-up is worth, before extra credit

const WARMUP_GOALS_TAB = "WarmUpGoals";
const WUG_HEADERS = ["TeacherEmail", "Term", "Goal", "SetAt"];
const WUP_DEFAULT_GOAL = 100; // the operator's goal for 2026-27 MP2 (D27)
const WUP_GOAL_MAX = 10000;

// teacher email → { term: goal } from WarmUpGoals; {} when the tab is missing.
// A later row for the same teacher and term wins.
function readWarmUpGoals_(ss) {
  const sheet = ss.getSheetByName(WARMUP_GOALS_TAB);
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, WUG_HEADERS.length).getValues().forEach(function (r) {
    const teacher = String(r[0] || "").trim().toLowerCase();
    const term = String(r[1] || "").trim().toUpperCase();
    const goal = Number(r[2]);
    if (!teacher || !term || !(goal > 0)) return;
    (out[teacher] || (out[teacher] = {}))[term] = Math.round(goal);
  });
  return out;
}

// A teacher's goal for a term: that term's, else their latest earlier term's,
// else WUP_DEFAULT_GOAL. { goal, set } — set is false for the default or a
// goal carried from an earlier term.
function warmUpGoalFor_(goals, teacherEmail, term) {
  const mine = (goals || {})[String(teacherEmail || "").trim().toLowerCase()] || {};
  const t = String(term || "").trim().toUpperCase();
  if (t && mine[t]) return { goal: mine[t], set: true };
  const earlier = Object.keys(mine).filter(function (k) { return !t || k < t; }).sort();
  return { goal: earlier.length ? mine[earlier[earlier.length - 1]] : WUP_DEFAULT_GOAL, set: false };
}

// The formative grade: points earned up to the goal, then extra credit on top.
function warmUpGrade_(earned, extra, goal) {
  const toward = Math.min(earned, goal);
  return { goal: goal, toward: toward, grade: toward + extra };
}

// One warm-up's stored total and extra credit, as they count: { points, extra },
// points 0 to WUP_MAX without the extra credit, or null when it has no score.
// The same two cells are in WarmUpRegistry (what counts) and WarmUpQueue (what
// the student's card shows).
function warmUpRowScore_(total, extraCredit) {
  const extra = Number(extraCredit || 0) === 1 ? 1 : 0;
  const none = total === null || total === undefined || String(total).trim() === "" || isNaN(Number(total));
  return { points: none ? null : Math.max(0, Math.min(WUP_MAX, Number(total) - extra)), extra: extra };
}

// The points the AI gave one warm-up, from the parts it scored (a WarmUpQueue
// row), or null when it never finished scoring it. A change by the teacher
// (80d) leaves the parts alone, so other points than these are the teacher's.
function warmUpAiPoints_(queueRow) {
  const parts = [WQ.WORD_COUNT_SCORE, WQ.GRAMMAR_SCORE, WQ.ENGAGEMENT_SCORE].map(function (c) { return String(queueRow[c] === undefined ? "" : queueRow[c]).trim(); });
  if (parts.some(function (v) { return v === "" || isNaN(Number(v)); })) return null;
  return parts.reduce(function (sum, v) { return sum + Number(v); }, 0);
}

// The tally. rows: WarmUpRegistry values without the header. opts:
//   today:        "YYYY-MM-DD"; a warm-up counts once its lesson day is before it
//   teacherEmail: only this teacher's rows (optional)
//   studentEmail: only this student's rows (optional)
//   schoolYear:   only terms of this school year, "2026-27" (optional)
//   termOf:       "YYYY-MM-DD" → term, for a row with no term (optional)
// Returns { terms: [term, ...] sorted, students: { email: { name, ref, terms: {
//   term: { delivered, scored, earned, extra } } } } }. ref is one of their
// warm-ups' queue IDs, which 80d opens their list by, so no email is sent.
function warmUpPointsTally_(rows, opts) {
  const o = opts || {};
  const teacher = String(o.teacherEmail || "").trim().toLowerCase();
  const only = String(o.studentEmail || "").trim().toLowerCase();
  const termSeen = {};
  const students = {};
  (rows || []).forEach(function (row) {
    const email = String(row[WR_STUDENT_EMAIL] || "").trim().toLowerCase();
    if (!email || (only && email !== only)) return;
    if (teacher && String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    const day = cellYmd_(row[WR_LESSON_DATE], "America/New_York");
    if (day && o.today && day >= o.today) return;
    const term = String(row[WR_TERM] || "").trim().toUpperCase() || (day && o.termOf ? String(o.termOf(day) || "") : "");
    if (o.schoolYear && term && _schoolYearOfTerm_(term) !== o.schoolYear) return;
    const s = students[email] || (students[email] = { name: String(row[WR_STUDENT_NAME] || "").trim() || email,
      ref: "", terms: {} });
    s.ref = s.ref || String(row[WR_QUEUE_ID] || "").trim();
    const t = s.terms[term] || (s.terms[term] = { delivered: 0, scored: 0, earned: 0, extra: 0 });
    termSeen[term] = true;
    t.delivered++;
    const score = warmUpRowScore_(row[WR_TOTAL_SCORE], row[WR_EXTRA_CREDIT]);
    if (score.points === null) return;
    t.scored++;
    t.extra += score.extra;
    t.earned += score.points;
  });
  return { terms: Object.keys(termSeen).sort(), students: students };
}

// A lesson date's marking period, the way currentTerm_ (00) reads it, each
// date looked up once.
function warmUpTermOf_() {
  const seen = {};
  return function (ymd) {
    if (!(ymd in seen)) seen[ymd] = currentTerm_(new Date(ymd + "T12:00:00"));
    return seen[ymd];
  };
}

// WarmUpRegistry's rows, without the header; [] when the tab is missing.
function readWarmUpRegistryRows_(ss, cfg) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpRegistry);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(WR_COL_COUNT, sheet.getLastColumn())).getValues();
}

// One term's points, out of the possible, and its grade toward the goal.
// tt: a tally's term entry.
function warmUpTermSummary_(tt, goal) {
  const possible = tt.delivered * WUP_MAX;
  const g = warmUpGrade_(tt.earned, tt.extra, goal);
  return { delivered: tt.delivered, scored: tt.scored, earned: tt.earned, extra: tt.extra, possible: possible,
    percent: possible ? Math.round(100 * tt.earned / possible) : null, goal: g.goal, toward: g.toward, grade: g.grade };
}

// The signed-in student's own points this school year: one entry per term,
// the current one first, each the grade (points up to each teacher's goal,
// plus extra credit) and the goal. Read through 13's getMyWarmUpHistory,
// whose caller is the student.
function studentWarmUpPoints_(ss, cfg, email, now) {
  const when = now || new Date();
  const current = currentTerm_(when);
  const rows = readWarmUpRegistryRows_(ss, cfg);
  const me = String(email || "").trim().toLowerCase();
  const byTeacher = {}; // each teacher's goal applies to their own warm-ups
  rows.forEach(function (r) {
    if (String(r[WR_STUDENT_EMAIL] || "").trim().toLowerCase() !== me) return;
    const t = String(r[WR_TEACHER_EMAIL] || "").trim().toLowerCase();
    (byTeacher[t] || (byTeacher[t] = [])).push(r);
  });
  const goals = readWarmUpGoals_(ss);
  const byTerm = {};
  Object.keys(byTeacher).forEach(function (teacher) {
    const tally = warmUpPointsTally_(byTeacher[teacher], { today: ymd_(when, "America/New_York"), studentEmail: me,
      schoolYear: _schoolYearOfTerm_(current) || _currentSchoolYear_(when), termOf: warmUpTermOf_() });
    const mine = tally.students[me];
    Object.keys(mine ? mine.terms : {}).forEach(function (t) {
      if (!t) return;
      const g = warmUpGrade_(mine.terms[t].earned, mine.terms[t].extra, warmUpGoalFor_(goals, teacher, t).goal);
      const b = byTerm[t] || (byTerm[t] = { points: 0, goal: 0 });
      b.points += g.grade;
      b.goal += g.goal;
    });
  });
  const terms = Object.keys(byTerm);
  if (current && terms.indexOf(current) < 0) terms.push(current);
  terms.sort().reverse();
  if (current) terms.sort(function (a, b) { return (b === current) - (a === current); });
  return terms.map(function (t) {
    const b = byTerm[t];
    return { term: t, label: termLabel_(t), current: t === current, points: b ? b.points : 0, goal: b ? b.goal : null };
  });
}
