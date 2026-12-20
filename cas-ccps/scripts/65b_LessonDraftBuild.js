// =============================================================================
// FILE: 65b_LessonDraftBuild.js
// BOUND TO: Teacher Dashboard standalone web app (cas-ccps:teacher-dashboard)
// TRIGGERS: none; 65's submit and review call it.
//
// PURPOSE: a lesson draft built in the Ledger, with no repo step (phase 3 of
// meta/PLAN_COURSE_LIBRARY_2026-12.md). A submitted draft is built at once with
// the repo builder's own rules (55d) and comes back PROPOSED: the built task,
// with its "What your work needs to show" list, and the milestones the
// checker grades. Accepting it writes the lesson as a LIVE row of the
// Ledger's Lessons tab (55c), which every project reads in place of the
// built-in lesson, adds a new lesson to LessonSchedule (undated), and the
// draft is MERGED. With the Script Property LESSON_DRAFTS_BUILD set to REPO,
// drafts go through the repo import instead (tools/cas-ccps/import-lesson-drafts.js).
//
// What only the repo builder can make is refused here, in the teacher's words:
// a task left to a brief (the import drafts it), and an edit to a lesson with
// parts (its parts are built from the lesson files).
//
// A new lesson's record: its key from 65 (_ldNewKey_), its title as the unit
// name, the subject, course name and checker persona of the course's other
// lessons, and a one-period plan of the warm-up, the activity and the
// assignment. It goes at the end of the course's order.
//
// DATA BOUNDARY: lesson definitions only. The row's updated_by is the
// teacher's account, as LessonDrafts' submitted_by is; no student data.
// =============================================================================

const LDB_PROPERTY = "LESSON_DRAFTS_BUILD";
const LDB_LEDGER = "LEDGER"; // a proposal built here says so (builtIn)
const LDB_REPO = "REPO";
const LDB_CELL_MAX = 50000; // a Sheets cell's limit
const LDB_SELF_PACED = "Self-paced: the assignment, on the Student Dashboard.";

/** True when this deployment builds accepted drafts into its own Lessons tab: unless LESSON_DRAFTS_BUILD is REPO. */
function ldBuildsInLedger_() {
  return String(PropertiesService.getScriptProperties().getProperty(LDB_PROPERTY) || "").trim().toUpperCase() !== LDB_REPO;
}

/**
 * The lesson a draft makes: { record, card } or { issues: [] }. rubrics is
 * _loadAllRubrics_()'s map (32), or null when the tab can't be read.
 */
function ldBuildLesson_(d, rubrics) {
  const f = d.fields || {};
  if (!rubrics) return { issues: ["The VDOE task list (CompetencyRubrics) can't be read, so the lesson can't be built."] };
  const comps = [];
  const issues = [];
  (f.competencyIds || []).forEach(function (id) {
    if (rubrics[id]) comps.push(rubrics[id]);
    else issues.push(id + " is not in the VDOE task list (CompetencyRubrics).");
  });
  if (issues.length) return { issues: issues };

  let a, grading = "", objectives = {};
  if (d.kind === "NEW") {
    if (!String(f.promptText || "").trim()) {
      return { issues: ["Write the student task itself: a task left to a brief is drafted by the repo import, not here."] };
    }
    a = _ldbNewRecord_(d);
  } else {
    const base = lessonGet_(d.lessonKey);
    if (!base) return { issues: ["The lesson isn't in this deployment's lesson data."] };
    if ((lessonParts_(d.lessonKey) || []).length) {
      return { issues: ["This lesson has parts, which are built from its lesson files; its change goes through the repo import."] };
    }
    a = JSON.parse(JSON.stringify(base));
    a.promptText = f.promptText;
    a.warmupAnchor = f.warmupAnchor;
    // An 8177 objective is its plan's first numbered line; the form shows it without the number.
    if (String(base.objective || "").replace(/^\d+\.\s+/, "") !== f.objective) a.objective = f.objective;
    a.vocabulary = f.vocabulary;
    a.competencyIds = (f.competencyIds || []).slice();
    _ldbWarmup_(a.plan, f.warmupAnchor);
    grading = _ldbGrading_(base.definitionOfDone);
    objectives = base.objectives || {};
  }
  try {
    a.definitionOfDone = lessonApplyTiers_(a, comps,
      { primary: f.primary, secondary: f.secondary || [], tertiary: f.tertiary || [] },
      grading, a.vocabulary, objectives, "The tiers: ");
  } catch (e) {
    return { issues: [String(e.message || e)] };
  }
  const record = a;
  if (JSON.stringify(record).length > LDB_CELL_MAX) {
    return { issues: ["The built lesson is longer than one sheet cell holds; shorten the student task."] };
  }
  const card = lessonsPlainCard_(record, null);
  card.iCan.forEach(function (c) { c.text = record.objectives[c.id] || ""; });
  return { record: record, card: card };
}

