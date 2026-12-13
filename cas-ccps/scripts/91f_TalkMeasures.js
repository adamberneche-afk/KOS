// =============================================================================
// FILE: 91f_TalkMeasures.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 69's evaluationHealth_() calls talkMeasures_();
//           reportEvaluationHealth() logs its line and rewrites the tab.
//
// PURPOSE: 6.1's weekly counts: how often students asked to talk about AI feedback, how soon the talk happened, and what it found.
//
// THE TalkMeasures TAB, per week (Monday to Sunday, 69's eight weeks) and course:
//   Requested         talk requests made that week
//   StillOpen         of those, the ones not yet marked Talked
//   Revises           Flow 2's Revise results that week (Measures' NeedsRevision)
//   RequestsPerRevise Requested / Revises: how much of the work sent back
//                     led to a request (a request needs two Revises first)
//   Talked            talks marked that week
//   MedianDaysToTalk  from request to Talked, for those, in days
//   Unclear, Wrong, OtherReason  the fixed reasons, by week requested
//   Stands, FeedbackWrong, Reteach  the outcomes, by week talked. "The
//                     feedback was wrong" is the pilot's incident count.
//   Concern           talks the teacher flagged for their own follow-up
// A week with nothing to count has no row.
//
// DATA BOUNDARY: counts and days only, never a student, file, ConfigID or
// request ID. The tab is the teacher's, in the Ledger, like Measures; a view
// shared with an administrator (6.3) suppresses cells under its minimum
// group size, which these counts never do here.
// =============================================================================

const TKM_TAB = "TalkMeasures";
const TKM_HEADERS = ["WeekOf", "Course", "Requested", "StillOpen", "Revises", "RequestsPerRevise", "Talked",
  "MedianDaysToTalk", "Unclear", "Wrong", "OtherReason", "Stands", "FeedbackWrong", "Reteach", "Concern", "UpdatedAt"];
const TKM_REASON_COL = { UNCLEAR: "unclear", WRONG: "wrong", OTHER: "other" };
const TKM_OUTCOME_COL = { STANDS: "stands", WRONG: "feedbackWrong", RETEACH: "reteach" };

// { rows: [TalkMeasures rows, newest week first], line }. courseOf:
// ConfigID -> course (69's map). revises(week, course): Flow 2's Revise
// count for that cell.
function talkMeasures_(ss, courseOf, now, firstWeek, revises) {
  const cells = {};
  const cell = function (week, course) {
    const k = week + "|" + course;
    if (!cells[k]) {
      cells[k] = { week: week, course: course, requested: 0, open: 0, talked: 0, days: [], concern: 0,
        unclear: 0, wrong: 0, other: 0, stands: 0, feedbackWrong: 0, reteach: 0 };
    }
    return cells[k];
  };
  const inWindow = function (ms) { return !isNaN(ms) && ms >= firstWeek.getTime() && ms <= now.getTime(); };
  const reasonKey = _tmKeyOf_(TALK_REASONS), outcomeKey = _tmKeyOf_(TALK_OUTCOMES);

  talkRequests_(ss).forEach(function (q) {
    if (!q.id) return;
    const course = courseOf[q.configId] || "(unknown)";
    const asked = sheetTimestampMs_(q.requestedAt);
    if (inWindow(asked)) {
      const c = cell(_ehWeekKey_(asked), course);
      c.requested++;
      if (q.status === TALK_OPEN) c.open++;
      const r = TKM_REASON_COL[reasonKey[q.reason]];
      if (r) c[r]++;
    }
    const talked = q.status === TALK_TALKED ? sheetTimestampMs_(q.talkedAt) : NaN;
    if (inWindow(talked)) {
      const c = cell(_ehWeekKey_(talked), course);
      c.talked++;
      if (!isNaN(asked) && talked >= asked) c.days.push((talked - asked) / 86400000);
      const o = TKM_OUTCOME_COL[outcomeKey[q.outcome]];
      if (o) c[o]++;
      if (q.concern) c.concern++;
    }
  });

  const stamp = now;
  const rows = Object.keys(cells).map(function (k) {
    const c = cells[k];
    const rev = revises ? revises(c.week, c.course) : "";
    return [c.week, c.course, c.requested, c.open, rev,
      rev ? _ehRound_(c.requested / rev, 3) : "", c.talked,
      c.days.length ? _ehRound_(_tmMedian_(c.days), 1) : "",
      c.unclear, c.wrong, c.other, c.stands, c.feedbackWrong, c.reteach, c.concern, stamp];
  }).sort(function (a, b) { return a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : String(a[1]).localeCompare(String(b[1])); });

  const week = _ehWeekKey_(now.getTime());
  let asked = 0, talked = 0, wrong = 0, days = [];
  Object.keys(cells).forEach(function (k) {
    const c = cells[k];
    if (c.week !== week) return;
    asked += c.requested; talked += c.talked; wrong += c.feedbackWrong; days = days.concat(c.days);
  });
  const line = !asked && !talked ? "Talks about feedback, week of " + week + ": none yet this week."
    : "Talks about feedback, week of " + week + ": " + asked + " asked, " + talked + " talked" +
      (days.length ? " (median " + _ehRound_(_tmMedian_(days), 1) + " days after asking)" : "") +
      (wrong ? "; " + wrong + " found the feedback wrong" : "") + ". The TalkMeasures tab has the weeks by course.";
  return { rows: rows, line: line };
}

// The stored text of a fixed choice -> its key ("The feedback stands" -> "STANDS").
function _tmKeyOf_(choices) {
  const out = {};
  Object.keys(choices).forEach(function (k) { out[choices[k]] = k; });
  return out;
}

function _tmMedian_(values) {
  const s = values.slice().sort(function (a, b) { return a - b; });
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function _tmWriteTab_(ss, rows) {
  let sheet = ss.getSheetByName(TKM_TAB);
  if (!sheet) sheet = ss.insertSheet(TKM_TAB);
  sheet.clear();
  sheet.getRange(1, 1, 1, TKM_HEADERS.length).setValues([TKM_HEADERS]);
  if (rows.length) sheet.getRange(2, 1, rows.length, TKM_HEADERS.length).setValues(rows);
  sheet.setFrozenRows(1);
}
