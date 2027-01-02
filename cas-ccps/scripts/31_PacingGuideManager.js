// =============================================================================
// FILE: 31_PacingGuideManager.js  (renumbered from 29 during reconciliation
//       — Module 2's own numbering collided with the already-pushed
//       Module 4/5 scripts 29/30/30b; Module 2 moved to 31/32/33 per
//       repo reconciliation decision 1 (see cas-ccps/README.md).
// BOUND TO: Central Ledger spreadsheet AND the Teacher Dashboard standalone
//   web app — Script 23's buildShadowMatrixSummary_() calls
//   resolveUnitForDate_() below directly, and that function runs in the
//   Teacher Dashboard project too (see Script 23's header). See
//   tools/gas-lint/project-map.json's cas-ccps:teacher-dashboard entry.
// PURPOSE: Manages the PacingGuide tab — imports the JSON pacing guide,
//          resolves lesson dates to unit IDs, and supplies warmup_anchor
//          seeds to Script 24 for inclusion in WarmUpQueue snapshots.
//
// ENTRY POINTS:
//   importPacingGuide()          — by hand; importCourseData() (51) runs importPacingGuide_()
//   courseTabWrite_(...)         — a whole course tab from its file (here, 32)
//   courseFileText_(name)        — a course file the push carries (22b, 32)
//   resolveUnitForDate_(dateStr) — called by Script 23 (shadow matrix)
//   getWarmUpAnchor_(dateStr, courseName) — called by Script 24 (snapshot)
//
// PACING GUIDE TAB SCHEMA (PacingGuide):
//   lesson_unit_id | stage | stage_name | lesson_unit_name
//   approx_start   | approx_end | weeks | overlap_type
//   division_context | objective_8175 | objective_8177
//   competency_ids_8175 | competency_ids_8177
//   key_vocabulary | prior_lesson_connection | warmup_anchor
//   chain_node | esports_connection | vocabulary_with_definitions
//   studio_flow_hooks
//   (last 4 columns added when PacingGuide_CAS_Context.json moved to its
//   v2 schema — see archive/2026-27-Q2/cas-ccps/README.md, Known gaps item 9. vocabulary_with_definitions
//   and studio_flow_hooks are structured data (array / object) stored in
//   the sheet as a JSON string and parsed back out on read.)
//
// DATE RESOLUTION:
//   A lesson date is matched to the unit whose approx_start ≤ date ≤ approx_end.
//   If a date falls between units (e.g. holiday gap), the nearest preceding
//   unit is returned. If no unit matches, null is returned.
//
// WARMUP_ANCHOR SELECTION:
//   Each unit has one warmup_anchor — a teacher-authored seed prompt.
//   Flow 3 personalizes this anchor for each student rather than
//   generating a warm-up from scratch. The anchor guarantees
//   pedagogical grounding; Flow 3 applies the archetype angle.
//
// COURSE FILTERING:
//   Units with overlap_type "Identical" apply to both courses.
//   Units with overlap_type "8175 only" or "8177 only" filter by
//   courseName. Units with overlap_type "Parallel" or "Complementary"
//   apply to both but have course-specific objectives.
//
// CACHING:
//   The units are cached in CacheService for six hours, one entry per unit
//   plus an index of their IDs (_writePacingGuideCache_); a miss reads the
//   sheet. A re-import drops the cache.
// =============================================================================

// PacingGuide's columns and header row are 00_SharedConfig.js's PG and
// PG_HEADERS (this file kept them until 2026-11-21, structure audit 3.1).

// JSON-structured fields (arrays/objects), stored in the sheet as a JSON
// string rather than a scalar — parsed back out on read, with a
// defensive fallback if a cell was hand-edited into invalid JSON.
const PG_JSON_FIELDS = {
  vocabulary_with_definitions: [],
  studio_flow_hooks: {}
};

// The pacing guide's cache: one CacheService entry per unit plus an index
// of unit IDs, for six hours (CacheService's longest). It used to be Script
// Properties, one per unit, which crowded the Ledger past the editor's 50;
// 88d deletes those old keys.
const PACING_CACHE_KEY         = "M2_PACING_GUIDE_INDEX";
const PACING_UNIT_CACHE_PREFIX = "M2_PACING_UNIT_";
const PACING_CACHE_SECONDS     = 6 * 60 * 60;
const PACING_CACHE_MAX_BYTES   = 100 * 1024; // CacheService's per-value limit

