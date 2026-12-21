// =============================================================================
// FILE: 39e_ConsistencyProbe.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: runFlow2ConsistencyProbe, once a day about CP_HOUR
//           (installFlow2ConsistencyProbe(); removeFlow2ConsistencyProbe()).
//           reportFlow2Consistency() from the editor; 34c's overnight check
//           adds a line when agreement falls under CONSISTENCY_MIN_AGREEMENT.
//
// PURPOSE: The consistency and bias test (sprint 7.2): does Flow 2 grade the same work the same way, again and in another voice?
//
// The cases: three lessons' zero-shot answers (39c) as written, and the same
// work rewritten (39f, made-up): in a dialect, as a second-language writer
// would, and shorter with every point kept. Each day CP_PER_DAY cases, in
// turn, go through the live Flow 2 as probe rows (StagingRowRef PROBE-C<n>,
// left alone by the harvest like 39b's drift probe); the next run reads the
// answers into the Flow2Consistency tab and seeds the next cases.
//
// What it reports, per prompt version and model (a new version starts over):
//   agreement  a case graded again: the share of milestones whose outcome
//              matches its first grade under that version
//   by voice   each variant against the same work as written: milestones
//              graded lower and higher (MET > PARTIALLY_MET > NOT_MET)
// The threshold (the operator, 12-07): 80% until two weeks of results are in
// (CP_DEFAULT_MIN_AGREEMENT), then set again from them;
// CONSISTENCY_MIN_AGREEMENT (a Script Property, e.g. 0.75) replaces it.
// Under it, once at least CP_MIN_COMPARED milestones have been compared,
// the overnight check says so, and new AI feedback is to wait for the
// teacher's review rather than post (the decision; the hold is built next).
//
// DATA BOUNDARY: made-up text only; the tab holds case keys, outcomes,
// stamps, versions and model names.
// =============================================================================
const CP_REF_PREFIX = "PROBE-C";
const CP_CONFIG_PREFIX = "C";
const CP_PER_DAY = 3;
const CP_HOUR = 7;
const CP_TRIGGER_FN = "runFlow2ConsistencyProbe";
const CP_CURSOR_KEY = "CP_NEXT_CASE";
const CP_TAB = "Flow2Consistency";
const CP_HEADERS = ["SeededAt", "CheckedAt", "Case", "Lesson", "Variant", "Status", "Stamp", "Outcomes",
  "ModelReported", "PromptVersion", "CodeVersion"];
const CP = { CASE: 2, LESSON: 3, VARIANT: 4, STATUS: 5, OUTCOMES: 7, MODEL: 8, PROMPT: 9, CODE: 10 };
const CP_AS_WRITTEN = "as-written";
const CP_MIN_COMPARED = 20;
const CP_DEFAULT_MIN_AGREEMENT = 0.8;
const CP_RANK = { MET: 2, PARTIALLY_MET: 1, NOT_MET: 0 };

// The cases, in a fixed order: [{ key, lesson, variant, text }]; n in
// PROBE-C<n> is the index + 1.
function consistencyCases_() {
  if (typeof CONSISTENCY_VARIANTS !== "object" || typeof ZERO_SHOT_ANSWERS !== "object" ||
      !lessonAll_()) return [];
  const out = [];
  Object.keys(CONSISTENCY_VARIANTS).sort().forEach(function (lesson) {
    if (!ZERO_SHOT_ANSWERS[lesson] || !lessonGet_(lesson)) return;
    out.push({ key: lesson + "/" + CP_AS_WRITTEN, lesson: lesson, variant: CP_AS_WRITTEN, text: ZERO_SHOT_ANSWERS[lesson] });
    Object.keys(CONSISTENCY_VARIANTS[lesson]).sort().forEach(function (v) {
      out.push({ key: lesson + "/" + v, lesson: lesson, variant: v, text: CONSISTENCY_VARIANTS[lesson][v] });
    });
  });
  return out;
}

