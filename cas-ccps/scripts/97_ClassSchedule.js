// =============================================================================
// FILE: 97_ClassSchedule.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: More ▾ › Class schedule: the teacher picks which periods they teach, the days each meets and its course, and Save writes the Ledger's ClassSchedule tab.
//
// WHAT READS IT: the nightly warm-ups (24), the lesson builder (51), roster
// enrollment (52), the lesson doc and the agenda (66, 67). A period is the
// label the roster uses: "2", or "2-Odd" and "2-Even" when two groups meet in
// one period on alternate dates. Two courses may share a period (one room);
// they must then meet on the same days.
//
// WHAT SAVE DOES: only this teacher's active rows. A class already there keeps
// its row, course name and any column the teacher added; a class taken off the
// list loses its row; a new one gets a row. Rows for another teacher, or with
// active set to FALSE by hand, are never shown or changed. It refuses when the
// tab changed after the panel was opened (the stamp), and checks everything
// before writing anything. The first save with a class also turns lesson
// logging on in this project (M2_ENABLED, only when it has no value): Finish
// Setup (35c) turns it on in the Ledger and can't reach this one. With classes
// already in the tab and no value, the panel offers to. The panel's markup and
// script are 97b_ClassSchedulePanel.html, placed by 07's buildDashboardHtml_.
//
// DATA BOUNDARY: no student data is written or logged; the panel shows how many
// students each period has. Every entry point checks _isAuthorizedTeacher_().
// =============================================================================

// ClassSchedule's day_type values (24's getPeriodsForDay_), as the teacher reads them.
const CLASS_SCHEDULE_DAYS = [
  { code: "DAILY", label: "Every school day" },
  { code: "ODD", label: "Odd dates (1, 3, 5…)" },
  { code: "EVEN", label: "Even dates (2, 4, 6…)" },
  { code: "DAILY_HALF", label: "Every school day, for half the time (a new warm-up every other day)" },
];
const CLASS_SCHEDULE_UNREADABLE = "The class schedule could not be read. Try again in a minute.";

// The days a split period must meet: "2-Odd" → ODD, "2-Even" → EVEN, else "".
function cschSplitDays_(period) {
  const m = /^\d+-(Odd|Even)$/i.exec(String(period || "").trim());
  return m ? m[1].toUpperCase() : "";
}

// The course a class is, as the panel names it: a configured course's code, or
// "=" and the name as typed when no course matches it.
function cschCourseKey_(name) {
  return schoolCourseOf_(name) || "=" + name;
}

// What a new row's course_name holds: the course's title, with its code when
// the title alone doesn't name the course (00's schoolCourseOf_); the name as
// typed for one no course matches.
function cschCourseName_(code) {
  if (code.charAt(0) === "=") return code.slice(1);
  const info = courseInfo_(code);
  const title = info ? info.title : "";
  return title && schoolCourseOf_(title) === code ? title : (title + " " + code).trim();
}

// This teacher's active rows: { sheet, cols, width, rows: [{ sheetRow, period,
// days, name, course }] }. sheet is null without the tab.
function cschRead_(ss, cfg) {
  const sheet = ss.getSheetByName(cfg.tabs.classSchedule);
  if (!sheet || sheet.getLastRow() < 1) return { sheet: sheet || null, cols: null, width: 0, rows: [] };
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const c = classScheduleCols_(values[0]);
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const text = function (v) { return String(v === undefined || v === null ? "" : v).trim(); };
  const rows = [];
  values.slice(1).forEach(function (r, i) {
    if (text(r[c.teacher]).toLowerCase() !== teacher) return;
    if (c.active !== -1 && text(r[c.active]).toUpperCase() === "FALSE") return;
    const name = text(r[c.course]);
    rows.push({ sheetRow: i + 2, period: text(r[c.period]), days: text(r[c.dayType]).toUpperCase(),
      name: name, course: cschCourseKey_(name) });
  });
  return { sheet: sheet, cols: c, width: values[0].length, rows: rows };
}

