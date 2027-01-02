// =============================================================================
// FILE: 32_CompetencyRubricImporter.js  (renumbered from 30 during
//       reconciliation — Module 2's own numbering collided with the
//       already-pushed Module 4/5 scripts 29/30/30b; Module 2 moved to
//       31/32/33 per repo reconciliation decision 1 (see cas-ccps/README.md).
// BOUND TO: Central Ledger spreadsheet (same project as the other
//          Module 2 scripts: 22, 22b, 23, 24, 26, 28, 31, 33) AND the
//          Teacher Dashboard standalone web app — added there when
//          27_LessonFrameGenerator.js needed getRubricsForLesson_() and
//          gas-lint's cross-project call check caught that this file
//          wasn't present in that project (Script 27 runs synchronously
//          inside Teacher Dashboard, called from Script 22's
//          onLessonContextSubmit_(), which itself runs there — see that
//          file's own header). Only depends on getConfig_()
//          (00_SharedConfig.js, present in every project) plus its own
//          internal functions/constants, so this dual placement is safe.
// PURPOSE: Imports CompetencyRubrics.json into the CompetencyRubrics tab,
//          and exports lookup functions used by Script 24 when building
//          WarmUpQueue lesson context snapshots, and by Script 27 when
//          compiling a Lesson Frame's competency-alignment section.
//
// ENTRY POINTS:
//   importCompetencyRubrics()          — by hand; importCourseData() (51) runs importCompetencyRubrics_()
//   validateRubricImport()             — run after import to verify data
//   getRubricsForLesson_(compIds)      — called by Script 24 for full lesson,
//                                        and by Script 27 for a Lesson Frame
//
// TAB SCHEMA (CompetencyRubrics):
//   competency_id | course | task_number | duty_area | competency_text
//   demonstration_standard | demonstration_indicators | skill_questions | definition
//
//   demonstration_indicators — JSON array string
//   skill_questions          — JSON array string (min 1, avg ~5)
//
// ARCHETYPE → SKILL QUESTION MAPPING (heuristic, not a hard rule):
//   CONCRETE SCENARIO → skill_questions[1]  — application in work context
//   PARADOX          → skill_questions[2]  — improvement/problem-solving
//   PROVOCATION      → skill_questions[3]  — systems/resource thinking
//   (Flow 3 selects the best fit — this mapping is the default priority)
//
// CACHING:
//   Rubric data is cached per-competency in Script Properties after first
//   lookup. Cache key: M2_RUBRIC_{competency_id}. Cache is invalidated on
//   re-import. At ~300 bytes per rubric × 221 rubrics the full set exceeds
//   the Script Properties total limit — individual lookups are cached only.
//
// SNAPSHOT INTEGRATION (Script 24):
//   lessonContextSnapshot.competency_rubrics = getRubricsForLesson_(compIds)
//   Each element: { competency_id, skill_questions, demonstration_indicators,
//                   archetype_question_map }
//   Flow 3 reads archetype_question_map to select the best skill question
//   for the selected archetype without index arithmetic.
//
// =============================================================================

// ── CompetencyRubrics tab column indices (0-based) ────────────────────────────
const CR_COMPETENCY_ID            = 0;
const CR_COURSE                   = 1;
const CR_TASK_NUMBER              = 2;
const CR_DUTY_AREA                = 3;
const CR_COMPETENCY_TEXT          = 4;
const CR_DEMONSTRATION_STANDARD   = 5;
const CR_DEMONSTRATION_INDICATORS = 6;
const CR_SKILL_QUESTIONS          = 7;
const CR_DEFINITION               = 8; // the state task list's definition; a lesson's criteria when the indicators only restate the task
const CR_COL_COUNT                = 9;

const CR_HEADERS = [
  "competency_id", "course", "task_number", "duty_area",
  "competency_text", "demonstration_standard",
  "demonstration_indicators", "skill_questions", "definition"
];

const RUBRIC_CACHE_PREFIX  = "M2_RUBRIC_";

// ---------------------------------------------------------------------------
// importCompetencyRubrics
// Run by hand; importCompetencyRubrics_ is the same without the guard, for
// importCourseData() (51), which an update's trigger runs too (35d). Rewrites
// the CompetencyRubrics tab from CompetencyRubrics.json, which the push
// carries. Safe to re-run: a course started in this install (51c) keeps its
// rows, after the file's, and so does any other the file doesn't have.
// importCompetencyRubrics_ returns the rows written, 0 when the file couldn't be read.
// ---------------------------------------------------------------------------
function importCompetencyRubrics() {
  requireScriptOwnerInteractive_();
  importCompetencyRubrics_();
}

