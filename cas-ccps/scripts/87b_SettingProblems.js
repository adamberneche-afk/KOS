// =============================================================================
// FILE: 87b_SettingProblems.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger) and Teacher Dashboard
//           (cas-ccps:teacher-dashboard).
// TRIGGERS: none.
//
// PURPOSE: Names each school setting that can't be read as it was typed, what KOS does instead, and where to fix it.
//
// schoolProfile_() (00) runs on its built-in school when a setting can't be
// read, and drops the part of a list it can't read, so a typo never stops a
// run. This says so, in four places: the setup checklist and Finish Setup
// (35, 35c), the overnight check's email (34c), checkConfigTab() (87), and a
// strip at the top of the Teacher Dashboard. A blank setting is no problem:
// it means the built-in one, on purpose.
//
// Each check asks 00's own reader what it kept, so the two can't disagree.
//
// DATA BOUNDARY: settings only, no student data. A list's unread entry is
// quoted, cut short. The student ID pattern, the domains and the practice
// accounts never are: someone may have typed a real ID or address there.
// =============================================================================

// label: the setting in words. like: how it should look. panel: the Teacher
// Dashboard's ⚙ Settings sets it too. check: what is wrong and what KOS does
// instead, or "".
const SETTING_CHECKS = [
  { key: "SCHOOL_COURSES", label: "Course list", like: "8175=marketing,8177=management", check: _spCourses_ },
  { key: "STUDENT_ID_PATTERN", label: "Student ID pattern", like: "\\d{7}, for an ID of 7 digits", check: _spIdPattern_ },
  { key: "STUDENT_EMAIL_DOMAIN", label: "Student account domain", like: "school.org", check: _spDomain_ },
  { key: "STUDENT_MAIL_DOMAIN", label: "Student mail domain", like: "student.school.org", check: _spDomain_ },
  { key: "STAFF_MAIL_DOMAIN", label: "Staff mail domain", like: "school.org", check: _spDomain_ },
  { key: "SCHOOL_YEAR_DAYS", label: "First and last school day", like: "2026-08-24,2027-06-04", check: _spYearDays_ },
  { key: "EARLY_RELEASE_DAYS", label: "Early-release days", like: "2026-10-30,2026-11-13", check: _spDates_ },
  { key: "SCHOOL_DAYS_OFF", label: "Extra days off", like: "2026-12-04,2027-01-15", check: _spDates_ },
  { key: "SCHEDULE_DAYS", label: "Called schedule days", like: "2026-11-05=DELAY", panel: true, check: _spScheduleDays_ },
  { key: "MARKING_PERIOD_ENDS", label: "Marking period ends", like: "2627_MP1=2026-10-30,2627_MP2=2027-01-22", panel: true, check: _spMarkingPeriods_ },
  { key: "PRACTICE_ACCOUNTS", label: "Practice accounts", like: "a student ID, with a comma between two", check: _spPractice_ },
  { key: "BELL_SCHEDULE", label: "Bell schedule", like: "", check: _spBell_ },
];

/**
 * [{ key, label, problem, like, panel, inProperty }] for the settings as this project
 * resolves them. inProperty: typed as this project's own Script Property, not
 * on the _CONFIG tab. resolved: _resolveConfigValues_()'s answer; left out, it
 * is read.
 */
function settingProblems_(resolved) {
  const r = resolved || _resolveConfigValues_();
  const out = [];
  SETTING_CHECKS.forEach(function (c) {
    const v = r.values[c.key];
    const raw = v === undefined || v === null ? "" : String(v).trim();
    const problem = raw ? c.check(raw) : "";
    if (problem) {
      out.push({ key: c.key, label: c.label, problem: problem, like: c.like, panel: !!c.panel,
        inProperty: (r.sources || {})[c.key] === "Script Property" });
    }
  });
  return out;
}

