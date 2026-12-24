// =============================================================================
// FILE: 37b_Flow2Evidence.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 37's harvest calls the parser and the evidence
//           writer; previewCompetencyIdRepair() and applyCompetencyIdRepair()
//           run from the editor.
//
// PURPOSE: Reads a Flow 2 result (the compliance stamp, the SCR rating, the milestone outcomes) and writes its CompetencyEvidence rows.
//
// Flow 2's model call happens only in Studio, inside the district's
// Workspace; this file never calls a model (gas-lint's outbound-host check
// holds that for every file). It parses the text 37 harvests from FlowInput
// and writes the evidence; the IDs it makes are shared by 22, 24 and 35.
//
// DATA BOUNDARY: reads a result's text and writes CompetencyEvidence rows
// (the student's email, the assignment and the outcome); logs counts only.
// =============================================================================

// ---------------------------------------------------------------------------
// _parseFlow2MilestoneOutcomes_ — extracts and validates the
// [MILESTONE_OUTCOMES: {"1":"MET",...}] machine-readable line
// 15b_StudioFlowPrompts_Flow2_Revised.js's prompt requires as the very
// last line of a Flow 2 response; 37's harvest reads it through
// _parseFlow2Response_ below, and the fixtures (39, 39d) read it directly.
//
// Returns { "1": "MET"|"PARTIALLY_MET"|"NOT_MET"|null, "2": ..., "3": ...,
// "4": ... } — a key is null if the line is missing/malformed for that
// milestone, or if Gemini emitted a value outside the three exact allowed
// strings (never trust the model to have followed the format perfectly).
// Returns null (not an object of nulls) if the line itself can't be found
// or isn't parseable JSON at all — a fundamentally different failure than
// "found the line, one milestone's value was garbage."
// ---------------------------------------------------------------------------
function _parseFlow2MilestoneOutcomes_(responseText) {
  const text = String(responseText || "");
  const m = text.match(/\[MILESTONE_OUTCOMES:\s*(\{[\s\S]*?\})\]/);
  if (!m) return null;

  let parsed;
  try {
    parsed = JSON.parse(m[1]);
  } catch (e) {
    return null;
  }

  const VALID = ["MET", "PARTIALLY_MET", "NOT_MET"];
  const outcomes = {};
  ["1", "2", "3", "4"].forEach((k) => {
    const value = parsed[k];
    outcomes[k] = VALID.indexOf(value) !== -1 ? value : null;
  });
  return outcomes;
}

// ---------------------------------------------------------------------------
// _parseFlow2Response_ — the full structured read of a Flow 2 response,
// combining the compliance stamp and SCR-rating markers
// 04_Form2_TurnInGate.js already parses identically (scanCompliance_(),
// extractScrRating_() — same project, called directly, no
// duplicated logic) with the new milestone-outcomes line above.
//
// Returns { complianceStatus: "APPROVED"|"REVISION_REQUIRED"|"NONE",
//           scrRating: 2|3|4|null,
//           milestoneOutcomes: {...}|null,
//           rawResponse: string }
// ---------------------------------------------------------------------------
function _parseFlow2Response_(responseText) {
  const text = String(responseText || "");
  return {
    complianceStatus: scanCompliance_(text),
    scrRating: extractScrRating_(text),
    milestoneOutcomes: _parseFlow2MilestoneOutcomes_(text),
    rawResponse: text,
  };
}

// ---------------------------------------------------------------------------
// _generateEvidenceId_ — same "EVD-" + yyyyMMdd + "-" + 6-char token shape
// archive/2026-27-Q2/cas-ccps/archived/studio-steps/CommitStudentEvaluationStep.gs's own writer uses
// for this column, so both writers of CompetencyEvidence produce evidence
// IDs in one recognizable format even though they're two independent GAS
// projects that can't share a literal function. Not
// 02_Form1_IntakeAndWorkspaceGenerator.js's generateConfigId_() — that's a
// "VDOE-" ID for a different purpose (a rubric ConfigID, not an evidence
// row ID) — and not the Studio step's own randomToken_() either, which
// lives in a different project's global scope entirely.
// ---------------------------------------------------------------------------
function _generateEvidenceId_(now) {
  const token = Utilities.getUuid().replace(/-/g, "").substring(0, 6).toUpperCase();
  return "EVD-" + Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyyMMdd") + "-" + token;
}

