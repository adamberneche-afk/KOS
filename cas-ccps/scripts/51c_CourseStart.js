// =============================================================================
// FILE: 51c_CourseStart.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger)
// TRIGGERS: none. Run from the Script Editor.
//
// PURPOSE: Starts a course in this install from its CTE Resource Center
// export, with no repo step (meta/PLAN_COURSE_LIBRARY_2026-12.md, phase 4).
// The teacher puts the export (.imscc) in Drive and fills in a row of the
// Courses tab (55e's COURSES_TAB_HEADERS): code, word, title, export_file;
// doc_title, subject and persona are optional.
//
//   previewStartCourses()  for each row that isn't LIVE, finds the export,
//                          reads it (51b) and logs what starting would write.
//                          Writes nothing but the tab's header row, when the
//                          tab is new.
//   startCourses()         the same, then for each course that reads cleanly:
//                          replaces its CompetencyRubrics and CompetencyRegistry
//                          rows, adds it to SCHOOL_COURSES (_CONFIG) and marks
//                          the row LIVE with what it wrote.
//
// A course built into the code (COURSE_TABLE) is refused: its data comes from
// the repo, through importCourseData() (51). Not covered here: a course's
// pacing guide and warm-ups, and its Canvas cartridges.
//
// DATA BOUNDARY: curriculum data only, no student data.
// =============================================================================

const CS_TEXT_EXTENSIONS = /\.(xml|html?)$/i;

function previewStartCourses() {
  return _csRun_(false);
}

function startCourses() {
  requireScriptOwnerInteractive_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("Another run holds the lock; try again in a minute.");
  try {
    return _csRun_(true);
  } finally {
    lock.releaseLock();
  }
}

