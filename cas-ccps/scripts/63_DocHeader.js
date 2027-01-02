// =============================================================================
// FILE: 63_DocHeader.js
// PROJECTS: cas-ccps:central-ledger (02 stamps the header, 37 sets results)
//           cas-ccps:student-dashboard (13 sets CHECKING, "waiting for feedback")
//           and cas-ccps:teacher-dashboard (90 links each feedback comment;
//           94b sets a result the teacher changed)
// PURPOSE: The assignment doc's page header: who and what, a dashboard link, and the feedback line.
// Not in 00: it calls DocumentApp, and not every project that loads 00 has
// the documents scope.
// =============================================================================

// ---------------------------------------------------------------------------
// The assignment doc's page header: 02 stamps it, 13 (on submit) and 37 (on
// a result) update its feedback line. Line 1 says who and what, with a link
// to the dashboard; line 2 is "Feedback: …". Small grey text; once there is a
// result the feedback line takes its color. The header is not part of the
// body text, so nothing that reads the doc's markers sees it. Docs made
// before 2026-10-17 have no header and are left as they are.
// ---------------------------------------------------------------------------
const DOC_HEADER_FONT_SIZE = 8;
const DOC_HEADER_GREY      = "#64706A";
const DOC_FEEDBACK_PREFIX  = "Feedback: ";
const DOC_FEEDBACK_STATES  = {
  NOT_SUBMITTED: { text: "not submitted yet. When you're ready, use Submit for Feedback on your dashboard.",
                   color: DOC_HEADER_GREY, bold: false },
  // The dashboards' words (2026-10-22): Waiting for feedback, Passed,
  // Revise then submit again.
  CHECKING:      { text: "submitted {when}, waiting for feedback.", color: DOC_HEADER_GREY, bold: false },
  HELD:          { text: "checked {when}. Your teacher may be reviewing this feedback.", color: DOC_HEADER_GREY, bold: false }, // 39g
  PASSED:        { text: "✅ Passed ({when}). See {where}.", color: "#184A34", bold: true },
  REVISE:        { text: "✏️ Revise, then submit again ({when}). Read {where} first.",
                   color: "#7A460E", bold: true },
  // The teacher changed the AI's result (94b); the feedback itself is still the AI's.
  TEACHER_PASSED: { text: "✅ Passed. Your teacher changed the AI's result ({when}). See {where} for the AI's feedback.", color: "#184A34", bold: true },
  TEACHER_REVISE: { text: "✏️ Revise, then submit again. Your teacher changed the AI's result ({when}). See {where} for the AI's feedback.",
                   color: "#7A460E", bold: true },
  // Honest failure states (2026-10-22, UX audit fix-first 4): the line used
  // to say "waiting for feedback" for good after a timeout or a failed
  // check. Set by 03 when it closes the submission and tells the teacher.
  TIMED_OUT:     { text: "⚠️ taking longer than usual. Your work is saved, and your teacher has been told.",
                   color: "#7A460E", bold: true },
  NOT_CHECKED:   { text: "⚠️ couldn't be checked this time. Your work is saved, and your teacher has been " +
                   "told. You can submit again from your dashboard.", color: "#7A460E", bold: true }
};

// Builds the header on a doc being stamped (02). identity is line 1's text
// (who, the class, the block and period); lesson, when given, is line 2,
// with the dashboard link after it (2026-10-28, the operator's ask: the
// lesson and link on their own line). The feedback line comes last.
function writeDocHeader_(doc, identity, dashboardUrl, lesson) {
  const header = doc.getHeader() || doc.addHeader();
  header.clear();
  const linkText = "Your dashboard";
  const style = function (p) { p.editAsText().setFontSize(DOC_HEADER_FONT_SIZE).setForegroundColor(DOC_HEADER_GREY); return p; };
  let linkLine = identity;
  if (lesson) {
    style(header.appendParagraph(identity));
    linkLine = lesson;
  }
  const line = style(header.appendParagraph(linkLine + (dashboardUrl ? "  ·  " + linkText : "")));
  if (dashboardUrl) {
    const at = linkLine.length + 5;
    line.editAsText().setLinkUrl(at, at + linkText.length - 1, dashboardUrl);
  }
  _styleDocFeedbackLine_(header.appendParagraph(""), "NOT_SUBMITTED", {});
  // clear() leaves one empty paragraph ahead of the lines just added.
  const first = header.getChild(0);
  if (header.getNumChildren() > 2 && String(first.asText().getText()) === "") header.removeChild(first);
}

