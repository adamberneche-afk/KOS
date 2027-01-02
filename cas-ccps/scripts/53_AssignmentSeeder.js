/**
 * ================================================================
 * 53_AssignmentSeeder.js — CAS-CCPS
 * BOUND TO: Central Ledger (cas-ccps:central-ledger)
 * PURPOSE: Writes LIVE TeacherMatrix assignments from the repo's unit and lesson data, without Studio Flow 1.
 * ================================================================
 *
 * Writes LIVE TeacherMatrix assignments straight from the repo's unit
 * rubrics (53b_UnitAssignmentData.js, generated with
 * curriculum/unit-rubrics/), without Studio Flow 1. Seen live 2026-10-06:
 * the only RubricQueue row (2026-09-02) was still PENDING_EXTRACTION, that
 * day's rubric submission never reached the queue, and the registered
 * Teacher Matrix had no TeacherMatrix tab, so no assignment could go LIVE
 * and the roster import had no Config ID.
 *
 *   previewAssignmentSeed()  lists what would be written. Changes nothing.
 *   previewAssignmentRefresh() / refreshAssignments()  bring rows already in
 *                            the TeacherMatrix up to the repo's criteria.
 *   seedAssignments()        writes them: one LIVE row per unit and course,
 *                            with its prompt-template Doc, in the matrix
 *                            MatrixRegistry names for this teacher (adding
 *                            the TeacherMatrix tab if it is missing).
 *
 * Which units: the Script Property SEED_UNITS ("S1-U1", or the teacher's
 * lessons by key, "8175-L06,8177-employee-handbook-operations"), else each
 * course's assignment for today plus any lesson LessonSchedule (55) starts in
 * the next 7 days. A lesson's Config ID is "CAS-8175-L06" (lessonConfigId_). A unit and course already in
 * the TeacherMatrix is never written again. Config IDs are "CAS-<unit>-<code>"
 * (CAS-S1-U1-8175), so each one is the same in every run.
 *
 * FERPA: teacher-level only. Nothing here reads or writes student data.
 */

// The tab's header row is 00_SharedConfig.js's TM_HEADERS (StudentObjectives,
// last, is what the Student Dashboard's reflection questions quote).

function previewAssignmentSeed() { return runRecorded_("previewAssignmentSeed", previewAssignmentSeedRecorded_, this, arguments); }
function previewAssignmentSeedRecorded_() {
  return seedAssignments_({ apply: false });
}

function seedAssignments() {
  return seedAssignments_({ apply: true });
}

/** "CAS-S1-U1-8175": text, so Sheets keeps it as written. */
function assignmentConfigId_(unitId, code) {
  return "CAS-" + unitId + "-" + code;
}

/**
 * @param {{apply?: boolean, today?: Date, units?: string[]}} opts
 * @returns {{apply, planned: Object[], skipped: Object[], written: number, message: string}}
 */