// ---------------------------------------------------------------------------
// importPacingGuide
// Run by hand from the Script Editor; importPacingGuide_ is the same without
// the guard, for importCourseData() (51), which an update's trigger runs too (35d).
// Reads PacingGuide_CAS_Context.json, which the push carries (courseFileText_).
// Writes all units to the PacingGuide tab on the Central Ledger.
// Safe to re-run — a tab that already matches the file isn't written.
// ---------------------------------------------------------------------------
function importPacingGuide() {
  requireScriptOwnerInteractive_();
  importPacingGuide_();
}

function importPacingGuide_() {
  const cfg = getConfig_();
  const ss  = SpreadsheetApp.openById(cfg.ledgerSsId);

  // ── Ensure PacingGuide tab exists ─────────────────────────────────────────
  let pgSheet = ss.getSheetByName(TABS.pacingGuide);
  if (!pgSheet) {
    pgSheet = ss.insertSheet(TABS.pacingGuide);
    Logger.log("[S31] Created PacingGuide tab.");
  }

  // ── Read the file the push carries ────────────────────────────────────────
  const raw = courseFileText_("PacingGuide_CAS_Context");
  if (raw === null) return;

  // ── Parse JSON ────────────────────────────────────────────────────────────
  let guide;
  try {
    guide = JSON.parse(raw);
  } catch (e) {
    Logger.log("[S31] JSON parse error: " + e.message);
    return;
  }

  const units = guide.pacing_guide;
  if (!Array.isArray(units) || units.length === 0) {
    Logger.log("[S31] pacing_guide array is empty or missing.");
    return;
  }

  // ── Build rows ────────────────────────────────────────────────────────────
  const rows = units.map(u => [
    String(u.lesson_unit_id         || "").trim(),
    u.stage !== undefined ? u.stage : "",
    String(u.stage_name             || "").trim(),
    String(u.lesson_unit_name       || "").trim(),
    String(u.approx_start           || "").trim(),
    String(u.approx_end             || "").trim(),
    String(u.weeks                  || "").trim(),
    String(u.overlap_type           || "").trim(),
    String(u.division_context       || "").trim(),
    String(u.objective_8175         || "").trim(),
    String(u.objective_8177         || "").trim(),
    String(u.competency_ids_8175    || "").trim(),
    String(u.competency_ids_8177    || "").trim(),
    String(u.key_vocabulary         || "").trim(),
    String(u.prior_lesson_connection || "").trim(),
    String(u.warmup_anchor          || "").trim(),
    String(u.chain_node             || "").trim(),
    String(u.esports_connection     || "").trim(),
    _stringifyPacingJsonField_(u.vocabulary_with_definitions, PG_JSON_FIELDS.vocabulary_with_definitions),
    _stringifyPacingJsonField_(u.studio_flow_hooks, PG_JSON_FIELDS.studio_flow_hooks)
  ]);

  // ── Write ─────────────────────────────────────────────────────────────────
  // Keep the dates as text: a written "YYYY-MM-DD" otherwise becomes a Date
  // cell, which _loadPacingGuide_ used to read back as "Fri Sep 25 2026 ...".
  const wrote = courseTabWrite_(pgSheet, PG_HEADERS, rows, [PG.APPROX_START + 1, PG.APPROX_END + 1]);

  // ── Invalidate cache ──────────────────────────────────────────────────────
  _clearPacingGuideCache_();

  Logger.log("[S31] Pacing guide " + (wrote ? "imported: " : "already in the tab: ") + rows.length + " units.");
  Logger.log("[S31] Cache invalidated.");

  // ── Validate ──────────────────────────────────────────────────────────────
  _validatePacingGuide_();
}

