// =============================================================================
// FILE: 35c_FinishSetup.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none; ⚙️ Admin Controls › 🏁 Finish Setup (10's menu).
//
// PURPOSE: The setup guide's Ledger steps in one run from the menu, with no
// script editor: the teacher's address and name, the overnight email's
// address, the lesson and warm-up tabs, the course data, warm-ups and turn-in
// codes (step 6), every trigger (step 7), the flow prompts, build spec,
// fixtures and preflight (steps 7 and 8), and the blank files parts need.
// The same list is what an update does by itself in a teacher's install (35d).
// Each step reports OK, SKIPPED or FAILED and the run goes on; every step is
// safe to repeat, so a run that stops or fails is run again. It ends with
// showSetupStatus()'s checklist lines that are still MISSING (the class
// schedule among them until the teacher adds it on the Teacher Dashboard, 97),
// and what is left by hand: the Studio flows (step 8) and the test student
// (step 10).
//
// DATA BOUNDARY: setup only. The summary names steps and counts; the
// teacher's address is shown to the teacher in the confirmation, never
// logged, and neither is who helps them (SUPPORT_CONTACT).
// =============================================================================

// The steps, in the guide's order. Built when called (each run sees the
// functions as the project has them). note: a short result, or "" for OK.
// when: "setup" for a step an update leaves alone (the teacher's choices, the
// fixtures), "update" for one a new install has no need of; without one, both.
// So a new tab, scheduled job or import goes here once and reaches both. A
// step for one update alone has release: <number> (35d).
const FS_LAST_STEP = 7;
const FS_BUSY = "KOS is setting itself up after an update. Nothing is wrong: try again in ten minutes.";

function finishSetupSteps_() {
  return [
    { key: "teacher", when: "setup", step: 4, what: "The teacher's address and name", run: fsTeacher_ },
    { key: "notify", when: "setup", step: 4, what: "The overnight email goes to the teacher", run: fsNotifyEmail_ },
    { key: "tabs", step: 6, what: "The lesson and warm-up tabs", run: function () {
      createModule2Tabs_(); createWarmUpTabs_(); ensureLessonScheduleTab_(SpreadsheetApp.openById(getConfig_().ledgerSsId)); return ""; } },
    { key: "course-data", step: 6, what: "Course data (competencies, rubrics, pacing guide)", run: fsCourseData_ },
    { key: "warm-ups", when: "setup", step: 6, what: "Warm-ups on (M2_ENABLED)", run: fsWarmUpsOn_ },
    { key: "turn-in-codes", when: "setup", step: 6, what: "Turn-in codes for every course (TURN_IN_CODE_COURSES)", run: fsTurnInCodes_ },
    { key: "cycle", step: 7, what: "The Ledger cycle (one trigger runs the jobs below)", run: function () { installLedgerCycle(); return ""; } },
    { key: "intake", step: 7, what: "Intake jobs", run: function () { installIntakeTriggers(); return ""; } },
    { key: "feedback-jobs", step: 7, what: "Feedback and warm-up jobs", run: function () {
      installFlowInputTriggers(); installWarmUpFlowTriggers(); installQueueWatchdogTrigger(); installRegistrationTrigger();
      installAlignmentBackfillTrigger(); installPartUnlocks(); installTurnInCheckFlow(); return ""; } },
    { key: "nightly", step: 7, what: "Nightly and weekly jobs", run: function () {
      // The guard-free halves of setupStudentContextDocs() and installDeployVersionReportTrigger(): a menu item
      // counts as a trigger for gas-lint's owner-guard-kind check.
      installWarmUpTriggers(); installArtifactSyncTrigger(); installLessonPlanTrigger(); createStudentAggregatorTabs_();
      installStudentAggregatorTrigger_(); setupCompetencySuggestions(); _installDeployVersionReportTrigger_();
      installLessonRolloutTrigger(); return ""; } },
    { key: "notices", step: 7, what: "The morning and afternoon notices", run: function () { installMorningCheckTrigger(); installAfternoonNoticeTrigger(); return ""; } },
    { key: "columns", step: 7, what: "The Ledger tab's columns", run: function () { checkLedgerSchema(); return ""; } },
    { key: "prompts", step: 8, what: "Flow prompts and the build spec (FlowPrompts, FlowBuildSpec)", run: function () { syncFlowPromptsToSheet(); syncFlowBuildSpec(); return ""; } },
    { key: "fixtures", when: "setup", step: 8, what: "A fixture row for each flow", run: function () { installFlowFixtures(); return ""; } },
    { key: "assignments", when: "update", step: 9, what: "The assignments already made", run: auAssignments_ },
    { key: "templates", step: 9, what: "Blank files for parts that need one", run: fsTemplates_ },
    { key: "preflight", step: 7, what: "The preflight", run: function () { runFlowPreflightCheck(); return ""; } },
    { key: "check", when: "update", step: 7, what: "A check of the result", run: auCheck_ },
  ];
}

