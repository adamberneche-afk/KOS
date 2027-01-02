// =============================================================================
// FILE: 35d_AfterUpdate.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: runAfterUpdate, a one-off that afterUpdateWatch_() asks for a
//           minute ahead when an update has come in. 34b's runQueueWatchdog()
//           calls the watch every run.
//
// PURPOSE: The steps that follow an update run by themselves. In a teacher's install: the tabs, the course data, every scheduled job, the prompts, the assignments already made, and a check of the result. In the operator's own copy: 35e's steps, after each push.
//
// An install's steps are Finish Setup's (35c's finishSetupSteps_()): every
// one but those marked for setup only. So a job, tab or import added there
// reaches a new install and an updated one alike, and
// tests/cas-ccps/after-update.test.js fails on a scheduled job that isn't.
//
// WHEN. The push builds its release number into an install's Ledger
// (KOS_RELEASE, run.js). The operator's own copy has none and goes by the
// pushed commit (43), which changes when the Ledger's code does. The watch
// compares it with the last one whose steps finished (KOS_AFTER_UPDATE). Any
// difference counts, so going back a release puts
// that release's prompts and course data back, whether or not the newer one's
// steps had finished.
//
// HOW. A step that is done is written down, so a run that is out of time
// carries on in the next one, about ten minutes later. A step that fails, or
// that Google stops, is tried AU_TRIES times a day. The next day starts the
// list over, a one-time change excepted, until it finishes. Until then the
// morning notice (86) says what is left.
//
// A step that runs once, not after every update, has release: <number>: it
// runs when an install goes from below that release to it or past it. That is
// for a repair of stored data, a new time for a job already installed (the
// installers leave an existing trigger alone), or a retired trigger's
// removal. It must be safe to repeat. 35e's say once: true: done once, ever.
// ready(now), 35e's too: a step that waits for its hour.
//
// NOT DONE HERE. What only the teacher can do: a new Google permission (Update
// KOS opens the page for it) and a change to a Studio flow's own steps. A
// trigger someone removed by hand is made again. A setting is never changed.
//
// DATA BOUNDARY: setup only. Step names, counts and errors; no student data.
// =============================================================================

const AU_TRIGGER_FN = "runAfterUpdate";
const AU_STATE_KEY = "KOS_AFTER_UPDATE"; // { finished, at, rows, skipped, run }: run (_auRun_) is there while steps are left
const AU_BUSY_KEY = "KOS_AFTER_UPDATE_BUSY_UNTIL";
const AU_BUSY_MS = 7 * 60 * 1000;      // past the six minutes Google gives a run
const AU_BUDGET_MS = 3.5 * 60 * 1000;  // no step starts after this
const AU_DELAY_MS = 60 * 1000;
const AU_TRIES = 3;                    // for each step, each day
const AU_RUNS = 12;                    // each day
const AU_LOST_MS = 30 * 60 * 1000;     // a trigger that hasn't fired by now never will
const AU_LATE_MS = 12 * 60 * 60 * 1000;
const AU_CREDIT = "KOS update ";       // who 88 says made a change

/** The release this Ledger was built from, or 0 where no install was built. */
function afterUpdateRelease_() {
  try { return Number(_resolveConfigValues_().values.KOS_RELEASE) || 0; } catch (e) { return 0; } // not set up yet
}

// Whose steps, and what they follow: { here, of, steps, own }. null: an install built without a release number.
function _auPlan_() {
  const release = afterUpdateRelease_();
  if (release) return { here: release, of: "release " + release, steps: finishSetupSteps_, own: false };
  if (typeof INSTALL_VALUES === "object" && INSTALL_VALUES && Object.keys(INSTALL_VALUES).length) return null;
  const push = String(DEPLOY_VERSION_SHA).slice(0, 7); // 43
  return { here: push, of: "the push of " + push, steps: ownPushSteps_, own: true }; // 35e
}

function _auState_(props) {
  try { return JSON.parse(props.getProperty(AU_STATE_KEY)) || {}; } catch (e) { return {}; }
}

// Whether the data is as release here leaves it. A run in state, this
// release's or another's, may have changed some of it.
function _auDone_(state, here) { return state.finished === here && !state.run; }

// This release's run in state, made or turned to a new day. from: the last
// release that finished. since: when the update was first seen. once: the
// one-time changes done. rows: _CONFIG keys the steps added. skipped: what a
// step said it left out. why: what each step that isn't done says. The rest is
// the day's: steps done, tries at each, and over, when nothing more is tried
// until tomorrow. The operator's own copy keeps the steps done: some wait for the night.
function _auRun_(state, plan, now) {
  const day = localYmd_(now), here = plan.here;
  let run = state.run;
  if (!run || run.release !== here) {
    run = { release: here, from: state.finished || 0, since: now.getTime(), once: (run && run.once) || state.once || [], rows: [],
      skipped: {}, why: {} };
  }
  if (run.day !== day) Object.assign(run, { day: day, runs: 0, done: plan.own && run.done || [], tries: {}, over: false });
  state.run = run;
  return run;
}