// A whole course tab, header first, written over what is there. It is never
// cleared first, so no job that reads it meets an empty tab, and a tab that
// already reads the same isn't written at all. textColumns (1-based) are kept
// as text. Returns whether it wrote.
function courseTabWrite_(sheet, headers, rows, textColumns) {
  const want = [headers].concat(rows);
  const had = sheet.getLastRow(), width = Math.max(sheet.getLastColumn(), headers.length);
  const text = function (v) { return String(v === undefined || v === null ? "" : v); };
  if (had === want.length && sheet.getRange(1, 1, had, width).getValues().every(function (r, i) {
    return r.every(function (v, j) { return text(v) === text(want[i][j]); });
  })) return false;
  textColumns.forEach(function (c) { sheet.getRange(2, c, rows.length, 1).setNumberFormat("@"); });
  sheet.getRange(1, 1, want.length, headers.length).setValues(want);
  if (had > want.length) sheet.getRange(want.length + 1, 1, had - want.length, width).clearContent();
  if (width > headers.length) sheet.getRange(1, headers.length + 1, want.length, width - headers.length).clearContent();
  sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#f3f3f3");
  sheet.setFrozenRows(1);
  return true;
}

// ---------------------------------------------------------------------------
// validatePacingGuide — run after import to verify data integrity
// ---------------------------------------------------------------------------
function validatePacingGuide() {
  requireScriptOwnerInteractive_();
  _validatePacingGuide_();
}

function _validatePacingGuide_() {
  const cfg = getConfig_();
  const ss  = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(TABS.pacingGuide);

  if (!sheet || sheet.getLastRow() < 2) {
    Logger.log("[S31-VALIDATE] PacingGuide tab empty or missing.");
    return;
  }

  const data = sheet.getDataRange().getValues();
  let total = 0, noAnchor = 0, noStart = 0, noEnd = 0;
  let noChainNode = 0, noEsports = 0, noVocabDefs = 0;
  const units8175 = [], units8177 = [], unitsBoth = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[PG.UNIT_ID]) continue;
    total++;

    if (!row[PG.WARMUP_ANCHOR]) noAnchor++;
    if (!row[PG.APPROX_START])  noStart++;
    if (!row[PG.APPROX_END])    noEnd++;
    if (!row[PG.CHAIN_NODE])         noChainNode++;
    if (!row[PG.ESPORTS_CONNECTION]) noEsports++;
    if (!_parsePacingJsonField_(row[PG.VOCAB_WITH_DEFS], []).length) noVocabDefs++;

    const overlap = String(row[PG.OVERLAP_TYPE] || "").trim();
    if (overlap === "8175 only")  units8175.push(row[PG.UNIT_ID]);
    else if (overlap === "8177 only") units8177.push(row[PG.UNIT_ID]);
    else                           unitsBoth.push(row[PG.UNIT_ID]);
  }

  Logger.log("[S31-VALIDATE] PacingGuide summary:");
  Logger.log("[S31-VALIDATE]   Total units:         " + total);
  Logger.log("[S31-VALIDATE]   Both courses:        " + unitsBoth.length);
  Logger.log("[S31-VALIDATE]   8175 only:           " + units8175.length);
  Logger.log("[S31-VALIDATE]   8177 only:           " + units8177.length);
  Logger.log("[S31-VALIDATE]   Missing anchor:      " + noAnchor);
  Logger.log("[S31-VALIDATE]   Missing start date:  " + noStart);
  Logger.log("[S31-VALIDATE]   Missing end date:    " + noEnd);
  Logger.log("[S31-VALIDATE]   Missing chain_node:  " + noChainNode + " (v2 field — informational, not required)");
  Logger.log("[S31-VALIDATE]   Missing esports_connection: " + noEsports + " (v2 field — informational, not required)");
  Logger.log("[S31-VALIDATE]   Missing vocabulary_with_definitions: " + noVocabDefs + " (v2 field — informational, not required)");

  if (noAnchor > 0 || noStart > 0 || noEnd > 0) {
    Logger.log("[S31-VALIDATE] ⚠ Issues found — check pacing guide JSON.");
  } else {
    Logger.log("[S31-VALIDATE] ✓ All units valid.");
  }
}

