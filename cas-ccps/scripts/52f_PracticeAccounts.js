// =============================================================================
// FILE: 52f_PracticeAccounts.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger) and Teacher Dashboard
//           (cas-ccps:teacher-dashboard).
// TRIGGERS: none.
//
// PURPOSE: Which student accounts are practice accounts (not real students), so their made-up work stays out of class numbers and family reports.
//
// THE SETTING: PRACTICE_ACCOUNTS on the Ledger's _CONFIG tab: student IDs (or
// whole accounts), a comma between two; blank means there are none. An entry
// that isn't a student account is ignored, and 87b says so. Read whenever
// something is counted, so naming an account later also takes out the work
// it already did.
//
// LEFT OUT OF: the class map (84) and the class list's student counts (97);
// the fragile three (81); the Teacher Dashboard's cards, lesson counts and
// warm-up readiness (07, 23), where its rows stay in the list, marked
// Practice; the lesson report (69c_LessonReport) and a lesson doc's class
// status (66); the Measures, DraftsPerStudent and TalkMeasures tabs (69,
// 69c_DraftsPerStudent, 91f); the signal's count of students below
// satisfactory (34b); LeaderHub's student list (07); and the family reports,
// listed or made ready on Fridays (36); and the ratings workbook made for
// central office (30). The teacher can still open its own report on its page.
//
// NOT LEFT OUT OF: anything that does the work. It gets lessons, warm-ups,
// feedback and safety checks as a student does, or it would test nothing; and
// what counts the system rather than the class still counts it (FlowMeasures
// and Studio's runs, the morning and afternoon notices, the lists of work
// waiting for the teacher).
//
//   isPracticeAccount_(account)
//   practiceAccounts_(raw)      { accounts: { "<account>": true }, unread }
//
// FERPA: a practice account is not a student's. Nothing here logs one, since
// a real ID could be typed by mistake.
// =============================================================================

const PRACTICE_ACCOUNTS_KEY = "PRACTICE_ACCOUNTS";
// The course 69's ConfigID map gives a practice account's work, which its
// counts (69, 69c_DraftsPerStudent, 91f) skip.
const PRACTICE_COURSE = "(practice)";
let _practiceAccountsMemo_ = null; // for this run

// unread: how many entries aren't a student account.
function practiceAccounts_(raw) {
  const out = { accounts: {}, unread: 0 };
  String(raw === undefined || raw === null ? "" : raw).split(/[\s,;]+/).filter(Boolean).forEach(function (entry) {
    const account = canvasLoginAccount_(entry); // 00: a bare ID gets the student domain
    // A student account is its ID with the student domain, as 00 makes it.
    if (account.indexOf("@") !== -1 && canvasLoginAccount_(account.split("@")[0]) === account) out.accounts[account] = true;
    else if (!/^\(?none\)?$/i.test(entry)) out.unread++;
  });
  return out;
}

function isPracticeAccount_(account) {
  if (!_practiceAccountsMemo_) {
    let raw = "";
    try { raw = _resolveConfigValues_().values[PRACTICE_ACCOUNTS_KEY]; } catch (e) {
      Logger.log("[S52f] " + PRACTICE_ACCOUNTS_KEY + " couldn't be read, so no account is left out: " + e.message);
    }
    _practiceAccountsMemo_ = practiceAccounts_(raw).accounts;
  }
  return _practiceAccountsMemo_[String(account || "").trim().toLowerCase()] === true;
}
