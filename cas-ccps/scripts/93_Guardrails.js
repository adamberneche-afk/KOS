// =============================================================================
// FILE: 93_Guardrails.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. ⚙️ Admin Controls › 🛡 Guardrails runs showGuardrails().
//
// PURPOSE: A read-only view of CAS's guardrails (93b's list) for a teacher or a division reviewer: what they did (93c's daily counts), then each one's name, what it does and protects against, each setting's current value and default, who changes it and where, and its last logged change.
//
// Values are read live when the view opens: a Script Property from the
// Ledger's properties, a switch (00k's pause) from _CONFIG or a property as
// the code reads it, a code setting from the code that runs. The last
// change comes from ConfigChangeLog (88), which sees a property change at its
// next check, up to 6 hours late; a code setting changes only with a push,
// and its history is in cas-ccps/HISTORY.md. Editing stays where it is: the
// view links to Project Settings and never writes a setting.
//
// DATA BOUNDARY: reads 93b's settings, GuardrailCounts (93c, counts only)
// and ConfigChangeLog's When, Source, Key, Change and By; writes nothing.
// No student data.
// =============================================================================

const GR_PROPERTY_SOURCE = "Script property"; // 88's CCL_SOURCES.prop
const GR_CONFIG_SOURCE = "_CONFIG"; // 88's CCL_SOURCES.config
const GR_CODE_HISTORY = "a code change and a push; see cas-ccps/HISTORY.md";

// A code setting's value as the running code has it: a number, or a list's length.
function _grCodeValue_(name) {
  switch (name) {
    case "SYSTEM_TEXT_PATTERNS": return SYSTEM_TEXT_PATTERNS.length;
    case "WFB_WARMUP_MAX_CHARS": return WFB_WARMUP_MAX_CHARS;
    case "WFB_WARMUP_PROMPT_MARKERS": return WFB_WARMUP_PROMPT_MARKERS.length;
    case "WFB_WARMUP_SUMMARY_MARKERS": return WFB_WARMUP_SUMMARY_MARKERS.length;
    case "WFB_WARMUP_PROMPT_ECHO": return WFB_WARMUP_PROMPT_ECHO.length;
    case "CP_MIN_COMPARED": return CP_MIN_COMPARED;
    case "QC_MIN_WORDS": return QC_MIN_WORDS;
    case "QC_MATCH": return QC_MATCH;
    default: throw new Error("No reader for the code setting " + name + " (93's _grCodeValue_)");
  }
}

// A property setting's value in force, by the rule the code that reads it uses.
function _grPropertyValue_(name) {
  switch (name) {
    case "CONSISTENCY_MIN_AGREEMENT": return consistencyThreshold_();
    default: throw new Error("No reader for the property " + name + " (93's _grPropertyValue_)");
  }
}

// { key: { at, change, by } }: the newest ConfigChangeLog row per key from
// one source (a Script Property unless named).
function _grLastChanges_(ss, source) {
  const out = {};
  const sheet = ss && ss.getSheetByName(CCL_LOG_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_LOG_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[1] || "").trim() !== (source || GR_PROPERTY_SOURCE)) return;
    const key = String(r[2] || "").trim(), at = sheetTimestampMs_(r[0]);
    if (!key || isNaN(at) || (out[key] && out[key].at >= at)) return;
    out[key] = { at: at, change: String(r[3] || "").trim(), by: String(r[6] || "").trim() || CCL_NOT_RECORDED };
  });
  return out;
}