// ---------------------------------------------------------------------------
// resolveUnitForDate_
// Returns the pacing guide unit object for a given date string (YYYY-MM-DD).
// Called by Script 23 (shadow matrix update) and Script 24 (snapshot build).
//
// Returns:
//   { unit_id, stage, stage_name, unit_name, start, end, warmup_anchor,
//     key_vocabulary, prior_connection, objective_8175, objective_8177,
//     competency_ids_8175, competency_ids_8177, overlap_type,
//     chain_node, esports_connection, vocabulary_with_definitions,
//     studio_flow_hooks } or null
// ---------------------------------------------------------------------------
function resolveUnitForDate_(dateStr) {
  if (!dateStr) return null;

  const units = _loadPacingGuide_();
  if (!units || units.length === 0) return null;

  const targetDate = new Date(dateStr + "T00:00:00");

  // Find units whose date range contains the target date
  let match    = null;
  let fallback = null; // nearest preceding unit

  for (const unit of units) {
    const start = unit.approx_start ? new Date(unit.approx_start + "T00:00:00") : null;
    const end   = unit.approx_end   ? new Date(unit.approx_end   + "T23:59:59") : null;

    if (!start || !end) continue;

    if (targetDate >= start && targetDate <= end) {
      match = unit;
      break;
    }

    // Track nearest preceding unit as fallback (for gaps between units)
    if (targetDate > end) {
      if (!fallback || start > new Date(fallback.approx_start + "T00:00:00")) {
        fallback = unit;
      }
    }
  }

  const result = match || fallback;
  if (!result) return null;
  return _pgUnitView_(result);
}

// The unit object resolveUnitForDate_ and getWarmUpAnchor_ hand to callers.
function _pgUnitView_(result) {
  return {
    unit_id:               result.lesson_unit_id,
    stage:                 result.stage,
    stage_name:            result.stage_name,
    unit_name:             result.lesson_unit_name,
    start:                 result.approx_start,
    end:                   result.approx_end,
    overlap_type:          result.overlap_type,
    warmup_anchor:         result.warmup_anchor,
    key_vocabulary:        result.key_vocabulary,
    prior_connection:      result.prior_lesson_connection,
    objective_8175:        result.objective_8175,
    objective_8177:        result.objective_8177,
    competency_ids_8175:   result.competency_ids_8175,
    competency_ids_8177:   result.competency_ids_8177,
    // v2 pacing guide fields — see archive/2026-27-Q2/cas-ccps/README.md, Known gaps item 9.
    chain_node:                  result.chain_node || "",
    esports_connection:          result.esports_connection || "",
    vocabulary_with_definitions: result.vocabulary_with_definitions || [],
    studio_flow_hooks:           result.studio_flow_hooks || {}
  };
}

/**
 * The pacing-guide unit that covers dateStr for this course. Units overlap
 * (S8-U2, 8177 only, runs inside S7 and S8-U1), so the first unit covering
 * the date is not always one the course takes; this skips units marked
 * "<another course> only" or with no competencies for the course. Falls back
 * to the course's nearest earlier unit, like resolveUnitForDate_. Used by getWarmUpAnchor_ below and
 * by 51_CourseYearBuilder.js.
 */
function resolveUnitForCourseDate_(dateStr, courseCode) {
  // The teacher's own lessons on the dates in LessonSchedule (55) come first;
  // the pacing guide covers the dates before the first scheduled lesson.
  const scheduled = courseCode && typeof scheduledLessonUnit_ === "function"
    ? scheduledLessonUnit_(dateStr, courseCode) : null;
  if (scheduled) return scheduled;
  const units = _loadPacingGuide_() || [];
  const target = new Date(dateStr + "T00:00:00");
  let match = null;
  let fallback = null;
  units.forEach(u => {
    if (!u.approx_start || !u.approx_end) return;
    if (courseCode) {
      const only = /^(\w+) only$/.exec(String(u.overlap_type || "").trim());
      if (only && only[1] !== String(courseCode)) return;
      if (!String(u["competency_ids_" + courseCode] || "").trim()) return;
    }
    const start = new Date(u.approx_start + "T00:00:00");
    const end = new Date(u.approx_end + "T23:59:59");
    if (target >= start && target <= end) {
      if (!match) match = u;
    } else if (target > end && (!fallback || start > new Date(fallback.approx_start + "T00:00:00"))) {
      fallback = u;
    }
  });
  return match || fallback;
}