function importCompetencyRubrics_() {
  const cfg = getConfig_();
  const ss  = SpreadsheetApp.openById(cfg.ledgerSsId);

  // ── Ensure tab exists ─────────────────────────────────────────────────────
  let crSheet = ss.getSheetByName(TABS.competencyRubrics);
  if (!crSheet) {
    crSheet = ss.insertSheet(TABS.competencyRubrics);
    Logger.log("[S32] Created CompetencyRubrics tab.");
  }

  // ── Read the file the push carries (31) ───────────────────────────────────
  const raw = courseFileText_("CompetencyRubrics");
  if (raw === null) return 0;

  // ── Parse JSON ────────────────────────────────────────────────────────────
  let rubricData;
  try {
    rubricData = JSON.parse(raw);
  } catch (e) {
    Logger.log("[S32] JSON parse error: " + e.message);
    return 0;
  }

  const rubrics = rubricData.competency_rubrics;
  if (!Array.isArray(rubrics) || rubrics.length === 0) {
    Logger.log("[S32] competency_rubrics array is empty or missing.");
    return 0;
  }

  // ── The file's rows, then the ones the tab keeps ──────────────────────────
  const inFile = rubrics.map(crRowOf_);
  const kept = crKeptRows_(crSheet, inFile);
  const fromFile = inFile.filter(function (r) { return !kept.some(function (k) { return crCourseOf_(k) === crCourseOf_(r); }); });
  const rows = fromFile.concat(kept);

  // IDs as text: see competencyIdText_ (00) for what Sheets does to "8175-1".
  courseTabWrite_(crSheet, CR_HEADERS, rows, [CR_COMPETENCY_ID + 1]); // 31

  // ── Invalidate cache ───────────────────────────────────────────────────────
  _invalidateRubricCache_();

  Logger.log("[S32] Import complete: " + fromFile.length + " rubrics from the file" +
    (kept.length ? "; " + kept.length + " row(s) of other courses kept" : "") + ".");
  Logger.log("[S32] Cache invalidated.");

  _validateRubricImport_();
  return rows.length;
}

// One CompetencyRubrics row (CR_HEADERS' order) from a rubric in
// CompetencyRubrics.json's schema: here, and a course started in the Ledger (51c).
function crRowOf_(r) {
  return [
    String(r.competency_id          || "").trim(),
    String(r.course                  || "").trim(),
    r.task_number !== undefined ? r.task_number : "",
    String(r.duty_area               || "").trim(),
    String(r.competency_text         || "").trim(),
    String(r.demonstration_standard  || "").trim(),
    JSON.stringify(r.demonstration_indicators || []),
    JSON.stringify(r.skill_questions          || []),
    String(r.definition              || "").trim()
  ];
}

function crCourseOf_(row) { return row[CR_COMPETENCY_ID].split("-")[0]; }

// The tab's rows (CR_HEADERS' order, IDs as text) that the file's don't
// replace: courses it has none of, and one started in this install (51c),
// which wins over a built-in course with its code everywhere (55e). An older
// tab has no definition column: it reads as "".
function crKeptRows_(sheet, inFile) {
  if (sheet.getLastRow() < 2) return [];
  const replaced = {};
  inFile.forEach(function (r) { replaced[crCourseOf_(r)] = true; });
  coursesTabRowsSure_().forEach(function (c) { if (c.competencies) replaced[c.code] = false; });
  return sheet.getDataRange().getValues().slice(1).map(function (r) {
    return CR_HEADERS.map(function (h, i) {
      return i === CR_COMPETENCY_ID ? competencyIdText_(r[i]) : r[i] === undefined ? "" : r[i];
    });
  }).filter(function (r) { return r[CR_COMPETENCY_ID] && !replaced[crCourseOf_(r)]; });
}

// ---------------------------------------------------------------------------
// validateRubricImport
// Run after import to verify data integrity.
// Logs summary by course and flags any rows with missing required data.
// ---------------------------------------------------------------------------
function validateRubricImport() {
  requireScriptOwnerInteractive_();
  _validateRubricImport_();
}