// ---------------------------------------------------------------------------
// writeCompetencyEvidenceFromFlow2_ — the CompetencyEvidence write step
// Flow 2 itself would otherwise perform (Step 3b/CompetencyEvidence-write
// in 15b_StudioFlowPrompts_Flow2_Revised.js's step sequence). Kept as a
// separate function from the parser, so a caller or test can inspect a
// parsed evaluation before deciding whether to commit evidence rows from it.
//
// Row shape and header are byte-identical, in the same column order, to
// archive/2026-27-Q2/cas-ccps/archived/studio-steps/CommitStudentEvaluationStep.gs's own
// writeCompetencyEvidence_() — confirmed the two are the tab's only
// writers, and that its one reader (30_SCRSuggestionEngine.js's
// aggregateEvidence_()) resolves columns by header NAME, not position;
// matching header/order here means the reader works correctly regardless
// of which of the two writers seeds the tab first. This function used to
// write only 3 columns (student_email, competency_id, outcome) — widened
// here specifically to close that mismatch, not as an independent schema
// change.
//
// competencyIds / milestoneTexts: { "1": value|"", "2": ..., "3": ..., "4": ... } —
// from TeacherMatrix's Milestone1_Competency_Id..4 / Milestone1..4 columns
// (competency IDs blank for any assignment confirmed before Module 5
// shipped — see 15b_StudioFlowPrompts_Flow2_Revised.js's own DEPENDENCY
// note).
//
// Skips any milestone where the competency ID is blank, OR where
// milestoneOutcomes has no valid outcome for it — matching the exact
// "skip, never guess or write a row with a missing key" rule that file's
// DEPENDENCY note specifies. now: the check's time, so every row a check
// writes shares one evaluated_at (default: now). Returns { written, skipped }.
// ---------------------------------------------------------------------------
function writeCompetencyEvidenceFromFlow2_(studentEmail, configId, studentFileId, competencyIds, milestoneTexts, milestoneOutcomes, now) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const evidenceSheet = ss.getSheetByName(TABS.competencyEvidence);
  if (!evidenceSheet) {
    Logger.log("[S37b] CompetencyEvidence tab not found. Cannot write evidence.");
    return { written: 0, skipped: 0 };
  }

  let written = 0;
  let skipped = 0;
  const rows = [];
  now = now || new Date();

  ["1", "2", "3", "4"].forEach((milestoneNum) => {
    // A milestone that holds several competencies lists them all
    // ("8175-51, 8175-49"); its outcome is evidence for each (2026-10-19).
    const ids = String((competencyIds && competencyIds[milestoneNum]) || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    const outcome = milestoneOutcomes && milestoneOutcomes[milestoneNum];
    if (!ids.length || !outcome) {
      skipped++;
      return;
    }
    const milestoneText = (milestoneTexts && milestoneTexts[milestoneNum]) || "";
    ids.forEach((competencyId) => {
      rows.push([
        _generateEvidenceId_(now), studentEmail, competencyId, milestoneText,
        // archive_status starts blank — see 30_SCRSuggestionEngine.js's
        // _archiveExpiredCompetencyEvidence_()/reactivateCompetencyEvidence_
        // (roadmap 2.2). Must stay byte-identical with
        // archive/2026-27-Q2/cas-ccps/archived/studio-steps/CommitStudentEvaluationStep.gs's writer — see
        // tests/cas-ccps/competency-evidence-schema-compat.test.js.
        outcome, configId || "", now, studentFileId || "", "",
      ]);
      written++;
    });
  });

  if (rows.length > 0) {
    // CompetencyEvidence has no code-level creation function anywhere in
    // this repo — "written externally by Studio Flow 2" (docs/FERPA_DATA_MAP.md)
    // — so this is one of the two code paths that could ever write to a
    // genuinely empty tab. A blank sheet needs its header row first, or
    // the first evidence row would land in row 1 and be misread as
    // headers by 30_SCRSuggestionEngine.js's aggregateEvidence_() (which
    // reads data[0] as headers unconditionally).
    if (evidenceSheet.getLastRow() === 0) {
      evidenceSheet.getRange(1, 1, 1, 9).setValues([[
        "evidence_id", "student_email", "competency_id", "milestone_text",
        "outcome", "config_id", "evaluated_at", "student_file_id", "archive_status",
      ]]);
    }
    const startRow = evidenceSheet.getLastRow() + 1;
    // Column C as text first: Sheets reads "8177-7" as a date (2026-11-17).
    evidenceSheet.getRange(startRow, 3, rows.length, 1).setNumberFormat("@");
    evidenceSheet.getRange(startRow, 1, rows.length, 9).setValues(rows.map(sheetSafeRow_));
  }

  Logger.log("[S37b] CompetencyEvidence: wrote " + written + " row(s), skipped " + skipped +
    " item(s) (missing competency ID or outcome).");
  return { written: written, skipped: skipped };
}

