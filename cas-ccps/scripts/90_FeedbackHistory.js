// =============================================================================
// FILE: 90_FeedbackHistory.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The feedback history on a student's page: every AI feedback comment the student was given this school year, read live from their Docs and decks, with whether they replied to it or resolved it.
//
// READS THE DOC, KEEPS NO COPY (sprint 6.2, decided 3A). The record of what a
// student was told is the comments themselves, read through the Drive API (v3)
// each time the teacher asks. 89's check showed what Google keeps: a resolved
// comment with its text and replies; an edited one with its latest text only;
// a deleted one as a marker with no text. The panel says so.
//
// WHICH FILES: this teacher's Ledger rows for the student this school year.
// A doc carries its own feedback; a deck carries it on the deck and, before
// 2026-11-17 or when the deck refused it, on its feedback page; a form or a
// sheet on its feedback page (FormSnapshots). A feedback comment is one this
// account posted whose text starts "CAS feedback (AI), " ("Feedback, " before
// 5.18), the same test as 37's repost; the dashboard runs as the account that
// runs the harvest, so "posted by this account" is the API's author.me.
//
// WHO CAN CALL: getFeedbackHistory checks _isAuthorizedTeacher_() first and
// takes only this teacher's students this year (07's _tdStudentCourses_).
// DATA BOUNDARY: the comments' text goes to the teacher's own page and nowhere
// else; nothing is written. The panel's markup and script are
// 90b_FeedbackHistoryPanel.html, placed by 07's buildDashboardHtml_.
// =============================================================================

const FH_FEEDBACK_RE = /^(CAS feedback \(AI\)|Feedback), /; // 37's _fiFeedbackCommentsIn_, pinned equal by a test
const FH_MAX_FILES = 80;          // a year's assignments and parts, with room
const FH_BUDGET_MS = 20 * 1000;   // the rest is reported as not read, not waited for
const FH_COMMENT_FIELDS = "comments(id,content,createdTime,resolved,deleted,author(me)," +
  "replies(action,content,createdTime,deleted,author(me))),nextPageToken";

// { success, assignments: [{ lesson, files: n, asComment, comments: [...] }],
//   total, notRead, unreadable, partial }: newest feedback first within each
// assignment, assignments by their newest feedback. Read on request only.
function getFeedbackHistory(studentEmail) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  const email = String(studentEmail || "").trim().toLowerCase();
  try {
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    if (!_tdStudentCourses_(ss, cfg)[email]) return { success: false, error: "Not one of your students this year." };
    return feedbackHistoryFor_(Drive, _fhSources_(ss, cfg, email), Date.now());
  } catch (e) {
    Logger.log("[S90] getFeedbackHistory failed: " + e.message);
    return { success: false, error: "The feedback history could not be read." };
  }
}

// The student's assignments and the files each one's feedback can be on:
// [{ lesson, configId, asComment, files: [{ id, type }] }], one per Ledger row.
function _fhSources_(ss, cfg, email) {
  const sheet = ss.getSheetByName(cfg.tabs.ledger);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const teacher = String(cfg.teacherEmail || "").trim().toLowerCase();
  const year = _currentSchoolYear_();
  const lessons = _tdLessonContext_(ss);
  const snapshots = _fhSnapshotDocs_(ss);
  const asComment = feedbackAsCommentChecker_();
  const out = [];
  sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_COL_COUNT).getValues().forEach(function (row) {
    if (String(row[LEDGER.GOOGLE_ID] || "").trim().toLowerCase() !== email) return;
    if (String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() !== teacher) return;
    if (!_isCurrentSchoolYearRow_(row, year)) return;
    const fileId = String(row[LEDGER.FILE_ID] || "").trim();
    if (!fileId) return;
    const configId = String(row[LEDGER.CONFIG_ID] || "").trim();
    const type = workFileTypeOfUrl_(row[LEDGER.ADMIN_FILE_URL]);
    const files = [];
    if (type === "doc" || type === "slides") files.push({ id: fileId, type: type });
    if (workFileHasSnapshot_(type) && snapshots[fileId]) files.push({ id: snapshots[fileId], type: "doc" });
    const l = lessons.lessons[lessons.assignmentOf[configId]];
    out.push({ lesson: (l && l.name) || String(row[LEDGER.COURSE_NAME] || "").trim() || configId,
      configId: configId, asComment: !!asComment(configId, row[LEDGER.COURSE_NAME]), files: files });
  });
  return out;
}