// Sets the feedback line on an existing doc. state is a DOC_FEEDBACK_STATES
// key; opts.inComments says where the feedback is, opts.commentUrl links
// to it (feedbackCommentUrl_). Best effort: true when
// the line was found and set; a doc without a header (made before this) or
// one that can't be opened is logged and left alone.
function setDocFeedbackStatus_(fileId, state, opts) {
  try {
    const doc = DocumentApp.openById(fileId);
    const header = doc.getHeader();
    if (!header) return false;
    for (let i = 0; i < header.getNumChildren(); i++) {
      const p = header.getChild(i);
      if (String(p.asText().getText()).indexOf(DOC_FEEDBACK_PREFIX) !== 0) continue;
      _styleDocFeedbackLine_(p, state, opts || {});
      doc.saveAndClose();
      return true;
    }
    return false;
  } catch (e) {
    Logger.log("[S00] Feedback status not set on the doc (" + state + "): " + e.message);
    return false;
  }
}

function _styleDocFeedbackLine_(paragraph, state, opts) {
  const st = DOC_FEEDBACK_STATES[state];
  const when = Utilities.formatDate(opts.when || new Date(), Session.getScriptTimeZone(), "MMM d, h:mm a");
  const words = opts.onSlides ? DOC_FEEDBACK_SLIDES_WORDS : DOC_FEEDBACK_COMMENT_WORDS;
  const where = opts.inComments ? words : "the Feedback section below";
  const text = DOC_FEEDBACK_PREFIX + st.text.replace("{when}", when).replace("{where}", where);
  paragraph.setText(text);
  const t = paragraph.editAsText().setFontSize(DOC_HEADER_FONT_SIZE).setForegroundColor(st.color).setBold(st.bold);
  // The comment's own link (2026-11-17): Docs keeps a comment that isn't
  // attached to text behind its Comments button, where students missed it.
  // The words "the comment on this doc" open it.
  const at = opts.commentUrl && opts.inComments && st.text.indexOf("{where}") !== -1 ? text.indexOf(words) : -1;
  if (at !== -1) t.setLinkUrl(at, at + words.length - 1, opts.commentUrl);
}

// ---------------------------------------------------------------------------
// The feedback comment's link (2026-11-17). A link to a doc with ?disco=
// and a comment's ID opens the doc with that comment open: the link Google's
// own comment emails use. 37 puts it on the feedback line when it posts the
// feedback; the dashboard's View feedback (13) reads it back from there, so
// no sheet keeps it, and a resubmit (CHECKING) clears it with the line.
// ---------------------------------------------------------------------------
const DOC_FEEDBACK_COMMENT_WORDS = "the comment on this doc";
// A Slides part's feedback is a comment on the deck itself (2026-11-17); its
// feedback page's line says so and links there.
const DOC_FEEDBACK_SLIDES_WORDS = "the comment on your slides";

// type: "slides" for a deck, else a doc.
function feedbackCommentUrl_(fileId, commentId, type) {
  const f = String(fileId || "").trim(), c = String(commentId || "").trim();
  const path = type === "slides" ? "presentation" : "document";
  return f && c ? "https://docs.google.com/" + path + "/d/" + encodeURIComponent(f) + "/edit?disco=" + encodeURIComponent(c) : "";
}

// The link on the doc's feedback line, or "" (no header, no feedback
// comment yet, or the doc can't be opened).
function docFeedbackCommentUrl_(fileId) {
  try {
    const header = DocumentApp.openById(fileId).getHeader();
    if (!header) return "";
    for (let i = 0; i < header.getNumChildren(); i++) {
      const p = header.getChild(i);
      const text = String(p.asText().getText());
      if (text.indexOf(DOC_FEEDBACK_PREFIX) !== 0) continue;
      let at = text.indexOf(DOC_FEEDBACK_COMMENT_WORDS);
      if (at === -1) at = text.indexOf(DOC_FEEDBACK_SLIDES_WORDS);
      const url = at === -1 ? null : p.editAsText().getLinkUrl(at);
      return url && /[?&]disco=/.test(url) ? String(url) : "";
    }
  } catch (e) {
    Logger.log("[S63] Feedback link not read: " + e.message);
  }
  return "";
}