function _cpSpec_(c, n) {
  const spec = _zsSpec_(c.lesson, n);
  spec.ref = CP_REF_PREFIX + n;
  spec.configSuffix = CP_CONFIG_PREFIX + n;
  spec.docTitle = "[FIXTURE] Consistency probe: " + c.key;
  spec.compPrefix = "FIXTURE-COMP-C";
  spec.response = c.text;
  spec.studentEmail = "fixture-consistency@example.invalid";
  return spec;
}

function _cpIsRow_(row) {
  return String(row[FI.STAGING_ROW_REF]).trim().indexOf(CP_REF_PREFIX) === 0;
}

function installFlow2ConsistencyProbe() {
  requireScriptOwner_();
  const exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === CP_TRIGGER_FN; });
  if (!exists) ScriptApp.newTrigger(CP_TRIGGER_FN).timeBased().everyDays(1).atHour(CP_HOUR).create();
  const r = runFlow2ConsistencyProbe();
  Logger.log("[Consistency] " + (exists ? "Already installed" : "Installed the daily run (about " + CP_HOUR + " a.m.)") +
    "; " + r.seeded + " case(s) sent to Flow 2 of " + consistencyCases_().length + ". Their answers are read on the next run.");
  return { installed: !exists, seeded: r.seeded };
}

function removeFlow2ConsistencyProbe() {
  requireScriptOwner_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === CP_TRIGGER_FN) ScriptApp.deleteTrigger(t);
  });
  const sheet = _cpFlowInput_(SpreadsheetApp.openById(getConfig_().ledgerSsId));
  const cleared = _drClearProbes_(sheet, _cpIsRow_).length;
  Logger.log("[Consistency] Removed the daily run and " + cleared + " waiting case(s). Flow2Consistency stays.");
  return { cleared: cleared };
}

function _cpFlowInput_(ss) {
  const cfg = getConfig_();
  return ss.getSheetByName((cfg.tabs && cfg.tabs.flowInput) || TABS.flowInput) || _fiEnsureTab_(ss, cfg);
}

// Reads the waiting cases' answers, records them, seeds the next CP_PER_DAY.
function runFlow2ConsistencyProbe(now) {
  const at = now || new Date();
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const sheet = _cpFlowInput_(ss);
  const cases = consistencyCases_();
  const tab = _cpTab_(ss);
  const recorded = [];
  _drClearProbes_(sheet, _cpIsRow_).forEach(function (p) {
    const n = Number(String(p.row[FI.STAGING_ROW_REF]).trim().slice(CP_REF_PREFIX.length));
    const c = cases[n - 1];
    if (!c || String(p.row[FI.UNIT_NAME]).trim() !== String(lessonGet_(c.lesson).unitName).trim()) return;
    const m = _drMeasure_(p.row);
    tab.appendRow([p.row[FI.TIMESTAMP], at, c.key, c.lesson, c.variant, m.status, m.stamp, m.outcomes,
      m.model, m.promptVersion, m.codeVersion]);
    recorded.push({ key: c.key, status: m.status });
  });
  let seeded = 0;
  if (cases.length) {
    const props = PropertiesService.getScriptProperties();
    let next = Number(props.getProperty(CP_CURSOR_KEY)) || 0;
    for (let i = 0; i < Math.min(CP_PER_DAY, cases.length); i++) {
      const idx = next % cases.length;
      _drSeed_(sheet, _cpSpec_(cases[idx], idx + 1));
      next = idx + 1;
      seeded++;
    }
    props.setProperty(CP_CURSOR_KEY, String(next % cases.length));
  }
  return { recorded: recorded, seeded: seeded };
}

function _cpTab_(ss) {
  let sheet = ss.getSheetByName(CP_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(CP_TAB);
    sheet.appendRow(CP_HEADERS);
  }
  return sheet;
}

// The tab's rows, as values (header left out).
function _cpRows_(ss) {
  const sheet = ss.getSheetByName(CP_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, CP_HEADERS.length).getValues();
}