function seedAssignments_(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const result = { apply: apply, planned: [], skipped: [], written: 0, message: "" };

  const matrix = _asTeacherMatrix_(ss, cfg);
  if (!matrix.ss) {
    result.message = "No Teacher Matrix in MatrixRegistry for this teacher. Nothing seeded.";
    Logger.log("[S53] " + result.message);
    return result;
  }

  const units = _asUnits_(opts);
  const sheet = matrix.ss.getSheetByName(TABS.teacherMatrix);
  const existing = {};
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 12).getValues().forEach(r => {
      existing[String(r[0]).trim()] = String(r[11]).trim();
    });
  }

  schoolCourseCodes_().forEach(code => {
    (units[code] || []).forEach(unitId => {
      const found = _asAssignment_(unitId, code);
      if (found === "OTHER_COURSE") return;
      const configId = found ? found.configId : assignmentConfigId_(unitId, code);
      if (!found) { result.skipped.push({ configId: configId, reason: "NOT_IN_COURSE" }); return; }
      if (existing[configId]) {
        result.skipped.push({ configId: configId, reason: "ALREADY_IN_MATRIX (" + existing[configId] + ")" });
        return;
      }
      const a = found.a;
      result.planned.push({ a: a, configId: configId, unitName: a.unitName, courseName: a.courseName,
        competencies: a.milestoneCompetencyIds.filter(Boolean).join(", ") });
    });
  });

  if (apply && result.planned.length) {
    const tab = sheet || _asAddTab_(matrix.ss);
    const folder = _asParentFolder_(matrix.ss.getId());
    result.planned.forEach(p => {
      const a = p.a;
      const doc = DocumentApp.create(a.unitName + " (" + a.code + ") — Prompt template");
      doc.getBody().setText(a.promptText);
      const written = doc.getBody().getText();
      doc.saveAndClose();
      _asMarkDoc_(doc.getId(), written);
      if (folder) DriveApp.getFileById(doc.getId()).moveTo(folder);
      const row = [
        p.configId, a.unitName, a.tier, a.persona,
        a.milestones[0], a.milestones[1], a.milestones[2], a.milestones[3],
        a.definitionOfDone, matrix.teacherEmail, new Date(), "LIVE",
        doc.getId(), a.subject, a.courseName,
        a.milestoneCompetencyIds[0], a.milestoneCompetencyIds[1],
        a.milestoneCompetencyIds[2], a.milestoneCompetencyIds[3], a.unitId || a.key,
        _asObjectivesJson_(a)
      ];
      const at = tab.getLastRow() + 1;
      // Text first: Sheets reads "8175-1" as a date (competencyIdText_, 00).
      tab.getRange(at, 1, 1, row.length).setNumberFormat("@");
      tab.getRange(at, 11).setNumberFormat("yyyy-mm-dd hh:mm");
      tab.getRange(at, 1, 1, row.length).setValues([row]);
      result.written++;
    });
  }

  result.message = (apply
    ? "Wrote " + result.written + " LIVE assignment(s)"
    : "DRY RUN: " + result.planned.length + " assignment(s) would be written LIVE") +
    " to the TeacherMatrix in " + matrix.ss.getName() + "; " + result.skipped.length + " skipped.";
  Logger.log("[S53] " + result.message);
  result.planned.forEach(p => Logger.log("[S53]   " + p.configId + "  " + p.unitName + " — " + p.courseName +
    " (competencies: " + p.competencies + ")"));
  result.skipped.forEach(s => Logger.log("[S53]   skip " + s.configId + ": " + s.reason));
  return result;
}

/**
 * A pacing-guide unit ("S1-U1") or one of the teacher's lessons ("8175-L06",
 * 55b) for a course: { a, configId }, "OTHER_COURSE" for a lesson of the
 * other course, or null.
 */
// ---------------------------------------------------------------------------
// Refresh: an assignment already in the TeacherMatrix is never written again
// by seedAssignments(), so a fix to its criteria in the repo never reached it
// (2026-10-19: L07 graded peer replies Flow 2 can't see, and two of its
// competencies had no criteria). This rewrites the milestones, the
// Definition of Done, the milestone competency IDs and the "I can"
// objectives (2026-10-24) of each row whose ConfigID the repo knows, where
// they differ, and the task text in the row's prompt doc, which new student
// docs are made from. Lessons, their parts (68) and units alike. Flow 2 reads
// the row when a student submits (37), so the next submission uses it; a
// FlowInput row already written, and a student doc already made, keep their
// text. Nothing else in the row changes.
//
//   previewAssignmentRefresh()  lists each row that would change, and which
//                               fields. Changes nothing.
//   refreshAssignments()        writes them.
//
// An update's own steps (35d) run it with keepEdited: a prompt doc someone has
// edited since KOS last wrote it keeps its text. KOS knows by the mark it
// leaves in the doc's description (_asMarkDoc_). Run by hand, it writes over.
//
// Every row's criteria are written first. Opening the prompt docs is the slow
// part: past AS_REFRESH_BUDGET_MS a run stops and says how many are left, and
// refreshAssignments() run again within the hour opens only those, and any
// that couldn't be opened.
// ---------------------------------------------------------------------------
const AS_REFRESH_COLS_ = { MILESTONES: TM.MILESTONE_1, DOD: TM.DOD, PROMPT_DOC: TM.PROMPT_TEMPLATE_ID,
  COMP_IDS: TM.MILESTONE_1_COMPETENCY_ID, OBJECTIVES: TM.STUDENT_OBJECTIVES }; // 0-based, 00's TM
const AS_REFRESH_BUDGET_MS = 4.5 * 60 * 1000;
const AS_REFRESH_CHECKED_KEY = "assignment-refresh-checked"; // script cache: { prompt doc ID: its task text's hash } an unfinished refresh has done