// ---------------------------------------------------------------------------
// getWarmUpAnchor_
// Returns the warmup_anchor string for a given date and course name.
// Called by Script 24 when building the lessonContextSnapshot.
//
// The class's own course decides it (00's schoolCourseOf_): its planned or
// scheduled lesson (55), else the pacing-guide unit that lists competencies
// for that course. A course with neither, or a class name no course matches,
// gets null, and its warm-up is written from the lesson itself: the guide
// covers 8175 and 8177 only, and is in every install.
//
// Returns: { anchor, unit_id, unit_name, stage, prior_connection,
//            key_vocabulary, course_objective, chain_node,
//            esports_connection, vocabulary_with_definitions,
//            studio_flow_hooks } or null
// ---------------------------------------------------------------------------
function getWarmUpAnchor_(dateStr, courseName) {
  const courseCode = schoolCourseOf_(courseName);
  if (!courseCode) return null;
  // A WarmUpPlan row (55) picks another lesson's seed for this day.
  const planned = typeof plannedWarmUpUnit_ === "function" ? plannedWarmUpUnit_(dateStr, courseCode) : null;
  const own = planned || resolveUnitForCourseDate_(dateStr, courseCode);
  if (!own) return null;
  const unit = _pgUnitView_(own);

  const anchorText = unit.warmup_anchor;

  // Say/Do Ledger cas-ccps Extension 1 (SCR-to-warmup bridge): the unit's
  // competency IDs for this course, "today's resolved pacing-unit's
  // competency IDs" the bridge needs.
  const pacingCompetencyIds = String(own["competency_ids_" + courseCode] || "")
    .split(",").map(s => s.trim()).filter(Boolean);

  return {
    anchor:           anchorText,
    unit_id:          unit.unit_id,
    unit_name:        unit.unit_name,
    stage:            unit.stage,
    stage_name:       unit.stage_name,
    prior_connection: unit.prior_connection,
    key_vocabulary:   unit.key_vocabulary,
    course_objective: own["objective_" + courseCode] || "",
    // Say/Do Ledger cas-ccps Extension 1 — the pacing unit's own
    // course-specific competency list, distinct from a LessonContext row's
    // teacher-checked competency IDs (a different, already-existing signal
    // — see 24_WarmUpBridge.js's compIds). Used to scope the SCR-standing
    // bridge to competencies the pacing guide itself says are "in play"
    // today, not just whatever a teacher happened to check off.
    pacing_competency_ids: pacingCompetencyIds,
    // v2 pacing guide fields — see archive/2026-27-Q2/cas-ccps/README.md, Known gaps item 9. Not yet
    // consumed by any Flow 3 prompt template; passed through so a future
    // prompt-template change can use them without another Script 31 edit.
    chain_node:                  unit.chain_node || "",
    esports_connection:          unit.esports_connection || "",
    vocabulary_with_definitions: unit.vocabulary_with_definitions || [],
    studio_flow_hooks:           unit.studio_flow_hooks || {}
  };
}

// ---------------------------------------------------------------------------
// getAllUnits_
// Returns all pacing guide units as an array.
// Used by Script 23 when building the shadow matrix — needs all units
// to compute unit membership for historical warm-up rows.
// ---------------------------------------------------------------------------
function getAllUnits_() {
  return _loadPacingGuide_() || [];
}

// ---------------------------------------------------------------------------
// getUnitById_
// Returns one unit by lesson_unit_id.
// Used by Script 23 shadow matrix when processing historical warm-up rows.
// ---------------------------------------------------------------------------
function getUnitById_(unitId) {
  const units = _loadPacingGuide_();
  if (!units) return null;
  return units.find(u => u.lesson_unit_id === unitId) || null;
}

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

