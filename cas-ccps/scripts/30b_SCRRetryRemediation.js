// =============================================================================
// FILE: 30b_SCRRetryRemediation.js
// BOUND TO: Central Ledger spreadsheet (same project as Script 30)
// PURPOSE: The SCR retry from the central-ledger side: the bulk scan the CAS
//          attention signal counts (34b). The re-rating itself is the
//          Teacher Dashboard's (07's teacherConfirmScrRetry). The
//          rule itself, and the check both dashboards run, live in
//          00_SharedConfig.js ("THE SCR RULE AND THE SCR RETRY") since
//          2026-11-01 (D15), so the Teacher Dashboard's student page and the
//          Student Dashboard's Competencies tab apply the same one.
//
// THE GOAL THIS SERVES: every student should reach at least an SCR of 2 on
// every required competency. A student rated 3 or 4 on a competency isn't
// stuck there: enough evidence on it and on the competencies linked to it
// unlocks a re-rating; a better result becomes the official rating; the
// original rating is never erased, only superseded (an appended
// SCRDecisionLog row, RETRY_IMPROVED).
//
// WHAT CHANGED 2026-11-01 (D15, the operator's decisions):
//   - Primary and secondary come from each assignment's milestones
//     (milestone 1 primary, 2 and 3 secondary), not a LessonPrimarySecondary
//     tab and an evidence_role column. Neither was ever made or written, so
//     no student could become eligible and the attention signal's count was
//     always 0. data/LessonPrimarySecondary_Seed.csv is superseded.
//   - The re-rating is the rule's rating from ALL of the competency's
//     evidence, as 30's weekly run rates it ("all of it").
//   - The teacher confirms on the Teacher Dashboard's student page; the
//     student sees what still unlocks a re-rating on their Competencies tab.
//
// THE THRESHOLDS (provisional, unvalidated defaults; cas-ccps/README.md):
// 5 or more pieces MET across the primary and its linked secondaries, and 2
// secondary pieces MET for every primary piece NOT_MET (a ratio, so one miss
// doesn't block a student who has shown plenty elsewhere). Since 2026-11-01
// both are settings (SCR_RETRY_MIN_MET, SCR_RETRY_LINKED_PER_MISS; 00's
// scrRetryThresholds_), and previewScrRetryThresholds() shows how the
// current values and their neighbours play out, counts only.
//
// ENTRY POINTS:
//   checkRetryEligibility_(studentEmail, competencyId, cache)
//       -- read-only; the rating from SCRSuggestions. cache ({}) shares one
//          read of the evidence and the matrices across many calls.
//   retryCandidates_(data)   -- every teacher-decided rating of 3 or 4
//       (34b's daily scan runs checkRetryEligibility_ on each)
//   previewScrRetryThresholds()   -- counts at the thresholds and their
//          neighbours, from the editor; changes nothing
// =============================================================================

// The pairs a retry can apply to: a teacher-decided rating of 3 or 4.
// Shared with the CAS attention signal's daily retry scan (34b).
function retryCandidates_(data) {
  const candidates = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const status = String(row[SCRS.STATUS]).trim();
    if (status !== "CONFIRMED" && status !== "OVERRIDDEN") continue;
    const rating = Number(row[SCRS.CONFIRMED_RATING]);
    if (rating !== 3 && rating !== 4) continue;
    candidates.push({
      studentEmail: String(row[SCRS.STUDENT_EMAIL]).trim(),
      competencyId: String(row[SCRS.COMPETENCY_ID]).trim(),
    });
  }
  return candidates;
}

// The SCRSuggestions row for one pair: { rowIndex (1-based), row } or null.
function _retrySuggestionRow_(data, studentEmail, competencyId) {
  const email = String(studentEmail || "").trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][SCRS.STUDENT_EMAIL]).trim().toLowerCase() === email &&
        String(data[i][SCRS.COMPETENCY_ID]).trim() === competencyId) {
      return { rowIndex: i + 1, row: data[i] };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// checkRetryEligibility_ -- read-only. { eligible, reason, ... } with
// scrRetryStatus_'s fields (00) when the pair has a decided rating.
// ---------------------------------------------------------------------------
function checkRetryEligibility_(studentEmail, competencyId, cache) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const suggestionsSheet = ss.getSheetByName(TABS.scrSuggestions);
  if (!suggestionsSheet) return { eligible: false, reason: "SCRSuggestions tab not found." };
  const c = cache || {};
  if (!c.suggestions) c.suggestions = suggestionsSheet.getDataRange().getValues();
  const found = _retrySuggestionRow_(c.suggestions, studentEmail, competencyId);
  if (!found) return { eligible: false, reason: "No existing suggestion/decision record for this student and competency." };

  const status = String(found.row[SCRS.STATUS]).trim();
  if (status !== "CONFIRMED" && status !== "OVERRIDDEN") {
    return { eligible: false, reason: "This competency is not yet decided (status: " + status +
      "). A retry only applies to a confirmed or overridden rating." };
  }
  const rating = Number(found.row[SCRS.CONFIRMED_RATING]);
  if (!c.ctx) c.ctx = scrRetryContext_(ss, cfg);
  const st = scrRetryStatus_(c.ctx, studentEmail, competencyId, rating);
  if (!st.applies) {
    return { eligible: false, currentOfficialRating: rating,
      reason: "The rating is " + rating + "; a retry applies only to a rating of 3 or 4." };
  }
  return Object.assign({ currentOfficialRating: rating }, st);
}