function _validateRubricImport_() {
  const cfg   = getConfig_();
  const ss    = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(TABS.competencyRubrics);

  if (!sheet || sheet.getLastRow() < 2) {
    Logger.log("[S32-VALIDATE] CompetencyRubrics tab empty or missing.");
    return;
  }

  const data = sheet.getDataRange().getValues();
  let total = 0;
  const byCourse  = {};
  const noQ       = [];
  const noI       = [];
  const noId      = [];

  for (let i = 1; i < data.length; i++) {
    const row    = data[i];
    const compId = competencyIdText_(row[CR_COMPETENCY_ID]);
    const course  = String(row[CR_COURSE]        || "").trim();
    if (!compId && !course) continue;
    total++;

    if (!compId) { noId.push("row " + (i + 1)); continue; }
    if (!course)  byCourse["unknown"] = (byCourse["unknown"] || 0) + 1;
    else          byCourse[course]    = (byCourse[course]    || 0) + 1;

    // Validate JSON arrays
    let indicators = [], questions = [];
    try { indicators = JSON.parse(row[CR_DEMONSTRATION_INDICATORS] || "[]"); } catch(e) {}
    try { questions  = JSON.parse(row[CR_SKILL_QUESTIONS]          || "[]"); } catch(e) {}

    if (indicators.length === 0) noI.push(compId);
    if (questions.length  === 0) noQ.push(compId);
  }

  Logger.log("[S32-VALIDATE] CompetencyRubrics summary:");
  Logger.log("[S32-VALIDATE]   Total rows:           " + total);
  Object.entries(byCourse).sort().forEach(([course, n]) =>
    Logger.log("[S32-VALIDATE]   Course " + course + ":          " + n + " rubrics")
  );
  Logger.log("[S32-VALIDATE]   Missing competency_id: " + noId.length);
  Logger.log("[S32-VALIDATE]   Missing indicators:    " + noI.length +
             (noI.length > 0 ? " — " + noI.slice(0, 5).join(", ") : ""));
  Logger.log("[S32-VALIDATE]   Missing questions:     " + noQ.length +
             (noQ.length > 0 ? " — " + noQ.slice(0, 5).join(", ") : ""));

  if (noId.length === 0 && noI.length === 0 && noQ.length === 0) {
    Logger.log("[S32-VALIDATE] ✓ All rubrics valid.");
  } else {
    Logger.log("[S32-VALIDATE] ⚠ Issues found — check CompetencyRubrics.json.");
  }
}

// ---------------------------------------------------------------------------
// getRubricsForLesson_
// Returns an array of rubric objects for all competency IDs in a lesson.
// Called by Script 24 when building lessonContextSnapshot.
// Missing competency IDs are skipped with a log warning.
//
// Parameters:
//   compIds — array of competency ID strings (e.g. ["8175-47", "8175-52"])
//
// Returns:
//   [{ competency_id, skill_questions, demonstration_indicators,
//      archetype_question_map, competency_text, duty_area }]
// ---------------------------------------------------------------------------
function getRubricsForLesson_(compIds) {
  if (!compIds || compIds.length === 0) return [];

  // Load all rubric data once to avoid per-ID sheet reads
  const allRubrics = _loadAllRubrics_();
  if (!allRubrics) return [];

  const results = [];
  for (const compId of compIds) {
    const r = allRubrics[compId.trim()];
    if (!r) {
      Logger.log("[S32] No rubric found for: " + compId);
      continue;
    }
    results.push(r);
  }

  Logger.log("[S32] getRubricsForLesson_: " + results.length +
             " of " + compIds.length + " found.");
  return results;
}

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

// ---------------------------------------------------------------------------
// _buildArchetypeQuestionMap_
// Maps each archetype to the most appropriate skill question based on
// the VDOE framework's process/skill question ordering convention.
//
// Default mapping (heuristic — Flow 3 may override):
//   Position 1 → CONCRETE_SCENARIO (application — "How does one...")
//   Position 2 → PARADOX          (improvement — "How might one improve...")
//   Position 3 → PROVOCATION      (systems — "What resources/factors...")
//
// If fewer than 4 questions exist, later archetypes reuse earlier questions.
// Flow 3 receives this map and uses it as a starting point, not a constraint.
// ---------------------------------------------------------------------------
function _buildArchetypeQuestionMap_(questions) {
  if (!questions || questions.length === 0) return {};
  const q = questions;
  return {
    CONCRETE_SCENARIO: q[1]  || q[0]            || q[q.length - 1],
    PARADOX:           q[2]  || q[1]  || q[0]   || q[q.length - 1],
    PROVOCATION:       q[3]  || q[2]  || q[1]   || q[q.length - 1]
  };
}