// { courses: [{ row, code, title, competencies, optional, dutyAreas, problem }] }
function _csRun_(write) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  let sheet = ss.getSheetByName(COURSES_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(COURSES_TAB);
    sheet.getRange(1, 1, 1, COURSES_TAB_HEADERS.length).setValues([COURSES_TAB_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    Logger.log("[S51c] Made the " + COURSES_TAB + " tab. Fill in a row (code, word, title, export_file) and run this again.");
    return { courses: [] };
  }
  const values = sheet.getDataRange().getValues();
  const head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const col = function (h) { return head.indexOf(h); };
  const missing = ["code", "word", "title", "export_file", "status"].filter(function (h) { return col(h) === -1; });
  if (missing.length) throw new Error("The " + COURSES_TAB + " tab's header has no " + missing.join(", ") + ".");
  const cell = function (r, h) { return col(h) === -1 ? "" : String(r[col(h)] === undefined ? "" : r[col(h)]).trim(); };

  const out = { courses: [] };
  let others = null;
  values.slice(1).forEach(function (r, i) {
    const code = cell(r, "code");
    if (!code || cell(r, "status").toUpperCase() === COURSES_LIVE) return;
    const c = { row: i + 2, code: code, title: cell(r, "title"), competencies: 0, optional: [], dutyAreas: 0, problem: "" };
    out.courses.push(c);
    c.problem = csRowProblem_(code, cell(r, "word"), c.title, cell(r, "export_file"));
    let rubrics = null;
    if (!c.problem) {
      try {
        rubrics = courseRubricsFromExport_(_csExportFiles_(cfg, cell(r, "export_file")), code);
        if (!rubrics.length) c.problem = "the export has no task pages";
      } catch (e) {
        c.problem = String(e && e.message || e);
      }
    }
    if (c.problem) {
      Logger.log("[S51c] Row " + c.row + " (" + code + "): " + c.problem + ".");
      return;
    }
    if (others === null) {
      const all = _loadAllRubrics_() || {};
      others = Object.keys(all).map(function (k) { return all[k]; }).filter(function (x) { return x.course !== code; });
    }
    cxFillQuestions_(rubrics, others);
    c.competencies = rubrics.length;
    c.optional = rubrics.filter(function (x) { return x.required === "O"; }).map(function (x) { return x.task_number; });
    c.dutyAreas = rubrics.map(function (x) { return x.duty_area; }).filter(function (d, j, a) { return a.indexOf(d) === j; }).length;
    Logger.log("[S51c] Row " + c.row + " (" + code + " " + c.title + "): " + c.competencies + " competencies in " +
      c.dutyAreas + " duty areas; optional: " + (c.optional.join(", ") || "none") + "; without skill questions: " +
      (rubrics.filter(function (x) { return !x.skill_questions.length; }).map(function (x) { return x.task_number; }).join(", ") || "none") + ".");
    if (!write) return;
    csReplaceCourseRows_(ss.getSheetByName(TABS.competencyRubrics), code, rubrics.map(crRowOf_));
    csReplaceCourseRows_(ss.getSheetByName(TABS.competencyRegistry), code,
      rubrics.map(function (x) { return courseRegistryRow_(x, c.title); }));
    _csAddSchoolCourse_(code, cell(r, "word"));
    const set = function (h, v) { if (col(h) !== -1) sheet.getRange(c.row, col(h) + 1).setValue(v); };
    set("competencies", c.competencies);
    set("optional", c.optional.join(", "));
    set("updated_at", new Date());
    set("note", "Started from " + cell(r, "export_file"));
    set("status", COURSES_LIVE);
    Logger.log("[S51c] Started " + code + ": its rubrics and registry rows are in, and it is in SCHOOL_COURSES.");
  });
  if (write && out.courses.some(function (c) { return !c.problem; })) {
    SpreadsheetApp.flush();
    _invalidateRubricCache_();
    try { CacheService.getScriptCache().remove(COMPETENCY_REGISTRY_CACHE_KEY); } catch (e) { /* non-fatal */ }
    coursesTabForget_();
  }
  if (!out.courses.length) Logger.log("[S51c] No course waits to start: every row in " + COURSES_TAB + " is LIVE.");
  return out;
}

/** Why a Courses row can't start, or "". */
function csRowProblem_(code, word, title, exportFile) {
  if (!/^\d{4}$/.test(code)) return "the code isn't four digits";
  if (COURSE_TABLE.some(function (t) { return t.code === code; })) return "the course is built in: run importCourseData() for it";
  if (!title) return "the row has no title";
  if (!/^[A-Za-z][A-Za-z -]*$/.test(word)) return "the word (the word a class's course name uses for it) is missing or not letters";
  if (!exportFile) return "the row has no export_file";
  return "";
}

// The export's text files ({ path: text }), found by name in the teacher
// folder, then all of Drive.
function _csExportFiles_(cfg, name) {
  let file = null;
  if (cfg.teacherFolderId) {
    try {
      const it = DriveApp.getFolderById(cfg.teacherFolderId).getFilesByName(name);
      if (it.hasNext()) file = it.next();
    } catch (e) { Logger.log("[S51c] Couldn't search the teacher folder: " + e.message); }
  }
  if (!file) {
    const it = DriveApp.getFilesByName(name);
    if (it.hasNext()) file = it.next();
  }
  if (!file) throw new Error("no file named " + name + " in Drive");
  const blob = file.getBlob().setContentType("application/zip");
  const files = {};
  Utilities.unzip(blob).forEach(function (b) {
    if (CS_TEXT_EXTENSIONS.test(b.getName())) files[b.getName()] = b.getDataAsString("UTF-8");
  });
  return files;
}

/**
 * A competency tab with one course's rows replaced by rows (added at the
 * end). The first column is the competency ID, kept as text (competencyIdText_,
 * 32), and a row is the course's when its ID starts with "<code>-".
 */
function csReplaceCourseRows_(sheet, code, rows) {
  if (!sheet) throw new Error("a competency tab is missing: run createModule2Tabs_() first");
  const values = sheet.getDataRange().getValues();
  const width = Math.max(values[0].length, rows.length ? rows[0].length : 0);
  const pad = function (r) { r = r.slice(0, width); while (r.length < width) r.push(""); return r; };
  const keep = values.slice(1).map(function (r) {
    const id = competencyIdText_(r[0]);
    return id ? [id].concat(r.slice(1)) : r;
  }).filter(function (r) {
    return r.some(function (v) { return String(v).trim() !== ""; }) && String(r[0]).split("-")[0] !== code;
  });
  const all = keep.concat(rows).map(pad);
  if (values.length > 1) sheet.getRange(2, 1, values.length - 1, values[0].length).clearContent();
  if (!all.length) return;
  sheet.getRange(2, 1, all.length, 1).setNumberFormat("@");
  sheet.getRange(2, 1, all.length, width).setValues(all);
}

// Adds code=word to SCHOOL_COURSES, from the setting as it is now.
function _csAddSchoolCourse_(code, word) {
  const courses = schoolProfile_(freshConfigValues_()).courses;
  if (courses.some(function (c) { return c.code === code; })) return;
  setSharedConfigValue_("SCHOOL_COURSES", courses.concat([{ code: code, word: word }]).map(function (c) {
    return c.code + (c.word ? "=" + c.word : "");
  }).join(","));
}