// ---------------------------------------------------------------------------
// previewScrRetryThresholds -- Admin Controls › Preview Re-Rating
// Thresholds shows it (showScrRetryThresholdPreview), or run it here. The two
// thresholds are provisional; this shows how they play out on the real
// ratings before anyone tunes them (SCR_RETRY_MIN_MET and
// SCR_RETRY_LINKED_PER_MISS in the Ledger's _CONFIG tab). For every rating
// of 3 or 4, at the current values and at one step either side of each:
// how many are ready (eligible and the evidence gives a better rating),
// eligible but not better, and not yet. Counts only: no names, no IDs.
// Changes nothing.
// ---------------------------------------------------------------------------
function previewScrRetryThresholds() { return runRecorded_("previewScrRetryThresholds", previewScrRetryThresholdsRecorded_, this, arguments); }
function previewScrRetryThresholdsRecorded_() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const suggestionsSheet = ss.getSheetByName(TABS.scrSuggestions);
  if (!suggestionsSheet) { Logger.log("[S30b] SCRSuggestions tab not found."); return { error: "SCRSuggestions tab not found." }; }
  const data = suggestionsSheet.getDataRange().getValues();
  const candidates = retryCandidates_(data).map(function (c) {
    const found = _retrySuggestionRow_(data, c.studentEmail, c.competencyId);
    return Object.assign({ rating: Number(found.row[SCRS.CONFIRMED_RATING]) }, c);
  });
  const ctx = scrRetryContext_(ss, cfg);
  const current = ctx.thresholds;
  const variants = [current,
    { minMet: current.minMet - 1, linkedPerMiss: current.linkedPerMiss },
    { minMet: current.minMet + 1, linkedPerMiss: current.linkedPerMiss },
    { minMet: current.minMet, linkedPerMiss: current.linkedPerMiss - 1 },
    { minMet: current.minMet, linkedPerMiss: current.linkedPerMiss + 1 }]
    .filter(function (t) { return t.minMet >= 1 && t.linkedPerMiss >= 1; });
  const rows = variants.map(function (t) {
    const out = { minMet: t.minMet, linkedPerMiss: t.linkedPerMiss, ready: 0, eligibleNotBetter: 0, notYet: 0, noLinked: 0 };
    const c2 = { roles: ctx.roles, evidence: ctx.evidence, thresholds: t };
    candidates.forEach(function (c) {
      const st = scrRetryStatus_(c2, c.studentEmail, c.competencyId, c.rating);
      if (!st.applies) return;
      if (!st.secondaryIds.length) out.noLinked++;
      else if (st.eligible && st.improved) out.ready++;
      else if (st.eligible) out.eligibleNotBetter++;
      else out.notYet++;
    });
    return out;
  });
  Logger.log("[S30b] SCR retry thresholds: " + candidates.length + " rating(s) of 3 or 4. Current: " +
    current.minMet + " MET, " + current.linkedPerMiss + " linked per miss.");
  rows.forEach(function (r, i) {
    Logger.log("[S30b] " + (i === 0 ? "current " : "if      ") + r.minMet + " MET, " + r.linkedPerMiss +
      " linked per miss: ready " + r.ready + ", eligible but not better " + r.eligibleNotBetter +
      ", not yet " + r.notYet + ", no linked competency " + r.noLinked + ".");
  });
  return { candidates: candidates.length, rows: rows };
}

// Admin Controls › 🎯 Preview Re-Rating Thresholds: the preview's counts in a
// dialog, beside the _CONFIG tab where the two thresholds are set.
function showScrRetryThresholdPreview() {
  const ui = SpreadsheetApp.getUi();
  ui.alert("Re-rating thresholds", scrRetryPreviewText_(previewScrRetryThresholds()), ui.ButtonSet.OK);
}

// The dialog's text, from previewScrRetryThresholds' result. Counts only.
function scrRetryPreviewText_(p) {
  if (!p || p.error || !(p.rows || []).length) return (p && p.error) || "Nothing to preview.";
  const line = function (r) {
    return r.minMet + " pieces meeting it, " + r.linkedPerMiss + " linked per miss: " + r.ready + " ready to re-rate, " +
      r.eligibleNotBetter + " eligible but no better, " + r.notYet + " not yet, " + r.noLinked + " with no linked competency.";
  };
  return p.candidates + " rating" + (p.candidates === 1 ? "" : "s") + " of 3 or 4.\n\nNow: " + line(p.rows[0]) +
    "\n\nOne step either way:\n" + p.rows.slice(1).map(function (r) { return "• " + line(r); }).join("\n") +
    "\n\nTo change them, edit SCR_RETRY_MIN_MET and SCR_RETRY_LINKED_PER_MISS in the _CONFIG tab. Nothing was changed.";
}