// What the tab held when the panel was opened; Save compares it.
function cschStamp_(rows) {
  return JSON.stringify(rows.map(function (r) { return [r.period, r.days, r.name]; }));
}

// The period exactly as written: 24 matches a student's period that way.
function cschKey_(c) { return c.period + "|" + c.course; }

// The panel's data. Periods and courses are lists to pick from; one already in
// the tab that isn't on them is added, so nothing saved can't be shown.
// students: how many this school year have each period and course,
// [{ period, course, count }], so one with no class on the list can be named.
// lessonsOff: there are classes, and lesson logging was never turned on here.
function cschView_(ss, cfg, read) {
  const whole = [], halves = [];
  for (let n = 1; bellBlockOf_(n); n++) { // the bell schedule's blocks (00)
    whole.push({ period: String(n), split: "" });
    halves.push({ period: n + "-Odd", split: "ODD" }, { period: n + "-Even", split: "EVEN" });
  }
  const periods = whole.concat(halves);
  const courses = schoolCourseCodes_().map(function (code) {
    const info = courseInfo_(code);
    return { key: code, title: (info ? info.title + " " : "") + "(" + code + ")" };
  });
  read.rows.forEach(function (r) {
    if (r.period && !periods.some(function (p) { return p.period === r.period; })) periods.push({ period: r.period, split: cschSplitDays_(r.period) });
    if (!courses.some(function (c) { return c.key === r.course; })) courses.push({ key: r.course, title: r.name || "(no course)", unknown: true });
  });
  const students = {};
  classMapRoster_(ss, cfg, true).forEach(function (s) {
    if (!s.period) return;
    const k = cschKey_(s);
    students[k] = students[k] || { period: s.period, course: s.course, count: 0 };
    students[k].count++;
  });
  return {
    success: true, stamp: cschStamp_(read.rows), periods: periods, courses: courses, days: CLASS_SCHEDULE_DAYS,
    students: Object.keys(students).map(function (k) { return students[k]; }),
    classes: read.rows.map(function (r) { return { period: r.period, days: r.days, course: r.course }; }),
    lessonsOff: read.rows.length > 0 && !cschLessonsSet_(),
  };
}

function getClassSchedule() {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    return cschView_(ss, cfg, cschRead_(ss, cfg));
  } catch (e) {
    Logger.log("[S97] getClassSchedule failed: " + e.message);
    return { success: false, error: CLASS_SCHEDULE_UNREADABLE };
  }
}

// Why the list can't be saved, or "". known: cschView_'s lists.
function cschProblem_(classes, known) {
  const daysOf = {}, seen = {};
  const dayCodes = CLASS_SCHEDULE_DAYS.map(function (d) { return d.code; });
  for (let i = 0; i < classes.length; i++) {
    const c = classes[i];
    const okPeriod = known.periods.some(function (p) { return p.period === c.period; });
    const okCourse = known.courses.some(function (k) { return k.key === c.course; });
    const noCourse = c.course === "=" && !known.classes.some(function (k) { return cschKey_(k) === cschKey_(c); }); // a row with none can only stay
    if (!c.period || !c.course || !okPeriod || !okCourse || noCourse) return "Choose a period and a course for each class.";
    if (dayCodes.indexOf(c.days) === -1) return "Choose the days period " + c.period + " meets.";
    const split = cschSplitDays_(c.period);
    if (split && c.days !== split) return "Period " + c.period + " meets on " + split.toLowerCase() + " dates.";
    if (seen[cschKey_(c)]) return "Period " + c.period + " is on the list twice for the same course.";
    seen[cschKey_(c)] = true;
    if (daysOf[c.period] && daysOf[c.period] !== c.days) {
      return "Period " + c.period + " is on the list with two different sets of days. If two groups meet in it on alternate dates, " +
        "choose the odd-dates and the even-dates half of the period for them.";
    }
    daysOf[c.period] = c.days;
  }
  return "";
}

