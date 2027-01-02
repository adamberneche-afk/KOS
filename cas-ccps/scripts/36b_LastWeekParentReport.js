// =============================================================================
// FILE: 36b_LastWeekParentReport.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: Last week's parent report on a student's page, for a week whose report wasn't copied in time.
//
// 36 builds a report for the week containing a date; this asks it for the
// date a week ago. The assignments are last week's; their stages, what is
// still to finish and the confirmed ratings are as they stand now. The teacher copies it as they copy
// this week's: the page puts it on the clipboard, and the copy is logged
// under last week in ParentReportLog (36's recordParentReportCopied, with
// the copy's own time). Nothing is sent. The card's markup and script are
// 36c_LastWeekReportCard.html, placed by 07's buildDashboardHtml_.
//
// WHO CAN CALL: both entry points check _isAuthorizedTeacher_() first, and
// 36 scopes the report to this teacher's students, as for this week's.
// =============================================================================

const LWR_DAYS_BACK = 7;

// A date in last week (Monday to Sunday), from now.
function lastWeekRef_(now) {
  const d = new Date((now || new Date()).getTime());
  d.setDate(d.getDate() - LWR_DAYS_BACK);
  return d;
}

// { success, weekStart, weekEnd, report } for one student, last week; report
// is the same view this week's card shows (07's _tdParentReportView_), or
// null when the student has none.
function getLastWeekParentReport(studentEmail) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const email = String(studentEmail || "").trim().toLowerCase();
  if (!email) return { success: false, error: "No student chosen." };
  try {
    const generated = generateWeeklyParentReports_(lastWeekRef_(new Date()), email, new Date());
    const tz = Session.getScriptTimeZone();
    const fmt = function (d) { return d instanceof Date ? Utilities.formatDate(d, tz, "MMMM d, yyyy") : ""; };
    const r = generated.reports[0];
    return { success: true, weekStart: fmt(generated.weekStart), weekEnd: fmt(generated.weekEnd),
      report: r ? _tdParentReportView_(r, _parentReportsCopiedThisWeek_(cfg, generated.weekStart)) : null };
  } catch (e) {
    Logger.log("[S36b] getLastWeekParentReport failed: " + e.message);
    return { success: false, error: "Last week's report could not be built." };
  }
}

// The teacher copied last week's report: logged under last week, at now.
function teacherCopiedLastWeekParentReport(studentEmail, subject, text) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const now = new Date();
  return recordParentReportCopied(studentEmail, lastWeekRef_(now), { subject: subject, text: text, at: now });
}

// The card's markup and script (36c_LastWeekReportCard.html), for 07's page.
function lastWeekReportCardHtml_() {
  return renderPageTemplate_("36c_LastWeekReportCard", {});
}
