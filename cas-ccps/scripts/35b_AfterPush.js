// =============================================================================
// FILE: 35b_AfterPush.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. Run afterPush() after a push (or from Admin Controls ›
//           🗒 Routine Checks); 86's morning notice says when the pushed
//           commit has no verdict yet.
//
// PURPOSE: One verdict after a push, PASS or ATTENTION, from the read-only checks that follow a push.
//
// The checks, in order: the triggers and the setup checklist
// (showSetupStatus's, 35), the day's trigger time (64), the Ledger's columns
// (38), the flow prompts the flows read (40), the flow build spec (42), and
// whether the dashboards and the Unified Manual still publish their settings'
// fingerprints (88c). Each is { name, run } and returns { ok, detail }; one
// that throws is ATTENTION with its name, never a skip. Notes (showSetupStatus's
// WARN lines) are printed under the verdict but don't change it.
//
// It never installs, repairs or syncs: ATTENTION names what fixes it. Two after-push steps are not here because they write: the flow
// preflight (its Preflight tab) and reportDeployVersion (a GitHub report;
// tools/deploy-drift compares what each project runs with git). Its one
// write is its own record, AFTER_PUSH_LAST: the pushed commit, the time and
// the verdict, which 86 reads.
//
// DATA BOUNDARY: counts, tab, key and function names; no student data.
// =============================================================================

const AP_LAST_KEY = "AFTER_PUSH_LAST";
const AP_PUBLISH_STALE_MS = 12 * 60 * 60 * 1000; // two of the projects' 6-hour deploy reports
// What sets each project's report up again (43b), done by the teacher.
const AP_PUBLISH_RESTART = {
  "teacher-dashboard": "open the Teacher Dashboard",
  "student-dashboard": "open the Student Dashboard's own address (not the demo)",
  "unified-manual": "in the Unified Manual, ⚙️ Assignment System › 📋 View My Setup Details",
};

const AFTER_PUSH_CHECKS = [
  { name: "Triggers", run: function (c) {
    const m = c.status().missing;
    return { ok: !m.length, detail: m.length ? "not installed: run " + m.join(", ") : "every expected trigger is installed" };
  } },
  { name: "Setup checklist", run: function (c) {
    const open = c.status().checklist.filter(function (i) { return !i.ok && !i.optional; });
    return { ok: !open.length, detail: open.length
      ? open.map(function (i) { return "[" + i.step + "] " + i.item + ": " + i.fix; }).join("; ")
      : "every step this project can see is done" };
  } },
  { name: "Trigger time", run: function (c) {
    const s = c.status();
    return { ok: s.level !== "ALERT", detail: s.projection || "no run times recorded yet" };
  } },
  { name: "Ledger columns", run: function () {
    const r = checkLedgerSchema();
    return { ok: !!r.ok, detail: r.ok ? "in order" : (r.detail || "out of order") + ": checkLedgerSchema() logs which" };
  } },
  { name: "Flow prompts", run: function () {
    const r = checkFlowPrompts();
    const off = r.drifted + r.missing;
    return { ok: !off, detail: off ? r.drifted + " differ from the code and " + r.missing +
      " are missing on the sheet the flows read: run syncFlowPromptsToSheet()" : r.inSync + " in step with the code" };
  } },
  { name: "Flow build spec", run: function () {
    const r = checkFlowBuildSpec();
    return { ok: r.exists && r.current, detail: !r.exists ? "never generated: run syncFlowBuildSpec()"
      : r.current ? "current" : "stale: run syncFlowBuildSpec(), then re-check any Studio step bound to a moved column" };
  } },
  { name: "Other projects' settings", run: function (c) {
    const ages = afterPushPublishAges_(c.ss(), c.now);
    const hours = Math.round(AP_PUBLISH_STALE_MS / 3600000);
    const projects = Object.keys(CONFIG_AUDIT_PROJECT_KEYS);
    const quiet = projects.filter(function (p) { return !(ages[p] <= AP_PUBLISH_STALE_MS); });
    return { ok: !quiet.length, detail: quiet.length
      ? quiet.map(function (p) {
        return p + ": " + (p in ages ? "no report in " + hours + " h" : "has never reported") + " (" + AP_PUBLISH_RESTART[p] + ")";
      }).join("; ") + ". That sets its 6-hour report up again; the first one can take 6 hours. Still listed tomorrow: " +
        "do it once more, then read reportDeployVersion's log on that project's Executions page"
      : projects.length + " projects reported in the last " + hours + " h" };
  } },
];