// One problem on one line, for a log, an email or the checklist. project: this
// project's name, for a setting typed as its own Script Property.
function settingProblemLine_(p, project) {
  return p.label + " (" + p.key + ", " + (p.inProperty ? "a Script Property of the " + project : "a row of the " + CONFIG_TAB_NAME + " tab") +
    "): " + p.problem + (p.like ? " Type it like " + p.like + "." : "");
}

// A comma list's entries. "none" is how a list is cleared (07's ⚙ Settings
// writes "(none)"): no entries.
function settingParts_(raw) {
  const parts = String(raw === undefined || raw === null ? "" : raw).split(",")
    .map(function (s) { return s.trim(); }).filter(Boolean);
  return parts.length === 1 && /^\(?none\)?$/i.test(parts[0]) ? [] : parts;
}

// “8110 exploration” and “x”: at most three entries, each cut short.
function _spQuote_(parts) {
  const shown = parts.slice(0, 3).map(function (p) { return "“" + (p.length > 30 ? p.slice(0, 30) + "…" : p) + "”"; });
  if (parts.length > 3) shown.push((parts.length - 3) + " more");
  return shown.length < 2 ? shown.join("") : shown.slice(0, -1).join(", ") + " and " + shown[shown.length - 1];
}

function _spCourses_(raw) {
  const kept = schoolProfile_({ SCHOOL_COURSES: raw }).courses.map(function (c) { return c.code; });
  const parts = settingParts_(raw);
  const lost = parts.filter(function (p) { return kept.indexOf(p.split("=")[0].trim()) === -1; });
  if (lost.length === parts.length) return "No course in it can be read, so KOS is using its built-in courses (" + kept.join(", ") + ").";
  if (lost.length) return _spQuote_(lost) + " can't be read, so " + (lost.length === 1 ? "that course is" : "those courses are") + " left out.";
  const unknown = kept.filter(function (code) {
    return !COURSE_TABLE.some(function (c) { return c.code === code; }) && !courseInfo_(code);
  });
  return unknown.length ? "KOS has no course " + unknown.join(" or ") + ". If that's a new course, start it on the Teacher Dashboard " +
    "(📅 Lessons, Start a course)." : "";
}