// The assignment's "I can" objectives as the TeacherMatrix keeps them: JSON,
// keys in a fixed order so an unchanged set compares equal. "" with none.
function _asObjectivesJson_(a) {
  const o = (a && a.objectives) || {};
  const keys = Object.keys(o).sort();
  if (!keys.length) return "";
  const out = {};
  keys.forEach(k => { out[k] = o[k]; });
  return JSON.stringify(out);
}

function previewAssignmentRefresh() { return runRecorded_("previewAssignmentRefresh", previewAssignmentRefreshRecorded_, this, arguments); }
function previewAssignmentRefreshRecorded_() {
  return refreshAssignments_({ apply: false });
}

function refreshAssignments() {
  return refreshAssignments_({ apply: true });
}

/** ConfigID -> repo assignment, for every lesson, lesson part and unit the repo has. */
function _asByConfigId_() {
  const out = {};
  const lessons = lessonAll_() || {};
  Object.keys(lessons).forEach(k => {
    out[lessonConfigId_(k)] = lessons[k];
    (lessonPartsOf_(k) || []).forEach(p => { out[p.configId] = p.a; }); // 68
  });
  Object.keys(UNIT_ASSIGNMENTS).forEach(k => {
    const a = UNIT_ASSIGNMENTS[k];
    const cut = k.lastIndexOf("_");
    out[assignmentConfigId_(k.slice(0, cut), k.slice(cut + 1))] = a;
  });
  return out;
}

