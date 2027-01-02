// =============================================================================
// FILE: 13e_StudentDashboardWarmUpCue.js
// BOUND TO: the Student Dashboard web app (cas-ccps:student-dashboard)
// TRIGGERS: none. 13 calls it for today's warm-up when the page loads.
//
// PURPOSE: The line under today's warm-up saying what it was built from, so a student can see it was written for them,
// and the page's words for what the AI did (a warm-up's question and score, a check's result).
//
// WHAT IT SAYS: only what Flow 3 was given for this warm-up, read from the
// student's own WarmUpQueue row (24 wrote its snapshots): the lesson's unit,
// the student's last warm-up answer (when 24 found one), and the competencies
// they had already shown. From 41c's WarmUpReadingLevel log it adds "written
// for your reading level" when the warm-up was aimed at the student's own
// writing level (Basis "student") and came out within the allowed gap (no
// OverBy). It never names which competency the connection sentence used: the
// row doesn't record that. With nothing personal to say, there is no line.
//
// DATA: the signed-in student's own row; the reading-level log holds
// QueueIDs and numbers, and only its last WUC_LEVEL_LOOKBACK rows are read.
// =============================================================================

const WUC_LEVEL_TAB = TABS.warmUpReadingLevel; // 41c's log (the Central Ledger)
const WUC_LEVEL = { QUEUE_ID: 1, BASIS: 5, OVER_BY: 7 }; // 41c's RL_HEADERS
const WUC_LEVEL_LOOKBACK = 400; // a warm-up is logged when it is delivered, so today's is recent

/** { parts: [..], level: bool } for a WarmUpQueue row, or null when nothing in it is personal. */
function dashWarmUpCue_(row, levelEntry) {
  const parse = function (cell) {
    try { return JSON.parse(String(cell || "{}")) || {}; } catch (e) { return {}; }
  };
  const lesson = parse(row[WQ.LESSON_CTX_SNAP]);
  const profile = parse(row[WQ.STUDENT_PROFILE_SNAP]);
  const unit = String(lesson.pacing_unit_name || "").trim();
  const personal = [];
  if (String(lesson.flow5_prior_response || "").trim()) personal.push("your last warm-up answer");
  if ((profile.competencies_addressed || []).length) personal.push("what you've already shown in class");
  const level = !!levelEntry && levelEntry.basis === "student" && levelEntry.overBy === "";
  if (!personal.length && !level) return null;
  return { parts: [unit ? "today's lesson (" + unit + ")" : "today's lesson"].concat(personal), level: level };
}

/** This warm-up's entry in the reading-level log ({ basis, overBy }), or null. Never throws. */
function dashWarmUpLevelEntry_(ss, queueId) {
  try {
    const sheet = ss.getSheetByName(WUC_LEVEL_TAB);
    if (!sheet || sheet.getLastRow() < 2 || !queueId) return null;
    const n = Math.min(WUC_LEVEL_LOOKBACK, sheet.getLastRow() - 1);
    const rows = sheet.getRange(sheet.getLastRow() - n + 1, 1, n, WUC_LEVEL.OVER_BY + 1).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][WUC_LEVEL.QUEUE_ID]).trim() === queueId) {
        return { basis: String(rows[i][WUC_LEVEL.BASIS]).trim(), overBy: String(rows[i][WUC_LEVEL.OVER_BY]).trim() };
      }
    }
  } catch (e) {
    Logger.log("[S13] warm-up cue: the reading-level log was not read (" + e.message + ")");
  }
  return null;
}

/** One course's { current, previous } from 13, with the cue on today's warm-up. */
function dashWarmUpsWithCue_(ss, pair) {
  const current = pair.current ? pair.current.view : null;
  if (current) current.cue = dashWarmUpCue_(pair.current.w.row, dashWarmUpLevelEntry_(ss, pair.current.w.queueId));
  return { current: current, previous: pair.previous ? pair.previous.view : null };
}

// The demo's cue (13's demo page): what a student with a record sees.
const DASH_DEMO_WARMUP_CUE = { parts: ["today's lesson (Your Personal Brand)", "your last warm-up answer",
  "what you've already shown in class"], level: true };

// The page's renderer (13's page includes it after CLIENT_ESC_JS), and its
// labels for what the AI did (Vocabulary.json, labels). "Helps": when the
// AI's question fails 41's checks, one from the lesson goes out instead.
const WU_CUE_CLIENT_JS = `
const WU_AI_QUESTION = '<div class="wu-cue">AI helps write these questions.</div>';
const WU_AI_SCORE = '<span class="wu-parts">AI scored Grammar and Engagement. Your teacher can change your score.</span>';
// Passed and Revise are the AI's result until the teacher changes it (a.corrected).
function aiResultLabel(a) {
  return /^(Passed|Revise)/.test(a.statusPill || "") && !a.corrected
    ? "AI feedback and result. Your teacher can change the result." : "AI feedback";
}
function wuCue(c) {
  if (!c || !c.parts || !c.parts.length) return "";
  const p = c.parts.map(esc);
  const list = p.length < 3 ? p.join(" and ") : p.slice(0, -1).join(", ") + " and " + p[p.length - 1];
  return '<div class="wu-cue">Made for you from ' + list + '.' + (c.level ? ' Written for your reading level.' : '') + '</div>';
}
`;