// { project: ms since its newest ConfigFingerprints row } for each project
// with a row.
function afterPushPublishAges_(ss, now) {
  const sheet = ss.getSheetByName(CCL_PUBLISHED_TAB);
  const ages = {};
  if (!sheet || sheet.getLastRow() < 2) return ages;
  const at = CCL_PUBLISHED_HEADERS.indexOf("PublishedAt");
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_PUBLISHED_HEADERS.length).getValues().forEach(function (r) {
    const project = String(r[0] || "").trim();
    const ms = r[at] instanceof Date ? r[at].getTime() : NaN;
    if (!project || isNaN(ms)) return;
    const age = now.getTime() - ms;
    if (!(project in ages) || age < ages[project]) ages[project] = age;
  });
  return ages;
}

// Runs the checks: { verdict, results: [{ name, ok, detail }], notes }.
function afterPushRun_(checks, now) {
  let ss = null;
  let status = null;
  const ctx = {
    now: now,
    ss: function () { return ss || (ss = SpreadsheetApp.openById(getConfig_().ledgerSsId)); },
    status: function () { return status || (status = setupStatus_()); },
  };
  const results = checks.map(function (check) {
    try {
      const r = check.run(ctx);
      return { name: check.name, ok: !!r.ok, detail: String(r.detail || "") };
    } catch (e) {
      return { name: check.name, ok: false, detail: "the check failed: " + e.message };
    }
  });
  let notes = [];
  try {
    notes = ctx.status().lines.map(function (l) { return l.trim(); }).filter(function (l) { return /^WARN /.test(l); });
  } catch (e) { notes = []; }
  return { verdict: results.every(function (r) { return r.ok; }) ? "PASS" : "ATTENTION", results: results, notes: notes };
}

function afterPush() {
  requireScriptOwner_();
  const now = new Date();
  const out = afterPushRun_(AFTER_PUSH_CHECKS, now);
  const commit = String(DEPLOY_VERSION_SHA).slice(0, 7); // 43, this project's pushed commit
  const attention = out.results.filter(function (r) { return !r.ok; });
  Logger.log("AFTER PUSH (" + commit + "): " + out.verdict + (attention.length
    ? ": " + attention.map(function (r) { return r.name; }).join(", ") : ""));
  out.results.forEach(function (r) { Logger.log("  " + (r.ok ? "ok    " : "CHECK ") + r.name + ": " + r.detail); });
  if (out.notes.length) {
    Logger.log("Notes (they don't change the verdict):");
    out.notes.forEach(function (n) { Logger.log("  " + n); });
  }
  PropertiesService.getScriptProperties().setProperty(AP_LAST_KEY, JSON.stringify({
    commit: commit, at: now.toISOString(), verdict: out.verdict,
    attention: attention.map(function (r) { return r.name; }) }));
  return { commit: commit, verdict: out.verdict, attention: attention.map(function (r) { return r.name + ": " + r.detail; }),
    notes: out.notes.length };
}

// For 86's morning notice: a line when the pushed commit has no afterPush()
// verdict, or its verdict was ATTENTION; "" when it passed.
function afterPushLine_(raw, commit) {
  let last = null;
  try { last = raw ? JSON.parse(raw) : null; } catch (e) { last = null; }
  if (!last || last.commit !== commit) {
    return "No afterPush() since the push of " + commit + ": run it in the Central Ledger.";
  }
  if (last.verdict !== "PASS") {
    return "afterPush() on " + commit + " said ATTENTION (" + (last.attention || []).join(", ") +
      "): run it again once those are fixed.";
  }
  return "";
}
