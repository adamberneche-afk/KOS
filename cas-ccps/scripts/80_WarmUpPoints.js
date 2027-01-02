// =============================================================================
// FILE: 80_WarmUpPoints.js
// BOUND TO: cas-ccps:central-ledger, cas-ccps:teacher-dashboard,
//           cas-ccps:student-dashboard
// TRIGGERS: none.
//
// PURPOSE: Warm-up points by student, course and term, from WarmUpRegistry: the one tally behind the term report, the Teacher Dashboard and the Student Dashboard.
//
// THE RULE: every warm-up delivered to a student (its WarmUpRegistry row, 25's
// Job 1) is worth WUP_MAX points once its lesson day has passed and it has a
// score. One with no answer is scored 0 (25's writeIncomplete_), so it counts
// 0 of its WUP_MAX. One with no score, because it hasn't been checked yet or
// the AI couldn't check it (WarmUpQueue says EVAL_ERROR), is left out until
// it has one: only the student's work earns a 0, never a failed check. Earned
// is the score without extra credit; extra credit (+1, 25's recheck) is
// counted apart and is not part of the percentage. A row's term is the one
// recorded at delivery, or its lesson date's marking period when it has none.
//
// EACH COURSE HAS ITS OWN TOTAL: a student in two courses has one for each,
// and the whole goal counts for each (the operator, 2026-12-27). 25 records a
// warm-up's course on its row, older rows included: the student's only course
// on the Ledger, else the lesson's (warmUpCourseOf_). A row with none, or a
// name that is no configured course's, goes with the student's only course.
//
// THE GOAL: warm-ups are practice. Each teacher sets a term's goal (the
// Warm-up points panel, 80b; the WarmUpGoals tab): points earned count up to
// it as one formative grade, and extra credit is added on top, so a student
// need not answer every warm-up and banks extra credit past the goal. One goal
// serves all of the teacher's courses. A term with no goal set keeps the
// teacher's latest earlier one, else WUP_DEFAULT_GOAL.
//
// WHO SEES WHAT: the teacher sees every student's points by term (80b's
// getWarmUpPoints). A student sees only their own totals per term, earned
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
const WR_COURSE        = 14; // the course's name (25), self-healing too
const WR_COL_COUNT     = 15;
const WR_HEADERS = ["warmup_id", "queue_id", "lesson_id", "lesson_date", "student_email", "student_name",
  "teacher_email", "doc_id", "doc_url", "generated_at", "total_score", "extra_credit", "term",
  "extra_credit_checked", "course"];

const WUP_MAX = 10; // points a warm-up is worth, before extra credit
// How many days back the nightly run (25) looks for a warm-up it hasn't
// scored: a night that didn't run, or a Doc it couldn't read. Matches the
// Student Dashboard's day + 6 window (13's DASH_EC_DAYS). An older one is the
// teacher's to score (80d).
const WARMUP_CATCHUP_DAYS = 6;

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

// The course a WarmUpQueue row's lesson snapshot names; "" when it doesn't parse.
function warmUpCourseName_(queueRow) {
  try { return String(JSON.parse(String(queueRow[WQ.LESSON_CTX_SNAP] || "{}")).course_name || "").trim(); } catch (e) { return ""; }
}

// email → { courses: [code], periods: [period], byCourse: { code: [period] } }
// from this school year's Ledger rows.
function warmUpRoster_(ss, cfg) {
  const out = {};
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const year = _currentSchoolYear_();
  sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER.ACADEMIC_YEAR + 1).getValues().forEach(function (row) {
    const email = String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    if (!email || !_isCurrentSchoolYearRow_(row, year)) return;
    const r = out[email] || (out[email] = { courses: [], periods: [], byCourse: {} });
    const code = ledgerRowCourseCode_(row);
    const period = String(row[LEDGER.PERIOD] || "").trim();
    if (code && r.courses.indexOf(code) < 0) { r.courses.push(code); r.byCourse[code] = []; }
    if (period && r.periods.indexOf(period) < 0) r.periods.push(period);
    if (code && period && r.byCourse[code].indexOf(period) < 0) r.byCourse[code].push(period);
  });
  return out;
}

