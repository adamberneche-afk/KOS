// =============================================================================
// FILE: 92_DataAxioms.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. Run checkDataAxioms() from the editor; the
//           nightly lesson rollout (58) logs its one-line summary, and the
//           morning notice (86) says a lesson date that can't be true.
//           Run checkTextCells() from the editor too (last section).
//
// PURPOSE: Reads the live calendar and schedule data and names each row that
// can't be true (a lesson starting on a day without school, two lessons of a
// course on one day, a date that can't be read), so a bad row is said, not
// silently skipped or worked around. Read-only: it writes nothing.
//
// The axioms (Loud Checks B2, SPRINTS_2027-01 7.5):
//   R1 LessonSchedule: each start date reads, a course's starts differ, each
//      start is a school day, and each lesson's due day is not before its
//      start. Hard: a start on a day without school, a due day before the start.
//      A lesson that started before today is not checked: it can't be moved.
//   R2 NoSchoolDays and SCHOOL_DAYS_OFF: each date reads. A weekend entry
//      changes nothing and is a warning.
//   R3 SCHEDULE_DAYS: each entry is "yyyy-MM-dd=NAME", a known schedule, on a
//      school day. EARLY_RELEASE_DAYS: each reads and is a school day.
//   R4 AgendaAnnouncements: each row usable by the agenda's rule (67's
//      agendaAnnouncementRow_).
//   R5 _CONFIG rows no code reads (87's configTabReport_): warnings.
//   R7 Lessons: each LIVE row usable (55c's lessonsTabParse_); a row that
//      isn't is skipped by every reader, and named here.
// R6 (one workspace per student and assignment) is not built: it reads the
// whole Ledger, and the nightly run has no time for it.
//
// It reports only and never stops the rollout: one bad date would hold back
// every class. A hard R1 is a line in the morning notice (lessonDateLine_).
//
// DATA: tab names, row numbers, setting names and reasons only. No student
// data is read: none of these tabs holds any, and a value is never logged.
// checkTextCells() asks every Ledger tab for its formulas only, and logs
// counts and row numbers.
// =============================================================================

const DA_AXIOMS = [
  ["R1", "Lesson start dates"],
  ["R2", "Days off"],
  ["R3", "Called days and early release"],
  ["R4", "Agenda announcements"],
  ["R5", "_CONFIG rows read by nothing"],
  ["R7", "Lessons tab rows"],
];
const DA_DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// { axioms: [{ id, title, violations: [{ where, why, hard, start }], warnings: [...] }],
//   violations, hard, warnings }. start: the lesson's date, on a hard R1.
// values: the resolved config values (tests pass them); left out, they are
// read. today: yyyy-MM-dd (tests pass it).
function dataAxiomsReport_(ss, values, today) {
  if (!values) values = _resolveConfigValues_().values || {};
  if (!today) today = localYmd_(new Date());
  const profile = schoolProfile_(values);
  const by = {};
  const axioms = DA_AXIOMS.map(function (a) {
    by[a[0]] = { id: a[0], title: a[1], violations: [], warnings: [] };
    return by[a[0]];
  });
  const bad = function (id, where, why, hard) {
    by[id].violations.push({ where: where, why: why, hard: !!hard, start: hard || "" });
  };
  const warn = function (id, where, why) { by[id].warnings.push({ where: where, why: why }); };

  // R2 first: the days off are what a school day means for R1 and R3.
  const daysOff = profile.daysOff.slice();
  _daConfigDates_(values, "SCHOOL_DAYS_OFF", bad.bind(null, "R2")).forEach(function (d) {
    if (_daWeekend_(d)) warn("R2", "SCHOOL_DAYS_OFF " + d, "a " + _daDow_(d) + ": it changes nothing");
  });
  const offTab = ss.getSheetByName(TABS.noSchoolDays);
  if (offTab && offTab.getLastRow() > 1) {
    offTab.getRange(2, 1, offTab.getLastRow() - 1, 1).getValues().forEach(function (r, i) {
      if (String(r[0] === null || r[0] === undefined ? "" : r[0]).trim() === "") return;
      const d = _schoolDateCell_(r[0]);
      const where = TABS.noSchoolDays + " row " + (i + 2);
      if (!d) { bad("R2", where, "a date that can't be read"); return; }
      if (_daWeekend_(d)) warn("R2", where, "a " + _daDow_(d) + ": it changes nothing");
      if (daysOff.indexOf(d) === -1) daysOff.push(d);
    });
  }
  const year = profile.yearDays;
  const isDay = function (d) {
    if (year.length >= 2 && (d < year[0] || d > year[year.length - 1])) return false;
    return !_daWeekend_(d) && daysOff.indexOf(d) === -1;
  };
  const notADay = function (d) {
    if (year.length >= 2 && (d < year[0] || d > year[year.length - 1])) return "outside the school year";
    if (_daWeekend_(d)) return "a " + _daDow_(d);
    return "a day off";
  };

  _daLessonStarts_(ss, isDay, notADay, bad.bind(null, "R1"), today);

  // R3: the called days and the early releases.
  const minutes = profile.bell.classMinutes;
  settingParts_(values.SCHEDULE_DAYS).forEach(function (t) {
    const m = /^(\d{4}-\d{2}-\d{2})\s*=\s*([A-Za-z_]+)$/.exec(t);
    const where = "SCHEDULE_DAYS entry " + JSON.stringify(t.slice(0, 40));
    if (!m) { bad("R3", where, "not \"yyyy-MM-dd=SCHEDULE\""); return; }
    if (!minutes[m[2].toUpperCase()]) { bad("R3", where, "no schedule named " + m[2].toUpperCase()); return; }
    if (!isDay(m[1])) bad("R3", where, notADay(m[1]));
  });
  _daConfigDates_(values, "EARLY_RELEASE_DAYS", bad.bind(null, "R3")).forEach(function (d) {
    if (!isDay(d)) bad("R3", "EARLY_RELEASE_DAYS " + d, notADay(d));
  });

  // R4: the agenda's own rule, row by row.
  const ann = ss.getSheetByName(AGENDA_ANNOUNCE_TAB);
  if (ann && ann.getLastRow() > 1) {
    ann.getRange(2, 1, ann.getLastRow() - 1, AGENDA_ANNOUNCE_HEADERS.length).getValues().forEach(function (r, i) {
      const a = agendaAnnouncementRow_(r);
      if (a && a.why) bad("R4", AGENDA_ANNOUNCE_TAB + " row " + (i + 2), a.why);
    });
  }

  // R5: 87's report, as warnings (it never fails a run).
  configTabReport_(ss).ignored.forEach(function (x) {
    warn("R5", CONFIG_TAB_NAME + " row " + x.row, x.key + " is read by nothing" +
      (x.suggestion ? " (did you mean " + x.suggestion + "?)" : ""));
  });

  // R7: read from the tab itself, not the cached copy the readers use.
  const lessons = ss.getSheetByName(LESSONS_TAB);
  if (lessons && lessons.getLastRow() >= 2) {
    lessonsTabParse_(lessons.getRange(1, 1, lessons.getLastRow(),
      Math.min(lessons.getLastColumn(), LESSONS_TAB_HEADERS.length)).getValues()).problems.forEach(function (p) {
      bad("R7", LESSONS_TAB + " row " + p.row + (p.key ? " (" + p.key + ")" : ""), p.why + "; the row is not used", false);
    });
  }

  const count = function (k) { return axioms.reduce(function (n, a) { return n + a[k].length; }, 0); };
  return {
    axioms: axioms,
    violations: count("violations"),
    warnings: count("warnings"),
    hard: axioms.reduce(function (n, a) { return n + a.violations.filter(function (v) { return v.hard; }).length; }, 0),
  };
}

