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
// What it reports, per prompt version (a new version starts over, and so does
// an Ask Gemini change recorded in StudioConfig, 39b). The model's own name for
// itself is listed but never groups: it is a guess (37), and the prompt lets it
// answer "unknown".
//   agreement  a case graded again: the share of milestones whose outcome
//              matches its first grade under that version
//   by voice   each variant against the same work as written: milestones
//              graded lower and higher (MET > PARTIALLY_MET > NOT_MET)
// The threshold (the operator, 12-07): 80% until two weeks of results are in
// (CP_DEFAULT_MIN_AGREEMENT), then set again from them;
// CONSISTENCY_MIN_AGREEMENT (a Script Property, e.g. 0.75) replaces it.
// The hold (39g) and the overnight check go by the newest version with at
// least CP_MIN_COMPARED milestones compared, so a version still being tested
// neither starts nor lifts a hold: under the threshold, new AI feedback waits
// for the teacher's review rather than post.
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
const CP = { SEEDED: 0, CASE: 2, LESSON: 3, VARIANT: 4, STATUS: 5, OUTCOMES: 7, MODEL: 8, PROMPT: 9, CODE: 10 };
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

// Per version: { version, models: { name: answers }, agreed, compared, byVariant: { v: { lower, higher, compared } } },
// the one answered last at the end. Only ANSWERED rows count. changes: Flow 2's
// recorded Ask Gemini changes (_cpStudioChanges_); one after the first case
// starts a version of its own.
function consistencyReport_(rows, changes) {
  const answered = rows.filter(function (r) { return String(r[CP.STATUS]) === "ANSWERED"; });
  const firstMs = answered.length ? sheetTimestampMs_(answered[0][CP.SEEDED]) : NaN;
  const since = (changes || []).filter(function (c) { return c.fromMs > firstMs; });
  const groups = {};
  const lastAt = {};
  answered.forEach(function (r, i) {
    const atMs = sheetTimestampMs_(r[CP.SEEDED]);
    const change = since.filter(function (c) { return c.fromMs <= atMs; }).pop();
    const v = (String(r[CP.PROMPT]) || "prompt ?") +
      (change ? ", after the Studio change of " + localYmd_(new Date(change.fromMs)) : "");
    (groups[v] = groups[v] || []).push(r);
    lastAt[v] = i;
  });
  return Object.keys(groups).sort(function (a, b) { return lastAt[a] - lastAt[b]; }).map(function (v) {
    const rep = { version: v, models: {}, agreed: 0, compared: 0, byVariant: {} };
    const first = {}, latest = {};
    groups[v].forEach(function (r) {
      const model = String(r[CP.MODEL]).trim() || "not reported";
      rep.models[model] = (rep.models[model] || 0) + 1;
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

// Flow 2's Ask Gemini changes the operator recorded (39b), oldest first.
function _cpStudioChanges_(ss) {
  return studioConfigRows_(ss).filter(function (r) { return /^flow\s*2$/i.test(r.flow) && /ask gemini/i.test(r.step); });
}

function _cpReports_(ss) {
  return consistencyReport_(_cpRows_(ss), _cpStudioChanges_(ss));
}

// The report the hold goes by: the newest version with enough compared, or
// null when none has.
function consistencyJudged_(reports) {
  return reports.filter(function (r) { return r.compared >= CP_MIN_COMPARED; }).pop() || null;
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
    parts.push("the AI named itself " + Object.keys(r.models).map(function (m) { return m + " (" + r.models[m] + ")"; }).join(", "));
    return parts.join("; ") + ".";
  });
}

// The threshold in force: CONSISTENCY_MIN_AGREEMENT when it is a number
// from 0 to 1, else the operator's interim 80%.
function consistencyThreshold_() {
  const v = parseFloat(PropertiesService.getScriptProperties().getProperty("CONSISTENCY_MIN_AGREEMENT"));
  return v >= 0 && v <= 1 ? v : CP_DEFAULT_MIN_AGREEMENT;
}

// The judged version's report when its agreement is under the threshold; null
// otherwise (no version with enough compared counts as fine).
function consistencyBelow_(ss) {
  const r = consistencyJudged_(_cpReports_(ss));
  return r && r.agreed / r.compared < consistencyThreshold_() ? r : null;
}

// Whether the hold is on, and why, in one line for the report.
function consistencyHoldLine_(reports) {
  const r = consistencyJudged_(reports);
  if (!r) return "The hold is off: no version has the " + CP_MIN_COMPARED + " comparisons it needs yet.";
  const on = r.agreed / r.compared < consistencyThreshold_();
  const newest = reports[reports.length - 1];
  return "The hold is " + (on ? "ON: new feedback waits for your review" : "off") + ". It goes by " + r.version + ", " +
    Math.round(100 * r.agreed / r.compared) + "% against the " + Math.round(100 * consistencyThreshold_()) + "% threshold." +
    (newest === r ? "" : " " + newest.version + " has " + newest.compared + " of the " + CP_MIN_COMPARED + " comparisons it needs to take over.") +
    (on ? " If the model behind Flow 2 changed, recordStudioChange({ flow: \"Flow 2\", step: \"Ask Gemini\", note: \"…\" }) starts a new comparison." : "");
}

// One line for the overnight check: "" unless agreement is under the threshold.
function flow2ConsistencyLine_(ss) {
  const r = consistencyBelow_(ss);
  if (!r) return "";
  return "Flow 2 grades the same work differently: re-grades agreed on " + Math.round(100 * r.agreed / r.compared) +
    "% of competencies and task requirements (" + r.version + "), under the " + Math.round(100 * consistencyThreshold_()) + "% threshold. " +
    "reportFlow2Consistency() has the detail";
}

// Editor: the report, every version, and whether the hold is on.
function reportFlow2Consistency() { return runRecorded_("reportFlow2Consistency", reportFlow2ConsistencyRecorded_, this, arguments); }
function reportFlow2ConsistencyRecorded_() {
  requireScriptOwner_();
  const reports = _cpReports_(SpreadsheetApp.openById(getConfig_().ledgerSsId));
  const lines = consistencyLines_(reports).concat(consistencyHoldLine_(reports));
  lines.forEach(function (l) { Logger.log("[Consistency] " + l); });
  return lines;
}
