// =============================================================================
// FILE: 00d_TeacherDashboardShared.js
// BOUND TO: Teacher Dashboard web app (cas-ccps:teacher-dashboard)
// PURPOSE: The Teacher Dashboard's share of what 00 held: SCR suggestion ownership and the teacher's terms panel.
// Moved out of 00_SharedConfig.js on 2026-11-21 (structure audit 4.6): 00 is
// in all eight cas-ccps projects, and nothing outside this one calls these.
// Named 00c/00d/00e so it sits right after 00 and 00b; every reference to
// these is inside a function body, so load order does not matter.
// =============================================================================

// setSharedConfigValue_ and freshConfigValues_ are in 00h_SharedConfigWrite.js
// (2026-12-05), which the Family Mail Sentinel's project loads too.

// ---------------------------------------------------------------------------
// _scrOwnership_ — student-data access policy, rule 3: only the teacher who
// assigned the work rates it. A competency rating is built from
// CompetencyEvidence rows, and each carries the config_id of the Ledger
// row (the assignment) it came from, which names the assigning teacher. A
// student+competency pair is this teacher's when any of its evidence comes
// from their own assignment this school year.
//
// Evidence written before config_id existed can't be traced; for a pair
// with no traceable evidence at all, the current-year roster decides, as it
// did before this check.
//
// Returns { owned: Set<pairKey>, traced: Set<pairKey> }; pairKey is
// lowercased student email + "|" + competency id.
// ---------------------------------------------------------------------------
function _scrPairKey_(email, competencyId) {
  return String(email || "").trim().toLowerCase() + "|" + String(competencyId || "").trim();
}

