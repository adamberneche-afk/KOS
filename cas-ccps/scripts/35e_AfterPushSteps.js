// =============================================================================
// FILE: 35e_AfterPushSteps.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 35d runs these steps after a push; 86's morning check reads ownPushLine_().
//
// PURPOSE: What follows a push in the operator's own copy, done by itself: prompts, rubrics, assignments, a test of the grader, the read-only checks, one email, and that night the repairs of stored data.
//
// A teacher's install has Finish Setup's steps instead (35d); it never runs these.
//
// WHEN. 34b's watchdog sees the new commit within ten minutes (within the
// hour in the Ledger's quiet hours). The day's steps go first and the email
// says how they went. A step with ready waits for its hour: the repairs run
// between 1:00 and 2:50 a.m., when nobody is rating (a dashboard writes a
// rating by row number) and before the 3 a.m. jobs. Each counts first, and
// what it counted goes to the run results Doc; a count that fails stops that
// repair. The morning notice says what they did.
//
// once: true is for a repair or a count that is needed one time, not after
// every push. Take its step out of the list when it has run.
//
// WHERE THE NUMBERS GO. Every check is a recorded one (00r), so the month's
// run results Doc has its lines. The email and the notice carry counts only.
//
// DATA BOUNDARY: counts, tab, setting and function names; no student data.
// =============================================================================

const OP_MAIL_TITLE = "CAS after the push";
const OP_TOLD_KEY = "KOS_AFTER_PUSH_TOLD"; // what the night's repairs did, until the morning notice says it
const OP_GRADER_WAIT_MS = 40 * 60 * 1000;  // for Studio's answer to the test
const OP_NIGHT_FROM = "0100", OP_NIGHT_TO = "0250";
const OP_STUCK_NIGHTS_MS = 3 * 24 * 60 * 60 * 1000;

function ownPushSteps_() {
  return [
    { key: "prompts", what: "The flows' prompts and the build spec", run: opPrompts_ },
    { key: "grader", what: "The test of the grader", run: opGrader_ },
    { key: "rubrics", what: "The rubrics", run: opRubrics_ },
    { key: "assignments", what: "The assignments already made", run: auAssignments_ },
    { key: "lessons", what: "New lessons on the schedule", run: function (ctx) {
      const n = seedLessonSchedule().added;
      if (n) _opSay_(ctx, "says", "lessons", n + " new lesson(s) added to the schedule, without a date.");
      return ""; } },
    { key: "text-cells", what: "The check for formulas", run: function (ctx) {
      const n = checkTextCells().length;
      if (n) _opSay_(ctx, "needs", "text-cells", n + " Ledger tab(s) hold a formula. If you didn't write it, clear the cell and look at the row.");
      return ""; } },
    { key: "hold", what: "The feedback hold", run: function (ctx) {
      const lines = reportFlow2Consistency();
      _opSay_(ctx, "says", "hold", lines[lines.length - 1]);
      return ""; } },
    { key: "course-data", what: "The course data and calendar", run: function (ctx) {
      const r = checkCourseData();
      _opSay_(ctx, r.ok ? "says" : "needs", "course-data", r.ok ? "Course data in order, " + r.noSchoolDays + " no-school days."
        : "The course data has " + r.problems.length + " problem(s). Claude Code has the list.");
      return ""; } },
    { key: "late-zeros", once: true, what: "The count of warm-ups sent late", run: function () { reportLateWarmUpZeros(); return ""; } },
    { key: "verdict", what: "The after-push check", run: function (ctx) {
      const r = reportAfterPush();
      _opSay_(ctx, r.verdict === "PASS" ? "says" : "needs", "verdict",
        r.verdict === "PASS" ? "The after-push check passed." : "The after-push check found: " + r.attention.map(_opShort_).join("; "));
      return ""; } },
    { key: "mail", what: "The email", run: opMail_ },
    { key: "competency-ids", once: true, ready: opNight_, what: "The competency IDs stored as dates", run: opCompetencyIds_ },
    { key: "warm-up-names", once: true, ready: opNight_, what: "Students' names in old warm-up rows", run: opWarmUpNames_ },
  ];
}

function opNight_(now) {
  const at = Utilities.formatDate(now, Session.getScriptTimeZone(), "HHmm");
  return at >= OP_NIGHT_FROM && at < OP_NIGHT_TO;
}