// The guardrails with each setting's live value: [{ id, name, does, protects,
// code, settings: [{ label, kind, name, unit, value, default, state, who, lastChange }] }].
function guardrailsReport_(ss, props, tz) {
  const changes = _grLastChanges_(ss);
  const configChanges = _grLastChanges_(ss, GR_CONFIG_SOURCE);
  const pause = flowPauseValues_();
  const day = function (ms) { return ymd_(new Date(ms), tz || "America/New_York"); };
  return GUARDRAILS.map(function (g) {
    return {
      id: g.id, name: g.name, does: g.does, protects: g.protects, code: g.code,
      settings: g.settings.map(function (s) {
        const out = { label: s.label, kind: s.kind, name: s.name, unit: s.unit, default: s.default };
        if (s.kind === "code") {
          out.value = _grCodeValue_(s.name);
          out.state = "in the code";
          out.who = "A code change to " + (s.file || g.code) + ", pushed by the operator";
          out.lastChange = GR_CODE_HISTORY;
          return out;
        }
        if (s.kind === "switch") {
          const on = { QUOTE_CHECK: quoteCheckOn_, AI_NAME_FILTER: nameFilterOn_ }[s.name];
          if (on) {
            out.value = on() ? "on" : "off";
            out.state = out.value === "off" ? "set to \"off\"" : "on unless it is set to \"off\"";
          } else {
            const raw = pause[Number(s.name.replace(/\D/g, ""))] || "";
            out.value = _flowPauseOn_(raw) ? "paused" : "running";
            out.state = !raw ? "not set: running" : out.value === "paused" ? "set to \"all\""
              : "set to \"" + raw + "\", which doesn't pause: only \"all\" does";
          }
          out.who = "The operator: the Central Ledger's _CONFIG tab (or a Script Property of the same name)";
          const c = [changes[s.name], configChanges[s.name]].filter(Boolean).sort(function (a, b) { return b.at - a.at; })[0];
          out.lastChange = c ? day(c.at) + ", " + c.change + " (" + c.by + ")" : "no change logged";
          return out;
        }
        const raw = props.getProperty(s.name);
        out.value = _grPropertyValue_(s.name);
        out.state = raw === null || raw === "" ? "not set: the default applies"
          : String(out.value) === String(parseFloat(raw)) ? "set" : "set to \"" + raw + "\", which isn't valid: the default applies";
        out.who = "The operator: the Central Ledger's Apps Script project, Project Settings › Script Properties";
        const c = changes[s.name];
        out.lastChange = c ? day(c.at) + ", " + c.change + " (" + c.by + ")" : "no change logged";
        return out;
      }),
    };
  });
}

// One line per setting, for the log (and for 10.2's card).
function guardrailsLines_(report) {
  const lines = [];
  report.forEach(function (g) {
    lines.push(g.name + ": " + g.does);
    g.settings.forEach(function (s) {
      lines.push("  " + s.label + ": " + s.value + (s.unit ? " " + s.unit : "") + " (default " + s.default + "; " + s.state +
        "). Changed by: " + s.who + ". Last change: " + s.lastChange + ".");
    });
  });
  return lines;
}

function _grHtml_(report, settingsUrl) {
  const h = _casHtml_;
  const rows = report.map(function (g) {
    const settings = g.settings.map(function (s) {
      const who = s.kind === "property" && settingsUrl
        ? h(s.who) + ' (<a href="' + h(settingsUrl) + '" target="_blank">open</a>)' : h(s.who);
      return "<tr><td>" + h(s.label) + "</td><td><b>" + h(s.value) + "</b> " + h(s.unit) + "<br><small>" + h(s.state) +
        "</small></td><td>" + h(s.default) + "</td><td>" + who + "</td><td>" + h(s.lastChange) + "</td></tr>";
    }).join("");
    return "<h3>" + h(g.name) + "</h3><p>" + h(g.does) + "<br><i>Protects against:</i> " + h(g.protects) + "</p>" +
      "<table><tr><th>Setting</th><th>Now</th><th>Default</th><th>Who changes it, where</th><th>Last change</th></tr>" +
      settings + "</table>";
  }).join("");
  return "<style>body{font-family:sans-serif;font-size:13px}table{border-collapse:collapse;width:100%}" +
    "td,th{border:1px solid #ccc;padding:4px;text-align:left;vertical-align:top}</style>" +
    "<p>Read-only. Values are read now; a property change is logged at the next check, up to 6 hours later.</p>" + rows;
}