// The steps of this run, from the whole list.
function _auSteps_(run, all) {
  return all.filter(function (s) {
    if (s.when === "setup" || (s.once && run.once.indexOf(s.key) !== -1)) return false;
    return !s.release || (run.from < s.release && s.release <= run.release && run.once.indexOf(s.key) === -1);
  });
}

function _auWaits_(s, now) { return !!s.ready && !s.ready(now); }

/**
 * Asks for a run when the steps haven't finished. Returns "" when there is
 * nothing to do, "busy" while a run or Finish Setup is going, "asked" when a
 * run is on its way, "later" when every step left waits for its hour or has
 * had its tries, or "tomorrow".
 */
function afterUpdateWatch_(now) {
  const plan = _auPlan_(), here = plan && plan.here;
  if (!here) return "";
  now = now ? new Date(now) : new Date();
  const props = PropertiesService.getScriptProperties();
  if (Number(props.getProperty(AU_BUSY_KEY) || 0) > now.getTime()) return "busy"; // before the state, which a run writes last
  const state = _auState_(props);
  if (_auDone_(state, here)) return "";
  const run = _auRun_(state, plan, now);
  if (run.over) return "tomorrow";
  const left = _auSteps_(run, plan.steps()).filter(function (s) { return run.done.indexOf(s.key) === -1; });
  if (left.length && left.every(function (s) { return _auWaits_(s, now) || (run.tries[s.key] || 0) >= AU_TRIES; })) return "later";
  const waiting = _auTriggers_();
  if (waiting.length && now.getTime() - (run.asked || 0) < AU_LOST_MS) return "asked";
  run.asked = now.getTime();
  props.setProperty(AU_STATE_KEY, JSON.stringify(state)); // first, so the notice knows even when no trigger can be made
  waiting.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger(AU_TRIGGER_FN).timeBased().after(AU_DELAY_MS).create();
  return "asked";
}

function _auTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === AU_TRIGGER_FN; });
}

// The one-off trigger. Removes itself, then runs what is left of the steps.
function runAfterUpdate() {
  requireScriptOwner_();
  _auTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  const plan = _auPlan_();
  if (!plan) return null;
  if (!claimRunSlot_(AU_BUSY_KEY, AU_BUSY_MS)) {
    Logger.log("[S35d] The steps, or Finish Setup, are running already. Nothing done.");
    return null;
  }
  try {
    return afterUpdateRun_(plan.steps());
  } finally {
    PropertiesService.getScriptProperties().deleteProperty(AU_BUSY_KEY);
  }
}

/** One run: { release (or push), finished, results: [{ key, status: OK|SKIPPED|MORE|FAILED, note }] }. */
function afterUpdateRun_(all) {
  const started = Date.now(), plan = _auPlan_(), here = plan.here;
  const props = PropertiesService.getScriptProperties();
  const state = _auState_(props), results = [];
  if (_auDone_(state, here)) return { release: here, finished: true, results: results };
  const run = _auRun_(state, plan, new Date(started));
  const keep = function () { props.setProperty(AU_STATE_KEY, JSON.stringify(state)); };
  const steps = _auSteps_(run, all);
  const left = function () { return steps.filter(function (s) { return run.done.indexOf(s.key) === -1; }); };
  const spent = function (s) { return (run.tries[s.key] || 0) >= AU_TRIES; };
  run.runs++;
  left().some(function (s) {
    if (spent(s) || _auWaits_(s, new Date())) return false;
    const used = Date.now() - started;
    if (results.length && used > AU_BUDGET_MS) return true;
    run.tries[s.key] = (run.tries[s.key] || 0) + 1;
    run.why[s.key] = s.what + ": stopped partway";
    keep(); // before the step, so one that Google stops is counted
    let status = "OK", note = "";
    try {
      note = String(s.run({ update: run, steps: steps, lastTry: spent(s), msLeft: Math.max(1, AU_BUDGET_MS - used) }) || "");
      const m = /^(SKIPPED|MORE):?\s*/.exec(note);
      if (m) { status = m[1]; note = note.slice(m[0].length); }
    } catch (e) {
      status = "FAILED";
      note = String(e && e.message || e);
    }
    if (status === "MORE") run.tries[s.key] = 0; // it got somewhere
    if (status === "FAILED" || status === "MORE") run.why[s.key] = s.what + ": " + note.slice(0, 150);
    else {
      run.done.push(s.key);
      delete run.why[s.key];
      if (status === "SKIPPED") run.skipped[s.key] = s.what + ": " + note.slice(0, 150);
      else delete run.skipped[s.key];
      if (s.release || s.once) run.once.push(s.key);
    }
    results.push({ key: s.key, status: status, note: note });
    Logger.log("[S35d] " + status + " " + s.what + (note ? ": " + note : ""));
    keep();
    return false;
  });
  const still = left();
  if (!still.length) _auFinish_(props, here, run.rows, run.skipped, plan.own ? { once: run.once } : {});
  else {
    run.over = run.runs >= AU_RUNS || still.every(spent);
    keep();
  }
  Logger.log("[S35d] After " + plan.of + ": " + (still.length ? still.length + " step(s) left; " +
    (run.over ? "tried again tomorrow." : "the next run carries on.") : "every step is done."));
  return { release: here, finished: !still.length, results: results };
}