// ---------------------------------------------------------------------------
// _loadPacingGuide_
// Reads the PacingGuide tab and returns an array of unit objects.
// Cached for six hours (see CACHING at the top of this file); dropped on
// re-import.
// ---------------------------------------------------------------------------
function _loadPacingGuide_() {
  const cache = CacheService.getScriptCache();

  // ── Try cache first ────────────────────────────────────────────────────────
  const cachedUnits = _readPacingGuideCache_(cache);
  if (cachedUnits) return cachedUnits;

  // ── Read from sheet ────────────────────────────────────────────────────────
  const cfg = getConfig_();
  const ss  = SpreadsheetApp.openById(cfg.ledgerSsId);
  const sheet = ss.getSheetByName(TABS.pacingGuide);

  if (!sheet || sheet.getLastRow() < 2) {
    Logger.log("[S31] PacingGuide tab empty — run importPacingGuide() first.");
    return null;
  }

  const data    = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim());

  // Resolve column indices by name — resilient to column additions
  const idx = {};
  PG_HEADERS.forEach((h, i) => { idx[h] = headers.indexOf(h); });

  const units = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const unitId = idx.lesson_unit_id !== -1
      ? String(row[idx.lesson_unit_id] || "").trim() : "";
    if (!unitId) continue;

    units.push({
      lesson_unit_id:        unitId,
      stage:                 row[idx.stage] !== undefined ? row[idx.stage] : "",
      stage_name:            String(row[idx.stage_name]             || "").trim(),
      lesson_unit_name:      String(row[idx.lesson_unit_name]       || "").trim(),
      // Sheets turns a written "YYYY-MM-DD" into a Date cell; read either.
      approx_start:          _normalizeLessonDateCell_(row[idx.approx_start]),
      approx_end:            _normalizeLessonDateCell_(row[idx.approx_end]),
      overlap_type:          String(row[idx.overlap_type]           || "").trim(),
      objective_8175:        String(row[idx.objective_8175]         || "").trim(),
      objective_8177:        String(row[idx.objective_8177]         || "").trim(),
      competency_ids_8175:   String(row[idx.competency_ids_8175]    || "").trim(),
      competency_ids_8177:   String(row[idx.competency_ids_8177]    || "").trim(),
      key_vocabulary:        String(row[idx.key_vocabulary]         || "").trim(),
      prior_lesson_connection: String(row[idx.prior_lesson_connection] || "").trim(),
      warmup_anchor:         String(row[idx.warmup_anchor]          || "").trim(),
      // v2 pacing guide fields — see archive/2026-27-Q2/cas-ccps/README.md, Known gaps item 9. idx.<name>
      // is -1 (falls through to "") for a PacingGuide tab that predates
      // the v2 import, so this is safe against not-yet-reimported sheets.
      chain_node:                  idx.chain_node !== -1 ? String(row[idx.chain_node] || "").trim() : "",
      esports_connection:          idx.esports_connection !== -1 ? String(row[idx.esports_connection] || "").trim() : "",
      vocabulary_with_definitions: idx.vocabulary_with_definitions !== -1
        ? _parsePacingJsonField_(row[idx.vocabulary_with_definitions], PG_JSON_FIELDS.vocabulary_with_definitions)
        : PG_JSON_FIELDS.vocabulary_with_definitions,
      studio_flow_hooks: idx.studio_flow_hooks !== -1
        ? _parsePacingJsonField_(row[idx.studio_flow_hooks], PG_JSON_FIELDS.studio_flow_hooks)
        : PG_JSON_FIELDS.studio_flow_hooks
    });
  }

  _writePacingGuideCache_(cache, units);
  return units;
}

// ---------------------------------------------------------------------------
// _readPacingGuideCache_
// Reassembles the units, in order, from the index and one entry per unit.
// Any miss or unreadable entry returns null, so the caller reads the sheet:
// a partial cache is never a partial result.
// ---------------------------------------------------------------------------
function _readPacingGuideCache_(cache) {
  const indexRaw = cache.get(PACING_CACHE_KEY);
  if (!indexRaw) return null;
  let unitIds;
  try {
    unitIds = JSON.parse(indexRaw);
    if (!Array.isArray(unitIds) || unitIds.length === 0) return null;
  } catch (e) {
    Logger.log("[S31] Cache index unreadable — re-reading from sheet.");
    return null;
  }
  const units = [];
  for (const unitId of unitIds) {
    const raw = cache.get(PACING_UNIT_CACHE_PREFIX + unitId);
    if (!raw) return null; // expired or evicted: read the sheet
    try {
      units.push(JSON.parse(raw));
    } catch (e) {
      Logger.log("[S31] Cache entry unreadable for unit " + unitId + " — re-reading from sheet.");
      return null;
    }
  }
  return units;
}