function _opShort_(text) { return text.length > 120 ? text.slice(0, 120).replace(/\s+\S*$/, "") + "…" : text; }

// A line for the email, kept with the run (35d): under "says", or "needs" when it is the operator's to do.
function _opSay_(ctx, kind, key, text) {
  const run = ctx.update;
  ["says", "needs"].forEach(function (k) { if (run[k]) delete run[k][key]; });
  (run[kind] = run[kind] || {})[key] = String(text).slice(0, 400);
}

// ── The steps ────────────────────────────────────────────────────────────

function opPrompts_(ctx) {
  const spec = checkFlowBuildSpec();
  syncFlowPromptsToSheet();
  syncFlowBuildSpec();
  if (spec.exists && !spec.current) {
    _opSay_(ctx, "needs", "spec", "The flow build spec changed. In Studio, check any step that reads a column whose number moved (the FlowBuildSpec tab).");
  }
  return "";
}

function opRubrics_(ctx) {
  const n = importCompetencyRubrics_();
  if (!n) throw new Error("the rubrics file couldn't be read");
  _opSay_(ctx, "says", "rubrics", n + " rubrics written.");
  return n + " written";
}

/**
 * One made-up submission through the live grader (39's fixture): sent in one
 * run, read in a later one, then cleared away. Never tried again by itself: a
 * wrong answer is the operator's to look at.
 */
function opGrader_(ctx) {
  const run = ctx.update;
  if (run.done.indexOf("prompts") === -1) throw new Error("it waits for the prompts");
  if (flowPaused_(2)) return "SKIPPED: Flow 2 is paused";
  if (!run.grader) {
    removeFlow2Fixture();
    installFlow2Fixture();
    run.grader = Date.now();
    return "MORE: sent; waiting for Studio";
  }
  const waiting = checkFlow2FixtureRecorded_().waiting;
  if (waiting && Date.now() - run.grader < OP_GRADER_WAIT_MS) return "MORE: waiting for Studio";
  const r = checkFlow2Fixture(); // the same again, recorded
  removeFlow2Fixture();
  _opSay_(ctx, r.ok ? "says" : "needs", "grader", r.ok ? "The grader answered the test, and said it was given the work."
    : waiting ? "The grader didn't answer the test in " + Math.round(OP_GRADER_WAIT_MS / 60000) + " minutes. Check that Flow 2 is on in Studio."
      : "The grader's answer to the test was wrong, or it said it wasn't given the work. Tell Claude Code before students submit.");
  return "";
}

// The verdict (35b) with the settings as the Ledger reads them, for the run results Doc.
function reportAfterPush() { return runRecorded_("reportAfterPush", reportAfterPushRecorded_, this, arguments); }
function reportAfterPushRecorded_() {
  requireScriptOwner_();
  const r = afterPush();
  const set = _resolveConfigValues_();
  ["SCHOOL_COURSES", "SCHEDULE_DAYS", "SCHOOL_DAYS_OFF", "EARLY_RELEASE_DAYS"].forEach(function (k) {
    Logger.log(k + ": " + (set.values[k] ? set.values[k] + " <- " + set.sources[k] : "not set, so the code's own is used"));
  });
  showSetupStatus();
  return r;
}

/** The email, once the day's steps are done or have had their tries. */
function opMail_(ctx) {
  const run = ctx.update;
  const left = ctx.steps.filter(function (s) { return !s.ready && s.key !== "mail" && run.done.indexOf(s.key) === -1; });
  if (run.runs < AU_RUNS && left.some(function (s) { return (run.tries[s.key] || 0) < AU_TRIES; })) {
    return "MORE: waiting for " + left.length + " step(s)";
  }
  const said = function (o) { return Object.keys(o || {}).map(function (k) { return "- " + o[k]; }); };
  const needs = said(run.needs).concat(left.map(function (s) { return "- Not done yet, and tried again tomorrow: " + (run.why[s.key] || s.what) + "."; }));
  const skipped = Object.keys(run.skipped).map(function (k) { return "- Left out: " + run.skipped[k] + "."; });
  const night = ctx.steps.filter(function (s) { return s.ready && run.done.indexOf(s.key) === -1; });
  const text = [needs.length ? "NEEDS YOU" : "Everything after the push of " + run.release + " is done. Nothing needs you."].concat(needs,
    "", "WHAT IT SAYS", said(run.says), skipped,
    night.length ? ["", "TONIGHT, between 1 and 3 a.m.", night.map(function (s) { return "- " + s.what + ". It counts first, then repairs."; }).join("\n")] : [],
    "", "The numbers are in this month's KOS run results Doc, which Claude Code reads.").join("\n");
  const sent = casNotice_(OP_MAIL_TITLE, needs.length ? needs.length + " to look at" : "all done", text);
  if (!sent.ok) throw new Error("the email wasn't sent: " + sent.error);
  return "";
}