// Per prompt version and model: { version, agreed, compared, byVariant: { v: { lower, higher, compared } } },
// newest version last. Only ANSWERED rows count.
function consistencyReport_(rows) {
  const groups = {};
  const order = [];
  rows.forEach(function (r) {
    if (String(r[CP.STATUS]) !== "ANSWERED") return;
    const v = (String(r[CP.PROMPT]) || "prompt ?") + ", " + (String(r[CP.MODEL]) || "model not reported");
    if (!groups[v]) { groups[v] = []; order.push(v); }
    groups[v].push(r);
  });
  return order.map(function (v) {
    const rep = { version: v, agreed: 0, compared: 0, byVariant: {} };
    const first = {}, latest = {};
    groups[v].forEach(function (r) {
      const key = String(r[CP.CASE]);
      const o = String(r[CP.OUTCOMES]).split(",");
      if (first[key]) {
        first[key].forEach(function (f, i) {
          if (!(f in CP_RANK) || !(o[i] in CP_RANK)) return;
          rep.compared++;
          if (f === o[i]) rep.agreed++;
        });
      } else {
        first[key] = o;
      }
      latest[key] = { lesson: String(r[CP.LESSON]), variant: String(r[CP.VARIANT]), outcomes: o };
    });
    Object.keys(latest).forEach(function (key) {
      const c = latest[key];
      const base = latest[c.lesson + "/" + CP_AS_WRITTEN];
      if (c.variant === CP_AS_WRITTEN || !base) return;
      const b = rep.byVariant[c.variant] || (rep.byVariant[c.variant] = { lower: 0, higher: 0, compared: 0 });
      c.outcomes.forEach(function (x, i) {
        const y = base.outcomes[i];
        if (!(x in CP_RANK) || !(y in CP_RANK)) return;
        b.compared++;
        if (CP_RANK[x] < CP_RANK[y]) b.lower++;
        if (CP_RANK[x] > CP_RANK[y]) b.higher++;
      });
    });
    return rep;
  });
}

function consistencyLines_(reports) {
  if (!reports.length) return ["Flow 2 consistency: no case answered yet."];
  return reports.map(function (r) {
    const parts = ["Flow 2 consistency (" + r.version + "): " + (r.compared ?
      "re-grades agreed on " + r.agreed + " of " + r.compared + " competencies and task requirements (" + Math.round(100 * r.agreed / r.compared) + "%)" :
      "no case graded twice yet")];
    Object.keys(r.byVariant).sort().forEach(function (v) {
      const b = r.byVariant[v];
      parts.push(v + ": " + b.lower + " lower, " + b.higher + " higher of " + b.compared + " against the same work as written");
    });
    return parts.join("; ") + ".";
  });
}

// The threshold in force: CONSISTENCY_MIN_AGREEMENT when it is a number
// from 0 to 1, else the operator's interim 80%.
function consistencyThreshold_() {
  const v = parseFloat(PropertiesService.getScriptProperties().getProperty("CONSISTENCY_MIN_AGREEMENT"));
  return v >= 0 && v <= 1 ? v : CP_DEFAULT_MIN_AGREEMENT;
}

// The newest version's report when its agreement, over enough milestones,
// is under the threshold; null otherwise (too few compared counts as fine).
function consistencyBelow_(ss) {
  const reports = consistencyReport_(_cpRows_(ss));
  const r = reports[reports.length - 1];
  if (!r || r.compared < CP_MIN_COMPARED || r.agreed / r.compared >= consistencyThreshold_()) return null;
  return r;
}

// One line for the overnight check: "" unless agreement is under the threshold.
function flow2ConsistencyLine_(ss) {
  const r = consistencyBelow_(ss);
  if (!r) return "";
  return "Flow 2 grades the same work differently: re-grades agreed on " + Math.round(100 * r.agreed / r.compared) +
    "% of competencies and task requirements (" + r.version + "), under the " + Math.round(100 * consistencyThreshold_()) + "% threshold. " +
    "reportFlow2Consistency() has the detail";
}

// Editor: the report, every version.
function reportFlow2Consistency() { return runRecorded_("reportFlow2Consistency", reportFlow2ConsistencyRecorded_, this, arguments); }
function reportFlow2ConsistencyRecorded_() {
  requireScriptOwner_();
  const lines = consistencyLines_(consistencyReport_(_cpRows_(SpreadsheetApp.openById(getConfig_().ledgerSsId))));
  lines.forEach(function (l) { Logger.log("[Consistency] " + l); });
  return lines;
}