// The course to record on a student's warm-up. The lesson's comes from the
// class schedule, which can name one course for a period where two meet; so a
// student with one course on the Ledger has that one. roster: warmUpRoster_'s.
function warmUpCourseOf_(roster, email, lessonCourse) {
  const of = roster[String(email || "").trim().toLowerCase()], only = of && of.courses.length === 1 ? of.courses[0] : "";
  if (!only || schoolCourseOf_(lessonCourse) === only) return lessonCourse;
  const known = COURSE_TABLE.filter(function (c) { return c.code === only; })[0], title = known ? known.docTitle || known.title : "";
  return schoolCourseOf_(title) === only ? title : only;
}

// The course each of these WarmUpRegistry rows counts toward, in their order:
// its code ("8175"). A row with no configured course goes with the student's
// only course, or is "" when they have more than one or none.
function warmUpRowCourses_(rows) {
  const codes = Object.create(null), ofStudent = Object.create(null);
  const who = function (row) { return String(row[WR_STUDENT_EMAIL] || "").trim().toLowerCase(); };
  const own = rows.map(function (row) {
    const name = String(row[WR_COURSE] || "").trim(), email = who(row);
    if (!(name in codes)) codes[name] = schoolCourseOf_(name);
    const theirs = ofStudent[email] || (ofStudent[email] = []);
    if (codes[name] && theirs.indexOf(codes[name]) < 0) theirs.push(codes[name]);
    return codes[name];
  });
  return rows.map(function (row, i) {
    const theirs = ofStudent[who(row)];
    return own[i] || (theirs.length === 1 ? theirs[0] : "");
  });
}

// The tally. rows: WarmUpRegistry values without the header. opts:
//   today:        "YYYY-MM-DD"; a warm-up counts once its lesson day is before it
//   teacherEmail: only this teacher's rows (optional)
//   studentEmail: only this student's rows (optional)
//   schoolYear:   only terms of this school year, "2026-27" (optional)
//   termOf:       "YYYY-MM-DD" → term, for a row with no term (optional)
//   notChecked:   { queue ID: true }, the ones the AI couldn't check (optional)
// Returns { terms: [term, ...] sorted, totals: [{ email, name, course,
//   courseName, split, ref, terms: { term: { delivered, scored, notChecked,
//   earned, extra } } }] }, one total per student and course. split: this
// student has another one. ref is one of its warm-ups' queue IDs, which 80d
// opens the list by, so no email is sent.
function warmUpPointsTally_(rows, opts) {
  const o = opts || {};
  const teacher = String(o.teacherEmail || "").trim().toLowerCase();
  const only = String(o.studentEmail || "").trim().toLowerCase();
  const termSeen = {}, counted = [];
  (rows || []).forEach(function (row) {
    const email = String(row[WR_STUDENT_EMAIL] || "").trim().toLowerCase();
    if (!email || (only && email !== only)) return;
    if (teacher && String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    const day = cellYmd_(row[WR_LESSON_DATE], "America/New_York");
    if (day && o.today && day >= o.today) return;
    const term = String(row[WR_TERM] || "").trim().toUpperCase() || (day && o.termOf ? String(o.termOf(day) || "") : "");
    if (o.schoolYear && term && _schoolYearOfTerm_(term) !== o.schoolYear) return;
    counted.push({ row: row, email: email, term: term });
  });
  const courses = warmUpRowCourses_(counted.map(function (c) { return c.row; }));
  const byKey = {}, ofStudent = {}, totals = [];
  counted.forEach(function (c, i) {
    const row = c.row, key = c.email + "\n" + courses[i];
    let s = byKey[key];
    if (!s) {
      s = byKey[key] = { email: c.email, name: String(row[WR_STUDENT_NAME] || "").trim() || c.email, course: courses[i],
        courseName: "", split: false, ref: "", terms: {} };
      totals.push(s);
      (ofStudent[c.email] || (ofStudent[c.email] = [])).push(s);
      if (ofStudent[c.email].length > 1) ofStudent[c.email].forEach(function (x) { x.split = true; });
    }
    s.courseName = String(row[WR_COURSE] || "").trim() || s.courseName;
    s.ref = s.ref || String(row[WR_QUEUE_ID] || "").trim();
    const t = s.terms[c.term] || (s.terms[c.term] = { delivered: 0, scored: 0, notChecked: 0, earned: 0, extra: 0 });
    termSeen[c.term] = true;
    t.delivered++;
    const score = warmUpRowScore_(row[WR_TOTAL_SCORE], row[WR_EXTRA_CREDIT]);
    if (score.points === null) {
      if (o.notChecked && o.notChecked[String(row[WR_QUEUE_ID] || "").trim()]) t.notChecked++;
      return;
    }
    t.scored++;
    t.extra += score.extra;
    t.earned += score.points;
  });
  return { terms: Object.keys(termSeen).sort(), totals: totals };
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

// { queue ID: true } for every warm-up the AI couldn't check. Two single
// columns, since WarmUpQueue's snapshot columns between them are long.
function warmUpsNotChecked_(ss, cfg) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue), out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  const col = function (c) { return sheet.getRange(2, c + 1, sheet.getLastRow() - 1, 1).getValues(); };
  const ids = col(WQ.QUEUE_ID);
  col(WQ.STATUS).forEach(function (r, i) {
    if (String(r[0] || "").trim() === "EVAL_ERROR") out[String(ids[i][0] || "").trim()] = true;
  });
  return out;
}