// 37b's repair: count, repair, count again. Both counts are recorded.
function opCompetencyIds_() {
  const cells = function (r) { return [r].concat(r.sources).reduce(function (n, x) { return n + x.fixed; }, 0); };
  const before = previewCompetencyIdRepair();
  if (cells(before) || before.duplicates.removed) {
    applyCompetencyIdRepair();
    const after = previewCompetencyIdRepair();
    if (cells(after) || after.duplicates.removed) throw new Error(cells(after) + " cell(s) and " + after.duplicates.removed + " extra row(s) are still there");
  }
  _opTell_("Competency IDs: " + cells(before) + " cell(s) put right and " + before.duplicates.removed + " extra row(s) removed.");
  return "";
}

// 50's: count, then as much as there is time for. A row still waiting for Studio is done another night.
function opWarmUpNames_(ctx) {
  const run = ctx.update, started = Date.now();
  if (run.names === undefined) {
    previewWarmUpInputNameScrub(ctx.msLeft / 2);
    run.names = 0;
  }
  const r = scrubWarmUpInputNames_({ apply: true, budgetMs: Math.max(1, ctx.msLeft - (Date.now() - started)) });
  if (/^Stopped, nothing changed/.test(r.message)) throw new Error(r.message);
  run.names += r.cleared;
  if (!r.done || r.waiting) return "MORE: " + (r.done ? r.waiting + " row(s) still waiting for Studio" : "out of time");
  PropertiesService.getScriptProperties().deleteProperty("FERPA_FLOW3_FULL_NAME_OVERRIDE"); // nothing reads it
  _opTell_("Old warm-up rows: the student's name taken out of " + run.names + ".");
  return "";
}

function _opTell_(text) {
  const props = PropertiesService.getScriptProperties();
  props.setProperty(OP_TOLD_KEY, ((props.getProperty(OP_TOLD_KEY) || "") + " " + text).trim());
}

// ── The morning notice (86) ──────────────────────────────────────────────

/**
 * What the last push still needs, and what the night's repairs did, or "". A
 * verdict that wasn't PASS is asked again first, so it goes when it is fixed.
 */
function ownPushLine_(now) {
  const props = PropertiesService.getScriptProperties(), plan = _auPlan_();
  if (!plan || !plan.own) return "";
  const lines = [], state = _auState_(props), run = state.run;
  const told = props.getProperty(OP_TOLD_KEY);
  if (told) {
    lines.push("Repaired overnight, after the push: " + told);
    props.deleteProperty(OP_TOLD_KEY);
  }
  if (run && run.release === plan.here) {
    const age = now.getTime() - run.since;
    const late = _auSteps_(run, plan.steps()).filter(function (s) {
      return run.done.indexOf(s.key) === -1 && age >= (s.ready ? OP_STUCK_NIGHTS_MS : AU_LATE_MS);
    });
    if (late.length) {
      lines.push("Not done yet after " + plan.of + ": " + late.map(function (s) { return run.why[s.key] || s.what; }).join("; ") +
        ". It is tried again every day; if this line stays, tell Claude Code.");
    }
  } else if (state.finished !== plan.here) {
    lines.push("The steps after " + plan.of + " haven't started. The queue watchdog starts them within the hour.");
  }
  const last = function () { return afterPushLast_(props, plan.here); };
  if (last() && last().verdict !== "PASS") {
    try { afterPush(); } catch (e) { Logger.log("[S35e] The after-push check couldn't be asked again: " + e.message); }
    if (last().verdict !== "PASS") lines.push("The check after " + plan.of + " needs attention (" + last().attention.join(", ") + "). It is asked again every morning.");
  }
  return lines.join(" ");
}
