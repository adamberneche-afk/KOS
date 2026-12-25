// =============================================================================
// FILE: 43b_DeployReportJob.js
// INCLUDE IN: cas-ccps:teacher-dashboard, student-dashboard, unified-manual, family-sentinel
// TRIGGERS: reportDeployVersion (every 6 hours; 44, 48, 49, 62), which it sets up in the project it is in.
//
// PURPOSE: Each project sets up its own 6-hour deploy report, and sets it up again if it stops, so nobody opens a script editor for it.
//
// ensureDeployReportJob_() is called from work that already runs with the
// teacher's authority: the Teacher Dashboard's waiting strip (07), the Student
// Dashboard's page data (13), the end of the setup wizard and 📋 View My Setup
// Details (16), and each family mail run (60). A web app runs as the teacher
// who deployed it, so a job a student's page sets up is the teacher's.
//
// DEPLOY_REPORT_AT is when the job last ran or was last set up. While that is
// under 9 hours old (one 6-hour run missed) the call is one property read.
//
// The Central Ledger's job comes with 🏁 Finish Setup (35c). The student
// template (45) and the rubric sheet (46) need none in a teacher's install:
// their job reports to GitHub, which takes the operator's token, and checks the
// master file's own permissions, not those of the copies people use.
//
// DATA BOUNDARY: a time; no student data.
// =============================================================================
const DEPLOY_REPORT_AT_KEY = 'DEPLOY_REPORT_AT';
const DEPLOY_REPORT_STALE_MS = 9 * 60 * 60 * 1000;

// Called by each reportDeployVersion(e) with its event: the job is alive. A
// run by hand has no trigger's event, and says nothing about the job.
function deployReportRan_(e) {
  if (!e || !e.triggerUid) return;
  try {
    _stampDeployReport_();
  } catch (err) {
    console.log('[DeployReportJob] The run wasn\'t recorded: ' + err.message);
  }
}

function _stampDeployReport_() {
  PropertiesService.getScriptProperties().setProperty(DEPLOY_REPORT_AT_KEY, String(Date.now()));
}

function _deployReportStale_(props) {
  return Date.now() - (Number(props.getProperty(DEPLOY_REPORT_AT_KEY)) || 0) > DEPLOY_REPORT_STALE_MS;
}

// Returns true when it set the job up. Never throws: the page or run that
// calls it goes on either way. A failed try waits 9 hours for the next.
function ensureDeployReportJob_() {
  try {
    const props = PropertiesService.getScriptProperties();
    if (!_deployReportStale_(props)) return false;
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(0)) return false; // something is being saved: the next call looks again
    try {
      if (!_deployReportStale_(props)) return false; // another page just did it
      const first = !props.getProperty(DEPLOY_REPORT_AT_KEY);
      _stampDeployReport_(); // first, so a try that fails isn't made again on every call
      // Never timed here, but there: a job set up from the editor. Leave it: if
      // it has stopped, a call 9 hours from now replaces it.
      if (first && ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'reportDeployVersion'; })) return false;
      _installDeployVersionReportTrigger_();
      return true;
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    console.error('[DeployReportJob] Not set up: ' + e.message);
    return false;
  }
}