// What a term's warm-ups could have earned: WUP_MAX for each one with a score.
function warmUpPossible_(tt) { return tt.scored * WUP_MAX; }

// One term's points, out of the possible, and its grade toward the goal.
// tt: a tally's term entry.
function warmUpTermSummary_(tt, goal) {
  const possible = warmUpPossible_(tt);
  const g = warmUpGrade_(tt.earned, tt.extra, goal);
  return { delivered: tt.delivered, scored: tt.scored, notChecked: tt.notChecked, earned: tt.earned, extra: tt.extra, possible: possible,
    percent: possible ? Math.round(100 * tt.earned / possible) : null, goal: g.goal, toward: g.toward, grade: g.grade };
}

// The signed-in student's own points this school year: one entry per term and
// course, the current term first, each the grade (points up to each teacher's
// goal, plus extra credit) and the goal. course is the course's name, or ""
// when they have only one. Read through 13's getMyWarmUpHistory, whose caller
// is the student.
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
  const found = {}, list = [];
  Object.keys(byTeacher).forEach(function (teacher) {
    warmUpPointsTally_(byTeacher[teacher], { today: ymd_(when, "America/New_York"), studentEmail: me,
      schoolYear: _schoolYearOfTerm_(current) || _currentSchoolYear_(when), termOf: warmUpTermOf_() }).totals.forEach(function (total) {
      Object.keys(total.terms).forEach(function (t) {
        if (!t) return;
        const g = warmUpGrade_(total.terms[t].earned, total.terms[t].extra, warmUpGoalFor_(goals, teacher, t).goal);
        const key = t + "\n" + total.course;
        let b = found[key];
        if (!b) list.push(b = found[key] = { term: t, course: total.course, name: total.courseName || total.course, points: 0, goal: 0 });
        b.points += g.grade;
        b.goal += g.goal;
      });
    });
  });
  const several = list.some(function (b) { return b.course !== list[0].course; });
  if (current && !list.some(function (b) { return b.term === current; })) list.push({ term: current, course: "", name: "", points: 0, goal: null });
  list.sort(function (a, b) {
    return (b.term === current) - (a.term === current) || (a.term < b.term ? 1 : a.term > b.term ? -1 : a.name.localeCompare(b.name));
  });
  return list.map(function (b) {
    return { term: b.term, label: termLabel_(b.term), current: b.term === current, points: b.points, goal: b.goal,
      course: several && b.goal !== null ? b.name || "Course not recorded" : "" };
  });
}