// ---------------------------------------------------------------------------
// _loadAllRubrics_
// Reads the entire CompetencyRubrics tab into a map keyed by competency_id.
// Used by getRubricsForLesson_ to avoid N sheet reads for N competencies.
// Not cached in Script Properties (too large) — reads from sheet each call.
// At ~150ms for a 220-row sheet read, this is acceptable for the
// nightly queue-build context.
// ---------------------------------------------------------------------------
function _loadAllRubrics_() {
  const cfg   = getConfig_();
  const ss    = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(TABS.competencyRubrics);

  if (!sheet || sheet.getLastRow() < 2) {
    Logger.log("[S32] CompetencyRubrics tab empty — run importCompetencyRubrics() first.");
    return null;
  }

  const data = sheet.getDataRange().getValues();
  const map  = {};

  for (let i = 1; i < data.length; i++) {
    const row    = data[i];
    const compId = competencyIdText_(row[CR_COMPETENCY_ID]);
    if (!compId) continue;

    let indicators = [], questions = [];
    try { indicators = JSON.parse(row[CR_DEMONSTRATION_INDICATORS] || "[]"); } catch(e) {}
    try { questions  = JSON.parse(row[CR_SKILL_QUESTIONS]          || "[]"); } catch(e) {}

    map[compId] = {
      competency_id:            compId,
      course:                   String(row[CR_COURSE]                 || "").trim(),
      task_number:              row[CR_TASK_NUMBER] !== "" ? Number(row[CR_TASK_NUMBER]) : null,
      duty_area:                String(row[CR_DUTY_AREA]              || "").trim(),
      competency_text:          String(row[CR_COMPETENCY_TEXT]        || "").trim(),
      demonstration_standard:   String(row[CR_DEMONSTRATION_STANDARD] || "").trim(),
      demonstration_indicators: indicators,
      skill_questions:          questions,
      archetype_question_map:   _buildArchetypeQuestionMap_(questions),
      definition:               String(row[CR_DEFINITION]             || "").trim()
    };
  }

  return map;
}

// ---------------------------------------------------------------------------
// _invalidateRubricCache_
// Removes all cached rubric entries from Script Properties.
// Called on re-import to ensure stale data is not served.
// ---------------------------------------------------------------------------
function _invalidateRubricCache_() {
  const props = PropertiesService.getScriptProperties();
  const all   = props.getProperties();
  const toDelete = Object.keys(all).filter(k => k.startsWith(RUBRIC_CACHE_PREFIX));
  if (toDelete.length > 0) {
    // deleteProperty one at a time — deleteProperties not available in all quotas
    toDelete.forEach(k => props.deleteProperty(k));
    Logger.log("[S32] Cache invalidated: " + toDelete.length + " entries removed.");
  }
}

// ---------------------------------------------------------------------------
// addRubricsToSnapshot_
// Convenience wrapper called by Script 24's buildWarmUpQueues() to add
// competency rubric data to the lesson context snapshot object before
// JSON.stringify(). Exported for use by Script 24 in the same project.
//
// Parameters:
//   snapshotObj — the plain JS object being built for JSON serialization
//   compIds     — array of competency ID strings from the lesson submission
//
// Mutates snapshotObj in place, adding:
//   snapshotObj.competency_rubrics = [{ competency_id, skill_questions,
//     demonstration_indicators, archetype_question_map, competency_text }]
//
// competency_texts (24, from the CompetencyRegistry) is what Flow 3's prompt
// lists (41). When the registry gave none, the rubrics' own texts fill it.
// ---------------------------------------------------------------------------
function addRubricsToSnapshot_(snapshotObj, compIds) {
  if (!snapshotObj || !compIds || compIds.length === 0) return;

  const rubrics = getRubricsForLesson_(compIds);
  snapshotObj.competency_rubrics = rubrics;

  if (!(snapshotObj.competency_texts || []).length) {
    snapshotObj.competency_texts = rubrics.map(r => ({
      id:     r.competency_id,
      text:   r.competency_text,
      strand: r.duty_area
    }));
  }

  Logger.log("[S32] addRubricsToSnapshot_: " + rubrics.length +
             " rubric(s) added to snapshot.");
}