function _spIdPattern_(raw) {
  if (schoolProfile_({ STUDENT_ID_PATTERN: raw }).studentIdPattern !== raw) {
    return "It can't be read, so KOS is using its built-in pattern, " + SCHOOL_DEFAULTS.STUDENT_ID_PATTERN + ".";
  }
  // Nothing in it stands for "any digit" or "any letter" (d{7} with its
  // backslash lost, "7 digits", one real ID), so it fits one exact text.
  const one = !/\\[dw]|\[|\./.test(raw.replace(/\\\\/g, ""));
  return one || raw.indexOf("@") !== -1 ? "It fits no student's ID (the part of the account before the @), so KOS treats no account as a student's." : "";
}

function _spPractice_(raw) {
  const n = practiceAccounts_(raw).unread; // 52f
  return n ? (n === 1 ? "One entry isn't a student account, so its work" : n + " entries aren't student accounts, so their work") +
    " still counts in class numbers and family reports." : "";
}

function _spDomain_(raw) {
  return /^@?[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(raw) ? "" : "It isn't a domain, so no address matches it.";
}

// A date list's entries that aren't a day: 00 skips "Oct 30" and keeps
// 2026-02-31, which no day matches.
function _spNotDays_(parts) {
  return parts.filter(function (p) {
    const d = _schoolDateCell_(p).split("-").map(Number);
    const day = new Date(Date.UTC(d[0], d[1] - 1, d[2]));
    return isNaN(day.getTime()) || day.getUTCMonth() !== d[1] - 1;
  });
}
function _spDates_(raw) {
  const lost = _spNotDays_(settingParts_(raw));
  return lost.length ? _spQuote_(lost) + (lost.length === 1 ? " isn't a date, so it is" : " aren't dates, so they are") + " left out." : "";
}

function _spYearDays_(raw) {
  const parts = settingParts_(raw);
  if (_schoolDates_(raw).length < 2) {
    return "It needs two dates, so KOS is using its built-in school year, " + SCHOOL_DEFAULTS.SCHOOL_YEAR_DAYS.split(",").join(" to ") + ".";
  }
  return _spNotDays_(parts).length ? _spDates_(raw) : "";
}

function _spScheduleDays_(raw) {
  const lost = settingParts_(raw).filter(function (p) { return !Object.keys(bellScheduleDays_(p)).length; });
  return lost.length ? _spQuote_(lost) + " can't be read, so " + (lost.length === 1 ? "that day runs its" : "those days run their") + " usual schedule." : "";
}

function _spMarkingPeriods_(raw) {
  const parts = settingParts_(raw);
  const lost = parts.filter(function (p) { return !_markingPeriodEnds_(p).length; });
  if (!lost.length && parts.length) return "";
  return lost.length === parts.length
    ? "No marking period in it can be read, so KOS is using its built-in calendar, " + DEFAULT_MARKING_PERIOD_ENDS.split(",").join(", ") + "."
    : _spQuote_(lost) + " can't be read, so " + (lost.length === 1 ? "that marking period is" : "those marking periods are") + " left out.";
}

function _spBell_(raw) {
  let typed = null;
  try { typed = JSON.parse(raw); } catch (e) { typed = null; }
  if (!typed || typeof typed !== "object" || Array.isArray(typed)) return "It isn't valid JSON, so KOS is using its built-in bell schedule.";
  const builtIn = _schoolBell_(""), got = _schoolBell_(raw);
  const lost = Object.keys(typed).filter(function (k) { return !builtIn[k] || got[k] === builtIn[k]; });
  return lost.length ? "Its " + _spQuote_(lost) + (lost.length === 1 ? " part" : " parts") + " can't be read, so KOS is using the built-in schedule there." : "";
}

/**
 * The Teacher Dashboard's strip, "" when every setting reads. The page has no
 * other sign that it is running on the built-in school.
 */
function settingProblemsHtml_(cfg) {
  let list = [];
  try { list = settingProblems_(); } catch (e) {
    Logger.log("[S87b] The school settings couldn't be checked: " + e.message);
  }
  if (!list.length) return "";
  const id = String((cfg && cfg.ledgerSsId) || "");
  const ledger = id ? '<a href="https://docs.google.com/spreadsheets/d/' + _casHtml_(id) +
    '/edit" target="_blank" rel="noopener" style="color:#184A34;font-weight:600">Central Ledger ↗</a>' : "Central Ledger";
  return '<section id="setting-problems" aria-labelledby="setting-problems-h" style="padding:12px 24px;background:#FDF3E7;' +
    'border-bottom:1px solid #E08E36;font-size:13px;line-height:1.45;color:#1A2621">' +
    '<h2 id="setting-problems-h" style="font:inherit;font-weight:600;margin:0">⚠ ' +
    (list.length === 1 ? "A school setting needs" : list.length + " school settings need") + ' fixing</h2><ul style="margin:6px 0;padding-left:20px">' +
    list.map(function (p) {
      return "<li><strong>" + _casHtml_(p.label) + "</strong> (" + _casHtml_(p.key) + "): " + _casHtml_(p.problem) +
        (p.like ? " Type it like " + _casHtml_(p.like) + "." : "") +
        (p.panel ? " Or set it in More ▾, ⚙ Settings." : "") +
        (p.inProperty ? " It is typed in this dashboard's Script Properties, not on the tab below." : "") + "</li>";
    }).join("") + '</ul><p style="margin:0">Fix ' + (list.length === 1 ? "it" : "each") + " on the " + _casHtml_(CONFIG_TAB_NAME) + " tab of the " + ledger +
    ", then reload this page. A change can take 10 minutes to show here.</p></section>";
}