// Finished: only the release, when, the _CONFIG keys the steps added and what
// they left out stay, with what 35e keeps (more). The overnight check's kept lines are from before the
// steps, so they go (34c).
function _auFinish_(props, here, rows, skipped, more) {
  props.setProperty(AU_STATE_KEY, JSON.stringify(Object.assign({ finished: here, at: new Date().toISOString(), rows: rows,
    skipped: Object.keys(skipped).map(function (k) { return skipped[k]; }) }, more)));
  props.deleteProperty(ON_SETUP_STATE_KEY);
}

// ── For Finish Setup (35c), which does the same steps and more ───────────

function afterUpdateBusy_() {
  return Number(PropertiesService.getScriptProperties().getProperty(AU_BUSY_KEY) || 0) > Date.now();
}

/** Before Finish Setup: false when an update's steps are running. While it runs, they wait. */
function afterUpdateHold_() { return claimRunSlot_(AU_BUSY_KEY, AU_BUSY_MS); }

/**
 * After Finish Setup. allDone: it was a new install's first, and nothing
 * failed, so the data is as this release leaves it. Otherwise the watch takes
 * it from here.
 */
function afterUpdateSetUp_(allDone) {
  const plan = _auPlan_();
  const props = PropertiesService.getScriptProperties();
  const state = _auState_(props);
  if (plan && !plan.own && allDone && !state.finished && !state.run) _auFinish_(props, plan.here, [], {});
  props.deleteProperty(AU_BUSY_KEY);
}

// ── The steps only an update has ─────────────────────────────────────────

// An assignment's row and prompt doc, from the release (53). A doc that can't
// be opened, one the teacher deleted say, doesn't hold the rest up.
function auAssignments_(ctx) {
  const r = refreshAssignments_({ apply: true, keepEdited: true, budgetMs: ctx.msLeft });
  if (r.docsLeft) return "MORE: " + r.docsLeft + " assignment(s) not checked yet";
  if (r.docsFailed && !ctx.lastTry) throw new Error(r.docsFailed + " prompt doc(s) couldn't be opened");
  return r.docsFailed ? "SKIPPED: " + r.docsFailed + " prompt doc(s) couldn't be opened" : "";
}

// The checks (35b) that the steps above answer for. The rest of 35b's are not
// an update's to fix: an unbuilt flow, a dashboard that hasn't reported yet.
const AU_RESULT_CHECKS = ["Triggers", "Ledger columns", "Flow prompts", "Flow build spec"];
function auCheck_() {
  const r = afterPushRun_(AFTER_PUSH_CHECKS.filter(function (c) { return AU_RESULT_CHECKS.indexOf(c.name) !== -1; }), new Date());
  const bad = r.results.filter(function (c) { return !c.ok; });
  bad.forEach(function (c) { Logger.log("[S35d]   " + c.name + ": " + c.detail); });
  if (bad.length) throw new Error("not right yet: " + bad.map(function (c) { return c.name.toLowerCase(); }).join(", "));
  return "";
}

// ── What it tells others ─────────────────────────────────────────────────

/** 86's line: an update whose steps are stuck or late, or "". */
function afterUpdateLine_(now) {
  const here = afterUpdateRelease_();
  const state = _auState_(PropertiesService.getScriptProperties()), run = state.run;
  if (!here || _auDone_(state, here) || !run || run.release !== here) return "";
  if (!run.over && now.getTime() - run.since < AU_LATE_MS) return "";
  const why = Object.keys(run.why).map(function (k) { return run.why[k]; });
  return "The last update to KOS hasn't finished setting itself up (" + (why.join("; ") || "it hasn't been able to start") +
    "). It tries again by itself every day." + supportLine_("this line");
}

/** showSetupStatus()'s words for the one-off trigger (35). */
function afterUpdateStatus_() {
  const plan = _auPlan_(), here = plan && plan.here;
  if (!here) return "this install has no release number";
  const state = _auState_(PropertiesService.getScriptProperties()), run = state.run;
  if (_auDone_(state, here)) {
    return plan.of + "'s steps finished " + String(state.at || "").slice(0, 10) +
      (state.skipped && state.skipped.length ? " (left out: " + state.skipped.join("; ") + ")" : "");
  }
  return plan.of + "'s steps have " + (run && run.release === here
    ? "not finished: " + run.done.length + " done" + (plan.own ? "" : " today") + (run.over ? ", the rest tried again tomorrow" : "") : "not started");
}

/** Whether an update's steps made this configuration change (88): who to credit, or "". */
function afterUpdateMade_(props, isPrompt, key, matchesCode) {
  const state = _auState_(props), run = state.run;
  if (!afterUpdateRelease_()) return "";
  const release = run ? run.release : state.finished;
  const made = isPrompt ? matchesCode : (run ? run.rows : state.rows || []).indexOf(key) !== -1;
  const wording = isPrompt ? flowPromptLibraryVersion_(key) : 0; // from the central library, between updates (40)
  return release && made ? AU_CREDIT + release + (wording ? ", the library's wording " + wording : "") : "";
}