// FormSnapshots read once: { workFileId: snapshotDocId } (00's
// formSnapshotFor_ reads the tab per file; the last row wins, as there).
function _fhSnapshotDocs_(ss) {
  const sheet = ss.getSheetByName(FORM_SNAPSHOTS_TAB);
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, FORM_SNAPSHOTS_HEADERS.length).getValues().forEach(function (r) {
    const f = String(r[FS.FORM_FILE_ID] || "").trim(), d = String(r[FS.SNAPSHOT_DOC_ID] || "").trim();
    if (f && d) out[f] = d;
  });
  return out;
}

// The history from the sources, reading each file's comments through drive
// (the Advanced Drive service, v3; passed in so a test can stand in for it).
function feedbackHistoryFor_(drive, sources, startedMs) {
  const tz = Session.getScriptTimeZone();
  const out = { success: true, assignments: [], total: 0, notRead: 0, unreadable: 0, partial: false };
  let reads = 0;
  sources.forEach(function (src) {
    const a = { lesson: src.lesson, asComment: src.asComment, comments: [], newestMs: 0 };
    src.files.forEach(function (f) {
      if (reads >= FH_MAX_FILES || Date.now() - startedMs > FH_BUDGET_MS) { out.notRead++; out.partial = true; return; }
      reads++;
      let list;
      try {
        list = _fhList_(drive, f.id);
      } catch (e) {
        out.unreadable++;
        Logger.log("[S90] A file's comments could not be read: " + e.message);
        return;
      }
      list.forEach(function (c) {
        const view = feedbackCommentView_(c, f, tz);
        if (!view) return;
        a.comments.push(view);
        a.newestMs = Math.max(a.newestMs, view.atMs);
      });
    });
    if (!a.comments.length && src.asComment) return; // nothing given yet
    a.comments.sort(function (x, y) { return y.atMs - x.atMs; });
    out.total += a.comments.length;
    out.assignments.push(a);
  });
  out.assignments.sort(function (x, y) { return (y.newestMs - x.newestMs) || x.lesson.localeCompare(y.lesson); });
  return out;
}

function _fhList_(drive, fileId) {
  const all = [];
  let pageToken;
  do {
    const opts = { includeDeleted: true, fields: FH_COMMENT_FIELDS, pageSize: 100 };
    if (pageToken) opts.pageToken = pageToken;
    const res = drive.Comments.list(fileId, opts) || {};
    (res.comments || []).forEach(function (c) { all.push(c); });
    pageToken = res.nextPageToken;
  } while (pageToken);
  return all;
}

// One comment as the panel shows it, or null when it isn't feedback this
// account posted. A deleted comment this account posted is shown as deleted:
// its text is gone, so whether it was feedback can't be told.
function feedbackCommentView_(c, file, tz) {
  if (!c || !c.author || c.author.me !== true) return null;
  const text = String(c.content || "");
  if (!c.deleted && !FH_FEEDBACK_RE.test(text)) return null;
  const atMs = Date.parse(c.createdTime) || 0;
  const fmt = function (ms) { return ms ? Utilities.formatDate(new Date(ms), tz, "MMM d, yyyy h:mm a") : ""; };
  const replies = (c.replies || []).filter(function (r) { return r && !r.deleted; });
  let resolvedAt = "";
  replies.forEach(function (r) { if (r.action === "resolve") resolvedAt = fmt(Date.parse(r.createdTime) || 0); });
  return {
    atMs: atMs,
    at: fmt(atMs),
    result: c.deleted ? "" : /Passed/.test(text.split("\n")[1] || "") ? "Passed" : /Revise/.test(text.split("\n")[1] || "") ? "Revise" : "",
    text: c.deleted ? "" : text,
    deleted: !!c.deleted,
    resolved: !!c.resolved,
    resolvedAt: c.resolved ? resolvedAt : "",
    onDeck: file.type === "slides",
    url: feedbackCommentUrl_(file.id, c.id, file.type), // 63
    replies: replies.filter(function (r) { return String(r.content || "").trim(); }).map(function (r) {
      return { at: fmt(Date.parse(r.createdTime) || 0), byYou: !!(r.author && r.author.me === true),
        action: String(r.action || ""), text: String(r.content || "") };
    }),
  };
}

// The panel's markup and script (90b_FeedbackHistoryPanel.html), for 07's page.
function feedbackHistoryPanelHtml_() {
  return renderPageTemplate_("90b_FeedbackHistoryPanel", {});
}