// ---------------------------------------------------------------------------
// The competency ID repair, for cells stored before their writers kept the ID
// as text. An ID ending in 1 to 12 ("8177-7", "8175-12") in a plain cell is
// stored as the first of that month in that year, so a reader comparing IDs
// misses it: a part's unlock, the competency counts, a re-rating.
//   previewCompetencyIdRepair()   what it would change; changes nothing
//   applyCompetencyIdRepair()     change it; safe to run again
// Two steps, in one run:
//   1. Every such cell becomes its ID, and its column text: CompetencyEvidence,
//      SCRSuggestions, SCRDecisionLog, AlignmentLog, LessonContext, FlowInput
//      and each registered TeacherMatrix. In SCRDecisionLog, the permanent
//      record, only that cell is written: no row is changed, moved or removed.
//   2. SCRSuggestions' extra rows: until the weekly run (30) read such an ID,
//      it added another row for the pair every week. One row stays, the one
//      every reader already goes by (30c's scrStandingRows_). An extra row
//      with a teacher's decision goes only when SCRDecisionLog holds that
//      decision; otherwise it stays and is counted.
// Run it when nobody is rating: a dashboard writes a rating by row number.
// The log is tab names, counts and competency IDs only.
// ---------------------------------------------------------------------------
function previewCompetencyIdRepair() { return runRecorded_("previewCompetencyIdRepair", previewCompetencyIdRepairRecorded_, this, arguments); }
function previewCompetencyIdRepairRecorded_() { return _competencyIdRepair_(false); }
function applyCompetencyIdRepair() { return _competencyIdRepair_(true); }