// R1 over the LessonSchedule tab as typed: 00's lessonScheduleRows_ skips a
// row whose date doesn't read, so the tab is read here directly. A row that
// started before today is kept as a neighbour for the due days but not flagged.
function _daLessonStarts_(ss, isDay, notADay, bad, today) {
  const sheet = ss.getSheetByName(TABS.lessonSchedule);
  if (!sheet || sheet.getLastRow() < 2) return;
  const byCourse = {};
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues().forEach(function (r, i) {
    const code = String(r[0]).trim(), key = String(r[1]).trim();
    if (!code || !key) return;
    const raw = String(r[3] === null || r[3] === undefined ? "" : r[3]).trim();
    if (!raw) return; // not dated yet: pacing dates it
    const where = TABS.lessonSchedule + " row " + (i + 2);
    const start = _schoolDateCell_(r[3]);
    if (!start) { bad(where, "a start date that can't be read"); return; }
    const past = start < today;
    if (!past && !isDay(start)) bad(where, "starts on " + notADay(start) + " (" + start + ")", start);
    (byCourse[code] = byCourse[code] || []).push({ key: key, start: start, where: where, past: past });
  });
  Object.keys(byCourse).forEach(function (code) {
    const rows = byCourse[code];
    const seen = {};
    rows.forEach(function (x) {
      if (seen[x.start]) { if (!x.past) bad(x.where, "starts the same day as " + seen[x.start] + " (" + x.start + ")"); }
      else seen[x.start] = x.where;
    });
    rows.forEach(function (x) {
      if (x.past) return;
      const due = lessonDueDay_(rows, x, isDay);
      if (due && due < x.start) bad(x.where, "due " + due + ", before it starts (" + x.start + ")", x.start);
    });
  });
}

// A comma list of dates in a setting: each token that reads, and a violation
// for each that doesn't.
function _daConfigDates_(values, key, bad) {
  const out = [];
  const v = values[key];
  const raw = v === undefined || v === null || String(v).trim() === "" ? SCHOOL_DEFAULTS[key] || "" : String(v);
  settingParts_(raw).forEach(function (s) {
    const d = _schoolDateCell_(s);
    if (d) out.push(d); else bad(key + " entry " + JSON.stringify(s.slice(0, 20)), "a date that can't be read");
  });
  return out;
}