// classes: [{ period, days, course }], the whole list as it should be; stamp:
// the one getClassSchedule returned. Returns the panel's data as saved, with
// lessonsOn when this save turned lesson logging on, or { success: false, error }.
function saveClassSchedule(classes, stamp) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const text = function (v) { return String(v === undefined || v === null ? "" : v).trim(); };
  const want = (Array.isArray(classes) ? classes : []).map(function (c) {
    return { period: text(c && c.period), days: text(c && c.days).toUpperCase(), course: text(c && c.course) };
  });
  try {
    let out = null;
    const busy = _tdWithSettingsLock_(function () { out = cschSave_(cfg, want, String(stamp)); }); // 07
    return busy || out;
  } catch (e) {
    Logger.log("[S97] saveClassSchedule failed: " + e.message);
    return { success: false, error: "The class schedule could not be saved. Close this, open it again and check the list." };
  }
}

function cschSave_(cfg, want, stamp) {
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const tab = ensureTab_(ss, cfg.tabs.classSchedule, CLASS_SCHEDULE_HEADERS.slice());
  if (tab.getLastRow() === 0) tab.getRange(1, 1, 1, CLASS_SCHEDULE_HEADERS.length).setValues([CLASS_SCHEDULE_HEADERS.slice()]); // cleared by hand
  const now = cschRead_(ss, cfg);
  if (cschStamp_(now.rows) !== stamp) {
    return { success: false, error: "The class schedule changed after you opened it. Close this and open it again; nothing was saved." };
  }
  const problem = cschProblem_(want, cschView_(ss, cfg, now));
  if (problem) return { success: false, error: problem };

  const wanted = {}, gone = [];
  want.forEach(function (c) { wanted[cschKey_(c)] = c; });
  let changed = 0;
  now.rows.forEach(function (r) {
    const c = wanted[cschKey_(r)];
    if (!c) { gone.push(r.sheetRow); return; } // taken off the list, or a second row for the same class
    delete wanted[cschKey_(r)];
    if (c.days === r.days) return;
    now.sheet.getRange(r.sheetRow, now.cols.dayType + 1).setValue(c.days);
    changed++;
  });
  gone.reverse().forEach(function (n) { now.sheet.deleteRow(n); });
  const added = want.filter(function (c) { return wanted[cschKey_(c)] === c; });
  if (added.length) {
    now.sheet.getRange(now.sheet.getLastRow() + 1, 1, added.length, now.width).setValues(added.map(function (c) {
      return sheetSafeRow_(hdrRow_(now.cols, now.width, { teacher: cfg.teacherEmail, period: c.period, dayType: c.days,
        course: cschCourseName_(c.course), active: "TRUE" }));
    }));
  }
  SpreadsheetApp.flush();
  const lessonsOn = want.length > 0 && cschTurnLessonsOn_();
  Logger.log("[S97] Class schedule saved: " + want.length + " class(es); " + added.length + " added, " +
    changed + " changed, " + gone.length + " removed." + (lessonsOn ? " Lesson logging turned on." : ""));
  return Object.assign(cschView_(ss, cfg, cschRead_(ss, cfg)), { lessonsOn: lessonsOn });
}

// "+ Log today's lesson" shows, and 22 takes a lesson, only with M2_ENABLED
// "true" in this project's own Script Properties. A value already there stays.
function cschLessonsSet_() {
  return !!String(PropertiesService.getScriptProperties().getProperty("M2_ENABLED") || "").trim();
}
function cschTurnLessonsOn_() {
  if (cschLessonsSet_()) return false;
  PropertiesService.getScriptProperties().setProperty("M2_ENABLED", "true");
  return true;
}

function classScheduleMenuItemHtml_() {
  return '<button id="class-schedule-btn" type="button" role="menuitem" tabindex="-1" onclick="openClassSchedule()" aria-haspopup="dialog"><span aria-hidden="true">🕘</span> Class schedule</button>';
}

// The panel's markup and script (97b_ClassSchedulePanel.html), for 07's page.
function classSchedulePanelHtml_() {
  return renderPageTemplate_("97b_ClassSchedulePanel", {});
}
