// =============================================================================
// FILE: 00_ApproveKos.js
// INCLUDE IN: cas-ccps:teacher-dashboard, student-dashboard
// TRIGGERS: none; run once from the script editor when an install is made.
//
// PURPOSE: The one function a teacher runs in each dashboard's editor, so Google asks for the dashboard's permissions; it checks they were all given.
//
// A dashboard runs as the teacher who deployed it, so opening its page never
// asks for them; a run in the editor does. The editor opens on a project's
// first file (run.js pushes them by name, so this is it) and offers that
// file's functions: with one here, the teacher only clicks Run. kos setup
// (tools/installer/setup.js) opens the page and says so. Keep it the only
// function in the file, and the file first.
//
// DATA BOUNDARY: permission names; no student data.
// =============================================================================
function approveKos() {
  requireScriptOwnerInteractive_();
  reportDeployVersion();     // stops in red, naming each permission that is missing
  ensureDeployReportJob_();  // 43b: the 6-hour report
  console.log('Approved. Go back to the KOS setup window.');
}