function _daDowIndex_(d) {
  const p = d.split("-").map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
}
function _daWeekend_(d) { const w = _daDowIndex_(d); return w === 0 || w === 6; }
function _daDow_(d) { return DA_DOW[_daDowIndex_(d)]; }

// "Data axioms: 4 ok, 2 violation(s) (R1×1, R4×1); 1 warning", one line.
function dataAxiomsLine_(report) {
  const ok = report.axioms.filter(function (a) { return !a.violations.length; }).length;
  const which = report.axioms.filter(function (a) { return a.violations.length; })
    .map(function (a) { return a.id + "×" + a.violations.length; });
  return "Data axioms: " + ok + " ok, " + report.violations + " violation(s)" +
    (which.length ? " (" + which.join(", ") + ")" : "") +
    (report.hard ? ", " + report.hard + " of them hard" : "") +
    (report.warnings ? "; " + report.warnings + " warning(s)" : "") + ". checkDataAxioms() names them.";
}

// The nightly rollout's line. It can never stop the rollout: report only.
function logDataAxiomsSummary_(ss) {
  try {
    const line = dataAxiomsLine_(dataAxiomsReport_(ss));
    Logger.log("[S92] " + line);
    return line;
  } catch (e) {
    Logger.log("[S92] Data axioms could not run: " + String(e && e.message || e).slice(0, 160));
    return "";
  }
}

// The morning notice's line (86): the days a lesson can't start on, today's or
// later, or "" when there are none. Dates only: no course or lesson name.
const DA_LINE_DAYS = 3;
function lessonDateLine_(ss, today) {
  const r1 = dataAxiomsReport_(ss, null, today).axioms.filter(function (a) { return a.id === "R1"; })[0];
  const hard = r1.violations.filter(function (v) { return v.hard; });
  // A lesson on a day off is often due before it starts too: one lesson, once.
  const lessons = hard.map(function (v) { return v.where; }).filter(function (w, i, all) { return all.indexOf(w) === i; }).length;
  if (!lessons) return "";
  const days = hard.map(function (v) { return v.start; }).filter(function (d, i, all) { return all.indexOf(d) === i; }).sort();
  const named = days.slice(0, DA_LINE_DAYS).map(function (d) {
    const p = d.split("-").map(Number);
    return Utilities.formatDate(new Date(p[0], p[1] - 1, p[2]), Session.getScriptTimeZone(), "EEE MMM d");
  });
  const more = days.length - named.length;
  return (lessons === 1 ? "A lesson starts" : lessons + " lessons start") + " on a day without school (" + named.join(", ") +
    (more ? " and " + more + " more" : "") + "). Pick another start date in 📅 Lessons on your Teacher Dashboard.";
}

/** Editor: each axiom's result, and every violation and warning by tab and row. Changes nothing. */
function checkDataAxioms() { return runRecorded_("checkDataAxioms", checkDataAxiomsRecorded_, this, arguments); }
function checkDataAxiomsRecorded_() {
  requireScriptOwner_();
  const report = dataAxiomsReport_(SpreadsheetApp.openById(getConfig_().ledgerSsId));
  Logger.log("[S92] " + dataAxiomsLine_(report));
  report.axioms.forEach(function (a) {
    Logger.log("[S92] " + a.id + " " + a.title + ": " + (a.violations.length ? a.violations.length + " violation(s)" : "ok") +
      (a.warnings.length ? ", " + a.warnings.length + " warning(s)" : ""));
    a.violations.forEach(function (v) { Logger.log("[S92]   " + (v.hard ? "HARD " : "") + v.where + ": " + v.why); });
    a.warnings.forEach(function (w) { Logger.log("[S92]   warning, " + w.where + ": " + w.why); });
  });
  return report;
}

/** Editor: how many cells of each Ledger tab hold a formula. The code writes none, so each is one to look at. Changes nothing. */
function checkTextCells() { return runRecorded_("checkTextCells", checkTextCellsRecorded_, this, arguments); }
function checkTextCellsRecorded_() {
  requireScriptOwner_();
  const found = textCellsReport_(SpreadsheetApp.openById(getConfig_().ledgerSsId));
  found.forEach(function (t) {
    Logger.log("[S92] " + t.tab + ": " + t.cells + " formula cell(s), row(s) " + t.rows.slice(0, 20).join(", ") + (t.rows.length > 20 ? "…" : ""));
  });
  Logger.log("[S92] " + (found.length ? found.length + " tab(s) hold a formula. If you didn't write it, clear the cell and check that row." :
    "No tab holds a formula: every cell is plain text or a number."));
  return found;
}

// [{ tab, cells, rows }] for the tabs with a formula. Row numbers only: a
// cell's text is never read or logged.
function textCellsReport_(ss) {
  return ss.getSheets().map(function (sheet) {
    const t = { tab: sheet.getName(), cells: 0, rows: [] };
    if (sheet.getLastRow() < 1) return t;
    sheet.getDataRange().getFormulas().forEach(function (r, i) {
      const n = r.filter(String).length;
      if (n) { t.cells += n; t.rows.push(i + 1); }
    });
    return t;
  }).filter(function (t) { return t.cells; });
}