function refreshAssignments_(opts) {
  const apply = !!(opts && opts.apply === true);
  const started = Date.now(), budgetMs = (opts && opts.budgetMs) || AS_REFRESH_BUDGET_MS;
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const result = { apply: apply, changed: [], unchanged: 0, notInRepo: 0, docsLeft: 0, docsFailed: 0, docsKept: 0, message: "" };
  const matrix = _asTeacherMatrix_(ss, cfg);
  const sheet = matrix.ss && matrix.ss.getSheetByName(TABS.teacherMatrix);
  if (!sheet || sheet.getLastRow() < 2) {
    result.message = "No TeacherMatrix rows for this teacher. Nothing to refresh.";
    Logger.log("[S53] " + result.message);
    return result;
  }
  lessonsTabSure_(); // 55c
  const repo = _asByConfigId_();
  const width = AS_REFRESH_COLS_.OBJECTIVES + 1;
  // The header for the objectives column on a sheet made before it existed.
  if (apply && String(sheet.getRange(1, AS_REFRESH_COLS_.OBJECTIVES + 1).getValue()).trim() === "") {
    sheet.getRange(1, AS_REFRESH_COLS_.OBJECTIVES + 1).setValue(TM_HEADERS[AS_REFRESH_COLS_.OBJECTIVES]).setFontWeight("bold");
  }
  const known = [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(width, sheet.getLastColumn())).getValues();
  rows.forEach((r, i) => {
    const configId = String(r[0]).trim();
    const a = repo[configId];
    if (!a) { result.notInRepo++; return; }
    const fields = [];
    known.push({ configId: configId, a: a, fields: fields, promptDocId: String(r[AS_REFRESH_COLS_.PROMPT_DOC] || "").trim() });
    const want = {
      milestones: a.milestones.slice(0, 4),
      dod: a.definitionOfDone,
      ids: a.milestoneCompetencyIds.slice(0, 4).map(v => v || ""),
      objectives: _asObjectivesJson_(a),
    };
    const have = {
      milestones: r.slice(AS_REFRESH_COLS_.MILESTONES, AS_REFRESH_COLS_.MILESTONES + 4).map(v => String(v).trim()),
      dod: String(r[AS_REFRESH_COLS_.DOD]).trim(),
      ids: r.slice(AS_REFRESH_COLS_.COMP_IDS, AS_REFRESH_COLS_.COMP_IDS + 4).map(competencyIdText_),
      objectives: String(r[AS_REFRESH_COLS_.OBJECTIVES] || "").trim(),
    };
    if (want.milestones.some((m, j) => m.trim() !== have.milestones[j])) fields.push("competencies and task requirements");
    if (want.dod.trim() !== have.dod) fields.push("definition of done");
    if (want.ids.some((m, j) => m !== have.ids[j])) fields.push("competency IDs");
    if (want.objectives !== have.objectives) fields.push("objectives");
    if (!apply || !fields.length) return;
    const at = i + 2;
    sheet.getRange(at, AS_REFRESH_COLS_.MILESTONES + 1, 1, 5).setValues([want.milestones.concat([want.dod])]);
    // Text first: Sheets reads "8175-1" as a date (competencyIdText_, 00).
    const ids = sheet.getRange(at, AS_REFRESH_COLS_.COMP_IDS + 1, 1, 4);
    ids.setNumberFormat("@");
    ids.setValues([want.ids]);
    const obj = sheet.getRange(at, AS_REFRESH_COLS_.OBJECTIVES + 1);
    obj.setNumberFormat("@");
    obj.setValue(want.objectives);
  });

  // The task text new student docs are made from (02 reads the prompt doc),
  // so an assignment seeded before a task change gets it too. Only the
  // template changes: docs already made for students keep their text.
  const cache = CacheService.getScriptCache();
  const checked = apply ? JSON.parse(cache.get(AS_REFRESH_CHECKED_KEY) || "{}") : {};
  let opened = 0;
  known.forEach(k => {
    // By its task text, so a doc done before its lesson changed again is checked again.
    const text = _wupHash_(String(k.a.promptText)); // 55
    k.docOk = !k.promptDocId || !k.a.promptText || checked[k.promptDocId] === text;
    if (k.docOk) return;
    if (opened > 0 && Date.now() - started > budgetMs) { result.docsLeft++; return; } // at least one a run
    opened++;
    const doc = _asRefreshDoc_(k, apply, !!(opts && opts.keepEdited));
    if (doc === "failed") { result.docsFailed++; return; }
    if (doc === "edited") result.docsKept++;
    if (doc === "stale") k.fields.push("task text");
    k.docOk = true;
    checked[k.promptDocId] = text;
  });
  if (apply && (result.docsLeft || result.docsFailed)) cache.put(AS_REFRESH_CHECKED_KEY, JSON.stringify(checked), 3600);
  else if (apply) cache.remove(AS_REFRESH_CHECKED_KEY);

  result.changed = known.filter(k => k.fields.length)
    .map(k => ({ configId: k.configId, unitName: k.a.unitName, fields: k.fields.join(", ") }));
  result.unchanged = known.filter(k => !k.fields.length && k.docOk).length;
  result.message = (apply ? "Refreshed " : "DRY RUN: would refresh ") + result.changed.length +
    " assignment(s) from the repo; " + result.unchanged + " already current, " + result.notInRepo + " not from the repo (left alone)." +
    (result.docsFailed ? " " + result.docsFailed + " prompt doc(s) could not be opened or changed (see the lines above)" +
      (apply ? "; refreshAssignments() run again tries them again." : ".") : "") +
    (result.docsKept ? " " + result.docsKept + " prompt doc(s) edited by hand kept their text." : "") +
    (!result.docsLeft ? "" : " Out of time with " + result.docsLeft + " prompt doc(s) not checked. " +
      (apply ? "Run refreshAssignments() again now: it carries on from there." : "refreshAssignments() checks them all, over more than one run if it needs to."));
  Logger.log("[S53] " + result.message);
  result.changed.forEach(c => Logger.log("[S53]   " + c.configId + ": " + c.fields));
  return result;
}

/** An assignment's prompt doc against its task text: "current", "stale" (with apply, now rewritten), "edited" (with keepEdited, left as it is) or "failed". */
function _asRefreshDoc_(k, apply, keepEdited) {
  try {
    const doc = DocumentApp.openById(k.promptDocId);
    const text = doc.getBody().getText();
    const current = text.trim() === String(k.a.promptText).trim();
    if (apply && keepEdited) {
      const mark = AS_DOC_MARK_RE.exec(DriveApp.getFileById(k.promptDocId).getDescription() || "");
      const known = mark && mark[1] === _asDocHash_(text);
      if (current && !known) _asMarkDoc_(k.promptDocId, text); // so a later edit is known for one
      if (!current && mark && !known) return "edited";
    }
    if (current) return "current";
    if (apply) {
      _asMarkDoc_(k.promptDocId, null); // no mark while it is written: a run stopped here leaves a doc the next one rewrites
      doc.getBody().setText(k.a.promptText);
      const written = doc.getBody().getText();
      doc.saveAndClose();
      _asMarkDoc_(k.promptDocId, written);
    }
    return "stale";
  } catch (e) {
    Logger.log("[S53] Prompt doc for " + k.configId + " not refreshed: " + e.message);
    return "failed";
  }
}