// ---------------------------------------------------------------------------
// _writePacingGuideCache_
// One entry per unit, then the index (written last, so a reader never finds
// an index whose units aren't there yet). A unit over CacheService's limit
// is left out, and so is the index: every read then goes to the sheet.
// Non-fatal: logs and returns.
// ---------------------------------------------------------------------------
function _writePacingGuideCache_(cache, units) {
  const unitIds = [];
  for (const u of units) {
    const json = JSON.stringify(u);
    if (json.length > PACING_CACHE_MAX_BYTES) {
      Logger.log("[S31] Unit " + u.lesson_unit_id + " is too large to cache; the pacing guide is read from the sheet.");
      return;
    }
    try {
      cache.put(PACING_UNIT_CACHE_PREFIX + u.lesson_unit_id, json, PACING_CACHE_SECONDS);
      unitIds.push(u.lesson_unit_id);
    } catch (e) {
      Logger.log("[S31] Could not cache unit " + u.lesson_unit_id + ": " + e.message);
      return;
    }
  }
  try {
    cache.put(PACING_CACHE_KEY, JSON.stringify(unitIds), PACING_CACHE_SECONDS);
  } catch (e) {
    Logger.log("[S31] Could not write the cache index: " + e.message);
  }
}

// ---------------------------------------------------------------------------
// _clearPacingGuideCache_
// Drops the cached index and every unit it names. Called on re-import so a
// removed or renumbered unit never survives in the cache.
// ---------------------------------------------------------------------------
function _clearPacingGuideCache_() {
  const cache = CacheService.getScriptCache();
  const indexRaw = cache.get(PACING_CACHE_KEY);
  if (indexRaw) {
    try {
      const unitIds = JSON.parse(indexRaw);
      if (Array.isArray(unitIds)) unitIds.forEach(id => cache.remove(PACING_UNIT_CACHE_PREFIX + id));
    } catch (e) {
      // Unreadable index: fall through and still drop it.
    }
  }
  cache.remove(PACING_CACHE_KEY);
}

// ---------------------------------------------------------------------------
// _stringifyPacingJsonField_
// Serializes a structured pacing-guide field (array/object) to a JSON
// string for storage in a flat PacingGuide sheet cell. Falls back to the
// field's default (e.g. "[]"/"{}") if the source value is missing or
// can't be serialized.
// ---------------------------------------------------------------------------
function _stringifyPacingJsonField_(value, defaultValue) {
  try {
    return JSON.stringify(value !== undefined && value !== null ? value : defaultValue);
  } catch (e) {
    return JSON.stringify(defaultValue);
  }
}

// ---------------------------------------------------------------------------
// _parsePacingJsonField_
// Parses a structured pacing-guide field back out of its sheet-cell JSON
// string. Falls back to defaultValue if the cell is empty or was
// hand-edited into invalid JSON, rather than throwing and breaking the
// whole pacing guide load for one bad cell.
// ---------------------------------------------------------------------------
function _parsePacingJsonField_(cellValue, defaultValue) {
  const raw = String(cellValue || "").trim();
  if (!raw) return defaultValue;
  try {
    return JSON.parse(raw);
  } catch (e) {
    Logger.log("[S31] Could not parse JSON field cell (\"" + raw.substring(0, 40) + "...\") — using default.");
    return defaultValue;
  }
}

// ---------------------------------------------------------------------------
// courseFileText_ — the text of a course file this project's push carries
// (project-map.json's "data" list: CompetencyRegistry, CompetencyRubrics,
// PacingGuide_CAS_Context), or null with a log line when this build has none.
// getRawContent() gives the file as it is; nothing in it is run as a template.
// ---------------------------------------------------------------------------
function courseFileText_(name) {
  try {
    return HtmlService.createTemplateFromFile(name).getRawContent().replace(/^\uFEFF/, "");
  } catch (e) {
    Logger.log("[S31] " + name + " is not in this project (" + e.message + "). kos push (run.js) puts it there; then run this again.");
    return null;
  }
}