// ⚙️ Admin Controls › 🏁 Finish Setup.
function finishSetup() {
  const ui = SpreadsheetApp.getUi();
  const pre = finishSetupPrecheck_();
  if (pre) { ui.alert("🏁 Finish Setup", pre, ui.ButtonSet.OK); return null; }
  const me = String(Session.getEffectiveUser().getEmail() || "");
  const ok = ui.alert("🏁 Finish Setup",
    "This sets up the Central Ledger for " + (me || "this account") + ": the course data, every scheduled job, " +
    "and what the Studio flows need. It takes a few minutes. Safe to run again.\n\nContinue?", ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return null;
  const res = finishSetupRun_({ ui: ui });
  ui.alert("🏁 Finish Setup", finishSetupSummary_(res), ui.ButtonSet.OK);
  return res;
}

// Why the run can't start, or "": the wizard (step 2) makes the Ledger and
// its _CONFIG tab.
function finishSetupPrecheck_() {
  let ss = null;
  try { ss = SpreadsheetApp.openById(getConfig_().ledgerSsId); } catch (e) { ss = null; }
  if (!ss || !ss.getSheetByName("Ledger")) return "This isn't the Central Ledger. Open the Ledger the setup wizard made and run it there.";
  if (!ss.getSheetByName(CONFIG_TAB_NAME)) {
    return "The Ledger has no " + CONFIG_TAB_NAME + " tab yet. Run the setup wizard in the Unified Manual first: it makes it. " +
      "In the Manual's menu, ⚙️ Assignment System, that is 🚀 Run Admin + Teacher Setup, or 🔄 Re-Run Setup (Advanced) once it has run.";
  }
  if (afterUpdateBusy_()) return FS_BUSY;
  return "";
}

// opts.ui: for the teacher's name when it isn't set. Returns { results:
// [{ step, what, status: OK|SKIPPED|FAILED, note }], missing: [checklist
// lines still MISSING through step 7; 8 to 10 come after it] }, or only
// { busy } when an update's steps began while the teacher was asked.
function finishSetupRun_(opts) {
  opts = opts || {};
  if (!afterUpdateHold_()) return { busy: FS_BUSY, results: [], missing: [] }; // 35d
  const isNew = !ScriptApp.getProjectTriggers().length; // its first run makes them
  const results = finishSetupSteps_().filter(function (s) { return s.when !== "update"; }).map(function (s) {
    let status = "OK", note = "";
    try {
      note = s.run(opts) || "";
      if (/^SKIPPED/.test(note)) { status = "SKIPPED"; note = note.replace(/^SKIPPED:?\s*/, ""); }
    } catch (e) {
      status = "FAILED";
      note = String(e && e.message || e);
    }
    Logger.log("[S35c] [" + s.step + "] " + status + " " + s.what + (note ? ": " + note : ""));
    return { step: s.step, what: s.what, status: status, note: note };
  });
  let missing = [];
  try {
    missing = setupStatus_().checklist.filter(function (c) { return !c.ok && !c.optional && c.step <= FS_LAST_STEP; })
      .map(function (c) { return "[" + c.step + "] " + c.item + ": " + c.fix; });
  } catch (e) {
    missing = ["The setup checklist couldn't be read: " + e.message];
  }
  afterUpdateSetUp_(isNew && results.every(function (r) { return r.status !== "FAILED"; }));
  return { results: results, missing: missing };
}

function finishSetupSummary_(res) {
  if (res.busy) return res.busy;
  const lines = res.results.map(function (r) {
    return (r.status === "OK" ? "✓ " : r.status === "SKIPPED" ? "– " : "✗ ") + r.what + (r.note ? ": " + r.note : "");
  });
  const failed = res.results.filter(function (r) { return r.status === "FAILED"; }).length;
  return lines.join("\n") +
    (res.missing.length ? "\n\nStill missing:\n" + res.missing.join("\n") : "") +
    "\n\n" + (failed ? failed + " step(s) failed: fix what each says and run Finish Setup again.\n" : "") +
    "Left by hand: build the Studio flows from the FlowBuildSpec tab (setup guide step 8), " +
    "then try it as a test student (step 10).";
}

// The teacher is the account that owns this install (one teacher per
// install): its address, unless one is set, and a name asked for once.
function fsTeacher_(opts) {
  const props = PropertiesService.getScriptProperties();
  const set = [];
  if (!String(props.getProperty("TEACHER_EMAIL") || "").trim()) {
    const me = String(Session.getEffectiveUser().getEmail() || "").trim();
    if (!me) throw new Error("This account's address can't be read; set TEACHER_EMAIL in Project Settings.");
    props.setProperty("TEACHER_EMAIL", me);
    set.push("address");
  }
  if (!String(props.getProperty("TEACHER_NAME") || "").trim()) {
    const ui = opts && opts.ui;
    const resp = ui ? ui.prompt("🏁 Finish Setup", "Your name, as students and families see it:", ui.ButtonSet.OK_CANCEL) : null;
    const name = resp && resp.getSelectedButton() === ui.Button.OK ? String(resp.getResponseText() || "").trim() : "";
    if (!name) return "SKIPPED: no name given; run Finish Setup again to add it";
    props.setProperty("TEACHER_NAME", name);
    set.push("name");
    // Asked with the name, so once: who a message should send the teacher to.
    if (!String(_resolveConfigValues_().values.SUPPORT_CONTACT || "").trim()) {
      const help = ui.prompt("🏁 Finish Setup", "Who helps you with KOS? Type a name or an email address, and KOS's messages will name " +
        "them. Leave it blank if you run it yourself.", ui.ButtonSet.OK_CANCEL);
      const who = help.getSelectedButton() === ui.Button.OK ? String(help.getResponseText() || "").trim() : "";
      if (who) { setSharedConfigValue_("SUPPORT_CONTACT", who); set.push("who helps"); }
    }
  }
  return set.length ? set.join(" and ") + " set" : "already set";
}

function fsNotifyEmail_() {
  if (String(_resolveConfigValues_().values.ADMIN_NOTIFY_EMAIL || "").trim()) return "already set";
  const teacher = String(PropertiesService.getScriptProperties().getProperty("TEACHER_EMAIL") || "").trim();
  if (!teacher) return "SKIPPED: no teacher address yet";
  setSharedConfigValue_("ADMIN_NOTIFY_EMAIL", teacher);
  return "set to the teacher";
}

// Warm-ups and the nightly lesson plans run only with "true". A value already there
// stays: "false" is a teacher who turned them off.
function fsWarmUpsOn_() {
  const props = PropertiesService.getScriptProperties();
  const v = String(props.getProperty("M2_ENABLED") || "").trim();
  if (v && v.toLowerCase() !== "true") {
    return "SKIPPED: M2_ENABLED is set to " + v + " here, so warm-ups and the nightly lesson plans stay off. Set it to true to turn them on";
  }
  props.setProperty("M2_ENABLED", "true");
  return "";
}

// An install turns work in with codes (the operator, 12-20): "all" on
// _CONFIG, where the dashboards read it, unless the switch already has a
// value, "off" included, which is the teacher's choice and stays.
function fsTurnInCodes_() {
  const v = String(_resolveConfigValues_().values.TURN_IN_CODE_COURSES || "").trim();
  if (v) return "already set (" + v + ")";
  setSharedConfigValue_("TURN_IN_CODE_COURSES", "all");
  return "on for every course";
}

// A blank file for each Form, Slides or Sheet part that has none (68b).
function fsTemplates_(opts) {
  const r = makeMissingWorkTemplates();
  if (opts.update) opts.update.rows = opts.update.rows.concat(r.made); // 35d
  if (r.failed.length) throw new Error(r.failed.length + " couldn't be made: " + r.failed[0].reason);
  return r.made.length ? r.made.length + " made" : "";
}

// A teacher whose course isn't in the repo starts it from the Teacher
// Dashboard instead (📅 Lessons, Start a course), so missing files skip.
function fsCourseData_() {
  const res = importCourseData();
  if (res && res.ok) return res.pacingUnits + " pacing unit(s), " + res.noSchoolDays + " no-school day(s)";
  const p = (res && res.problems) || [];
  return "SKIPPED: " + p.slice(0, 3).join("; ") + (p.length > 3 ? "; and " + (p.length - 3) + " more" : "") +
    ". Push the Central Ledger again (kos push), then run this again";
}
