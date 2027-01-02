// =============================================================================
// FILE: 10b_RoutineChecks.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. Admin Controls › 🗒 Routine Checks opens the sidebar.
//
// PURPOSE: One place for the routine checks, in order: the morning ones, the weekly ones, and the ones after a push.
//
// Each check is an existing function that only reports or previews; the
// sidebar (10c_RoutineChecksSidebar.html) runs one at a time through
// runRoutineCheck(), which runs only a name on this list. Nothing here
// approves anything: the retention disposition's approval stays a Script
// Property set by hand (57), and a check's own dialog or log carries its
// report. The sidebar shows a short summary of what a check returned,
// without any approval code.
// =============================================================================

const ROUTINE_CHECKS = [
  { group: 'Morning', name: 'runSystemHealthCheck', label: 'System health check' },
  { group: 'Morning', name: 'reportEvaluationHealth', label: 'Evaluation health' },
  { group: 'Morning', name: 'previewLedgerCycle', label: 'Ledger cycle preview' },
  { group: 'Weekly', name: 'checkRetentionSchedule', label: 'Retention schedule check' },
  { group: 'Weekly', name: 'previewRetentionDisposition', label: 'Retention disposition preview (report only)' },
  { group: 'Weekly', name: 'previewWeeklyCanvasCartridge', label: 'Canvas cartridge preview' },
  { group: 'Weekly', name: 'previewScrRetryThresholds', label: 'Re-rating threshold preview' },
  { group: 'After a push', name: 'afterPush', label: 'After a push: one verdict (the read-only checks below, and more)' },
  { group: 'After a push', name: 'reportDeployVersion', label: 'Deploy versions' },
  { group: 'After a push', name: 'checkLedgerSchema', label: 'Ledger schema' },
  { group: 'After a push', name: 'checkFlowPrompts', label: 'Flow prompts' },
  { group: 'After a push', name: 'checkFlowBuildSpec', label: 'Flow build spec' },
  { group: 'After a push', name: 'runFlowPreflightCheckNow', label: 'Flow preflight' },
  { group: 'After a push', name: 'showSetupStatus', label: 'Setup status' },
];
const ROUTINE_SUMMARY_MAX = 600;

// Admin Controls › 🗒 Routine Checks.
function showRoutineChecks() {
  const html = HtmlService.createTemplateFromFile('10c_RoutineChecksSidebar');
  html.checks = ROUTINE_CHECKS;
  SpreadsheetApp.getUi().showSidebar(html.evaluate().setTitle('Routine checks'));
}

// Runs one listed check: { ok, summary } or { ok: false, error }.
function runRoutineCheck(name) {
  requireScriptOwner_();
  const check = ROUTINE_CHECKS.filter(function (c) { return c.name === name; })[0];
  if (!check) return { ok: false, error: 'Not a routine check.' };
  try {
    return { ok: true, summary: routineCheckSummary_(globalThis[check.name]()) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// A short, plain summary of what a check returned, with any approval code
// (a key naming a code or an approval) left out: that is read in the log.
function routineCheckSummary_(result) {
  if (result === undefined || result === null) return 'Done. Its report is in its dialog or in Executions.';
  if (typeof result !== 'object') return String(result).slice(0, ROUTINE_SUMMARY_MAX);
  const text = JSON.stringify(result, function (k, v) { return /code|approv/i.test(k) ? undefined : v; });
  return text.length > ROUTINE_SUMMARY_MAX ? text.slice(0, ROUTINE_SUMMARY_MAX) + '… (the rest is in Executions)' : text;
}