/** What a PROPOSED draft shows: the built task, and the competencies and task requirements the checker grades. */
function ldBuildProposal_(built) {
  const r = built.record;
  return {
    proposal: { builtIn: LDB_LEDGER, fields: { promptText: r.promptText } },
    note: "Built here, with the same rules as the repo builder. Accept it and it goes live in this deployment's " +
      "Lessons tab at once. The checker grades these competencies and task requirements:\n" +
      r.milestones.map(function (m, i) { return criterionLabel_(r.milestoneCompetencyIds[i], i + 1) + ": " + m; }).join("\n"),
  };
}

/**
 * Builds the draft again and makes it the lesson's LIVE row in the Lessons
 * tab, the earlier LIVE row for its key marked REPLACED. { success } or
 * { success: false, error }.
 */
function ldMakeLive_(cfg, d) {
  const built = ldBuildLesson_(d, _loadAllRubrics_());
  if (built.issues) return { success: false, error: "The lesson can't be built: " + built.issues.join("; ") };
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  let sheet = ss.getSheetByName(LESSONS_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(LESSONS_TAB);
    sheet.getRange(1, 1, 1, LESSONS_TAB_HEADERS.length).setValues([LESSONS_TAB_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  const values = sheet.getDataRange().getValues();
  const head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const col = {};
  LESSONS_TAB_HEADERS.forEach(function (h) { col[h] = head.indexOf(h); });
  if (col.key === -1 || col.status === -1) return { success: false, error: "The Lessons tab's header has no key or status column." };
  values.slice(1).forEach(function (r, i) {
    if (String(r[col.key]).trim() === d.lessonKey && String(r[col.status]).trim().toUpperCase() === LESSONS_LIVE) {
      sheet.getRange(i + 2, col.status + 1).setValue("REPLACED");
    }
  });
  const row = {
    key: d.lessonKey, course: String(d.course), status: LESSONS_LIVE, position: "",
    record_json: JSON.stringify(built.record), parts_json: "", card_json: JSON.stringify(built.card),
    updated_at: new Date(), updated_by: String(Session.getActiveUser().getEmail() || ""), note: "Draft " + d.draftId,
  };
  sheet.appendRow(head.map(function (h) { return row[h] !== undefined ? row[h] : ""; }));
  _ldbScheduleRow_(ss, d.course, d.lessonKey, built.record.unitName);
  SpreadsheetApp.flush();
  lessonsTabForget_();
  return { success: true };
}

// A lesson not yet in LessonSchedule gets its row (undated), so it is listed
// in the 📅 Lessons panel to date, as seedLessonSchedule (55) would add it.
function _ldbScheduleRow_(ss, course, key, title) {
  const sheet = ss.getSheetByName(TABS.lessonSchedule);
  if (!sheet) return;
  const last = sheet.getLastRow();
  const keys = last > 1 ? sheet.getRange(2, 2, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
  if (keys.indexOf(key) !== -1) return;
  sheet.getRange(last + 1, 1, 1, 7).setNumberFormat("@")
    .setValues([[String(course), key, String(title || key), "", casConfigId_(key), "", ""]]);
}

// A new lesson's record, before its tiers are applied.
function _ldbNewRecord_(d) {
  const f = d.fields;
  const course = String(d.course);
  const sibling = lessonOrder_(course).map(lessonGet_).filter(Boolean)[0] || {};
  const row = courseInfo_(course);
  const courseName = sibling.courseName || course + (row ? " " + row.title : "");
  const title = String(f.title).trim();
  const task = String(f.promptText).trim();
  return {
    key: d.lessonKey, code: course, lessonId: d.lessonKey.slice(course.length + 1).toUpperCase(),
    unitName: title, subject: sibling.subject || (row && row.subject) || "CTE", courseName: courseName, tier: "Tier 1 Core",
    persona: sibling.persona || (row && row.persona) || "A " + courseName + " teacher: specific, encouraging, and strict about evidence.",
    objective: f.objective, warmupAnchor: f.warmupAnchor, vocabulary: f.vocabulary,
    competencyIds: (f.competencyIds || []).slice(), approved: true, source: LESSONS_TAB + " tab",
    promptText: /^(Assignment|Project|Discussion|Activity)\s*:/i.test(task) ? task : "Assignment: " + title + "\n\n" + task,
    plan: { duration: "1 Class Period", days: [{ label: "", blocks: [
      { title: "Warm-up", minutes: 5, mode: "warmup", detail: f.warmupAnchor, fixed: true },
      { title: "Activity", minutes: null, mode: "discuss", detail: f.activity },
      { title: title, minutes: null, mode: "devices", detail: LDB_SELF_PACED },
    ] }] },
  };
}

// The plan's warm-up blocks follow an edited anchor.
function _ldbWarmup_(plan, anchor) {
  ((plan && plan.days) || []).forEach(function (day) {
    (day.blocks || []).forEach(function (b) { if (b.mode === "warmup") b.detail = anchor; });
  });
}

// The teacher's grading notes in a built definition of done, for the rebuild.
function _ldbGrading_(dod) {
  const m = /\n\nTEACHER GRADING NOTES\n([\s\S]*?)\n\n(?:PASSING RULE|PASSING STANDARD)/.exec(String(dod || ""));
  return m ? m[1] : "";
}