function _competencyIdRepair_(apply) {
  requireScriptOwner_();
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const out = competencyIdDateRepair_(ss.getSheetByName(TABS.competencyEvidence), apply);
  const more = [TABS.scrSuggestions, TABS.scrDecisionLog, TABS.alignmentLog].map(function (name) {
    return competencyIdDateRepair_(ss.getSheetByName(name), apply, { label: name });
  });
  more.push(competencyIdDateRepair_(ss.getSheetByName(TABS.lessonContext), apply, { cols: [LCTX.COMPETENCY_IDS + 1], label: TABS.lessonContext }));
  // FlowInput's and each teacher's TeacherMatrix's competency ID columns (16
  // to 19), where a date became the text the harvest wrote.
  more.push(competencyIdDateRepair_(ss.getSheetByName(TABS.flowInput), apply,
    { cols: [16, 17, 18, 19], label: "FlowInput" }));
  const reg = ss.getSheetByName(TABS.matrixRegistry);
  const ids = reg && reg.getLastRow() > 1 ? reg.getRange(2, MR.MATRIX_SS_ID + 1, reg.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
  ids.filter(function (id, k, all) { return id && all.indexOf(id) === k; }).forEach(function (id, n) {
    try {
      more.push(competencyIdDateRepair_(SpreadsheetApp.openById(id).getSheetByName(TABS.teacherMatrix), apply,
        { cols: [16, 17, 18, 19], label: "TeacherMatrix " + (n + 1) }));
    } catch (e) {
      Logger.log("[S37b] TeacherMatrix " + (n + 1) + " not opened: " + e.message);
    }
  });
  out.sources = more;
  out.duplicates = suggestionDuplicatesRepair_(ss, apply);
  if (apply) SpreadsheetApp.flush();
  Logger.log("[S37b] " + (apply ? "Done." : "Nothing was changed. To do it, run applyCompetencyIdRepair() when nobody is rating."));
  return out;
}

// Step 2: { extra, removed, kept }. extra: rows besides the one that stands;
// removed: those that went, or would; kept: a decision SCRDecisionLog lacks.
function suggestionDuplicatesRepair_(ss, apply) {
  const out = { extra: 0, removed: 0, kept: 0 };
  const sheet = ss.getSheetByName(TABS.scrSuggestions), log = ss.getSheetByName(TABS.scrDecisionLog);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const data = sheet.getDataRange().getValues(), stands = {}, logged = {};
  const decision = function (email, comp, rating, by) {
    return [String(email).trim().toLowerCase(), competencyIdText_(comp), Number(rating), String(by || "").trim().toLowerCase()].join("|");
  };
  scrStandingRows_(data, SCRS).forEach(function (p) { stands[p.rowNumber] = true; });
  if (log && log.getLastRow() > 1) {
    log.getDataRange().getValues().slice(1).forEach(function (r) {
      logged[decision(r[SCRDL.STUDENT_EMAIL], r[SCRDL.COMPETENCY_ID], r[SCRDL.FINAL_RATING], r[SCRDL.DECIDED_BY])] = true;
    });
  }
  const gone = [];
  data.forEach(function (r, i) {
    if (!i || stands[i + 1] || !String(r[SCRS.STUDENT_EMAIL] || "").trim() || !competencyIdText_(r[SCRS.COMPETENCY_ID])) return;
    out.extra++;
    const status = String(r[SCRS.STATUS]).trim();
    if ((status === "CONFIRMED" || status === "OVERRIDDEN") &&
        !logged[decision(r[SCRS.STUDENT_EMAIL], r[SCRS.COMPETENCY_ID], r[SCRS.CONFIRMED_RATING], r[SCRS.CONFIRMED_BY])]) { out.kept++; return; }
    gone.push(i + 1);
  });
  out.removed = gone.length;
  // From the bottom, a run of rows at a time: one weekly run added its rows together.
  for (let end = gone.length - 1; apply && end >= 0; end--) {
    let start = end;
    while (start > 0 && gone[start - 1] === gone[start] - 1) start--;
    sheet.deleteRows(gone[start], end - start + 1);
    end = start;
  }
  Logger.log("[S37b] " + TABS.scrSuggestions + ": " + (apply ? "removed " : "would remove ") + out.removed +
    " extra row(s) for a student and competency that has another" +
    (out.kept ? "; " + out.kept + " more left in place, with a decision SCRDecisionLog doesn't hold" : "") + ".");
  return out;
}

// Step 1 for one tab: its ID cells stored as dates, or as a date's text, by
// header (CompetencyEvidence's competency_id) or opts.cols (1-based).
function competencyIdDateRepair_(sheet, apply, opts) {
  opts = opts || {};
  const label = opts.label || "CompetencyEvidence";
  const out = { apply: apply, rows: 0, fixed: 0, byId: {}, message: "" };
  if (!sheet || sheet.getLastRow() < 2) { out.message = label + ": no rows."; Logger.log("[S37b] " + out.message); return out; }
  let cols = opts.cols;
  if (!cols) {
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
    const col = header.indexOf("competency_id") + 1;
    if (!col) { out.message = label + " has no competency_id column."; Logger.log("[S37b] " + out.message); return out; }
    cols = [col];
  }
  const n = sheet.getLastRow() - 1;
  out.rows = n;
  cols.forEach(function (col) {
    if (col > sheet.getLastColumn()) return;
    const range = sheet.getRange(2, col, n, 1);
    let changed = false;
    const next = range.getValues().map(function (r) {
      const v = r[0];
      const isDate = Object.prototype.toString.call(v) === "[object Date]";
      if (!isDate && typeof v !== "string") return [v];
      const id = competencyIdText_(v);
      if (!isDate && id === v.trim()) return [v];
      changed = true;
      out.fixed++;
      out.byId[id] = (out.byId[id] || 0) + 1;
      return [id];
    });
    if (apply && changed) {
      range.setNumberFormat("@");
      range.setValues(next);
    }
  });
  out.message = label + ": " + (apply ? "rewrote " : "would rewrite ") + out.fixed + " competency ID cell(s) stored as dates" +
    (out.fixed ? " (" + Object.keys(out.byId).sort().map(function (k) { return k + " " + out.byId[k]; }).join(", ") + ")" : "") +
    ".";
  Logger.log("[S37b] " + out.message);
  return out;
}