// The text KOS last wrote to a prompt doc, as the doc gives it back, in a mark
// in the doc's description (null clears it). A mark that can't be written isn't an error: a doc
// without one is taken as KOS's own text.
const AS_DOC_MARK_RE = /\[KOS text (\d+)\]/;
function _asDocHash_(text) { return String(_wupHash_(String(text).trim())); } // 55
function _asMarkDoc_(docId, text) {
  try {
    DriveApp.getFileById(docId).setDescription(text === null ? "" : "KOS made this document and keeps its text up to date. " +
      "An update to KOS leaves text you have edited here alone. [KOS text " + _asDocHash_(text) + "]");
  } catch (e) {
    Logger.log("[S53] A prompt doc's description couldn't be set: " + e.message);
  }
}

function _asAssignment_(id, code) {
  // A lesson's part ("8177-…-P2", 68) seeds like a lesson of its own.
  const part = partOfConfigId_(casConfigId_(id));
  if (part) return part.part.a.code === code ? { a: part.part.a, configId: part.part.configId } : "OTHER_COURSE";
  const lessons = lessonAll_() || {};
  if (lessons[id]) {
    return lessons[id].code === code ? { a: lessons[id], configId: lessonConfigId_(id) } : "OTHER_COURSE";
  }
  const a = UNIT_ASSIGNMENTS[id + "_" + code];
  return a ? { a: a, configId: assignmentConfigId_(id, code) } : null;
}

/**
 * { "8175": [id...], "8177": [...] } from SEED_UNITS (unit IDs or lesson
 * keys), else each course's assignment for today plus any scheduled lesson
 * (55) starting in the next 7 days, so a lesson can be seeded the day before.
 */