function _scrOwnership_(cfg, teacherEmail) {
  const out = { owned: new Set(), traced: new Set() };
  const teacher = String(teacherEmail || "").trim().toLowerCase();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);

  const year = _currentSchoolYear_();
  const teacherByConfig = {};
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (ledger && ledger.getLastRow() > 1) {
    ledger.getRange(2, 1, ledger.getLastRow() - 1, LEDGER.ACADEMIC_YEAR + 1).getValues().forEach(function (row) {
      const configId = String(row[LEDGER.CONFIG_ID] || "").trim();
      if (!configId || !_isCurrentSchoolYearRow_(row, year)) return;
      teacherByConfig[configId] = String(row[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase();
    });
  }

  const evidence = ss.getSheetByName(TABS.competencyEvidence);
  if (!evidence || evidence.getLastRow() < 2) return out;
  const data = evidence.getDataRange().getValues();
  const h = data[0].map(function (x) { return String(x).trim(); });
  const iEmail = h.indexOf("student_email"), iComp = h.indexOf("competency_id");
  const iConfig = h.indexOf("config_id"), iArchive = h.indexOf("archive_status");
  if (iEmail === -1 || iComp === -1 || iConfig === -1) return out;
  for (let i = 1; i < data.length; i++) {
    if (iArchive !== -1 && String(data[i][iArchive] || "").trim() !== "") continue;
    const configId = String(data[i][iConfig] || "").trim();
    if (!configId) continue;
    const key = _scrPairKey_(data[i][iEmail], competencyIdText_(data[i][iComp]));
    out.traced.add(key);
    if (teacher && teacherByConfig[configId] === teacher) out.owned.add(key);
  }
  return out;
}

function _scrIsMine_(ownership, rosterEmails, email, competencyId) {
  const key = _scrPairKey_(email, competencyId);
  if (ownership.traced.has(key)) return ownership.owned.has(key);
  return rosterEmails.has(String(email || "").trim().toLowerCase());
}

// The permanent record of a confirmed retry: one SCRDecisionLog row,
// RETRY_IMPROVED, the old rating named in its snapshot. The caller has
// checked the teacher and re-run scrRetryStatus_ under the script lock, and
// updates SCRSuggestions with its own column map (SCRS stays in 30).
function scrAppendRetryDecision_(decisionLogSheet, decisionId, studentEmail, competencyId, status, teacherEmail, now) {
  const snapshot = "MET:" + status.all.metCount + " NOT_MET:" + status.all.notMetCount +
    " PARTIALLY_MET:" + status.all.partialCount + " (retry -- previous official rating: " + status.currentRating +
    "; secondary MET:" + status.secondary.metCount + ")";
  appendCompetencyRow_(decisionLogSheet, [decisionId, studentEmail, competencyId, status.newRating, status.newRating,
    "RETRY_IMPROVED", now, teacherEmail, snapshot, ""], SCRDL.COMPETENCY_ID); // 30c
}

const CAS_TEACHER_TERMS = [
  ["CAS", "The Classroom Agency System: an AI system built to protect student and teacher agency. It gives students feedback, scores their warm-ups, finds evidence for competencies and suggests ratings. You decide every rating and every summative grade, and can change any result it gives."],
  ["Competencies done", "For each course, the competencies you have rated 1 to 3 (limited supervision or better) in Competency ratings, out of every competency in the course (the CompetencyRegistry tab). Only your own confirmed ratings count."],
  ["Check", "One AI evaluation of a submission against the assignment’s criteria (Flow 2). A student can be checked many times."],
  ["Feedback checker", "The AI step that checks a submission and writes its feedback (Flow 2 in Studio). Its light on the waiting strip turns red when it has work and hasn’t answered for a while."],
  ["Turn-in checker", "The AI step that reads a student’s answer about their feedback and decides on a turn-in code (Flow 6 in Studio)."],
  ["Passed / Not passing yet", "Whether the latest check met the assignment’s criteria. “Passed before” means an earlier check passed and the latest needs revision."],
  ["Waiting to be checked", "Submitted and in line for its check."],
  ["Being checked now", "The check is running."],
  ["Couldn’t be checked", "The check failed or timed out, not the student’s work. The timeout email says what to do."],
  ["Waiting strip", "The line under the header: your students who have waited more than 10 minutes for a check or a turn-in answer, longest first, each with Give a code, and a light for each checker. It checks every minute by itself while the page is open."],
  ["Feedback held for you", "New feedback waits for you instead of reaching the student, either because the feedback checker is grading the same work differently on re-checks, or because this feedback quotes words that aren’t in the student’s work. Read and release → says which, and shows what the student will read. Change any words you want, then release it: the student gets it within a few minutes, with a line saying you changed it if you did. Nothing is released without you."],
  ["Paused on purpose", "An AI checker that was switched off for now, in the Central Ledger’s settings. Nothing new goes to it and nothing waiting fails or times out; the work goes once it is switched back on. Students see a line that says it is paused and what happens instead."],
  ["Talk to", "Students who asked to talk with you about their feedback after it said Revise twice on the same work: a sign-up for a conversation in class, not a message, one at a time and 3 per marking period. Open document ↗ opens their work; after you talk, mark it Talked with how it came out."],
  ["AI’s suggested rating", "On a passing check, the AI rates the work on the SCR scale, where 1 is the highest: 2 (Without supervision), 3 (Limited supervision) or 4 (With supervision). It never suggests 1 or 5."],
  ["Competency rating (SCR)", "The Virginia CTE Student Competency Record, 1 to 5, where 1 is the highest: 1 Can teach others, 2 Without supervision, 3 Limited supervision, 4 With supervision, 5 Cannot perform. The AI suggests 2 to 4 once there are 3 pieces of evidence; 1 and 5 are yours alone."],
  ["Competency tiers", "Each assignment’s competencies are primary (must be shown to pass), secondary or tertiary (credited when shown)."],
  ["Warm-up readiness", "How much the system knows about each student, from checks and warm-up answers. Click a number to see those students."],
  ["Personalized learning profile", "The system’s growing guess of what kind of warm-up works for a student; “ready for fully personalized feedback” means it’s confident."],
  ["Student Context", "One document per student that gathers their lessons, checks and warm-ups, updated weekly."],
  ["More ▾", "The header’s menu of the tools used less often: ✉ Parent Reports, 🎓 Competency ratings, 📅 Lessons, ✏ Warm-up points, 🗺 Class map, ⚙ Settings, 🕘 Class schedule, 📇 Student records, 🔔 Send a test alert, 👁 View as a student and ❓ Terms. Student Context, 🎟 Turn-in codes, ↻ Refresh and the year menu stay in the header."],
  ["Current lesson", "The lesson whose start date in 📅 Lessons is the latest on or before today, per course."],
  ["Rollout", "The nightly job that makes and shares each lesson’s student documents from its start date (2 days ahead). As a trial run (its ⚙ Settings switch off) it only reports what it would do and changes nothing."],
  ["Feedback as a comment", "Where a student’s feedback goes: a comment on the document, or written into it. Set per course in ⚙ Settings."],
  ["⚙ Settings", "Turns each feature on or off per course (feedback as a comment, warm-ups on the Student Dashboard, the nightly lesson rollout, the reflection on Submit, the warm-up style lock, parent reports ready on Fridays, home language, the Canvas cartridge on Fridays) and sets the marking period end dates. Changes wait for Save changes, closing with unsaved changes asks first, and each saved change is kept in the SettingsLog tab."],
  ["Class schedule", "Which periods you teach, the days each meets and its course. Each class’s warm-ups are written overnight for the days it meets. Set it under More ▾ › 🕘 Class schedule."],
  ["3-Odd / 3-Even", "The two halves of period 3, which meet on alternate (odd or even) calendar dates."],
  ["Marking period", "A term code like 2627_MP1 is marking period 1 of 2026–27."],
  ["Turn-in code", "The code a student pastes into the Canvas assignment for completion credit. The Student Dashboard gives it once they answer one question about their feedback and the check says the answer addresses it. In 🎟 Turn-in codes you can give one yourself (with a reason), open an assignment after its marking period, and check the codes in a Canvas submissions download."]
];
