// =============================================================================
// FILE: 89_CommentHistoryCheck.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (an editor function, run once).
//
// PURPOSE: Sprint 6.2's first step: whether a Google Doc keeps its feedback comments' history once they are edited, replied to, resolved or deleted, which decides whether a feedback history view can read the Doc live.
//
// THE CHECK (decided 2026-12-07, 3A): if the comments survive, the view reads
// them from the Doc, and no second copy of feedback text is kept; if not, the
// choice goes back to the operator. checkCommentHistory() makes a scratch Doc
// in the owner's Drive holding made-up text, takes one comment through each
// step with the Drive API the harvest already uses (v3), reads back what the
// API still returns, and trashes the Doc.
//
// DATA BOUNDARY: made-up text only, in the owner's own scratch Doc; no student
// file is opened. The log holds the findings, no IDs.
// =============================================================================

const CH_FIELDS = "comments(id,content,resolved,deleted,createdTime,modifiedTime,replies(action,content,deleted))";

// The comments the API returns for a file, deleted ones included.
function _chList_(drive, fileId) {
  return (drive.Comments.list(fileId, { includeDeleted: true, fields: CH_FIELDS, pageSize: 100 }) || {}).comments || [];
}

// The probe itself, on a file the caller made: { steps: [{ step, listed,
// content, resolved, deleted, replies }], findings }. drive: the Advanced
// Drive service (v3), passed in so a test can stand in for it.
function commentHistoryProbe_(drive, fileId) {
  const steps = [];
  const look = function (step, id) {
    const c = _chList_(drive, fileId).filter(function (x) { return x.id === id; })[0];
    steps.push({ step: step, listed: !!c, content: c ? String(c.content || "") : "", resolved: !!(c && c.resolved),
      deleted: !!(c && c.deleted), replies: c ? (c.replies || []).length : 0 });
  };
  const posted = drive.Comments.create({ content: "Made-up feedback: first version." }, fileId, { fields: "id" });
  look("posted", posted.id);
  drive.Comments.update({ content: "Made-up feedback: edited version." }, fileId, posted.id, { fields: "id" });
  look("edited", posted.id);
  drive.Replies.create({ content: "Made-up reply from the student." }, fileId, posted.id, { fields: "id" });
  look("replied", posted.id);
  drive.Replies.create({ action: "resolve", content: "" }, fileId, posted.id, { fields: "id" });
  look("resolved", posted.id);
  const second = drive.Comments.create({ content: "Made-up feedback: to delete." }, fileId, { fields: "id" });
  drive.Comments.remove(fileId, second.id);
  look("deleted", second.id);
  return { steps: steps, findings: commentHistoryFindings_(steps) };
}

// Plain findings from the steps, and the decision they point to.
function commentHistoryFindings_(steps) {
  const at = function (name) { return steps.filter(function (s) { return s.step === name; })[0] || {}; };
  const edited = at("edited"), resolved = at("resolved"), deleted = at("deleted");
  const out = [];
  out.push(edited.content === "Made-up feedback: edited version."
    ? "Edited: the comment keeps only its latest text; the earlier version is not returned."
    : "Edited: the comment's text after an edit was not the edited text (" + (edited.listed ? "it was \"" + edited.content + "\"" : "not listed") + ").");
  out.push(resolved.listed && resolved.resolved && resolved.replies >= 1
    ? "Resolved: the comment is still returned, marked resolved, with its text and its replies."
    : "Resolved: the comment is " + (resolved.listed ? "returned but not marked resolved" : "no longer returned") + ".");
  out.push(!deleted.listed ? "Deleted: the comment is not returned at all."
    : deleted.deleted && !deleted.content ? "Deleted: returned only as a deleted marker, with no text."
      : "Deleted: still returned with its text.");
  const survives = resolved.listed && resolved.resolved;
  out.push(survives
    ? "So: a feedback history view can read the Doc live for every comment a student resolved (3A). An edit or a deletion is not recoverable from the Doc."
    : "So: resolved comments can't be read back from the Doc; the history view needs the operator's decision on a copy (6.2).");
  return out;
}

/** Editor: runs the comment history check on a scratch Doc and trashes it. */
function checkCommentHistory() { return runRecorded_("checkCommentHistory", checkCommentHistoryRecorded_, this, arguments); }
function checkCommentHistoryRecorded_() {
  requireScriptOwner_();
  const doc = DocumentApp.create("CAS comment history check (made-up text, safe to delete)");
  doc.getBody().setText("Made-up work for a comment history check.");
  doc.saveAndClose();
  const file = DriveApp.getFileById(doc.getId());
  try {
    const r = commentHistoryProbe_(Drive, doc.getId());
    r.steps.forEach(function (s) {
      Logger.log("[S89] " + s.step + ": " + (s.listed ? "listed" : "not listed") + (s.resolved ? ", resolved" : "") +
        (s.deleted ? ", deleted" : "") + ", " + s.replies + " repl" + (s.replies === 1 ? "y" : "ies") +
        (s.listed ? ", text \"" + s.content + "\"" : ""));
    });
    r.findings.forEach(function (f) { Logger.log("[S89] " + f); });
    return r.findings;
  } finally {
    file.setTrashed(true);
  }
}