// "What they did": 93c's daily counts as rows of [guardrail, what, week,
// month, term], then what stands now. Counts only.
function guardrailCountsRows_(summary) {
  const t = summary.totals;
  const each = function (f) { return [f(t.week), f(t.month), f(t.term)]; };
  const rows = [
    ["The submit-time screen", "System text found in a student's words (a retry counts again)", each(function (x) { return x.screenFound; })],
    ["The warm-up shape gate", "Warm-ups refused, the teacher's sent instead", each(function (x) { return x.warmUpsRefused; })],
    ["The quote check", "Feedback set aside for a quote not in the work (asked again, then held)", each(function (x) { return x.quotesCaught; })],
    ["The low-agreement hold", "Days the hold was on", each(function (x) { return x.holdOnDays; })],
  ];
  GC_PAUSE_FLOWS.forEach(function (n) {
    rows.push(["The pause switch per flow", "Days Flow " + n + " was paused", each(function (x) { return x.pausedDays[n]; })]);
  });
  rows.push(["", "Days with a count", [t.week.daysRecorded + " of 7", t.month.daysRecorded + " of 30", t.term.daysRecorded]]);
  return rows.map(function (r) { return [r[0], r[1]].concat(r[2]); });
}

function guardrailCountsNow_(summary) {
  const n = summary.now;
  if (!n) return [];
  const agreed = n.agreedPct === "" ? "no case re-graded yet"
    : n.agreedPct + "% of " + n.compared + " competencies and task requirements agreed";
  return [
    "Flow 2 results held for the teacher: " + (n.heldWaiting === "" ? "unknown" : n.heldWaiting),
    "Held results never delivered because the student submitted again, to date: " + (n.superseded === "" ? "unknown" : n.superseded),
    "Re-grade agreement, the Flow 2 version the hold goes by: " + agreed + "; the hold is " + (n.holdOn === "yes" ? "on" : n.holdOn === "no" ? "off" : "unknown"),
  ];
}

function _grCountsHtml_(summary) {
  const h = _casHtml_;
  if (!summary.now) {
    return "<h3>What they did</h3><p>No counts yet: the first row is written the morning after the push, for the day before.</p>";
  }
  const termHead = "This term" + (summary.term ? " (" + summary.term + (summary.totals.term.since ? ", since " + summary.totals.term.since : "") + ")" : "");
  const rows = guardrailCountsRows_(summary).map(function (r) {
    return "<tr>" + r.map(function (c, i) { return i > 1 ? "<td><b>" + h(c) + "</b></td>" : "<td>" + h(c) + "</td>"; }).join("") + "</tr>";
  }).join("");
  return "<h3>What they did</h3><p>Counts only, one row a day (93c), up to yesterday. " +
    "To show an administrator, use Admin Controls › 📄 Guardrails Report to Share: counts only.</p>" +
    "<table><tr><th>Guardrail</th><th>What</th><th>Last 7 days</th><th>Last 30 days</th><th>" + h(termHead) + "</th></tr>" + rows + "</table>" +
    "<p>As of " + h(summary.now.day) + ":<br>" + guardrailCountsNow_(summary).map(h).join("<br>") + "</p>";
}

// ⚙️ Admin Controls › 🛡 Guardrails.
function showGuardrails() {
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const tz = Session.getScriptTimeZone();
  const report = guardrailsReport_(ss, PropertiesService.getScriptProperties(), tz);
  guardrailsLines_(report).forEach(function (l) { Logger.log("[S93] " + l); });
  let counts = "";
  try {
    const summary = guardrailCountsSummary_(ss, new Date(), tz);
    guardrailCountsRows_(summary).forEach(function (r) { Logger.log("[S93] " + r.join(" | ")); });
    guardrailCountsNow_(summary).forEach(function (l) { Logger.log("[S93] " + l); });
    counts = _grCountsHtml_(summary);
  } catch (e) {
    counts = "<h3>What they did</h3><p>Unavailable: " + _casHtml_(e.message) + "</p>";
  }
  let url = "";
  try { url = "https://script.google.com/home/projects/" + ScriptApp.getScriptId() + "/settings"; } catch (e) { /* the view still opens, unlinked */ }
  const html = _grHtml_(report, url).replace("<p>Read-only.", function () { return counts + "<h3>Settings</h3><p>Read-only."; });
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(900).setHeight(600), "Guardrails");
  return report;
}