function _asUnits_(opts) {
  // A course with no lessons and no unit rubrics (8110 until its lessons are written) has nothing to seed.
  const seedable = function (code) {
    return lessonOrder_(code).length > 0 ||
      Object.keys(UNIT_ASSIGNMENTS).some(function (k) { return k.slice(-code.length - 1) === "_" + code; });
  };
  const prop = opts.units ||
    String(PropertiesService.getScriptProperties().getProperty("SEED_UNITS") || "")
      .split(",").map(s => s.trim()).filter(Boolean);
  if (prop.length) {
    const all = {};
    schoolCourseCodes_().filter(seedable).forEach(code => { all[code] = prop; });
    return all;
  }
  const now = opts.today || new Date();
  const today = localYmd_(now);
  const soon = localYmd_(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const out = {};
  schoolCourseCodes_().filter(seedable).forEach(code => {
    const unit = resolveUnitForCourseDate_(today, code); // 31
    out[code] = unit ? [unit.lesson_unit_id] : [];
    (_lsRows_()[code] || []).forEach(r => {
      if (r.start > today && r.start <= soon && out[code].indexOf(r.key) === -1) out[code].push(r.key);
    });
  });
  return out;
}

/** The teacher's matrix from MatrixRegistry: { ss, teacherEmail }. */
function _asTeacherMatrix_(ss, cfg) {
  const reg = ss.getSheetByName(cfg.tabs.matrixRegistry);
  if (!reg || reg.getLastRow() < 2) return {};
  const want = String(cfg.teacherEmail || "").trim().toLowerCase();
  const rows = reg.getRange(2, 1, reg.getLastRow() - 1, 3).getValues()
    .filter(r => String(r[2] || "").trim());
  const row = rows.filter(r => !want || String(r[1]).trim().toLowerCase() === want)[0] || rows[0];
  if (!row) return {};
  return { ss: SpreadsheetApp.openById(String(row[2]).trim()), teacherEmail: String(row[1]).trim().toLowerCase() };
}

function _asAddTab_(matrixSs) {
  const tab = matrixSs.insertSheet(TABS.teacherMatrix);
  tab.getRange(1, 1, 1, TM_HEADERS.length).setValues([TM_HEADERS]).setFontWeight("bold");
  tab.setFrozenRows(1);
  return tab;
}

function _asParentFolder_(fileId) {
  try {
    const parents = DriveApp.getFileById(fileId).getParents();
    return parents.hasNext() ? parents.next() : null;
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Video links in docs already made (2026-10-24)
//
// A lesson's video links (curriculum/lessons/VIDEO_LINKS.json, through the
// generator into LESSON_ASSIGNMENTS[key].videos and its task text) reach new
// student docs through the prompt doc (refreshAssignments). A doc already
// made keeps its old task text, so these add "Video: <title> (<url>)" as a
// link under the task's "Watch" line in each of that lesson's student docs
// (found through StudentAssignments, 54). Only the assignment part changes:
// the search stops at the "Your response" heading, so a student's own
// writing is never touched. A doc that already has the link is left alone,
// so running it again is safe. Logs counts per lesson, never names or IDs.
// ---------------------------------------------------------------------------
function previewVideoLinkRefresh() { return runRecorded_("previewVideoLinkRefresh", previewVideoLinkRefreshRecorded_, this, arguments); }
function previewVideoLinkRefreshRecorded_() {
  return videoLinkRefresh_({ apply: false });
}

function applyVideoLinkRefresh() {
  return videoLinkRefresh_({ apply: true });
}

function videoLinkRefresh_(opts) {
  const apply = !!(opts && opts.apply === true);
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const lessons = lessonAll_() || {};
  const byConfig = {};
  Object.keys(lessons).forEach(k => {
    if ((lessons[k].videos || []).length) byConfig[lessonConfigId_(k)] = { key: k, videos: lessons[k].videos };
  });
  const result = { apply: apply, lessons: {}, message: "" };
  if (!Object.keys(byConfig).length) {
    result.message = "No lesson has a video link yet (curriculum/lessons/VIDEO_LINKS.json). Nothing to do.";
    Logger.log("[S53] " + result.message);
    return result;
  }
  const assigned = readStudentAssignments_(ss).byStudent;
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const rows = ledger && ledger.getLastRow() > 1 ? ledger.getDataRange().getValues().slice(1) : [];
  rows.forEach(row => {
    const lesson = byConfig[assigned[String(row[LEDGER.CONFIG_ID] || "").trim()]];
    if (!lesson) return;
    const counts = result.lessons[lesson.key] || (result.lessons[lesson.key] =
      { added: 0, alreadyHas: 0, noWatchLine: 0, unreadable: 0 });
    const fileId = String(row[LEDGER.FILE_ID] || "").trim();
    let doc;
    try {
      doc = DocumentApp.openById(fileId);
    } catch (e) {
      counts.unreadable++;
      return;
    }
    const body = doc.getBody();
    const text = body.getText();
    const missing = lesson.videos.filter(v => text.indexOf(v.url) === -1);
    if (!missing.length) { counts.alreadyHas++; return; }
    const at = _asFindTaskLine_(body, /\bWatch\b/);
    if (!at) { counts.noWatchLine++; return; }
    counts.added++;
    if (!apply) return;
    missing.slice().reverse().forEach(v => {
      const line = "Video: " + v.title + " (" + v.url + ")";
      const para = at.container.insertParagraph(at.index + 1, line);
      try { para.setAttributes(at.paragraph.getAttributes()); } catch (e) { /* keeps the default style */ }
      const start = line.indexOf(v.url);
      para.editAsText().setLinkUrl(start, start + v.url.length - 1, v.url);
    });
    doc.saveAndClose();
  });
  result.message = (apply ? "Added" : "Would add") + " video links: " +
    Object.keys(result.lessons).map(k => k + " " + JSON.stringify(result.lessons[k])).join("; ");
  Logger.log("[S53] " + result.message);
  return result;
}

// The first paragraph matching `re` in the assignment part of a doc (before
// the "Your response" heading), searching inside tables too.
// { container, index, paragraph } or null.
function _asFindTaskLine_(body, re) {
  let stop = false;
  const walk = container => {
    for (let i = 0; i < container.getNumChildren() && !stop; i++) {
      const child = container.getChild(i);
      const type = child.getType();
      if (type === DocumentApp.ElementType.TABLE) {
        for (let r = 0; r < child.getNumRows(); r++) {
          for (let c = 0; c < child.getRow(r).getNumCells(); c++) {
            const hit = walk(child.getRow(r).getCell(c));
            if (hit || stop) return hit;
          }
        }
        continue;
      }
      if (type !== DocumentApp.ElementType.PARAGRAPH && type !== DocumentApp.ElementType.LIST_ITEM) continue;
      const t = child.getText();
      if (t.trim() === DOC_RESPONSE_HEADING || t.indexOf("YOUR RESPONSE BEGINS HERE") !== -1) { stop = true; return null; }
      if (re.test(t)) return { container: container, index: i, paragraph: child };
    }
    return null;
  };
  return walk(body);
}
